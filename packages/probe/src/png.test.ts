import { describe, expect, it } from "vitest";
import {
  contrastRatio,
  cropImage,
  decodePng,
  detectDevServer,
  diffRatio,
  encodePng,
  isLoopbackOrPrivateHost,
  parseOklch,
  sha256HexOfBuffer,
  srgbRelativeLuminance,
  type RgbaImage,
} from "./index";

function solid(width: number, height: number, rgba: [number, number, number, number]): RgbaImage {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i += 1) data.set(rgba, i * 4);
  return { width, height, data };
}

describe("deterministic PNG codec (zlib only)", () => {
  it("round-trips RGBA pixels exactly", () => {
    const image = solid(3, 2, [12, 34, 56, 255]);
    image.data.set([255, 0, 0, 255], 0);
    const decoded = decodePng(encodePng(image));
    expect(decoded.width).toBe(3);
    expect(decoded.height).toBe(2);
    expect(Array.from(decoded.data)).toEqual(Array.from(image.data));
  });

  it("encodes deterministically and hashes stably", () => {
    const image = solid(4, 4, [200, 100, 50, 255]);
    const a = encodePng(image);
    const b = encodePng(image);
    expect(Array.from(a)).toEqual(Array.from(b));
    expect(sha256HexOfBuffer(a)).toBe(sha256HexOfBuffer(b));
    expect(sha256HexOfBuffer(a)).toMatch(/^[a-f0-9]{64}$/);
  });

  it("crops safely inside and beyond bounds", () => {
    const image = solid(4, 4, [10, 20, 30, 255]);
    const crop = cropImage(image, { x: 2, y: 2, width: 10, height: 10 });
    expect(crop.width).toBe(2);
    expect(crop.height).toBe(2);
    const outside = cropImage(image, { x: 10, y: 10, width: 2, height: 2 });
    expect(outside.width).toBe(0);
    expect(outside.height).toBe(0);
    expect(Array.from(outside.data)).toEqual([]);
  });

  it("computes WCAG contrast and pixel diff ratios", () => {
    const black = srgbRelativeLuminance(0, 0, 0);
    const white = srgbRelativeLuminance(255, 255, 255);
    expect(contrastRatio(black, white)).toBeCloseTo(21, 5);
    expect(contrastRatio(white, white)).toBeCloseTo(1, 5);
    const a = solid(2, 2, [0, 0, 0, 255]);
    const b = solid(2, 2, [0, 0, 0, 255]);
    expect(diffRatio(a, b)).toBe(0);
    const c = solid(2, 2, [255, 255, 255, 255]);
    expect(diffRatio(a, c)).toBe(1);
    expect(diffRatio(a, solid(3, 3, [0, 0, 0, 255]))).toBe(1);
  });

  it("parses oklch colours and rejects malformed ones", () => {
    expect(parseOklch("oklch(0.78 0.24 300)")).toMatchObject({ l: 0.78, c: 0.24, h: 300, alpha: 1 });
    expect(parseOklch("oklch(78% 0.24 300 / 50%)")).toMatchObject({ l: 0.78, c: 0.24, alpha: 0.5 });
    expect(parseOklch("rgb(0 0 0)")).toBeNull();
  });
});

describe("production + network guards", () => {
  it("rejects Vite and Next dev-server signatures and accepts static output", () => {
    expect(detectDevServer('<script type="module" src="/@vite/client"></script>', ["/@vite/client"]).production).toBe(false);
    expect(detectDevServer('<script src="/_next/webpack-hmr"></script>', ["/_next/webpack-hmr"]).production).toBe(false);
    expect(detectDevServer("<main>static output</main>", ["/app.js"]).production).toBe(true);
  });

  it("identifies loopback and private hosts but not public ones", () => {
    expect(isLoopbackOrPrivateHost("127.0.0.1")).toBe(true);
    expect(isLoopbackOrPrivateHost("localhost")).toBe(true);
    expect(isLoopbackOrPrivateHost("10.0.0.5")).toBe(true);
    expect(isLoopbackOrPrivateHost("192.168.1.20")).toBe(true);
    expect(isLoopbackOrPrivateHost("172.16.0.4")).toBe(true);
    expect(isLoopbackOrPrivateHost("example.com")).toBe(false);
    expect(isLoopbackOrPrivateHost("8.8.8.8")).toBe(false);
  });
});
