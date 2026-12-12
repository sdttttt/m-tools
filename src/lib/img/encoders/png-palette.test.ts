// Indexed PNG encoder tests: CRC32 vectors plus decode-back verification
// through fast-png (an independent implementation reading what mine wrote).

import { decode as decodePng } from "fast-png";
import { describe, expect, it } from "vitest";
import { crc32, encodeIndexedPng } from "./png-palette";

describe("crc32", () => {
  it("matches standard test vectors", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    expect(crc32(new TextEncoder().encode("The quick brown fox jumps over the lazy dog"))).toBe(
      0x414fa339,
    );
    expect(crc32(new Uint8Array(0))).toBe(0);
  });

  it("spans multiple parts like a chunk CRC (type + data)", () => {
    const whole = new TextEncoder().encode("IHDRhello");
    expect(crc32(new TextEncoder().encode("IHDR"), new TextEncoder().encode("hello"))).toBe(
      crc32(whole),
    );
  });
});

function ramp(w: number, h: number): Uint8Array {
  const index = new Uint8Array(w * h);
  for (let i = 0; i < index.length; i++) index[i] = i % 256;
  return index;
}

describe("encodeIndexedPng", () => {
  it("round-trips a 4-color opaque palette through fast-png", () => {
    const palette = [
      { r: 200, g: 10, b: 10 },
      { r: 10, g: 200, b: 10 },
      { r: 10, g: 10, b: 200 },
      { r: 255, g: 255, b: 0 },
    ];
    const index = new Uint8Array(40 * 40);
    for (let y = 0; y < 40; y++) {
      for (let x = 0; x < 40; x++) {
        index[y * 40 + x] = (Math.floor(x / 10) + Math.floor(y / 10)) % 2;
      }
    }
    const png = encodeIndexedPng({ width: 40, height: 40, palette, index, transparentIndex: -1 });
    const decoded = decodePng(png);
    expect(decoded.width).toBe(40);
    expect(decoded.height).toBe(40);
    expect(decoded.channels).toBe(1);
    expect(decoded.depth).toBe(8);
    expect(decoded.palette).toEqual(palette.map((p) => [p.r, p.g, p.b]));
    expect(decoded.transparency).toBeUndefined(); // no tRNS for opaque palettes
    expect([...decoded.data]).toEqual([...index]);
  });

  it("writes tRNS only up to the transparent entry", () => {
    const palette = [
      { r: 0, g: 0, b: 0 },
      { r: 255, g: 0, b: 0 },
    ];
    const index = new Uint8Array([1, 0, 0, 1]);
    const png = encodeIndexedPng({ width: 2, height: 2, palette, index, transparentIndex: 0 });
    const decoded = decodePng(png);
    // fast-png pushes alpha into palette entries when tRNS is present.
    expect(decoded.palette![0]).toEqual([0, 0, 0, 0]);
    expect(decoded.palette![1]).toEqual([255, 0, 0, 255]);
    expect([...decoded.data]).toEqual([...index]);
  });

  it("handles a full 256-entry palette", () => {
    const palette = Array.from({ length: 256 }, (_, i) => ({
      r: i,
      g: (i * 3) % 256,
      b: (i * 7) % 256,
    }));
    const index = ramp(8, 32);
    const png = encodeIndexedPng({ width: 8, height: 32, palette, index, transparentIndex: -1 });
    const decoded = decodePng(png);
    expect(decoded.palette!.length).toBe(256);
    expect([...decoded.data]).toEqual([...index]);
  });

  it("rejects invalid palettes and index buffers", () => {
    const index = new Uint8Array(4);
    expect(() =>
      encodeIndexedPng({ width: 2, height: 2, palette: [], index, transparentIndex: -1 }),
    ).toThrow();
    const bigPalette = Array.from({ length: 257 }, () => ({ r: 0, g: 0, b: 0 }));
    expect(() =>
      encodeIndexedPng({ width: 2, height: 2, palette: bigPalette, index, transparentIndex: -1 }),
    ).toThrow();
    expect(() =>
      encodeIndexedPng({
        width: 3,
        height: 2,
        palette: [{ r: 0, g: 0, b: 0 }],
        index,
        transparentIndex: -1,
      }),
    ).toThrow();
  });

  it("starts with the PNG signature and carries typed chunks", () => {
    const png = encodeIndexedPng({
      width: 1,
      height: 1,
      palette: [{ r: 1, g: 2, b: 3 }],
      index: new Uint8Array([0]),
      transparentIndex: -1,
    });
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const text = new TextDecoder().decode(png.subarray(8));
    expect(text).toContain("IHDR");
    expect(text).toContain("PLTE");
    expect(text).toContain("IDAT");
    expect(text).toContain("IEND");
  });
});
