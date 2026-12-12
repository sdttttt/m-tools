// Byte-level JPEG metadata stripping against Go imgopt's JPEG tests
// (TestOptimizeJPEGStripsMetadata and the truncated/marker edge cases
// implicit in optimize.go).

import { describe, expect, it } from "vitest";
import { stripJpegMetadata } from "./jpegmeta";

// Hand-built stream: SOI + a large EXIF-like APP1 + a COM + DQT (db) +
// EOI — the same shape Go's test uses.
function jpegWithMetadata(): Uint8Array {
  const parts: number[][] = [[0xff, 0xd8]];
  const app1Payload = [
    ...new TextEncoder().encode("Exif\x00\x00"),
    ...Array.from({ length: 400 }, () => 0),
  ];
  const app1Len = app1Payload.length + 2;
  parts.push([0xff, 0xe1, (app1Len >> 8) & 0xff, app1Len & 0xff], app1Payload);
  parts.push([0xff, 0xfe, 0x00, 0x08, 99, 111, 109, 109, 101, 110]); // COM "commen"
  const dqt: number[] = Array.from({ length: 67 }, () => 0);
  dqt[0] = 0x00;
  parts.push([0xff, 0xdb, 0x00, 0x43], dqt);
  parts.push([0xff, 0xd9]);
  return new Uint8Array(parts.flat());
}

function contains(data: Uint8Array, needle: number[]): boolean {
  outer: for (let i = 0; i + needle.length <= data.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (data[i + j] !== needle[j]) continue outer;
    }
    return true;
  }
  return false;
}

describe("stripJpegMetadata", () => {
  it("removes APPn/COM and keeps tables + EOI", () => {
    const src = jpegWithMetadata();
    const out = stripJpegMetadata(src);
    expect(out.length).toBeLessThan(src.length);
    expect(contains(out, [...new TextEncoder().encode("Exif")])).toBe(false);
    expect(contains(out, [99, 111, 109, 109, 101, 110])).toBe(false); // "commen"
    expect(out[0]).toBe(0xff);
    expect(out[1]).toBe(0xd8); // SOI kept
    expect(contains(out, [0xff, 0xdb])).toBe(true); // DQT kept
    expect(out[out.length - 2]).toBe(0xff);
    expect(out[out.length - 1]).toBe(0xd9); // EOI kept
  });

  it("returns the same bytes for metadata-free JPEGs", () => {
    const src = new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x43, 0, 0xff, 0xd9]);
    const out = stripJpegMetadata(src);
    expect([...out]).toEqual([...src]);
  });

  it("keeps entropy data verbatim after SOS", () => {
    const entropy = [0x12, 0x34, 0x00, 0xff, 0x56, 0xab];
    const src = new Uint8Array([
      0xff,
      0xd8,
      0xff,
      0xe0,
      0x00,
      0x04,
      0x4a,
      0x46, // APP0 (JFIF) — stripped
      0xff,
      0xda,
      0x00,
      0x02, // SOS header
      ...entropy,
      0xff,
      0xd9,
    ]);
    const out = stripJpegMetadata(src);
    expect(contains(out, [0xff, 0xe0])).toBe(false);
    const sosIndex = out.indexOf(0xda, 1);
    expect(sosIndex).toBeGreaterThan(0);
    expect([...out.subarray(sosIndex + 1)]).toEqual([0x00, 0x02, ...entropy, 0xff, 0xd9]);
  });

  it("copies a truncated length field verbatim", () => {
    const src = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x12]); // length bytes cut off
    const out = stripJpegMetadata(src);
    expect([...out]).toEqual([...src]);
  });

  it("copies a segment that overruns the buffer verbatim", () => {
    const src = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 0x01, 0x02]);
    const out = stripJpegMetadata(src);
    expect([...out]).toEqual([...src]);
  });

  it("tolerates FF-fill bytes", () => {
    const src = new Uint8Array([0xff, 0xd8, 0xff, 0xff, 0xff, 0xd9]);
    const out = stripJpegMetadata(src);
    expect(out[out.length - 1]).toBe(0xd9);
  });

  it("rejects non-JPEG input", () => {
    expect(() => stripJpegMetadata(new TextEncoder().encode("nope"))).toThrow(
      "解码失败：非法 JPEG",
    );
    expect(() => stripJpegMetadata(new Uint8Array([0xff]))).toThrow();
    expect(() => stripJpegMetadata(new Uint8Array([]))).toThrow();
  });
});
