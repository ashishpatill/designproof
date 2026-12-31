import { cropImage, encodePng, srgbRelativeLuminance, type ClipRect, type RgbaImage } from "@designproof/probe";

export interface TileSource {
  id: string;
  image: RgbaImage;
  rect: ClipRect;
}

export interface TilePlacement {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TileSheetResult {
  tiles: RgbaImage;
  silhouette: RgbaImage;
  tileCount: number;
  width: number;
  height: number;
  placements: TilePlacement[];
}

export interface TileSheetOptions {
  columns?: number;
  tileWidth?: number;
  tileHeight?: number;
  gap?: number;
  pad?: number;
  background?: [number, number, number];
}

function makeImage(width: number, height: number, rgba: [number, number, number, number]): RgbaImage {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = rgba[0];
    data[i * 4 + 1] = rgba[1];
    data[i * 4 + 2] = rgba[2];
    data[i * 4 + 3] = rgba[3];
  }
  return { width, height, data };
}

function resizeNearest(src: RgbaImage, dstW: number, dstH: number): RgbaImage {
  const out = new Uint8Array(Math.max(1, dstW) * Math.max(1, dstH) * 4);
  const w = Math.max(1, dstW);
  const h = Math.max(1, dstH);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(src.height - 1, Math.floor((y * src.height) / h));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(src.width - 1, Math.floor((x * src.width) / w));
      const s = (sy * src.width + sx) * 4;
      const d = (y * w + x) * 4;
      out[d] = src.data[s]!;
      out[d + 1] = src.data[s + 1]!;
      out[d + 2] = src.data[s + 2]!;
      out[d + 3] = src.data[s + 3]!;
    }
  }
  return { width: w, height: h, data: out };
}

function blit(dst: RgbaImage, src: RgbaImage, dx: number, dy: number): void {
  for (let y = 0; y < src.height; y++) {
    const ty = dy + y;
    if (ty < 0 || ty >= dst.height) continue;
    for (let x = 0; x < src.width; x++) {
      const tx = dx + x;
      if (tx < 0 || tx >= dst.width) continue;
      const s = (y * src.width + x) * 4;
      const d = (ty * dst.width + tx) * 4;
      dst.data[d] = src.data[s]!;
      dst.data[d + 1] = src.data[s + 1]!;
      dst.data[d + 2] = src.data[s + 2]!;
      dst.data[d + 3] = src.data[s + 3]!;
    }
  }
}

/** B&W binary silhouette: pixels that differ from the corner background become black ink. */
export function silhouetteOf(image: RgbaImage): RgbaImage {
  const corner = (x: number, y: number): [number, number, number] => {
    const o = (y * image.width + x) * 4;
    return [image.data[o]!, image.data[o + 1]!, image.data[o + 2]!];
  };
  const samples = [
    corner(0, 0),
    corner(Math.max(0, image.width - 1), 0),
    corner(0, Math.max(0, image.height - 1)),
    corner(Math.max(0, image.width - 1), Math.max(0, image.height - 1)),
  ];
  const bg = [0, 1, 2].map((channel) => samples.reduce((sum, sample) => sum + sample[channel]!, 0) / samples.length) as [
    number,
    number,
    number,
  ];
  const bgLum = srgbRelativeLuminance(bg[0], bg[1], bg[2]);
  const out = new Uint8Array(image.width * image.height * 4);
  for (let i = 0; i < image.width * image.height; i++) {
    const o = i * 4;
    const lum = srgbRelativeLuminance(image.data[o]!, image.data[o + 1]!, image.data[o + 2]!);
    const ink = Math.abs(lum - bgLum) > 0.12 || image.data[o + 3]! < 128;
    const value = ink ? 0 : 255;
    out[o] = value;
    out[o + 1] = value;
    out[o + 2] = value;
    out[o + 3] = 255;
  }
  return { width: image.width, height: image.height, data: out };
}

function drawBorder(image: RgbaImage, x: number, y: number, w: number, h: number, color: [number, number, number]): void {
  const put = (px: number, py: number): void => {
    if (px < 0 || py < 0 || px >= image.width || py >= image.height) return;
    const o = (py * image.width + px) * 4;
    image.data[o] = color[0];
    image.data[o + 1] = color[1];
    image.data[o + 2] = color[2];
    image.data[o + 3] = 255;
  };
  for (let px = x; px < x + w; px++) {
    put(px, y);
    put(px, y + h - 1);
  }
  for (let py = y; py < y + h; py++) {
    put(x, py);
    put(x + w - 1, py);
  }
}

/**
 * Compose a Variant Tile Sheet (one tile per cluster, cropped from a real
 * screenshot) plus a matching B&W silhouette sheet.
 */
export function buildVariantSheet(sources: TileSource[], options: TileSheetOptions = {}): TileSheetResult {
  const columns = Math.max(1, options.columns ?? 3);
  const tileWidth = Math.max(32, options.tileWidth ?? 240);
  const tileHeight = Math.max(32, options.tileHeight ?? 150);
  const gap = Math.max(0, options.gap ?? 8);
  const pad = Math.max(0, options.pad ?? 6);
  const bg = options.background ?? [245, 243, 238];
  const count = sources.length;
  const rows = Math.max(1, Math.ceil(count / columns));
  const width = columns * tileWidth + (columns + 1) * gap;
  const height = rows * tileHeight + (rows + 1) * gap;
  const tiles = makeImage(width, height, [bg[0], bg[1], bg[2], 255]);
  const silhouette = makeImage(width, height, [bg[0], bg[1], bg[2], 255]);
  const placements: TilePlacement[] = [];

  sources.forEach((source, index) => {
    const col = index % columns;
    const row = Math.floor(index / columns);
    const tileX = gap + col * (tileWidth + gap);
    const tileY = gap + row * (tileHeight + gap);
    drawBorder(tiles, tileX, tileY, tileWidth, tileHeight, [190, 185, 176]);
    drawBorder(silhouette, tileX, tileY, tileWidth, tileHeight, [190, 185, 176]);
    placements.push({ id: source.id, x: tileX, y: tileY, width: tileWidth, height: tileHeight });

    const clip: ClipRect = {
      x: source.rect.x - pad,
      y: source.rect.y - pad,
      width: source.rect.width + pad * 2,
      height: source.rect.height + pad * 2,
    };
    const cropped = cropImage(source.image, clip);
    if (cropped.width < 1 || cropped.height < 1) return;
    const innerW = tileWidth - pad * 2;
    const innerH = tileHeight - pad * 2;
    const scale = Math.min(innerW / cropped.width, innerH / cropped.height, 1);
    const dw = Math.max(1, Math.round(cropped.width * scale));
    const dh = Math.max(1, Math.round(cropped.height * scale));
    const ox = tileX + Math.floor((tileWidth - dw) / 2);
    const oy = tileY + Math.floor((tileHeight - dh) / 2);
    blit(tiles, resizeNearest(cropped, dw, dh), ox, oy);
    blit(silhouette, resizeNearest(silhouetteOf(cropped), dw, dh), ox, oy);
  });

  return { tiles, silhouette, tileCount: count, width, height, placements };
}

export function encodeTileSheet(image: RgbaImage): Buffer {
  return encodePng(image);
}
