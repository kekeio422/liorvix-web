// Pure PCM16 downsampling, multi-channel mixing, adaptive microphone software pre-gain,
// fast chunked WAV encoding, and bilingual transcript joining for Doubao Seed-ASR 2.0.

const CJK_EDGE_RE = /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/;

export function joinBilingualText(left, right) {
  const a = String(left || '').trim();
  const b = String(right || '').trim();
  if (!a) return b;
  if (!b) return a;
  const lastA = a[a.length - 1];
  const firstB = b[0];
  if (CJK_EDGE_RE.test(lastA) || CJK_EDGE_RE.test(firstB)) {
    return a + b;
  }
  return a + ' ' + b;
}

// Mix all input channels by choosing the sample with larger instantaneous amplitude
// so 2-channel USB soundcards with a mic plugged into Input 2 (Right) never capture silence.
export function mixInputChannels(inputBuffer) {
  if (!inputBuffer) return { mono: new Float32Array(0), rawPeak: 0 };
  const chCount = Math.max(1, Number(inputBuffer.numberOfChannels) || 1);
  const ch0 = inputBuffer.getChannelData(0);
  const len = ch0 ? ch0.length : 0;
  if (!len) return { mono: new Float32Array(0), rawPeak: 0 };
  if (chCount === 1) {
    let rawPeak = 0;
    for (let i = 0; i < len; i++) {
      const a = Math.abs(ch0[i]);
      if (a > rawPeak) rawPeak = a;
    }
    return { mono: ch0, rawPeak };
  }
  const channels = [ch0];
  for (let c = 1; c < chCount; c++) {
    try { channels.push(inputBuffer.getChannelData(c)); } catch (e) {}
  }
  const mono = new Float32Array(len);
  let rawPeak = 0;
  for (let i = 0; i < len; i++) {
    let best = 0;
    let bestAbs = 0;
    for (let c = 0; c < channels.length; c++) {
      const v = channels[c][i] || 0;
      const av = Math.abs(v);
      if (av > bestAbs) { bestAbs = av; best = v; }
    }
    mono[i] = best;
    if (bestAbs > rawPeak) rawPeak = bestAbs;
  }
  return { mono, rawPeak };
}

// Smooth software AGC for Windows microphones without +20dB Mic Boost enabled:
// lifts quiet human speech (rawPeak 0.0008..0.24) up toward ~0.34 with soft clip protection.
export function applyAdaptiveMicGain(mono, rawPeak, gainState) {
  const st = gainState || { gain: 1 };
  if (!mono || !mono.length || rawPeak < 0.0005) {
    return { samples: mono, boostedPeak: rawPeak || 0, meterLevel: 0 };
  }
  if (rawPeak >= 0.0012 && rawPeak < 0.28) {
    const target = Math.min(12, Math.max(1, 0.34 / rawPeak));
    const alpha = target > st.gain ? 0.22 : 0.35;
    st.gain = st.gain * (1 - alpha) + target * alpha;
  } else if (rawPeak >= 0.28) {
    const safeTarget = Math.max(1, Math.min(st.gain, 0.65 / rawPeak));
    st.gain = st.gain * 0.5 + safeTarget * 0.5;
  }
  const g = Math.max(1, Math.min(12, st.gain || 1));
  if (g <= 1.05) {
    const lv = Math.min(100, Math.round(Math.pow(Math.min(1, rawPeak * 1.45), 0.55) * 100));
    return { samples: mono, boostedPeak: rawPeak, meterLevel: lv };
  }
  const out = new Float32Array(mono.length);
  let boostedPeak = 0;
  for (let i = 0; i < mono.length; i++) {
    const scaled = mono[i] * g;
    const limited = Math.abs(scaled) > 0.75 ? Math.tanh(scaled) : scaled;
    out[i] = limited;
    const av = Math.abs(limited);
    if (av > boostedPeak) boostedPeak = av;
  }
  const meterLevel = Math.min(100, Math.round(Math.pow(Math.min(1, boostedPeak * 1.45), 0.55) * 100));
  return { samples: out, boostedPeak, meterLevel };
}

export function downsampleToPCM16(input, inputSampleRate, outputSampleRate = 16000) {
  if (!input || !input.length) return new ArrayBuffer(0);
  const srcRate = Number.isFinite(inputSampleRate) && inputSampleRate > 0 ? inputSampleRate : outputSampleRate;
  const dstRate = Number.isFinite(outputSampleRate) && outputSampleRate > 0 ? outputSampleRate : 16000;
  const outLen = Math.max(1, Math.round((input.length * dstRate) / srcRate));
  const output = new Int16Array(outLen);
  const encode = (v) => {
    const s = Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
    return s < 0 ? s * 0x8000 : s * 0x7fff;
  };
  const ratio = srcRate / dstRate;
  if (srcRate <= dstRate) {
    for (let i = 0; i < outLen; i++) {
      const pos = Math.min(input.length - 1, i * ratio);
      const l = Math.floor(pos);
      const r = Math.min(input.length - 1, l + 1);
      output[i] = encode(input[l] + (input[r] - input[l]) * (pos - l));
    }
    return output.buffer;
  }
  for (let i = 0; i < outLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j];
    output[i] = encode(sum / (end - start));
  }
  return output.buffer;
}

export function pcmToWavBase64(chunks, sampleRate = 16000) {
  let totalSamples = 0;
  chunks.forEach((c) => { totalSamples += c.byteLength / 2; });
  const buf = new ArrayBuffer(44 + totalSamples * 2);
  const view = new DataView(buf);
  const str = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
  str(0, 'RIFF');
  view.setUint32(4, 36 + totalSamples * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  str(36, 'data');
  view.setUint32(40, totalSamples * 2, true);
  const dst = new Uint8Array(buf, 44);
  let offset = 0;
  chunks.forEach((c) => {
    dst.set(new Uint8Array(c), offset);
    offset += c.byteLength;
  });
  const all = new Uint8Array(buf);
  const parts = [];
  const CHUNK = 8192;
  for (let i = 0; i < all.length; i += CHUNK) {
    parts.push(String.fromCharCode.apply(null, all.subarray(i, Math.min(i + CHUNK, all.length))));
  }
  return btoa(parts.join(''));
}
