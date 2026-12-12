// Format detection and header parsing, ported from internal/imgfmt/probe.go
// and image.DecodeConfig: magic-byte sniffing for the six formats plus
// header-only dimension reads. The pure byte functions run anywhere; only
// probeImage touches browser decoding (for the hasAlpha scan).

import { decodeImageBytes } from "./decode";
import { hasAlphaRGBA } from "./pixel";
import type { ImageInfo, ImgFormat } from "./types";

// Byte readers with explicit bounds handling (noUncheckedIndexedAccess —
// out-of-range reads yield 0, callers check lengths where it matters).
function u8(d: Uint8Array, i: number): number {
  return i >= 0 && i < d.length ? d[i]! : 0;
}

function le16(d: Uint8Array, i: number): number {
  return u8(d, i) | (u8(d, i + 1) << 8);
}

function le24(d: Uint8Array, i: number): number {
  return u8(d, i) | (u8(d, i + 1) << 8) | (u8(d, i + 2) << 16);
}

function le32(d: Uint8Array, i: number): number {
  return (le16(d, i) | (le16(d, i + 2) << 16)) >>> 0;
}

function be16(d: Uint8Array, i: number): number {
  return (u8(d, i) << 8) | u8(d, i + 1);
}

function be32(d: Uint8Array, i: number): number {
  return ((be16(d, i) << 16) | be16(d, i + 2)) >>> 0;
}

// Signed 32-bit little-endian (BMP heights can be negative = top-down).
function le32i(d: Uint8Array, i: number): number {
  return le32(d, i) | 0;
}

function ascii(d: Uint8Array, start: number, len: number): string {
  let s = "";
  for (let i = start; i < start + len && i < d.length; i++) s += String.fromCharCode(d[i]!);
  return s;
}

// Prefix match against a magic string (no wildcards needed for the fixed
// table; webp is checked via its RIFF container separately).
function hasMagic(data: Uint8Array, magic: string): boolean {
  for (let i = 0; i < magic.length; i++) {
    if (u8(data, i) !== magic.charCodeAt(i)) return false;
  }
  return true;
}

export interface DetectResult {
  format: ImgFormat | null;
  // Empty when the format is recognized; otherwise the user-facing hint
  // (Go detect's error text: unknown RIFF container vs unrecognizable).
  message: string;
}

// detectFormat reports the canonical format id by magic bytes, mirroring
// Go imgfmt.detect: fixed magics first, then the webp RIFF container,
// then the RIFF-not-webp and big-endian TIFF fallbacks. WebP is always a
// supported source in the browser build.
export function detectFormat(data: Uint8Array): DetectResult {
  if (hasMagic(data, "\xff\xd8\xff")) return { format: "jpg", message: "" };
  if (hasMagic(data, "\x89PNG\r\n\x1a\n")) return { format: "png", message: "" };
  if (hasMagic(data, "GIF8")) return { format: "gif", message: "" };
  if (hasMagic(data, "BM")) return { format: "bmp", message: "" };
  if (hasMagic(data, "II*\x00")) return { format: "tiff", message: "" };
  if (data.length >= 12 && ascii(data, 0, 4) === "RIFF" && ascii(data, 8, 4) === "WEBP") {
    return { format: "webp", message: "" };
  }
  if (ascii(data, 0, 4) === "RIFF") return { format: null, message: "不支持该 RIFF 容器格式" };
  // TIFF big-endian variant ("MM\x00*").
  if (hasMagic(data, "MM\x00*")) return { format: "tiff", message: "" };
  return { format: null, message: "无法识别的图片格式" };
}

export interface HeaderDims {
  width: number;
  height: number;
}

// headerDims reads only the header of an already-detected format — the
// DecodeConfig equivalent. Returns null when the header cannot be parsed
// (the caller reports 解码失败).
export function headerDims(data: Uint8Array, format: ImgFormat): HeaderDims | null {
  switch (format) {
    case "png":
      return pngDims(data);
    case "jpg":
      return jpegDims(data);
    case "gif":
      return gifDims(data);
    case "webp":
      return webpDims(data);
    case "bmp":
      return bmpDims(data);
    case "tiff":
      return tiffDims(data);
  }
}

function pngDims(data: Uint8Array): HeaderDims | null {
  // Signature (8) + IHDR length (4) + "IHDR" (4) + width/height (8).
  if (data.length < 24 || !hasMagic(data, "\x89PNG\r\n\x1a\n") || ascii(data, 12, 4) !== "IHDR") {
    return null;
  }
  const width = be32(data, 16);
  const height = be32(data, 20);
  if (width === 0 || height === 0) return null;
  return { width, height };
}

function jpegDims(data: Uint8Array): HeaderDims | null {
  // Scan markers for the first SOF; standalone markers carry no length.
  let pos = 2;
  while (pos + 9 <= data.length) {
    if (u8(data, pos) !== 0xff) {
      pos++;
      continue;
    }
    const marker = u8(data, pos + 1);
    if (marker === 0xff || marker === 0x00) {
      pos++;
      continue;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
      pos += 2;
      continue;
    }
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const height = be16(data, pos + 5);
      const width = be16(data, pos + 7);
      if (width > 0 && height > 0) return { width, height };
      return null;
    }
    const segLen = be16(data, pos + 2);
    if (segLen < 2) return null;
    pos += 2 + segLen;
  }
  return null;
}

function gifDims(data: Uint8Array): HeaderDims | null {
  if (data.length < 10 || !hasMagic(data, "GIF8")) return null;
  const width = le16(data, 6);
  const height = le16(data, 8);
  if (width === 0 || height === 0) return null;
  return { width, height };
}

function webpDims(data: Uint8Array): HeaderDims | null {
  const fourcc = ascii(data, 12, 4);
  if (fourcc === "VP8 ") {
    // Lossy: frame tag (3) + sync code 0x9d 0x01 0x2a, then two 14-bit
    // sizes at the payload (offset 20).
    if (data.length < 30) return null;
    if (u8(data, 23) !== 0x9d || u8(data, 24) !== 0x01 || u8(data, 25) !== 0x2a) return null;
    const width = le16(data, 26) & 0x3fff;
    const height = le16(data, 28) & 0x3fff;
    if (width === 0 || height === 0) return null;
    return { width, height };
  }
  if (fourcc === "VP8L") {
    // Lossless: signature byte 0x2f, then 14-bit width-1 and height-1
    // packed little-endian from payload byte 1 (5 payload bytes).
    if (data.length < 25 || u8(data, 20) !== 0x2f) return null;
    const n = le32(data, 21);
    const width = (n & 0x3fff) + 1;
    const height = ((n >>> 14) & 0x3fff) + 1;
    return { width, height };
  }
  if (fourcc === "VP8X") {
    // Extended: flags (1) + reserved (3) + canvas width-1/height-1 (LE24).
    if (data.length < 30) return null;
    const width = le24(data, 24) + 1;
    const height = le24(data, 27) + 1;
    return { width, height };
  }
  return null;
}

function bmpDims(data: Uint8Array): HeaderDims | null {
  if (data.length < 26 || !hasMagic(data, "BM")) return null;
  const dibSize = le32(data, 14);
  if (dibSize === 12) {
    // BITMAPCOREHEADER: 16-bit fields.
    return { width: le16(data, 18), height: le16(data, 20) };
  }
  if (dibSize < 40) return null;
  return { width: Math.abs(le32i(data, 18)), height: Math.abs(le32i(data, 22)) };
}

function tiffDims(data: Uint8Array): HeaderDims | null {
  if (data.length < 8) return null;
  const le = u8(data, 0) === 0x49 && u8(data, 1) === 0x49; // "II"
  const be = u8(data, 0) === 0x4d && u8(data, 1) === 0x4d; // "MM"
  if (!le && !be) return null;
  const magic = le ? le16(data, 2) : be16(data, 2);
  if (magic !== 42) return null;
  const ifdOffset = le ? le32(data, 4) : be32(data, 4);
  if (ifdOffset + 2 > data.length) return null;
  const count = le ? le16(data, ifdOffset) : be16(data, ifdOffset);
  let width = -1;
  let height = -1;
  for (let i = 0; i < count; i++) {
    const entry = ifdOffset + 2 + i * 12;
    if (entry + 12 > data.length) return null;
    const readU16 = (off: number): number => (le ? le16(data, off) : be16(data, off));
    const readU32 = (off: number): number => (le ? le32(data, off) : be32(data, off));
    const tag = readU16(entry);
    if (tag !== 256 && tag !== 257) continue;
    const type = readU16(entry + 2);
    let value: number;
    if (type === 3) value = readU16(entry + 8); // SHORT
    else if (type === 4) value = readU32(entry + 8); // LONG
    else continue;
    if (tag === 256) width = value;
    else height = value;
  }
  if (width < 0 || height < 0 || width === 0 || height === 0) return null;
  return { width, height };
}

// isAnimatedWebP reports whether the RIFF/WEBP container is the extended
// (VP8X) variant with the animation flag set (first payload byte, bit 1).
// Lossy (VP8) and still lossless (VP8L) files have no VP8X chunk.
export function isAnimatedWebP(data: Uint8Array): boolean {
  // Layout: RIFF(4) size(4) WEBP(4) fourcc(4) chunksize(4) payload...
  if (data.length < 21 || ascii(data, 8, 4) !== "WEBP") return false;
  if (ascii(data, 12, 4) !== "VP8X") return false;
  return (u8(data, 20) & 0x02) !== 0;
}

// containsAcTL reports whether a PNG byte stream carries the APNG
// animation chunk (Go isAPNG): plain decoders would silently drop every
// frame after the first.
export function containsAcTL(data: Uint8Array): boolean {
  const needle = "acTL";
  outer: for (let i = 0; i + needle.length <= data.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (u8(data, i + j) !== needle.charCodeAt(j)) continue outer;
    }
    return true;
  }
  return false;
}

// toArrayBuffer hands out the underlying ArrayBuffer of a full-buffer
// view, copying offset views — for the byte-oriented decoders (UTIF,
// gifuct, jsquash) that want an ArrayBuffer.
export function toArrayBuffer(data: Uint8Array): ArrayBuffer {
  const buffer = data.buffer;
  if (data.byteOffset === 0 && data.byteLength === buffer.byteLength) {
    return buffer as ArrayBuffer;
  }
  return buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
}

// probeImage sniffs a File's format and reads its dimensions. It never
// rejects: unrecognizable sources come back with supported=false and a
// Chinese skipReason (Go imgfmt.Probe). hasAlpha needs a full decode —
// header formats cannot express it uniformly for paletted sources — and a
// decode failure keeps hasAlpha=false without failing the probe.
export async function probeImage(file: File): Promise<ImageInfo> {
  const info: ImageInfo = {
    file,
    format: "",
    width: 0,
    height: 0,
    sizeBytes: 0,
    hasAlpha: false,
    supported: false,
    skipReason: "",
  };
  let data: Uint8Array;
  try {
    data = new Uint8Array(await file.arrayBuffer());
  } catch {
    info.skipReason = "读取失败";
    return info;
  }
  info.sizeBytes = data.length;
  const det = detectFormat(data);
  if (!det.format) {
    info.skipReason = det.message;
    return info;
  }
  info.format = det.format;
  const dims = headerDims(data, det.format);
  if (!dims) {
    info.skipReason = "解码失败：损坏的文件头";
    return info;
  }
  info.width = dims.width;
  info.height = dims.height;
  info.supported = true;
  try {
    const img = await decodeImageBytes(data, det.format);
    info.hasAlpha = hasAlphaRGBA(img.rgba);
  } catch {
    // Dimensions are already known; transparency stays unknown → false.
  }
  return info;
}
