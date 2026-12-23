// Full-duplex WebSocket ASR via Doubao Seed-ASR 2.0 (native sample-rate capture, multi-channel
// downmix, adaptive software AGC for quiet Windows mics, self-healing WS + parallel MediaRecorder
// & HTTP WAV fallback), pre-warmed Doubao Seed TTS 3.0 sentence-streaming PCM16 WS, and camera PiP.
import {
  downsampleToPCM16,
  pcmToWavBase64,
  joinBilingualText,
  mixInputChannels,
  applyAdaptiveMicGain,
} from './mock-pcm.js';
import { t, isEn } from './i18n-mod.js';

const FALLBACK_MAX_CHUNKS = 2800; // ~120 seconds of 16 kHz PCM16 (~3.8 MB WAV)
const MAX_PENDING_WS_CHUNKS = 120; // ~5 seconds pre-handshake / reconnect PCM buffer
export const K_MIC_DEVICE = 'lrx_mock_mic_id';

export function getPreferredMicDeviceId() {
  try { return localStorage.getItem(K_MIC_DEVICE) || ''; } catch { return ''; }
}

export function setPreferredMicDeviceId(deviceId) {
  try {
    if (deviceId) localStorage.setItem(K_MIC_DEVICE, String(deviceId));
    else localStorage.removeItem(K_MIC_DEVICE);
  } catch {}
}

export async function listAudioInputDevices() {
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.enumerateDevices !== 'function') {
    return [];
  }
  try {
    const all = await navigator.mediaDevices.enumerateDevices();
    let idx = 0;
    return all
      .filter((d) => d && d.kind === 'audioinput')
      .map((d) => {
        idx += 1;
        return {
          deviceId: String(d.deviceId || ''),
          label: String(d.label || '').trim() || t('mock.audio.micDeviceDefault', { n: idx }),
        };
      });
  } catch {
    return [];
  }
}

export async function openMicStream(preferredDeviceId) {
  const baseAudio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  const wantId = String(preferredDeviceId || '').trim();
  if (wantId) {
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: Object.assign({}, baseAudio, { deviceId: { exact: wantId } }),
      });
    } catch (err) {
      const name = err && err.name;
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') throw err;
      // Selected headset/USB mic may have been unplugged; fall back to default input device.
    }
  }
  return navigator.mediaDevices.getUserMedia({ audio: baseAudio });
}

export function createMediaStreamAudioContext(stream) {
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  let nativeRate = 0;
  try {
    const track = stream && typeof stream.getAudioTracks === 'function' ? stream.getAudioTracks()[0] : null;
    const settings = track && typeof track.getSettings === 'function' ? track.getSettings() : null;
    nativeRate = Number(settings && settings.sampleRate) || 0;
  } catch {}
  if (nativeRate >= 8000 && nativeRate <= 96000) {
    try { return new Ctor({ sampleRate: nativeRate }); } catch {}
  }
  return new Ctor();
}

export function createAudioController(callbacks = {}) {
  const onSubtitle = callbacks.onSubtitle || (() => {});
  const onModeChange = callbacks.onModeChange || (() => {});
  const onSpeakingChange = callbacks.onSpeakingChange || (() => {});
  const onLevel = callbacks.onLevel || (() => {});
  const onNoSignal = callbacks.onNoSignal || (() => {});
  const onMicChanged = callbacks.onMicChanged || (() => {});

  let disposed = false, micStream = null, camStream = null, capCtx = null;
  let capSource = null, capProc = null, capGain = null, playCtx = null, playAnalyser = null;
  let asrWs = null, asrWsReady = false, asrConnecting = null, ttsWs = null, ttsConnecting = null;
  let muted = false, listening = false, asrMode = 'realtime';
  let sessionId = null, language = isEn() ? 'en' : 'zh', confirmedText = '', draftText = '';
  let activeDeviceId = '', activeDeviceLabel = '';
  let fallbackChunks = [], turnPcmChunks = [], pendingWsPcm = [], turnRawPeak = 0, turnBoostedPeak = 0;
  const agcState = { gain: 1 };
  let mediaRecorder = null, recorderChunks = [];
  let noSignalTimer = 0;
  let lastSubEmit = 0, subFlushTimer = 0;
  let pingTimer = 0, ttsPingTimer = 0;
  let ttsNextTime = 0, ttsSampleRate = 24000, currentAudioEl = null;
  let activeTtsTurn = null;
  let commitResolve = null;
  const activeSources = new Set();

  function emitSubtitleNow(force) {
    if (disposed) return;
    const now = Date.now();
    if (!force && now - lastSubEmit < 80) {
      if (!subFlushTimer) {
        subFlushTimer = window.setTimeout(() => {
          subFlushTimer = 0;
          lastSubEmit = Date.now();
          onSubtitle(confirmedText, draftText, asrMode);
        }, 80 - (now - lastSubEmit));
      }
      return;
    }
    if (subFlushTimer) { clearTimeout(subFlushTimer); subFlushTimer = 0; }
    lastSubEmit = now;
    onSubtitle(confirmedText, draftText, asrMode);
  }

  function ensurePlayCtx() {
    if (!playCtx) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (Ctor) playCtx = new Ctor();
    }
    if (playCtx && !playAnalyser && typeof playCtx.createAnalyser === 'function') {
      try {
        playAnalyser = playCtx.createAnalyser();
        playAnalyser.fftSize = 128;
        playAnalyser.smoothingTimeConstant = 0.78;
        playAnalyser.connect(playCtx.destination);
      } catch {
        playAnalyser = null;
      }
    }
    if (playCtx && playCtx.state === 'suspended') playCtx.resume().catch(() => {});
    return playCtx;
  }

  function getOutputFrequencyData(out) {
    if (!playAnalyser || !playCtx || playCtx.state !== 'running' || !out) return false;
    try {
      playAnalyser.getByteFrequencyData(out);
      return true;
    } catch {
      return false;
    }
  }

  function unlockAudio() {
    ensurePlayCtx();
    if (capCtx && capCtx.state === 'suspended') capCtx.resume().catch(() => {});
  }

  function clearNoSignalTimer() {
    if (noSignalTimer) { clearTimeout(noSignalTimer); noSignalTimer = 0; }
  }

  function closeAsrSocket() {
    if (pingTimer) { clearInterval(pingTimer); pingTimer = 0; }
    asrConnecting = null;
    asrWsReady = false;
    if (asrWs) {
      try { if (asrWs.readyState === WebSocket.OPEN) asrWs.send(JSON.stringify({ type: 'stop' })); asrWs.close(); } catch (e) {}
      asrWs = null;
    }
  }

  function closeTtsSocket() {
    if (ttsPingTimer) { clearInterval(ttsPingTimer); ttsPingTimer = 0; }
    ttsConnecting = null;
    if (ttsWs) {
      try { ttsWs.close(); } catch (e) {}
      ttsWs = null;
    }
  }

  function switchToAsrFallback(reason) {
    if (asrMode === 'asr_fallback' || disposed) return;
    asrMode = 'asr_fallback';
    closeAsrSocket();
    onModeChange('asr_fallback', reason || t('mock.audio.fallbackReason'));
  }

  function teardownCaptureGraph() {
    if (capProc) { try { capProc.onaudioprocess = null; capProc.disconnect(); } catch (e) {} capProc = null; }
    if (capSource) { try { capSource.disconnect(); } catch (e) {} capSource = null; }
    if (capGain) { try { capGain.disconnect(); } catch (e) {} capGain = null; }
    if (capCtx) { try { capCtx.close(); } catch (e) {} capCtx = null; }
  }

  function syncActiveMicMeta() {
    try {
      const track = micStream && typeof micStream.getAudioTracks === 'function' ? micStream.getAudioTracks()[0] : null;
      const settings = track && typeof track.getSettings === 'function' ? track.getSettings() : null;
      activeDeviceId = String((settings && settings.deviceId) || activeDeviceId || '');
      activeDeviceLabel = String((track && track.label) || '').trim();
      if (activeDeviceId) setPreferredMicDeviceId(activeDeviceId);
      onMicChanged({ deviceId: activeDeviceId, label: activeDeviceLabel });
    } catch {}
  }

  async function initCapturePipeline() {
    if (capCtx) return true;
    capCtx = createMediaStreamAudioContext(micStream);
    if (!capCtx) return false;
    if (capCtx.state === 'suspended') await capCtx.resume().catch(() => {});
    capSource = capCtx.createMediaStreamSource(micStream);
    try {
      capProc = capCtx.createScriptProcessor(2048, 2, 1);
    } catch {
      capProc = capCtx.createScriptProcessor(2048, 1, 1);
    }
    capGain = capCtx.createGain();
    capGain.gain.value = 0;
    capSource.connect(capProc);
    capProc.connect(capGain);
    capGain.connect(capCtx.destination);
    capProc.onaudioprocess = (ev) => {
      if (disposed || !listening || muted) return;
      const { mono, rawPeak } = mixInputChannels(ev.inputBuffer);
      if (!mono.length) return;
      if (rawPeak > turnRawPeak) turnRawPeak = rawPeak;
      const { samples, boostedPeak, meterLevel } = applyAdaptiveMicGain(mono, rawPeak, agcState);
      if (boostedPeak > turnBoostedPeak) turnBoostedPeak = boostedPeak;
      onLevel(meterLevel);
      const pcm = downsampleToPCM16(samples, capCtx.sampleRate, 16000);
      if (!pcm.byteLength) return;
      if (turnPcmChunks.length < FALLBACK_MAX_CHUNKS) turnPcmChunks.push(pcm);
      if (asrMode === 'asr_fallback') {
        if (fallbackChunks.length < FALLBACK_MAX_CHUNKS) fallbackChunks.push(pcm);
        return;
      }
      if (asrWs && asrWs.readyState === WebSocket.OPEN && asrWsReady) {
        if (pendingWsPcm.length) {
          const queued = pendingWsPcm;
          pendingWsPcm = [];
          for (let i = 0; i < queued.length; i++) {
            try { asrWs.send(queued[i]); } catch (e) {}
          }
        }
        try { asrWs.send(pcm); } catch (e) {}
      } else if (asrMode === 'realtime' && sessionId && !disposed) {
        if (pendingWsPcm.length >= MAX_PENDING_WS_CHUNKS) pendingWsPcm.shift();
        pendingWsPcm.push(pcm);
        if (!asrWs && !asrConnecting) {
          connectAsrSocket(confirmedText ? 'resume' : 'listen').catch(() => {
            switchToAsrFallback(t('mock.audio.fallbackSwitch'));
          });
        }
      }
    };
    return true;
  }

  function startMediaRecorderBackup() {
    stopMediaRecorderBackupSync();
    recorderChunks = [];
    if (!micStream || typeof MediaRecorder !== 'function') return;
    try {
      const tracks = typeof micStream.getAudioTracks === 'function' ? micStream.getAudioTracks() : [];
      if (!tracks.length || tracks[0].readyState === 'ended') return;
      const mimeCandidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', ''];
      let chosenMime = '';
      if (typeof MediaRecorder.isTypeSupported === 'function') {
        chosenMime = mimeCandidates.find((m) => !m || MediaRecorder.isTypeSupported(m)) || '';
      }
      const rec = chosenMime ? new MediaRecorder(micStream, { mimeType: chosenMime }) : new MediaRecorder(micStream);
      rec.ondataavailable = (ev) => {
        if (ev && ev.data && ev.data.size > 0 && recorderChunks.length < 240) {
          recorderChunks.push(ev.data);
        }
      };
      rec.start(500);
      mediaRecorder = rec;
    } catch {
      mediaRecorder = null;
    }
  }

  function stopMediaRecorderBackupSync() {
    if (!mediaRecorder) return;
    const rec = mediaRecorder;
    mediaRecorder = null;
    try { if (rec.state !== 'inactive') rec.stop(); } catch {}
  }

  function stopAndCollectMediaRecorderBlob() {
    if (!mediaRecorder) {
      const blob = recorderChunks.length ? new Blob(recorderChunks, { type: (recorderChunks[0] && recorderChunks[0].type) || 'audio/webm' }) : null;
      recorderChunks = [];
      return Promise.resolve(blob);
    }
    const rec = mediaRecorder;
    mediaRecorder = null;
    if (rec.state === 'inactive') {
      const blob = recorderChunks.length ? new Blob(recorderChunks, { type: rec.mimeType || 'audio/webm' }) : null;
      recorderChunks = [];
      return Promise.resolve(blob);
    }
    return new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(tm);
        const blob = recorderChunks.length ? new Blob(recorderChunks, { type: rec.mimeType || 'audio/webm' }) : null;
        recorderChunks = [];
        resolve(blob);
      };
      const tm = window.setTimeout(finish, 240);
      rec.addEventListener('stop', finish, { once: true });
      try { rec.stop(); } catch { finish(); }
    });
  }

  async function decodeRecordedBlobToWavBase64(blob) {
    if (!blob || blob.size < 400) return '';
    try {
      const arr = await blob.arrayBuffer();
      const ctx = ensurePlayCtx() || capCtx;
      if (!ctx || typeof ctx.decodeAudioData !== 'function') return '';
      const audioBuf = await ctx.decodeAudioData(arr.slice(0));
      const { mono, rawPeak } = mixInputChannels(audioBuf);
      if (!mono.length || rawPeak < 0.0004) return '';
      const { samples } = applyAdaptiveMicGain(mono, rawPeak, { gain: 1 });
      const pcm = downsampleToPCM16(samples, audioBuf.sampleRate, 16000);
      if (!pcm.byteLength) return '';
      return pcmToWavBase64([pcm], 16000);
    } catch {
      return '';
    }
  }

  async function connectAsrSocket(readyAction) {
    if (disposed || !sessionId) return false;
    const actionType = readyAction === 'resume' ? 'resume' : readyAction ? 'listen' : '';
    if (asrWs && asrWs.readyState === WebSocket.OPEN && asrWsReady) {
      if (actionType) {
        try { asrWs.send(JSON.stringify({ type: actionType })); } catch {}
      }
      return true;
    }
    if (asrConnecting) return asrConnecting;

    asrConnecting = (async () => {
      const tk = await window.LXR.interviewRealtimeTicket(sessionId, 'asr');
      if (!tk || !tk.ticket) throw new Error('missing ticket');
      if (disposed) return false;
      const wsProto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(wsProto + '//' + location.host + '/ws/interview/asr', ['rising-path-asr-v1', 'rising-path-auth.' + tk.ticket]);
      ws.binaryType = 'arraybuffer';
      asrWs = ws;
      asrWsReady = false;
      await new Promise((resolve, reject) => {
        let settled = false;
        const doneOk = () => { if (settled) return; settled = true; clearTimeout(tm); resolve(); };
        const doneErr = (err) => { if (settled) return; settled = true; clearTimeout(tm); reject(err); };
        const tm = window.setTimeout(() => doneErr(new Error('asr timeout')), 6000);
        ws.onopen = () => ws.send(JSON.stringify({ type: 'start', language, sessionId }));
        ws.onmessage = (e) => {
          let d = null; try { d = JSON.parse(String(e.data)); } catch { return; }
          if (d.type === 'ready') {
            asrWsReady = true;
            if (pingTimer) clearInterval(pingTimer);
            pingTimer = window.setInterval(() => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping' })); }, 25000);
            asrMode = 'realtime';
            onModeChange('realtime', '');
            const openAction = actionType || (listening ? (confirmedText ? 'resume' : 'listen') : '');
            if (openAction) {
              try { ws.send(JSON.stringify({ type: openAction })); } catch {}
              if (listening && pendingWsPcm.length) {
                const queued = pendingWsPcm;
                pendingWsPcm = [];
                for (let i = 0; i < queued.length; i++) {
                  try { ws.send(queued[i]); } catch {}
                }
              }
            }
            doneOk();
            return;
          }
          if (d.type === 'partial' || d.type === 'delta') {
            clearNoSignalTimer();
            if (typeof d.confirmedText === 'string') confirmedText = d.confirmedText;
            draftText = typeof d.draftText === 'string' ? d.draftText : (d.text || '');
            emitSubtitleNow(false);
          } else if (d.type === 'final') {
            clearNoSignalTimer();
            if (typeof d.confirmedText === 'string') confirmedText = d.confirmedText;
            else if (d.text) confirmedText = joinBilingualText(confirmedText, d.text);
            draftText = ''; emitSubtitleNow(true);
            if (commitResolve && d.commitAck !== false) { const fn = commitResolve; commitResolve = null; fn(); }
          } else if (d.type === 'reconnecting' || d.type === 'pong' || d.type === 'speech_started' || d.type === 'speech_stopped') {
            return;
          } else if (d.type === 'error') {
            if (commitResolve) { const fn = commitResolve; commitResolve = null; fn(); }
            if (!settled) {
              doneErr(new Error(d.error || 'asr error'));
            } else if (/积分|積分|额度|額度|credit|unauthorized|权限|權限/i.test(String(d.error || ''))) {
              switchToAsrFallback(d.error || t('mock.audio.fallbackReason'));
            }
          }
        };
        ws.onerror = () => {
          if (!settled) doneErr(new Error('asr ws error'));
        };
        ws.onclose = () => {
          if (!settled) {
            asrWsReady = false;
            doneErr(new Error('asr ws closed'));
          } else if (asrWs === ws) {
            asrWs = null;
            asrWsReady = false;
            if (pingTimer) { clearInterval(pingTimer); pingTimer = 0; }
            if (commitResolve) { const fn = commitResolve; commitResolve = null; fn(); }
          }
        };
      });
      return true;
    })().finally(() => {
      asrConnecting = null;
    });
    return asrConnecting;
  }

  async function initAsr({ sid, lang, deviceId }) {
    sessionId = Number(sid);
    language = lang === 'en' ? 'en' : (lang === 'zh' ? 'zh' : (isEn() ? 'en' : 'zh'));
    const preferredId = String(deviceId || getPreferredMicDeviceId() || '').trim();
    if (micStream && capCtx && asrWs && asrWs.readyState === WebSocket.OPEN) return asrMode;
    if (!micStream) {
      micStream = await openMicStream(preferredId);
      syncActiveMicMeta();
    }
    if (disposed) return 'asr_fallback';
    if (!(await initCapturePipeline())) { switchToAsrFallback(t('mock.audio.noAudioContext')); return 'asr_fallback'; }
    try {
      await connectAsrSocket(false);
    } catch (err) {
      switchToAsrFallback((err && err.message) || t('mock.audio.asrDegraded'));
    }
    return asrMode;
  }

  async function switchMicrophone(nextDeviceId) {
    if (disposed || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return false;
    const wasListening = listening;
    const nextStream = await openMicStream(nextDeviceId);
    if (disposed) {
      nextStream.getTracks().forEach((t) => { try { t.stop(); } catch {} });
      return false;
    }
    stopMediaRecorderBackupSync();
    teardownCaptureGraph();
    if (micStream) {
      micStream.getTracks().forEach((t) => { try { t.stop(); } catch {} });
    }
    micStream = nextStream;
    activeDeviceId = String(nextDeviceId || '');
    syncActiveMicMeta();
    await initCapturePipeline();
    if (wasListening && !muted) {
      turnRawPeak = 0;
      turnBoostedPeak = 0;
      agcState.gain = 1;
      startMediaRecorderBackup();
    }
    return true;
  }

  function armNoSignalWatch() {
    clearNoSignalTimer();
    noSignalTimer = window.setTimeout(() => {
      noSignalTimer = 0;
      if (disposed || !listening || muted) return;
      if (turnRawPeak < 0.0006 && !confirmedText && !draftText) {
        onNoSignal({ deviceId: activeDeviceId, label: activeDeviceLabel });
      }
    }, 4500);
  }

  function startListening(opts = {}) {
    const preserve = Boolean(opts && opts.preserve);
    listening = true;
    pendingWsPcm = [];
    if (!preserve) {
      confirmedText = ''; draftText = '';
      fallbackChunks = []; turnPcmChunks = []; turnRawPeak = 0; turnBoostedPeak = 0;
      agcState.gain = 1;
    }
    if (capCtx && capCtx.state === 'suspended') capCtx.resume().catch(() => {});
    startMediaRecorderBackup();
    armNoSignalWatch();
    emitSubtitleNow(true);
    const wsAction = preserve ? 'resume' : 'listen';
    if (asrWs && asrWs.readyState === WebSocket.OPEN && asrWsReady) {
      try { asrWs.send(JSON.stringify({ type: wsAction })); } catch (e) {}
    } else if (asrMode === 'realtime' && sessionId && !disposed) {
      // Self-heal if socket closed between turns while keeping local PCM chunks from ms 0.
      connectAsrSocket(wsAction).catch(() => {
        switchToAsrFallback(t('mock.audio.fallbackSwitch'));
      });
    }
  }

  function stopListening(preserveTranscript = true) {
    listening = false;
    clearNoSignalTimer();
    stopMediaRecorderBackupSync();
    pendingWsPcm = [];
    if (!preserveTranscript) {
      recorderChunks = [];
      confirmedText = '';
      draftText = '';
      fallbackChunks = [];
      turnPcmChunks = [];
    }
    onLevel(0);
    if (asrWs && asrWs.readyState === WebSocket.OPEN && asrWsReady) {
      try { asrWs.send(JSON.stringify({ type: preserveTranscript ? 'pause' : 'reset' })); } catch {}
    }
  }

  async function finishListeningAndCollect() {
    listening = false;
    clearNoSignalTimer();
    onLevel(0);
    const capturedChunks = turnPcmChunks;
    const capturedRawPeak = turnRawPeak;
    turnPcmChunks = [];
    turnRawPeak = 0;
    turnBoostedPeak = 0;
    const recordedBlobPromise = stopAndCollectMediaRecorderBlob();

    if (asrMode === 'asr_fallback') {
      const chunks = fallbackChunks.length ? fallbackChunks : capturedChunks;
      fallbackChunks = [];
      let wavB64 = '';
      if (chunks.length && capturedRawPeak >= 0.0004) {
        wavB64 = pcmToWavBase64(chunks, 16000);
      } else {
        const recBlob = await recordedBlobPromise;
        wavB64 = await decodeRecordedBlobToWavBase64(recBlob);
      }
      if (!wavB64) return { text: confirmedText, source: 'asr_fallback' };
      const res = await window.LXR.interviewAsrFallback({ sessionId, audioBase64: wavB64, audioMimeType: 'audio/wav', fallback: true });
      const txt = (res && res.text) ? String(res.text).trim() : '';
      if (txt) confirmedText = txt;
      draftText = ''; emitSubtitleNow(true);
      return { text: confirmedText, source: 'asr_fallback' };
    }

    if (asrConnecting) {
      await Promise.race([
        asrConnecting.catch(() => false),
        new Promise((r) => window.setTimeout(r, 1200)),
      ]);
    }
    if (asrWs && asrWs.readyState === WebSocket.OPEN && asrWsReady) {
      if (pendingWsPcm.length) {
        const queued = pendingWsPcm;
        pendingWsPcm = [];
        for (let i = 0; i < queued.length; i++) {
          try { asrWs.send(queued[i]); } catch (e) {}
        }
      }
      await new Promise((resolve) => {
        const done = () => { clearTimeout(waitTimer); if (commitResolve === done) commitResolve = null; resolve(); };
        const waitTimer = window.setTimeout(done, 3000);
        commitResolve = done;
        try { asrWs.send(JSON.stringify({ type: 'commit' })); } catch (e) { done(); }
      });
    } else {
      pendingWsPcm = [];
    }

    let text = joinBilingualText(confirmedText, draftText);
    let source = 'asr';

    // Safety net 1: local WebAudio PCM buffer -> one-shot /api/interview/asr
    if (!text && capturedChunks.length >= 4 && capturedRawPeak >= 0.0004 && window.LXR && typeof window.LXR.interviewAsrFallback === 'function') {
      try {
        const wavB64 = pcmToWavBase64(capturedChunks, 16000);
        const res = await window.LXR.interviewAsrFallback({ sessionId, audioBase64: wavB64, audioMimeType: 'audio/wav', fallback: true });
        const fbTxt = (res && res.text) ? String(res.text).trim() : '';
        if (fbTxt) {
          confirmedText = fbTxt; draftText = ''; emitSubtitleNow(true);
          text = fbTxt; source = 'asr_fallback';
        }
      } catch (e) {}
    }

    // Safety net 2: parallel C++ MediaRecorder blob -> decodeAudioData -> WAV -> /api/interview/asr
    // Covers Chromium Windows WASAPI cases where WebAudio ScriptProcessor yielded 0s despite live mic track.
    const recBlob = await recordedBlobPromise;
    if (!text && recBlob && recBlob.size > 400 && window.LXR && typeof window.LXR.interviewAsrFallback === 'function') {
      try {
        const recWavB64 = await decodeRecordedBlobToWavBase64(recBlob);
        if (recWavB64) {
          const res = await window.LXR.interviewAsrFallback({ sessionId, audioBase64: recWavB64, audioMimeType: 'audio/wav', fallback: true });
          const fbTxt = (res && res.text) ? String(res.text).trim() : '';
          if (fbTxt) {
            confirmedText = fbTxt; draftText = ''; emitSubtitleNow(true);
            text = fbTxt; source = 'asr_fallback';
          }
        }
      } catch (e) {}
    }

    return { text, source };
  }

  // ---- Persistent pre-warmed Doubao Seed TTS 3.0 WebSocket + sentence streaming ----

  function handleTtsWsMessage(ev) {
    const turn = activeTtsTurn;
    if (!turn || turn.cancelled || turn.finished) return;
    if (ev.data instanceof ArrayBuffer || ev.data instanceof Blob) {
      const schedule = (arr) => {
        if (!arr || arr.byteLength < 2 || turn.cancelled || turn.finished || activeTtsTurn !== turn) return;
        const ctx = ensurePlayCtx();
        if (!ctx) return;
        const pcm = new Int16Array(arr);
        const buf = ctx.createBuffer(1, pcm.length, ttsSampleRate);
        const ch = buf.getChannelData(0);
        for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 0x8000;
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(playAnalyser || ctx.destination);
        const at = Math.max(ctx.currentTime + 0.015, ttsNextTime);
        src.onended = () => activeSources.delete(src);
        activeSources.add(src);
        src.start(at);
        ttsNextTime = at + buf.duration;
        turn.hasAudio = true;
      };
      if (ev.data instanceof Blob) {
        turn.pendingBlobDecodes = (turn.pendingBlobDecodes || 0) + 1;
        ev.data.arrayBuffer()
          .then(schedule)
          .catch(() => {})
          .finally(() => {
            turn.pendingBlobDecodes = Math.max(0, (turn.pendingBlobDecodes || 1) - 1);
            maybeFinishTtsTurn(turn);
          });
      }
      else schedule(ev.data);
      return;
    }
    let d = null;
    try { d = JSON.parse(String(ev.data)); } catch { return; }
    if (d.type === 'pong') return;
    if (d.requestId && !turn.wsSentIds.has(d.requestId)) return;
    if (d.type === 'meta' && Number(d.sampleRate) >= 8000) {
      ttsSampleRate = Number(d.sampleRate);
      return;
    }
    if (d.type === 'done' || d.type === 'cancelled') {
      if (d.requestId) turn.wsSentIds.delete(d.requestId);
      turn.wsPendingCount = Math.max(0, turn.wsPendingCount - 1);
      maybeFinishTtsTurn(turn);
    } else if (d.type === 'error') {
      if (d.requestId) turn.wsSentIds.delete(d.requestId);
      turn.wsPendingCount = Math.max(0, turn.wsPendingCount - 1);
      if (!turn.hasAudio) turn.wsFailed = true;
      maybeFinishTtsTurn(turn);
    }
  }

  function ensureTtsSocket(sid) {
    if (disposed) return Promise.reject(new Error('disposed'));
    if (ttsWs && ttsWs.readyState === WebSocket.OPEN) return Promise.resolve(ttsWs);
    if (ttsConnecting) return ttsConnecting;
    const numericSid = Number(sid || sessionId);
    if (!numericSid) return Promise.reject(new Error('missing sessionId'));

    ttsConnecting = (async () => {
      const tk = await window.LXR.interviewRealtimeTicket(numericSid, 'tts');
      if (!tk || !tk.ticket) throw new Error('tts ticket unavailable');
      if (disposed) throw new Error('disposed');
      const wsProto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(wsProto + '//' + location.host + '/ws/interview/tts', ['rising-path-tts-v1', 'rising-path-auth.' + tk.ticket]);
      ws.binaryType = 'arraybuffer';
      await new Promise((res, rej) => {
        const t = window.setTimeout(() => rej(new Error('tts ws timeout')), 5000);
        ws.onopen = () => { clearTimeout(t); res(); };
        ws.onerror = () => { clearTimeout(t); rej(new Error('tts ws error')); };
      });
      if (disposed) { try { ws.close(); } catch (e) {} throw new Error('disposed'); }
      ws.onmessage = handleTtsWsMessage;
      ws.onclose = () => {
        if (ttsWs === ws) {
          closeTtsSocket();
          if (activeTtsTurn && !activeTtsTurn.finished && !activeTtsTurn.cancelled) {
            if (!activeTtsTurn.hasAudio) activeTtsTurn.wsFailed = true;
            activeTtsTurn.wsPendingCount = 0;
            maybeFinishTtsTurn(activeTtsTurn);
          }
        }
      };
      ws.onerror = () => {
        if (activeTtsTurn && !activeTtsTurn.hasAudio) activeTtsTurn.wsFailed = true;
      };
      ttsWs = ws;
      if (ttsPingTimer) clearInterval(ttsPingTimer);
      ttsPingTimer = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          try { ws.send(JSON.stringify({ type: 'ping' })); } catch (e) {}
        }
      }, 25000);
      return ws;
    })().finally(() => {
      ttsConnecting = null;
    });
    return ttsConnecting;
  }

  function warmTts(sid) {
    ensurePlayCtx();
    return ensureTtsSocket(sid).catch(() => null);
  }

  function finishTtsTurnNow(turn) {
    if (turn.finished) return;
    turn.finished = true;
    if (turn.finishTimer) { clearTimeout(turn.finishTimer); turn.finishTimer = 0; }
    if (activeTtsTurn === turn) {
      activeTtsTurn = null;
      onSpeakingChange(false);
    }
    turn.resolveDone();
  }

  async function runHttpMp3Fallback(turn) {
    if (turn.fallbackStarted || turn.cancelled || disposed) return;
    turn.fallbackStarted = true;
    const mergedText = turn.fallbackTexts.join(' ').trim();
    if (!mergedText) { finishTtsTurnNow(turn); return; }
    try {
      const mp3Buf = await window.LXR.interviewTtsFallback({
        sessionId: Number(turn.sid),
        text: mergedText,
        language: turn.lang,
        speaker: turn.speaker,
        speechRate: turn.speechRate,
        loudnessRate: turn.loudnessRate,
        pitch: turn.pitch,
        voiceStyle: turn.voiceStyle,
      });
      if (disposed || turn.cancelled || !mp3Buf || !mp3Buf.byteLength) {
        finishTtsTurnNow(turn);
        return;
      }
      const url = URL.createObjectURL(new Blob([mp3Buf], { type: 'audio/mpeg' }));
      const audio = new Audio(url);
      currentAudioEl = audio;
      await new Promise((res) => {
        const cleanup = () => {
          URL.revokeObjectURL(url);
          if (currentAudioEl === audio) currentAudioEl = null;
          res();
        };
        turn.stopFallbackAudio = () => { try { audio.pause(); } catch (e) {} cleanup(); };
        audio.onended = cleanup;
        audio.onerror = cleanup;
        audio.play().catch(cleanup);
      });
    } catch {
      // Non-fatal; candidate can still read the question and reply.
    } finally {
      finishTtsTurnNow(turn);
    }
  }

  function maybeFinishTtsTurn(turn) {
    if (!turn || turn.finished || turn.cancelled) return;
    if (!turn.closed || turn.enqueuingCount > 0 || turn.wsPendingCount > 0 || (turn.pendingBlobDecodes || 0) > 0) return;
    if (turn.wsFailed && !turn.hasAudio) {
      void runHttpMp3Fallback(turn);
      return;
    }
    const ctx = playCtx;
    const waitMs = turn.hasAudio && ctx ? Math.max(0, (ttsNextTime - ctx.currentTime) * 1000 + 50) : 0;
    if (turn.finishTimer) clearTimeout(turn.finishTimer);
    if (waitMs <= 10) {
      finishTtsTurnNow(turn);
    } else {
      turn.finishTimer = window.setTimeout(() => finishTtsTurnNow(turn), waitMs);
    }
  }

  function cancelTts() {
    const turn = activeTtsTurn;
    if (turn) {
      turn.cancelled = true;
      if (turn.finishTimer) { clearTimeout(turn.finishTimer); turn.finishTimer = 0; }
      if (turn.stopFallbackAudio) { try { turn.stopFallbackAudio(); } catch (e) {} }
      activeTtsTurn = null;
      if (!turn.finished) { turn.finished = true; turn.resolveDone(); }
    }
    if (ttsWs && ttsWs.readyState === WebSocket.OPEN) {
      try { ttsWs.send(JSON.stringify({ type: 'cancel' })); } catch (e) {}
    }
    activeSources.forEach((s) => { try { s.stop(); } catch (e) {} });
    activeSources.clear();
    ttsNextTime = 0;
    if (currentAudioEl) { try { currentAudioEl.pause(); } catch (e) {} currentAudioEl = null; }
    onSpeakingChange(false);
  }

  function beginTtsTurn({ sid, lang, speaker, speechRate, loudnessRate, pitch, voiceStyle }) {
    if (disposed) return null;
    cancelTts();
    const ctx = ensurePlayCtx();
    ttsNextTime = ctx ? Math.max(ctx.currentTime + 0.02, 0) : 0;
    let resolveDone = () => {};
    const donePromise = new Promise((res) => { resolveDone = res; });
    const turn = {
      sid: Number(sid || sessionId),
      lang: lang === 'en' ? 'en' : (lang === 'zh' ? 'zh' : (isEn() ? 'en' : 'zh')),
      speaker,
      speechRate,
      loudnessRate,
      pitch,
      voiceStyle,
      wsSentIds: new Set(),
      wsPendingCount: 0,
      enqueuingCount: 0,
      pendingBlobDecodes: 0,
      wsFailed: !ctx,
      hasAudio: false,
      fallbackTexts: [],
      fallbackStarted: false,
      stopFallbackAudio: null,
      closed: false,
      finished: false,
      cancelled: false,
      finishTimer: 0,
      donePromise,
      resolveDone,
    };
    activeTtsTurn = turn;
    if (ctx && turn.sid) {
      ensureTtsSocket(turn.sid).catch(() => { turn.wsFailed = true; });
    }
    return turn;
  }

  function enqueueTtsSegment(text) {
    const turn = activeTtsTurn;
    const cleanText = String(text || '').trim();
    if (disposed || !turn || turn.cancelled || turn.closed || !cleanText) return;
    turn.fallbackTexts.push(cleanText);
    onSpeakingChange(true);
    if (turn.wsFailed) return;

    turn.enqueuingCount += 1;
    ensureTtsSocket(turn.sid)
      .then((ws) => {
        turn.enqueuingCount = Math.max(0, turn.enqueuingCount - 1);
        if (disposed || turn.cancelled || activeTtsTurn !== turn) return;
        if (!ws || ws.readyState !== WebSocket.OPEN) {
          turn.wsFailed = true;
          maybeFinishTtsTurn(turn);
          return;
        }
        const reqId = 'tts-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
        turn.wsSentIds.add(reqId);
        turn.wsPendingCount += 1;
        ws.send(JSON.stringify({
          type: 'speak',
          requestId: reqId,
          text: cleanText,
          language: turn.lang,
          speaker: turn.speaker,
          speechRate: turn.speechRate,
          loudnessRate: turn.loudnessRate,
          pitch: turn.pitch,
          voiceStyle: turn.voiceStyle,
          sessionId: turn.sid,
        }));
      })
      .catch(() => {
        turn.enqueuingCount = Math.max(0, turn.enqueuingCount - 1);
        if (!turn.hasAudio) turn.wsFailed = true;
        maybeFinishTtsTurn(turn);
      });
  }

  function endTtsTurn() {
    const turn = activeTtsTurn;
    if (!turn) return Promise.resolve();
    turn.closed = true;
    if (turn.fallbackTexts.length === 0) {
      finishTtsTurnNow(turn);
      return turn.donePromise;
    }
    maybeFinishTtsTurn(turn);
    return turn.donePromise;
  }

  async function speakTts(opts) {
    if (disposed || !opts || !opts.text || !String(opts.text).trim()) return;
    beginTtsTurn(opts);
    enqueueTtsSegment(opts.text);
    return endTtsTurn();
  }

  function waitForActiveTts(maxWaitMs = 4500) {
    const turn = activeTtsTurn;
    if (!turn || turn.finished || turn.cancelled) return Promise.resolve();
    return new Promise((resolve) => {
      let settled = false;
      const finish = () => { if (settled) return; settled = true; clearTimeout(tm); resolve(); };
      const tm = window.setTimeout(finish, Math.max(200, Number(maxWaitMs) || 4500));
      turn.donePromise.then(finish, finish);
    });
  }

  async function startCamera(videoEl) {
    if (camStream || !navigator.mediaDevices?.getUserMedia) return Boolean(camStream);
    camStream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' }, audio: false });
    if (videoEl) { videoEl.srcObject = camStream; videoEl.play().catch(() => {}); }
    return true;
  }

  function stopCamera() { if (camStream) { camStream.getTracks().forEach((t) => { try { t.stop(); } catch (e) {} }); camStream = null; } }
  function toggleMute() { muted = !muted; if (muted) { clearNoSignalTimer(); onLevel(0); } else if (listening) { armNoSignalWatch(); } return muted; }
  function isMuted() { return muted; }
  function getActiveMic() { return { deviceId: activeDeviceId, label: activeDeviceLabel }; }
  function getTranscript() { return { confirmedText, draftText }; }
  function setSubtitleText(t) { confirmedText = String(t || ''); draftText = ''; emitSubtitleNow(true); }

  function dispose() {
    if (disposed) return; disposed = true; listening = false;
    clearNoSignalTimer(); stopMediaRecorderBackupSync(); recorderChunks = [];
    cancelTts(); closeAsrSocket(); closeTtsSocket();
    onLevel(0);
    if (subFlushTimer) clearTimeout(subFlushTimer);
    teardownCaptureGraph();
    if (playAnalyser) { try { playAnalyser.disconnect(); } catch (e) {} playAnalyser = null; }
    if (playCtx) try { playCtx.close(); } catch (e) {}
    if (micStream) micStream.getTracks().forEach((t) => { try { t.stop(); } catch (e) {} });
    stopCamera();
  }

  return {
    unlockAudio,
    getOutputFrequencyData,
    initAsr,
    switchMicrophone,
    getActiveMic,
    getTranscript,
    warmTts,
    startListening,
    stopListening,
    finishListeningAndCollect,
    beginTtsTurn,
    enqueueTtsSegment,
    endTtsTurn,
    speakTts,
    waitForActiveTts,
    cancelTts,
    startCamera,
    stopCamera,
    toggleMute,
    isMuted,
    setSubtitleText,
    dispose,
  };
}
