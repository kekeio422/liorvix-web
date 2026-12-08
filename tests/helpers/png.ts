import fs from 'node:fs';

/** 从 PNG 的 IHDR 读取真实像素尺寸，不依赖图像库。 */
export function pngSize(file: string): { width: number; height: number } {
  const buffer = fs.readFileSync(file);
  if (buffer.length < 24 || buffer.toString('ascii', 1, 4) !== 'PNG') {
    throw new Error(`不是合法 PNG：${file}`);
  }
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
}
