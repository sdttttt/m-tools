// Indexed-color PNG encoder (IHDR bit-depth 8 + PLTE + optional tRNS +
// IDAT), the imgopt palette path's writer. Only the encoding is compacted —
// palette and indices must already be pixel-lossless (the caller verifies).

import { zlibSync } from "fflate";

export interface Rgb8 {
  r: number;
  g: number;
  b: number;
}

export interface IndexedPng {
  width: number;
  height: number;
  palette: Rgb8[];
  // One byte per pixel, row-major: the palette index.
  index: Uint8Array;
  // Palette entry that is fully transparent, or -1 when every entry is
  // opaque (then no tRNS chunk is written).
  transparentIndex: number;
}

let crcTable: Uint32Array | null = null;

function crcTableCompute(): Uint32Array {
  if (crcTable) return crcTable;
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  crcTable = table;
  return table;
}

// crc32 over one or more byte slices (PNG chunk CRCs span type + data).
export function crc32(...parts: Uint8Array[]): number {
  const table = crcTableCompute();
  let c = 0xffffffff;
  for (const part of parts) {
    for (let i = 0; i < part.length; i++) {
      c = (table[(c ^ part[i]!) & 0xff]! ^ (c >>> 8)) >>> 0;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const len = data.length;
  out[0] = (len >>> 24) & 0xff;
  out[1] = (len >>> 16) & 0xff;
  out[2] = (len >>> 8) & 0xff;
  out[3] = len & 0xff;
  for (let i = 0; i < 4; i++) {
    out[4 + i] = type.charCodeAt(i);
  }
  out.set(data, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  out[8 + data.length] = (crc >>> 24) & 0xff;
  out[9 + data.length] = (crc >>> 16) & 0xff;
  out[10 + data.length] = (crc >>> 8) & 0xff;
  out[11 + data.length] = crc & 0xff;
  return out;
}

function be32(out: Uint8Array, offset: number, value: number): void {
  out[offset] = (value >>> 24) & 0xff;
  out[offset + 1] = (value >>> 16) & 0xff;
  out[offset + 2] = (value >>> 8) & 0xff;
  out[offset + 3] = value & 0xff;
}

// encodeIndexedPng writes an 8-bit indexed PNG: IHDR (color type 3),
// PLTE, tRNS (only up to the last non-opaque entry, mirroring Go's png
// encoder) and a single filter-0 IDAT deflate stream.
export function encodeIndexedPng(p: IndexedPng): Uint8Array {
  if (p.palette.length === 0 || p.palette.length > 256) {
    throw new Error("调色板颜色数必须在 1–256 之间");
  }
  if (p.index.length !== p.width * p.height) {
    throw new Error("索引数据长度与图片尺寸不符");
  }

  const ihdr = new Uint8Array(13);
  be32(ihdr, 0, p.width);
  be32(ihdr, 4, p.height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 3; // color type: indexed
  ihdr[10] = 0; // compression: deflate
  ihdr[11] = 0; // filter: adaptive
  ihdr[12] = 0; // interlace: none

  const plte = new Uint8Array(p.palette.length * 3);
  for (let i = 0; i < p.palette.length; i++) {
    const entry = p.palette[i]!;
    plte[i * 3] = entry.r;
    plte[i * 3 + 1] = entry.g;
    plte[i * 3 + 2] = entry.b;
  }

  // tRNS: one alpha byte per palette entry; entries past the transparent
  // slot are opaque so the chunk stops after it.
  let trns: Uint8Array | null = null;
  if (p.transparentIndex >= 0) {
    trns = new Uint8Array(p.transparentIndex + 1).fill(255);
    trns[p.transparentIndex] = 0;
  }

  // Scanlines: one leading filter byte (0 = None) per row, deflated.
  const raw = new Uint8Array((p.width + 1) * p.height);
  for (let y = 0; y < p.height; y++) {
    const rowStart = y * (p.width + 1);
    raw[rowStart] = 0;
    raw.set(p.index.subarray(y * p.width, (y + 1) * p.width), rowStart + 1);
  }
  const idat = zlibSync(raw);

  const parts: Uint8Array[] = [PNG_SIGNATURE, chunk("IHDR", ihdr), chunk("PLTE", plte)];
  if (trns) parts.push(chunk("tRNS", trns));
  parts.push(chunk("IDAT", idat), chunk("IEND", new Uint8Array(0)));

  let total = 0;
  for (const part of parts) total += part.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}
