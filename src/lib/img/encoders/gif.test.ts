// GIF encoder tests: quantized RGBA encoding and original-palette indexed
// re-encoding, verified back through gifuct (the pipeline's GIF reader).

import { decompressFrames, parseGIF } from "gifuct-js";
import { describe, expect, it } from "vitest";
import { encodeGif, encodeGifIndexed } from "./gif";
import type { RgbaImage } from "../types";

function solidRgba(w: number, h: number, rgb: [number, number, number]): RgbaImage {
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    rgba[i * 4] = rgb[0]!;
    rgba[i * 4 + 1] = rgb[1]!;
    rgba[i * 4 + 2] = rgb[2]!;
    rgba[i * 4 + 3] = 255;
  }
  return { width: w, height: h, rgba };
}

function toArrayBuffer(data: Uint8Array): ArrayBuffer {
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
}

describe("encodeGif", () => {
  it("encodes a solid color exactly (quantization keeps it)", () => {
    const img = solidRgba(6, 4, [250, 30, 60]);
    const gif = encodeGif(img);
    const parsed = parseGIF(toArrayBuffer(gif));
    const frames = decompressFrames(parsed, true);
    expect(frames.length).toBe(1);
    const frame = frames[0]!;
    expect(frame.dims).toMatchObject({ width: 6, height: 4, top: 0, left: 0 });
    // Every pixel round-trips to the source color through the palette.
    const pal = frame.colorTable[frame.pixels[0]!]!;
    expect([...pal]).toEqual([250, 30, 60]);
    for (const idx of frame.pixels) {
      expect([...frame.colorTable[idx]!]).toEqual([250, 30, 60]);
    }
  });

  it("keeps the palette within 256 colors for noisy sources", () => {
    const rgba = new Uint8Array(32 * 32 * 4);
    for (let i = 0; i < 32 * 32; i++) {
      rgba[i * 4] = (i * 7) % 256;
      rgba[i * 4 + 1] = (i * 13) % 256;
      rgba[i * 4 + 2] = (i * 3) % 256;
      rgba[i * 4 + 3] = 255;
    }
    const gif = encodeGif({ width: 32, height: 32, rgba });
    const parsed = parseGIF(toArrayBuffer(gif));
    expect(Array.isArray(parsed.gct)).toBe(true);
    expect(parsed.gct.length).toBeLessThanOrEqual(256);
    expect(decompressFrames(parsed, true).length).toBe(1);
  });
});

describe("encodeGifIndexed", () => {
  const palette = [
    [255, 0, 0],
    [0, 255, 0],
    [0, 0, 255],
  ];

  it("re-encodes indices with the original palette, no transparency", () => {
    const index = new Uint8Array([0, 1, 2, 1]);
    const gif = encodeGifIndexed(2, 2, palette, index, -1);
    const parsed = parseGIF(toArrayBuffer(gif));
    const frame = decompressFrames(parsed, true)[0]!;
    // gifuct only exposes transparentIndex when the GCE flags transparency.
    expect(frame.transparentIndex).toBeUndefined();
    // gifuct hands back Uint8Array triplets; compare expanded.
    expect([...frame.colorTable[0]!]).toEqual(palette[0]);
    expect([...frame.colorTable[1]!]).toEqual(palette[1]);
    expect([...frame.colorTable[2]!]).toEqual(palette[2]);
    expect([...frame.pixels]).toEqual([0, 1, 2, 1]);
  });

  it("flags the transparent entry like Go's gif encoder", () => {
    const index = new Uint8Array([0, 2, 2, 0]);
    const gif = encodeGifIndexed(2, 2, palette, index, 2);
    const parsed = parseGIF(toArrayBuffer(gif));
    const frame = decompressFrames(parsed, true)[0]!;
    expect(frame.transparentIndex).toBe(2);
    expect([...frame.pixels]).toEqual([0, 2, 2, 0]);
    // The RGBA patch marks the flagged entries transparent (pixel 1 uses
    // the transparent index 2; pixel 0 stays opaque).
    const patch = frame.patch;
    expect(patch[1 * 4 + 3]).toBe(0);
    expect(patch[3]).toBe(255);
  });

  it("round-trips through optimizeGif's expected input shape", () => {
    // A parsed single-frame GIF fed back through encodeGifIndexed keeps
    // frame count at one — the optimizer's idempotence property.
    const first = encodeGifIndexed(4, 1, palette, new Uint8Array([0, 1, 2, 0]), -1);
    const parsed = parseGIF(toArrayBuffer(first));
    const frame = decompressFrames(parsed, true)[0]!;
    const second = encodeGifIndexed(
      frame.dims.width,
      frame.dims.height,
      frame.colorTable,
      new Uint8Array(frame.pixels),
      -1,
    );
    expect(second.length).toBe(first.length);
    expect([...second]).toEqual([...first]);
  });
});
