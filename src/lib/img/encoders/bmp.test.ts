// BMP encoder tests: header layout, bottom-up row order, row padding and
// the 24/32bpp switch.

import { describe, expect, it } from "vitest";
import { encodeBmp } from "./bmp";
import type { RgbaImage } from "../types";

function rgba(
  w: number,
  h: number,
  fill: (x: number, y: number) => [number, number, number, number],
): RgbaImage {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = fill(x, y);
      const o = (y * w + x) * 4;
      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = b;
      data[o + 3] = a;
    }
  }
  return { width: w, height: h, rgba: data };
}

describe("encodeBmp", () => {
  it("writes a 24bpp opaque bitmap with bottom-up rows", () => {
    const img = rgba(2, 2, (x, y) => [x * 10, y * 5, 7, 255]);
    const out = encodeBmp(img);
    expect(out[0]).toBe(0x42);
    expect(out[1]).toBe(0x4d); // "BM"
    // File size in the header matches the buffer.
    expect(out[2]! | (out[3]! << 8) | (out[4]! << 16) | (out[5]! << 24)).toBe(out.length);
    // Pixel data offset 54, DIB header 40, width/height, planes/bpp.
    expect(out[10]! | (out[11]! << 8) | (out[12]! << 16) | (out[13]! << 24)).toBe(54);
    expect(out[14]! | (out[15]! << 8) | (out[16]! << 16) | (out[17]! << 24)).toBe(40);
    expect(out[18]! | (out[19]! << 8) | (out[20]! << 16) | (out[21]! << 24)).toBe(2);
    expect(out[22]! | (out[23]! << 8) | (out[24]! << 16) | (out[25]! << 24)).toBe(2);
    expect(out[26]).toBe(1); // planes
    expect(out[28]).toBe(24); // bpp
    expect(out[30]).toBe(0); // BI_RGB
    // 2 px = 6 bytes → padded to 8 per row; total = 54 + 16.
    expect(out.length).toBe(54 + 16);
    // Bottom-up: first stored row is source row 1, BGR order; padding
    // bytes stay zero.
    expect([...out.subarray(54, 62)]).toEqual([7, 5, 0, 7, 5, 10, 0, 0]);
    expect([...out.subarray(62, 70)]).toEqual([7, 0, 0, 7, 0, 10, 0, 0]);
  });

  it("pads 24bpp rows to 4 bytes", () => {
    // 3 px = 9 bytes → row stride 12; total = 54 + 12.
    const img = rgba(3, 1, () => [1, 2, 3, 255]);
    const out = encodeBmp(img);
    expect(out.length).toBe(54 + 12);
    // Padding bytes are zero.
    expect([...out.subarray(63, 66)]).toEqual([0, 0, 0]);
  });

  it("switches to 32bpp when any pixel has alpha", () => {
    const img = rgba(1, 1, () => [10, 20, 30, 128]);
    const out = encodeBmp(img);
    expect(out.length).toBe(54 + 4);
    expect(out[28]).toBe(32);
    expect([...out.subarray(54, 58)]).toEqual([30, 20, 10, 128]); // BGRA
  });

  it("stays 24bpp when alpha is 255 everywhere", () => {
    const img = rgba(1, 1, () => [10, 20, 30, 255]);
    // One 24bpp pixel still occupies a padded 4-byte row.
    expect(encodeBmp(img).length).toBe(54 + 4);
  });
});
