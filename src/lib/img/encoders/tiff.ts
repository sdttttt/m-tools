// Minimal little-endian TIFF writer: one RGBA strip with Adobe Deflate
// compression (a zlib stream — what libtiff and x/image/tiff both write
// for Compression=8). The reduced feature set mirrors what the optimizer
// needs: pixels in, pixels out, smaller bytes.

import { zlibSync } from "fflate";
import type { RgbaImage } from "../types";

function le16(out: Uint8Array, offset: number, value: number): void {
  out[offset] = value & 0xff;
  out[offset + 1] = (value >>> 8) & 0xff;
}

function le32(out: Uint8Array, offset: number, value: number): void {
  out[offset] = value & 0xff;
  out[offset + 1] = (value >>> 8) & 0xff;
  out[offset + 2] = (value >>> 16) & 0xff;
  out[offset + 3] = (value >>> 24) & 0xff;
}

interface TiffEntry {
  tag: number;
  type: number; // 3 = SHORT, 4 = LONG
  count: number;
  // Inline value (fits the 4-byte field); ignored when offset is set.
  value: number;
  // Absolute file offset for values stored after the IFD (0 = inline).
  offset: number;
}

// encodeTiff writes an 8-bit RGBA TIFF: a single IFD with one deflate
// strip. Tags are emitted in ascending order as the spec requires.
export function encodeTiff(img: RgbaImage): Uint8Array {
  const strip = zlibSync(img.rgba);

  const ifdOffset = 8;
  const entries: TiffEntry[] = [
    { tag: 256, type: 4, count: 1, value: img.width, offset: 0 }, // ImageWidth
    { tag: 257, type: 4, count: 1, value: img.height, offset: 0 }, // ImageLength
    { tag: 258, type: 3, count: 4, value: 0, offset: 0 }, // BitsPerSample → external [8,8,8,8]
    { tag: 259, type: 3, count: 1, value: 8, offset: 0 }, // Compression: Deflate
    { tag: 262, type: 3, count: 1, value: 2, offset: 0 }, // Photometric: RGB
    { tag: 273, type: 4, count: 1, value: 0, offset: 0 }, // StripOffsets
    { tag: 277, type: 3, count: 1, value: 4, offset: 0 }, // SamplesPerPixel: RGBA
    { tag: 278, type: 4, count: 1, value: img.height, offset: 0 }, // RowsPerStrip
    { tag: 279, type: 4, count: 1, value: strip.length, offset: 0 }, // StripByteCounts
    { tag: 284, type: 3, count: 1, value: 1, offset: 0 }, // Planar: chunky
    { tag: 338, type: 3, count: 1, value: 2, offset: 0 }, // ExtraSamples: unassociated alpha
  ];
  entries.sort((a, b) => a.tag - b.tag);

  const ifdSize = 2 + entries.length * 12 + 4;
  const bpsOffset = ifdOffset + ifdSize; // 4 SHORTs = 8 bytes
  const stripOffset = bpsOffset + 8;
  for (const entry of entries) {
    if (entry.tag === 258) entry.offset = bpsOffset;
    if (entry.tag === 273) entry.offset = stripOffset;
  }
  const total = stripOffset + strip.length;

  const out = new Uint8Array(total);
  out[0] = 0x49; // "II"
  out[1] = 0x49;
  le16(out, 2, 42); // magic
  le32(out, 4, ifdOffset);
  le16(out, ifdOffset, entries.length);
  for (const [i, entry] of entries.entries()) {
    const base = ifdOffset + 2 + i * 12;
    le16(out, base, entry.tag);
    le16(out, base + 2, entry.type);
    le32(out, base + 4, entry.count);
    if (entry.offset > 0) {
      le32(out, base + 8, entry.offset);
    } else if (entry.type === 3) {
      // SHORT values sit in the first two bytes of the value field.
      le16(out, base + 8, entry.value);
    } else {
      le32(out, base + 8, entry.value);
    }
  }
  le32(out, ifdOffset + 2 + entries.length * 12, 0); // no next IFD

  for (let i = 0; i < 4; i++) {
    le16(out, bpsOffset + i * 2, 8);
  }
  out.set(strip, stripOffset);
  return out;
}
