// Full-duplex WebSocket ASR via Doubao Seed-ASR 2.0 (Silero v5 / RMS VAD with 640ms prebuffer,
// 400ms trailing tail, 80ms subtitle throttle, + 120s HTTP WAV fallback),
// pre-warmed Doubao Seed TTS 3.0 sentence-streaming PCM16 WS (dynamic sampleRate, contiguous scheduling,
// instant cancel, + HTTP MP3 fallback), and local-only camera PiP lifecycle manager.
import { downsampleToPCM16, pcmToWavBase64, joinBilingualText } from './mock-pcm.js';

const PREBUFFER_MAX_FRAMES = 15; // ~640 ms pre-roll so opening syllables are never clipped
const VAD_TRAILING_TAIL_MS = 400; // keep trailing acoustic decay so SAUC finalizes the last word cleanly
const FALLBACK_MAX_CHUNKS = 2800; // ~120 seconds of 16 kHz PCM16 (~3.8 MB WAV)

export function createAudioController(callbacks = {}) {
  const onSubtitle = callbacks.onSubtitle || (() => {});
  const onModeChange = callbacks.onModeChange || (() => {});
  const onSpeakingChange = callbacks.onSpeakingChange || (() => {});
  const onLevel = callbacks.onLevel || (() => {});

  let disposed = false, micStream = null, camStream = null, capCtx = null;
  let capSource = null, capProc = null, capGain = null, playCtx = null;
  let asrWs = null, ttsWs = null, ttsConnecting = null, neuralVad = null;
  let muted = false, listening = false, asrMode = 'realtime';
  let sessionId = null, language = 'zh', confirmedText = '', draftText = '';
  let fallbackChunks = [], prebuffer = [], vadActive = false;
  let vadEndTimer = 0, vadTailTimer = 0, lastSubEmit = 0, subFlushTimer = 0;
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
    if (playCtx && playCtx.state === 'suspended') playCtx.resume().catch(() => {});
    return playCtx;
  }

  function closeAsrSocket() {
    if (pingTimer) { clearInterval(pingTimer); pingTimer = 0; }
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
    onModeChange('asr_fallback', reason || '实时语音不可用，已切换标准语音采集');
  }

  async function initCapturePipeline() {
    if (capCtx) return true;
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return false;
    capCtx = new Ctor();
    if (capCtx.state === 'suspended') await capCtx.resume().catch(() => {});
    capSource = capCtx.createMediaStreamSource(micStream);
    capProc = capCtx.createScriptProcessor(2048, 1, 1);
    capGain = capCtx.createGain();
    capGain.gain.value = 0;
    capSource.connect(capProc);
    capProc.connect(capGain);
    capGain.connect(capCtx.destination);
    capProc.onaudioprocess = (ev) => {
      if (disposed || !listening || muted) return;
      const input = ev.inputBuffer.getChannelData(0);
      let peak = 0;
      for (let i = 0; i < input.length; i++) { const a = Math.abs(input[i]); if (a > peak) peak = a; }
      onLevel(Math.min(100, Math.round(peak * 220)));
      const pcm = downsampleToPCM16(input, capCtx.sampleRate, 16000);
      if (!pcm.byteLength) return;
      if (asrMode === 'asr_fallback') {
        if (fallbackChunks.length < FALLBACK_MAX_CHUNKS) fallbackChunks.push(pcm);
        return;
      }
      if (!neuralVad) {
        if (peak >= 0.014) {
          if (!vadActive) {
            vadActive = true;
            if (asrWs && asrWs.readyState === WebSocket.OPEN && prebuffer.length) {
              prebuffer.forEach((f) => asrWs.send(f));
              prebuffer = [];
            }
          }
          if (vadEndTimer) { clearTimeout(vadEndTimer); vadEndTimer = 0; }
        } else if (vadActive && !vadEndTimer) {
          vadEndTimer = window.setTimeout(() => { vadActive = false; vadEndTimer = 0; }, 1800);
        }
      }
      if (vadActive && asrWs && asrWs.readyState === WebSocket.OPEN) asrWs.send(pcm);
      else {
        prebuffer.push(pcm);
        if (prebuffer.length > PREBUFFER_MAX_FRAMES) prebuffer.shift();
      }
    };
    return true;
  }

  async function initAsr({ sid, lang }) {
    sessionId = Number(sid);
    language = lang === 'en' ? 'en' : 'zh';
    if (micStream && capCtx && asrWs && asrWs.readyState === WebSocket.OPEN) return asrMode;
    if (!micStream) {
      micStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    }
    if (disposed) return 'asr_fallback';
    if (!(await initCapturePipeline())) { switchToAsrFallback('no AudioContext'); return 'asr_fallback'; }
    if (window.vad && typeof window.vad.MicVAD?.new === 'function' && !neuralVad) {
      try {
        neuralVad = await window.vad.MicVAD.new({
          model: 'v5', baseAssetPath: '/vad/', onnxWASMBasePath: '/vad/',
          positiveSpeechThreshold: 0.30, negativeSpeechThreshold: 0.16, redemptionMs: 1800,
          preSpeechPadMs: 500, minSpeechMs: 150, submitUserSpeechOnPause: false,
          onSpeechRealStart: () => {
            if (vadTailTimer) { clearTimeout(vadTailTimer); vadTailTimer = 0; }
            vadActive = true;
            if (asrWs && asrWs.readyState === WebSocket.OPEN && prebuffer.length) {
              prebuffer.forEach((f) => asrWs.send(f)); prebuffer = [];
            }
          },
          onSpeechEnd: () => {
            if (vadTailTimer) clearTimeout(vadTailTimer);
            vadTailTimer = window.setTimeout(() => { vadActive = false; vadTailTimer = 0; }, VAD_TRAILING_TAIL_MS);
          },
        });
      } catch { neuralVad = null; }
    }
    try {
      const tk = await window.LXR.interviewRealtimeTicket(sessionId, 'asr');
      if (!tk || !tk.ticket) throw new Error('missing ticket');
      const wsProto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(wsProto + '//' + location.host + '/ws/interview/asr', ['rising-path-asr-v1', 'rising-path-auth.' + tk.ticket]);
      asrWs = ws;
      await new Promise((resolve, reject) => {
        const tm = window.setTimeout(() => reject(new Error('asr timeout')), 6000);
        ws.onopen = () => ws.send(JSON.stringify({ type: 'start', language, sessionId }));
        ws.onmessage = (e) => {
          let d = null; try { d = JSON.parse(String(e.data)); } catch { return; }
          if (d.type === 'ready') {
            clearTimeout(tm);
            pingTimer = window.setInterval(() => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping' })); }, 25000);
            asrMode = 'realtime'; onModeChange('realtime', '实时双工语音已连接'); resolve(); return;
          }
          if (d.type === 'partial' || d.type === 'delta') {
            if (typeof d.confirmedText === 'string') confirmedText = d.confirmedText;
            draftText = typeof d.draftText === 'string' ? d.draftText : (d.text || '');
            emitSubtitleNow(false);
          } else if (d.type === 'final') {
            if (typeof d.confirmedText === 'string') confirmedText = d.confirmedText;
            else if (d.text) confirmedText = joinBilingualText(confirmedText, d.text);
            draftText = ''; emitSubtitleNow(true);
            if (commitResolve) { const fn = commitResolve; commitResolve = null; fn(); }
          } else if (d.type === 'reconnecting') {
            return;
          } else if (d.type === 'error') {
            clearTimeout(tm);
            if (commitResolve) { const fn = commitResolve; commitResolve = null; fn(); }
            reject(new Error(d.error || 'asr error'));
          }
        };
        ws.onerror = () => { clearTimeout(tm); reject(new Error('asr ws error')); };
        ws.onclose = () => { clearTimeout(tm); if (asrWs === ws && listening && asrMode === 'realtime') switchToAsrFallback('实时 ASR 连接关闭'); };
      });
    } catch (err) {
      switchToAsrFallback((err && err.message) || 'ASR 降级');
    }
    return asrMode;
  }

  function startListening() {
    listening = true; confirmedText = ''; draftText = ''; fallbackChunks = []; prebuffer = []; vadActive = false;
    if (vadTailTimer) { clearTimeout(vadTailTimer); vadTailTimer = 0; }
    emitSubtitleNow(true);
    if (asrWs && asrWs.readyState === WebSocket.OPEN) {
      try { asrWs.send(JSON.stringify({ type: 'reset' })); } catch (e) {}
    }
    if (neuralVad && typeof neuralVad.start === 'function') neuralVad.start().catch(() => {});
  }

  // 暂停面试用：只停止"继续收音/上传"，不清空已识别的字幕，恢复后 startListening() 接着录。
  function stopListening() {
    listening = false; vadActive = false; prebuffer = [];
    if (vadEndTimer) { clearTimeout(vadEndTimer); vadEndTimer = 0; }
    if (vadTailTimer) { clearTimeout(vadTailTimer); vadTailTimer = 0; }
    if (neuralVad && typeof neuralVad.pause === 'function') neuralVad.pause().catch(() => {});
  }

  async function finishListeningAndCollect() {
    listening = false;
    if (vadTailTimer) { clearTimeout(vadTailTimer); vadTailTimer = 0; }
    if (neuralVad && typeof neuralVad.pause === 'function') await neuralVad.pause().catch(() => {});
    if (asrMode === 'asr_fallback' && fallbackChunks.length) {
      const wavB64 = pcmToWavBase64(fallbackChunks, 16000);
      fallbackChunks = [];
      const res = await window.LXR.interviewAsrFallback({ sessionId, audioBase64: wavB64, audioMimeType: 'audio/wav', fallback: true });
      const txt = (res && res.text) ? String(res.text).trim() : '';
      if (txt) confirmedText = txt;
      draftText = ''; emitSubtitleNow(true);
      return { text: confirmedText, source: 'asr_fallback' };
    }
    if (asrWs && asrWs.readyState === WebSocket.OPEN) {
      await new Promise((resolve) => {
        const done = () => { clearTimeout(waitTimer); if (commitResolve === done) commitResolve = null; resolve(); };
        const waitTimer = window.setTimeout(done, 1100);
        commitResolve = done;
        try { asrWs.send(JSON.stringify({ type: 'commit' })); } catch (e) { done(); }
      });
    }
    return {
      text: joinBilingualText(confirmedText, draftText),
      source: asrMode === 'realtime' ? 'asr' : 'asr_fallback',
    };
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
        src.connect(ctx.destination);
        const at = Math.max(ctx.currentTime + 0.015, ttsNextTime);
        src.onended = () => activeSources.delete(src);
        activeSources.add(src);
        src.start(at);
        ttsNextTime = at + buf.duration;
        turn.hasAudio = true;
      };
      if (ev.data instanceof Blob) { ev.data.arrayBuffer().then(schedule).catch(() => {}); }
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
      // Fallback failure is non-fatal; candidate can still read the question and reply.
    } finally {
      finishTtsTurnNow(turn);
    }
  }

  function maybeFinishTtsTurn(turn) {
    if (!turn || turn.finished || turn.cancelled) return;
    if (!turn.closed || turn.enqueuingCount > 0 || turn.wsPendingCount > 0) return;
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
      lang: lang === 'en' ? 'en' : 'zh',
      speaker,
      speechRate,
      loudnessRate,
      pitch,
      voiceStyle,
      wsSentIds: new Set(),
      wsPendingCount: 0,
      enqueuingCount: 0,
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
      // Ensure socket is ready immediately without blocking caller.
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

  async function startCamera(videoEl) {
    if (camStream || !navigator.mediaDevices?.getUserMedia) return Boolean(camStream);
    camStream = await navigator.mediaDevices.getUserMedia({ video: { width: 320, height: 240, facingMode: 'user' } });
    if (videoEl) { videoEl.srcObject = camStream; videoEl.play().catch(() => {}); }
    return true;
  }

  function stopCamera() { if (camStream) { camStream.getTracks().forEach((t) => { try { t.stop(); } catch (e) {} }); camStream = null; } }
  function toggleMute() { muted = !muted; return muted; }
  function setSubtitleText(t) { confirmedText = String(t || ''); draftText = ''; emitSubtitleNow(true); }

  function dispose() {
    if (disposed) return; disposed = true; listening = false; cancelTts(); closeAsrSocket(); closeTtsSocket();
    if (vadEndTimer) clearTimeout(vadEndTimer);
    if (vadTailTimer) clearTimeout(vadTailTimer);
    if (subFlushTimer) clearTimeout(subFlushTimer);
    if (neuralVad && typeof neuralVad.destroy === 'function') neuralVad.destroy().catch(() => {});
    if (capProc) try { capProc.disconnect(); } catch (e) {}
    if (capSource) try { capSource.disconnect(); } catch (e) {}
    if (capGain) try { capGain.disconnect(); } catch (e) {}
    if (capCtx) try { capCtx.close(); } catch (e) {}
    if (playCtx) try { playCtx.close(); } catch (e) {}
    if (micStream) micStream.getTracks().forEach((t) => { try { t.stop(); } catch (e) {} });
    stopCamera();
  }

  return {
    initAsr,
    warmTts,
    startListening,
    stopListening,
    finishListeningAndCollect,
    beginTtsTurn,
    enqueueTtsSegment,
    endTtsTurn,
    speakTts,
    cancelTts,
    startCamera,
    stopCamera,
    toggleMute,
    setSubtitleText,
    dispose,
  };
}
