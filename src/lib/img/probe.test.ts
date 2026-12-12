// Byte-level probe tests: magic detection and header-only dimension reads
// for all six formats (node-runnable — no browser decode involved).

import { describe, expect, it } from "vitest";
import { containsAcTL, detectFormat, headerDims, isAnimatedWebP } from "./probe";
import { hasAlphaRGBA } from "./pixel";

function le16(v: number): [number, number] {
  return [v & 0xff, (v >> 8) & 0xff];
}

function le32(v: number): [number, number, number, number] {
  return [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
}

function be32(v: number): [number, number, number, number] {
  return [(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];
}

function raw(s: string): number[] {
  return Array.from(new TextEncoder().encode(s));
}

describe("detectFormat", () => {
  const cases: [string, Uint8Array, string | null][] = [
    ["jpg", new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), "jpg"],
    ["png", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]), "png"],
    ["gif", new Uint8Array(raw("GIF89a")), "gif"],
    ["bmp", new Uint8Array([0x42, 0x4d, 0x36, 0, 0, 0]), "bmp"],
    ["tiff LE", new Uint8Array([0x49, 0x49, 0x2a, 0x00]), "tiff"],
    ["tiff BE", new Uint8Array([0x4d, 0x4d, 0x00, 0x2a]), "tiff"],
    ["webp", new Uint8Array([...raw("RIFF"), ...le32(24), ...raw("WEBP")]), "webp"],
    ["riff not webp", new Uint8Array([...raw("RIFF"), ...le32(24), ...raw("WAVE")]), null],
    ["junk", new Uint8Array(raw("not an image at all")), null],
    ["empty", new Uint8Array([]), null],
    ["short bmp", new Uint8Array([0x42]), null],
  ];

  it.each(cases)("%s", (_name, data, expected) => {
    const det = detectFormat(data);
    expect(det.format).toBe(expected);
    if (expected === null) {
      if (ascii(data, 0, 4) === "RIFF") {
        expect(det.message).toBe("不支持该 RIFF 容器格式");
      } else {
        expect(det.message).toBe("无法识别的图片格式");
      }
    } else {
      expect(det.message).toBe("");
    }
  });

  function ascii(d: Uint8Array, start: number, len: number): string {
    let s = "";
    for (let i = start; i < start + len && i < d.length; i++) s += String.fromCharCode(d[i]!);
    return s;
  }
});

describe("headerDims", () => {
  it("reads PNG IHDR", () => {
    const data = new Uint8Array([
      0x89,
      0x50,
      0x4e,
      0x47,
      0x0d,
      0x0a,
      0x1a,
      0x0a,
      ...be32(13),
      ...new TextEncoder().encode("IHDR"),
      ...be32(8),
      ...be32(5),
      8,
      6,
      0,
      0,
      0,
    ]);
    expect(headerDims(data, "png")).toEqual({ width: 8, height: 5 });
  });

  it("rejects PNG without IHDR first", () => {
    const data = new Uint8Array([
      0x89,
      0x50,
      0x4e,
      0x47,
      0x0d,
      0x0a,
      0x1a,
      0x0a,
      ...be32(13),
      ...new TextEncoder().encode("IDAT"),
      ...be32(8),
      ...be32(5),
    ]);
    expect(headerDims(data, "png")).toBeNull();
  });

  it("scans JPEG segments for the SOF", () => {
    // SOI + APP1 (with payload) + SOF0 + EOI.
    const app1 = new Uint8Array(20).fill(0x41);
    const data = new Uint8Array([
      0xff,
      0xd8,
      0xff,
      0xe1,
      ((app1.length + 2) >> 8) & 0xff,
      (app1.length + 2) & 0xff,
      ...app1,
      0xff,
      0xc0,
      0x00,
      0x11,
      0x08,
      0x01,
      0x00,
      0x00,
      0x02,
      0,
      3,
      0,
      0xff,
      0xd9,
    ]);
    expect(headerDims(data, "jpg")).toEqual({ width: 2, height: 256 });
  });

  it("handles JPEG fill bytes and standalone markers", () => {
    const data = new Uint8Array([
      0xff,
      0xd8,
      0xff,
      0xff,
      0xff, // fill bytes
      0xff,
      0xd0, // RST0 standalone
      0xff,
      0xc4, // DHT segment (must be skipped by length)
      0x00,
      0x04,
      0x11,
      0x22,
      0xff,
      0xc1,
      0x00,
      0x11,
      0x08,
      0x00,
      0x05,
      0x00,
      0x07,
      0,
      3,
      0,
      0xff,
      0xd9,
    ]);
    expect(headerDims(data, "jpg")).toEqual({ width: 7, height: 5 });
  });

  it("returns null for JPEG without SOF", () => {
    const data = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    expect(headerDims(data, "jpg")).toBeNull();
  });

  it("reads GIF logical screen size", () => {
    const [w0, w1] = le16(8);
    const [h0, h1] = le16(4);
    const data = new Uint8Array([...raw("GIF89a"), w0, w1, h0, h1, 0x70, 0, 0]);
    expect(headerDims(data, "gif")).toEqual({ width: 8, height: 4 });
  });

  it("reads WebP VP8 lossy dimensions", () => {
    const data = new Uint8Array([
      ...raw("RIFF"),
      ...le32(38),
      ...raw("WEBP"),
      ...raw("VP8 "),
      ...le32(16),
      0xa0,
      0x0f,
      0x00, // frame tag
      0x9d,
      0x01,
      0x2a, // sync code
      ...le16(10 | (3 << 14)), // width 10 in the low 14 bits
      ...le16(20 | (1 << 14)), // height 20
    ]);
    expect(headerDims(data, "webp")).toEqual({ width: 10, height: 20 });
  });

  it("reads WebP VP8L bit-packed dimensions", () => {
    // Signature byte 0x2f, then width-1 = 7 / height-1 = 9 packed
    // little-endian from payload byte 1.
    const n = 7 | (9 << 14);
    const data = new Uint8Array([
      ...raw("RIFF"),
      ...le32(20),
      ...raw("WEBP"),
      ...raw("VP8L"),
      ...le32(5),
      0x2f,
      ...le32(n),
    ]);
    expect(headerDims(data, "webp")).toEqual({ width: 8, height: 10 });
  });

  it("reads WebP VP8X canvas dimensions", () => {
    const data = new Uint8Array([
      ...raw("RIFF"),
      ...le32(30),
      ...raw("WEBP"),
      ...raw("VP8X"),
      ...le32(10),
      0x00,
      0,
      0,
      0, // flags + reserved
      7,
      0,
      0, // canvas width-1 LE24
      11,
      0,
      0, // canvas height-1 LE24
    ]);
    expect(headerDims(data, "webp")).toEqual({ width: 8, height: 12 });
  });

  it("reads BMP BITMAPINFOHEADER with negative height", () => {
    const data = new Uint8Array([
      0x42,
      0x4d,
      ...le32(70),
      0,
      0,
      0,
      0,
      ...le32(54), // BM + size + reserved + offset
      ...le32(40),
      ...le32(6),
      ...le32(-4),
      1,
      0,
      24,
      0,
    ]);
    expect(headerDims(data, "bmp")).toEqual({ width: 6, height: 4 });
  });

  it("reads BMP BITMAPCOREHEADER", () => {
    const data = new Uint8Array([
      0x42,
      0x4d,
      ...le32(58),
      0,
      0,
      0,
      0,
      ...le32(54),
      ...le32(12),
      ...le16(3),
      ...le16(2),
      1,
      0,
      24,
      0,
    ]);
    expect(headerDims(data, "bmp")).toEqual({ width: 3, height: 2 });
  });

  it("reads TIFF SHORT/LONG tags in both byte orders", () => {
    const entries = (le: boolean): Uint8Array => {
      const put16 = le
        ? (arr: number[], v: number) => {
            arr.push(v & 0xff, (v >> 8) & 0xff);
          }
        : (arr: number[], v: number) => {
            arr.push((v >> 8) & 0xff, v & 0xff);
          };
      const put32 = le
        ? (arr: number[], v: number) => {
            put16(arr, v & 0xffff);
            put16(arr, (v >>> 16) & 0xffff);
          }
        : (arr: number[], v: number) => {
            put16(arr, (v >>> 16) & 0xffff);
            put16(arr, v & 0xffff);
          };
      const body: number[] = [];
      put16(body, 2); // entry count
      put16(body, 256);
      put16(body, 3);
      put32(body, 1);
      put16(body, 9);
      put16(body, 0); // width SHORT
      put16(body, 257);
      put16(body, 4);
      put32(body, 1);
      put32(body, 13); // height LONG
      put32(body, 0); // next IFD
      return new Uint8Array(body);
    };
    const head = (le: boolean): Uint8Array =>
      new Uint8Array(le ? [0x49, 0x49, 0x2a, 0x00] : [0x4d, 0x4d, 0x00, 0x2a]);
    const leFile = new Uint8Array([...head(true), ...le32(8), ...entries(true)]);
    expect(headerDims(leFile, "tiff")).toEqual({ width: 9, height: 13 });
    const beFile = new Uint8Array([...head(false), ...be32(8), ...entries(false)]);
    expect(headerDims(beFile, "tiff")).toEqual({ width: 9, height: 13 });
  });

  it("returns null on garbage per format", () => {
    const junk = new Uint8Array(64).fill(0x5a);
    expect(headerDims(junk, "png")).toBeNull();
    expect(headerDims(junk, "jpg")).toBeNull();
    expect(headerDims(junk, "gif")).toBeNull();
    expect(headerDims(junk, "webp")).toBeNull();
    expect(headerDims(junk, "bmp")).toBeNull();
    expect(headerDims(junk, "tiff")).toBeNull();
  });
});

describe("isAnimatedWebP", () => {
  const vp8x = (flags: number): Uint8Array =>
    new Uint8Array([
      ...raw("RIFF"),
      ...le32(30),
      ...raw("WEBP"),
      ...raw("VP8X"),
      ...le32(10),
      flags,
      0,
      0,
      0,
      7,
      0,
      0,
      11,
      0,
      0,
    ]);

  it("detects the animation flag (payload byte 0 bit 1)", () => {
    expect(isAnimatedWebP(vp8x(0x02))).toBe(true);
    expect(isAnimatedWebP(vp8x(0x03))).toBe(true);
  });

  it("ignores still VP8X files", () => {
    expect(isAnimatedWebP(vp8x(0x00))).toBe(false);
    expect(isAnimatedWebP(vp8x(0x10))).toBe(false);
  });

  it("ignores non-VP8X webp and short buffers", () => {
    const vp8l = new Uint8Array([
      ...raw("RIFF"),
      ...le32(20),
      ...raw("WEBP"),
      ...raw("VP8L"),
      ...le32(5),
      0x2f,
      0,
      0,
      0,
      0,
    ]);
    expect(isAnimatedWebP(vp8l)).toBe(false);
    expect(isAnimatedWebP(new Uint8Array(12))).toBe(false);
    // A VP8X chunk whose size field low byte is 10 (0x0a) must not trip
    // the flag check (Go's data[16] bug).
    expect(isAnimatedWebP(vp8x(0x00))).toBe(false);
  });
});

describe("containsAcTL", () => {
  it("finds the APNG chunk anywhere in the stream", () => {
    expect(containsAcTL(new TextEncoder().encode("hello acTL world"))).toBe(true);
    expect(containsAcTL(new Uint8Array([0, 1, 2, 3]))).toBe(false);
    expect(containsAcTL(new Uint8Array(0))).toBe(false);
    // Prefix-adjacent match across the buffer end.
    expect(containsAcTL(new TextEncoder().encode("abcacT"))).toBe(false);
  });
});

describe("hasAlphaRGBA", () => {
  it("scans every fourth byte", () => {
    expect(hasAlphaRGBA(new Uint8Array([1, 2, 3, 255, 4, 5, 6, 255]))).toBe(false);
    expect(hasAlphaRGBA(new Uint8Array([1, 2, 3, 255, 4, 5, 6, 254]))).toBe(true);
    expect(hasAlphaRGBA(new Uint8Array([0, 0, 0, 0]))).toBe(true);
    expect(hasAlphaRGBA(new Uint8Array([]))).toBe(false);
  });
});
