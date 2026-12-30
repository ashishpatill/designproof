import { createHash } from "node:crypto";
import { deflateSync, inflateSync } from "node:zlib";

/**
 * Deterministic PNG decode/encode + pixel math for the runtime probe.
 *
 * We avoid native image dependencies (sharp etc.) so the probe works on every
 * architecture with only Node's zlib. Supports exactly what Chromium emits for
 * screenshots: 8-bit, non-interlaced, RGB (type 2) or RGBA (type 6).
 */

export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8Array; // RGBA, row-major, 4 bytes/pixel
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(type: string, data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < 4; i++) crc = CRC_TABLE[(crc ^ type.charCodeAt(i)) & 0xff]! ^ (crc >>> 8);
  for (let i = 0; i < data.length; i++) crc = CRC_TABLE[(crc ^ data[i]!) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  out.set(data, 8);
  out.writeUInt32BE(crc32(type, data), 8 + data.length);
  return out;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

export function decodePng(buffer: Uint8Array): RgbaImage {
  const buf = Buffer.from(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  for (let i = 0; i < 8; i++) {
    if (buf[i] !== PNG_SIGNATURE[i]) throw new Error("decodePng: invalid PNG signature");
  }
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idat: Buffer[] = [];
  while (offset + 12 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString("ascii", offset + 4, offset + 8);
    const data = buf.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8]!;
      colorType = data[9]!;
      interlace = data[12]!;
    } else if (type === "IDAT") {
      idat.push(data);
    } else if (type === "IEND") {
      break;
    }
  }
  if (bitDepth !== 8) throw new Error(`decodePng: unsupported bit depth ${bitDepth}`);
  if (colorType !== 2 && colorType !== 6) throw new Error(`decodePng: unsupported color type ${colorType}`);
  if (interlace !== 0) throw new Error("decodePng: interlaced PNG not supported");
  const channels = colorType === 6 ? 4 : 3;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = new Uint8Array(width * height * 4);
  const prev = new Uint8Array(stride);
  const cur = new Uint8Array(stride);
  let pos = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[pos++]!;
    for (let x = 0; x < stride; x++) {
      const rawByte = raw[pos++] ?? 0;
      const left = x >= channels ? cur[x - channels]! : 0;
      const up = prev[x]!;
      const upLeft = x >= channels ? prev[x - channels]! : 0;
      let value: number;
      switch (filter) {
        case 0:
          value = rawByte;
          break;
        case 1:
          value = (rawByte + left) & 0xff;
          break;
        case 2:
          value = (rawByte + up) & 0xff;
          break;
        case 3:
          value = (rawByte + ((left + up) >> 1)) & 0xff;
          break;
        case 4:
          value = (rawByte + paeth(left, up, upLeft)) & 0xff;
          break;
        default:
          throw new Error(`decodePng: unknown filter ${filter}`);
      }
      cur[x] = value;
    }
    for (let px = 0; px < width; px++) {
      const src = px * channels;
      const dst = (y * width + px) * 4;
      out[dst] = cur[src]!;
      out[dst + 1] = cur[src + 1]!;
      out[dst + 2] = cur[src + 2]!;
      out[dst + 3] = channels === 4 ? cur[src + 3]! : 255;
    }
    prev.set(cur);
  }
  return { width, height, data: out };
}

export function encodePng(image: RgbaImage): Buffer {
  const { width, height, data } = image;
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(data.buffer, data.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from(PNG_SIGNATURE),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", new Uint8Array(0)),
  ]);
}

export interface ClipRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function cropImage(image: RgbaImage, clip: ClipRect): RgbaImage {
  const x0 = Math.max(0, Math.floor(clip.x));
  const y0 = Math.max(0, Math.floor(clip.y));
  const x1 = Math.min(image.width, Math.ceil(clip.x + clip.width));
  const y1 = Math.min(image.height, Math.ceil(clip.y + clip.height));
  const width = Math.max(0, x1 - x0);
  const height = Math.max(0, y1 - y0);
  const out = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const srcStart = ((y0 + y) * image.width + x0) * 4;
    out.set(image.data.subarray(srcStart, srcStart + width * 4), y * width * 4);
  }
  return { width, height, data: out };
}

/** Fraction of pixels whose RGBA differs between two equally-sized images. */
export function diffRatio(a: RgbaImage, b: RgbaImage): number {
  if (a.width !== b.width || a.height !== b.height) return 1;
  const total = a.width * a.height;
  if (total === 0) return 0;
  let changed = 0;
  for (let i = 0; i < total; i++) {
    const o = i * 4;
    if (
      Math.abs(a.data[o]! - b.data[o]!) > 6 ||
      Math.abs(a.data[o + 1]! - b.data[o + 1]!) > 6 ||
      Math.abs(a.data[o + 2]! - b.data[o + 2]!) > 6 ||
      Math.abs(a.data[o + 3]! - b.data[o + 3]!) > 6
    ) {
      changed++;
    }
  }
  return changed / total;
}

/** sRGB (0..255) to WCAG 2.1 relative luminance (0..1). */
export function srgbRelativeLuminance(r: number, g: number, b: number): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG 2.1 contrast ratio between two relative luminances. */
export function contrastRatio(l1: number, l2: number): number {
  const light = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (light + 0.05) / (dark + 0.05);
}

/** Convert sRGB (0..1 linear or encoded?) encoded channels to OKLab → [L, C, H]. */
export function srgbToOklch(r: number, g: number, b: number): { l: number; c: number; h: number } {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const lr = lin(r);
  const lg = lin(g);
  const lb = lin(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const C = Math.sqrt(A * A + B * B);
  let H = (Math.atan2(B, A) * 180) / Math.PI;
  if (H < 0) H += 360;
  return { l: L, c: C, h: H };
}

/** Parse `oklch(L C H / A)` (Chromium computed value) into channels. */
export function parseOklch(value: string): { l: number; c: number; h: number; alpha: number } | null {
  const match = /oklch\(\s*([\d.]+%?)\s+([\d.]+)\s+([\d.]+)(?:deg)?(?:\s*\/\s*([\d.]+%?))?\s*\)/i.exec(value);
  if (!match) return null;
  const rawL = match[1]!;
  const l = rawL.endsWith("%") ? parseFloat(rawL) / 100 : parseFloat(rawL);
  const c = parseFloat(match[2]!);
  const h = parseFloat(match[3]!);
  let alpha = 1;
  if (match[4]) alpha = match[4].endsWith("%") ? parseFloat(match[4]) / 100 : parseFloat(match[4]);
  if (!Number.isFinite(l) || !Number.isFinite(c) || !Number.isFinite(h)) return null;
  return { l, c, h, alpha };
}

export function sha256HexOfBuffer(buffer: Uint8Array): string {
  return createHash("sha256").update(Buffer.from(buffer)).digest("hex");
}
