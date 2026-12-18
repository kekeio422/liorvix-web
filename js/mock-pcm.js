// Pure PCM16 downsampling, fast chunked WAV encoding, and bilingual transcript joining
// for real-time Doubao Seed-ASR 2.0 & HTTP fallback upload.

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
