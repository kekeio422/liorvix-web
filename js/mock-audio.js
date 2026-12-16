// Full-duplex WebSocket ASR (with Silero v5 / RMS 1.8s VAD gate + 80ms subtitle throttle + HTTP fallback),
// Cartesia PCM16 WS TTS (with contiguous scheduling, instant cancel, + HTTP MP3 fallback),
// and local-only camera PiP lifecycle manager.
import { downsampleToPCM16, pcmToWavBase64 } from './mock-pcm.js';

export function createAudioController(callbacks = {}) {
  const onSubtitle = callbacks.onSubtitle || (() => {});
  const onModeChange = callbacks.onModeChange || (() => {});
  const onSpeakingChange = callbacks.onSpeakingChange || (() => {});
  const onLevel = callbacks.onLevel || (() => {});

  let disposed = false, micStream = null, camStream = null, capCtx = null;
  let capSource = null, capProc = null, capGain = null, playCtx = null;
  let asrWs = null, ttsWs = null, neuralVad = null;
  let muted = false, listening = false, asrMode = 'realtime';
  let sessionId = null, language = 'zh', confirmedText = '', draftText = '';
  let fallbackChunks = [], prebuffer = [], vadActive = false;
  let vadEndTimer = 0, lastSubEmit = 0, subFlushTimer = 0, pingTimer = 0;
  let ttsNextTime = 0, currentTtsReqId = null, currentAudioEl = null, ttsCancelFn = null;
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
      if (asrMode === 'asr_fallback') { if (fallbackChunks.length < 400) fallbackChunks.push(pcm); return; }
      if (!neuralVad) {
        if (peak >= 0.018) {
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
      else { prebuffer.push(pcm); if (prebuffer.length > 6) prebuffer.shift(); }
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
          positiveSpeechThreshold: 0.32, negativeSpeechThreshold: 0.18, redemptionMs: 1800,
          preSpeechPadMs: 400, minSpeechMs: 180, submitUserSpeechOnPause: false,
          onSpeechRealStart: () => {
            vadActive = true;
            if (asrWs && asrWs.readyState === WebSocket.OPEN && prebuffer.length) {
              prebuffer.forEach((f) => asrWs.send(f)); prebuffer = [];
            }
          },
          onSpeechEnd: () => { vadActive = false; },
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
            else if (d.text) confirmedText = (confirmedText ? confirmedText + ' ' : '') + d.text.trim();
            draftText = ''; emitSubtitleNow(true);
          } else if (d.type === 'error') { clearTimeout(tm); reject(new Error(d.error || 'asr error')); }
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
    emitSubtitleNow(true);
    if (neuralVad && typeof neuralVad.start === 'function') neuralVad.start().catch(() => {});
  }

  // 暂停面试用：只停止"继续收音/上传"，不清空已识别的字幕，恢复后 startListening() 接着录。
  function stopListening() {
    listening = false; vadActive = false; prebuffer = [];
    if (vadEndTimer) { clearTimeout(vadEndTimer); vadEndTimer = 0; }
    if (neuralVad && typeof neuralVad.pause === 'function') neuralVad.pause().catch(() => {});
  }

  async function finishListeningAndCollect() {
    listening = false;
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
      try { asrWs.send(JSON.stringify({ type: 'commit' })); } catch (e) {}
      await new Promise((r) => setTimeout(r, 250));
    }
    return { text: [confirmedText, draftText].filter(Boolean).join(' ').trim(), source: asrMode === 'realtime' ? 'asr' : 'asr_fallback' };
  }

  function cancelTts() {
    if (ttsCancelFn) { try { ttsCancelFn(); } catch (e) {} ttsCancelFn = null; }
    if (ttsWs && ttsWs.readyState === WebSocket.OPEN && currentTtsReqId) {
      try { ttsWs.send(JSON.stringify({ type: 'cancel', requestId: currentTtsReqId })); } catch (e) {}
    }
    currentTtsReqId = null;
    activeSources.forEach((s) => { try { s.stop(); } catch (e) {} });
    activeSources.clear();
    if (currentAudioEl) { try { currentAudioEl.pause(); } catch (e) {} currentAudioEl = null; }
    onSpeakingChange(false);
  }

  async function speakTts({ sid, text, lang, speaker, speechRate }) {
    if (disposed || !text || !String(text).trim()) return;
    cancelTts();
    const ctx = ensurePlayCtx(), cleanText = String(text).trim();
    onSpeakingChange(true);
    try {
      const tk = await window.LXR.interviewRealtimeTicket(sid, 'tts');
      if (!tk || !tk.ticket || !ctx) throw new Error('tts ticket unavailable');
      if (!ttsWs || ttsWs.readyState !== WebSocket.OPEN) {
        const wsProto = location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(wsProto + '//' + location.host + '/ws/interview/tts', ['rising-path-tts-v1', 'rising-path-auth.' + tk.ticket]);
        await new Promise((res, rej) => {
          const t = window.setTimeout(() => rej(new Error('tts ws timeout')), 5000);
          ws.onopen = () => { clearTimeout(t); res(); };
          ws.onerror = () => { clearTimeout(t); rej(new Error('tts ws error')); };
        });
        ttsWs = ws;
      }
      const reqId = 'tts-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
      currentTtsReqId = reqId;
      ttsNextTime = Math.max(ctx.currentTime + 0.04, ttsNextTime || 0);
      await new Promise((resolve, reject) => {
        let done = false, hasAudio = false;
        const finish = () => { if (!done) { done = true; onSpeakingChange(false); resolve(); } };
        ttsCancelFn = finish;
        ttsWs.onmessage = async (ev) => {
          if (done) return;
          if (ev.data instanceof ArrayBuffer || ev.data instanceof Blob) {
            const arr = ev.data instanceof Blob ? await ev.data.arrayBuffer() : ev.data;
            if (arr.byteLength < 2) return;
            const pcm = new Int16Array(arr), buf = ctx.createBuffer(1, pcm.length, 44100), ch = buf.getChannelData(0);
            for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 0x8000;
            const src = ctx.createBufferSource(); src.buffer = buf; src.connect(ctx.destination);
            const at = Math.max(ctx.currentTime + 0.02, ttsNextTime);
            src.onended = () => activeSources.delete(src); activeSources.add(src); src.start(at);
            ttsNextTime = at + buf.duration; hasAudio = true; return;
          }
          let d = null; try { d = JSON.parse(String(ev.data)); } catch { return; }
          if (d.requestId && d.requestId !== reqId) return;
          if (d.type === 'done' || d.type === 'cancelled') {
            window.setTimeout(finish, hasAudio ? Math.max(0, (ttsNextTime - ctx.currentTime) * 1000 + 60) : 0);
          } else if (d.type === 'error') {
            if (!hasAudio) { done = true; reject(new Error(d.error || 'tts error')); } else finish();
          }
        };
        ttsWs.onerror = () => { if (!hasAudio && !done) { done = true; reject(new Error('tts error')); } else finish(); };
        ttsWs.send(JSON.stringify({ type: 'speak', requestId: reqId, text: cleanText, language: lang === 'en' ? 'en' : 'zh', speaker, speechRate, sessionId: Number(sid) }));
      });
    } catch {
      if (ttsWs) { try { ttsWs.close(); } catch (e) {} ttsWs = null; }
      try {
        const mp3Buf = await window.LXR.interviewTtsFallback({ sessionId: Number(sid), text: cleanText, language: lang === 'en' ? 'en' : 'zh', speaker, speechRate });
        if (disposed || !mp3Buf || !mp3Buf.byteLength) { onSpeakingChange(false); return; }
        const url = URL.createObjectURL(new Blob([mp3Buf], { type: 'audio/mpeg' })), audio = new Audio(url);
        currentAudioEl = audio;
        await new Promise((res) => {
          const cleanup = () => { URL.revokeObjectURL(url); if (currentAudioEl === audio) currentAudioEl = null; onSpeakingChange(false); res(); };
          ttsCancelFn = () => { try { audio.pause(); } catch (e) {} cleanup(); };
          audio.onended = cleanup; audio.onerror = cleanup; audio.play().catch(cleanup);
        });
      } catch { onSpeakingChange(false); }
    }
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
    if (disposed) return; disposed = true; listening = false; cancelTts(); closeAsrSocket();
    if (vadEndTimer) clearTimeout(vadEndTimer);
    if (subFlushTimer) clearTimeout(subFlushTimer);
    if (neuralVad && typeof neuralVad.destroy === 'function') neuralVad.destroy().catch(() => {});
    if (capProc) try { capProc.disconnect(); } catch (e) {}
    if (capSource) try { capSource.disconnect(); } catch (e) {}
    if (capGain) try { capGain.disconnect(); } catch (e) {}
    if (capCtx) try { capCtx.close(); } catch (e) {}
    if (playCtx) try { playCtx.close(); } catch (e) {}
    if (ttsWs) try { ttsWs.close(); } catch (e) {}
    if (micStream) micStream.getTracks().forEach((t) => { try { t.stop(); } catch (e) {} });
    stopCamera();
  }

  return { initAsr, startListening, stopListening, finishListeningAndCollect, speakTts, cancelTts, startCamera, stopCamera, toggleMute, setSubtitleText, dispose };
}
