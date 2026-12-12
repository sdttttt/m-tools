// Lossless optimization, ported branch-for-branch from Go imgopt/optimize.go:
// pixels stay identical, output format stays identical, and an output that
// would not be strictly smaller than the source is never produced. Pixel
// fidelity lives outside the canvas — fast-png decodes PNGs at their true
// bit depth and the palette path is verified per-pixel against the source.

import { decode as decodePng, type DecodedPng } from "fast-png";
import { decompressFrames, parseGIF } from "gifuct-js";
import { encodeGifIndexed } from "./encoders/gif";
import { encodeIndexedPng, type IndexedPng } from "./encoders/png-palette";
import { encodeTiff } from "./encoders/tiff";
import { stripJpegMetadata } from "./jpegmeta";
import { containsAcTL, detectFormat, isAnimatedWebP, toArrayBuffer } from "./probe";
import { cancelError } from "./resize";
import { asBlobPart, errText, type ImgFormat, type OptimizeOutcome } from "./types";
import type { UtifIfd } from "utif";

// Per-format step result: either a skip with a user-facing reason or the
// re-encoded bytes (Go's skipError vs a []byte return).
type StepResult = { skipped: true; reason: string } | { skipped: false; out: Uint8Array };

function skip(reason: string): StepResult {
  return { skipped: true, reason };
}

function checkCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw cancelError();
}

// optimizeImage optimizes one image losslessly. blob is null when the run
// was skipped (skipReason set) or nothing could be shaved (notNeeded);
// pixels and format never change.
export async function optimizeImage(file: File, signal?: AbortSignal): Promise<OptimizeOutcome> {
  const start = performance.now();
  let data: Uint8Array;
  try {
    data = new Uint8Array(await file.arrayBuffer());
  } catch {
    throw new Error("读取文件失败");
  }
  const originalBytes = data.length;
  const det = detectFormat(data);

  const finish = (patch: Partial<OptimizeOutcome>): OptimizeOutcome => ({
    blob: null,
    format: (det.format ?? "") as ImgFormat,
    originalBytes,
    optimizedBytes: 0,
    durationMs: Math.round(performance.now() - start),
    notNeeded: false,
    skipReason: "",
    ...patch,
  });

  // Unrecognizable bytes surface as a skip row, not a hard error.
  if (!det.format) return finish({ skipReason: det.message || "无法识别的图片格式" });
  checkCancelled(signal);

  let step: StepResult;
  switch (det.format) {
    case "png":
      step = await optimizePng(data, signal);
      break;
    case "jpg":
      // Byte-level APPn/COM strip; no segments to strip → the guardrail
      // below reports 已是最优.
      step = { skipped: false, out: stripJpegMetadata(data) };
      break;
    case "tiff":
      step = await optimizeTiff(data, signal);
      break;
    case "gif":
      step = optimizeGif(data);
      break;
    case "webp":
      step = await optimizeWebp(data, signal);
      break;
    case "bmp":
      return finish({ skipReason: "BMP 是无压缩格式，没有可优化的空间" });
  }
  checkCancelled(signal);

  if (step.skipped) return finish({ skipReason: step.reason });
  // Guardrail: never produce an output that is not strictly smaller
  // (Go: len(out) >= len(data) → NotNeeded, no file).
  if (step.out.length >= originalBytes) {
    return finish({ notNeeded: true, optimizedBytes: originalBytes });
  }
  const blob = new Blob([asBlobPart(step.out)], {
    type: `image/${det.format === "jpg" ? "jpeg" : det.format}`,
  });
  return finish({ blob, optimizedBytes: step.out.length });
}

// optimizePNG re-encodes through an indexed palette when the whole image
// is representable with ≤256 opaque-or-binary-alpha colors (verified
// per-pixel); otherwise falls back to a full-color lossless re-encode.
// APNG files are skipped before any decode drops frames.
async function optimizePng(data: Uint8Array, signal?: AbortSignal): Promise<StepResult> {
  if (containsAcTL(data)) return skip("APNG 动图不支持优化");
  let decoded: DecodedPng;
  try {
    decoded = decodePng(data);
  } catch (e) {
    throw new Error(`解码失败：${errText(e)}`);
  }
  checkCancelled(signal);

  const candidate = palettizePng(decoded);
  if (candidate) {
    return { skipped: false, out: encodeIndexedPng(candidate) };
  }

  // Palette path refused (too many colors, partial alpha or verification
  // mismatch): full-color re-encode through @jsquash/png, preserving
  // 16-bit depth for 16-bit sources.
  const { default: encodePng } = await import("@jsquash/png/encode");
  let buffer: ArrayBuffer;
  if (decoded.depth === 16) {
    buffer = await encodePng(
      { data: normalizePng16(decoded), width: decoded.width, height: decoded.height },
      { bitDepth: 16 },
    );
  } else {
    const rgba = new Uint8ClampedArray(normalizePng8(decoded));
    buffer = await encodePng(new ImageData(rgba, decoded.width, decoded.height));
  }
  return { skipped: false, out: new Uint8Array(buffer) };
}

// One pixel as straight 16-bit RGBA — the port of Go's At().RGBA() values
// (alpha-premultiplied equals straight here because the palette path only
// ever sees opaque or fully transparent pixels).
type Pixel16 = [number, number, number, number];

function pngPixel16(img: DecodedPng, x: number, y: number): Pixel16 {
  const i = y * img.width + x;
  const scale = img.depth === 16 ? 1 : 257; // 8-bit → 16-bit
  if (img.palette) {
    const idx = Number(img.data[i]);
    const entry = img.palette[idx];
    if (!entry) return [0, 0, 0, 0];
    const a8 = entry.length > 3 ? entry[3]! : 255;
    return [entry[0]! * 257, entry[1]! * 257, entry[2]! * 257, a8 * 257];
  }
  const c = (ch: number): number => Number(img.data[i * img.channels + ch]) * scale;
  switch (img.channels) {
    case 1: {
      // Grayscale; a tRNS value makes matching pixels transparent.
      const g16 = c(0);
      const a = transparentGray(img, g16) ? 0 : 65535;
      return [g16, g16, g16, a];
    }
    case 2:
      return [c(0), c(0), c(0), c(1)];
    case 3: {
      // Truecolor tRNS names one full RGB triple.
      const r16 = c(0);
      const g16 = c(1);
      const b16 = c(2);
      const trns = img.transparency;
      // tRNS samples are stored at the file's bit depth; compare at that
      // width (8-bit channels scale by 257 into 16-bit).
      const sample = (v16: number): number => (img.depth === 16 ? v16 : Math.round(v16 / 257));
      const transparent =
        trns !== undefined &&
        trns.length >= 3 &&
        trns[0] === sample(r16) &&
        trns[1] === sample(g16) &&
        trns[2] === sample(b16);
      return [r16, g16, b16, transparent ? 0 : 65535];
    }
    default:
      return [c(0), c(1), c(2), c(3)];
  }
}

// For grayscale sources a tRNS chunk names one transparent value;
// comparisons use the sample width actually stored (Go's decoder applies
// the same rule).
function transparentGray(img: DecodedPng, value16: number): boolean {
  const trns = img.transparency;
  if (!trns) return false;
  for (const v of trns) {
    if (img.depth === 16 ? v === value16 : v === Math.round(value16 / 257)) return true;
  }
  return false;
}

// palettizePng converts a decoded PNG to indexed form when the whole
// image is losslessly representable with at most 256 colors: every pixel
// must be opaque or fully transparent (antialiased edges would shimmer)
// and the palette round trip must equal the source exactly — any mismatch
// returns null (Go palettedCandidate).
export function palettizePng(img: DecodedPng): IndexedPng | null {
  const { width, height } = img;
  const seen = new Map<number, number>(); // rgb key → palette index
  const palette: { r: number; g: number; b: number }[] = [];
  const TRANSPARENT_KEY = -1;
  let transparentSlot = -1;

  // Pass 1: collect up to 256 unique colors (transparency collapses to a
  // single slot; partial alpha rejects the palette path).
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r16, g16, b16, a16] = pngPixel16(img, x, y);
      if (a16 !== 65535 && a16 !== 0) return null;
      if (a16 === 0) {
        if (transparentSlot < 0) {
          if (palette.length === 256) return null;
          transparentSlot = palette.length;
          seen.set(TRANSPARENT_KEY, transparentSlot);
          palette.push({ r: 0, g: 0, b: 0 });
        }
        continue;
      }
      const key = ((r16 >> 8) << 16) | ((g16 >> 8) << 8) | (b16 >> 8);
      if (!seen.has(key)) {
        if (palette.length === 256) return null;
        seen.set(key, palette.length);
        palette.push({ r: r16 >> 8, g: g16 >> 8, b: b16 >> 8 });
      }
    }
  }

  // Pass 2: build the index buffer.
  const index = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r16, g16, b16, a16] = pngPixel16(img, x, y);
      const key = a16 === 0 ? TRANSPARENT_KEY : ((r16 >> 8) << 16) | ((g16 >> 8) << 8) | (b16 >> 8);
      const idx = seen.get(key);
      if (idx === undefined) return null;
      index[y * width + x] = idx;
    }
  }

  // Verify: every source pixel must equal its palette entry after the
  // round trip (16-bit channel comparison), otherwise the palette path is
  // not lossless. Fully transparent pixels always match their slot —
  // premultiplied zeros, same as Go's color comparison.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r16, g16, b16, a16] = pngPixel16(img, x, y);
      if (a16 === 0) continue;
      const idx = index[y * width + x]!;
      const entry = palette[idx]!;
      if (a16 !== 65535) return null;
      if (r16 !== entry.r * 257 || g16 !== entry.g * 257 || b16 !== entry.b * 257) return null;
    }
  }

  return { width, height, palette, index, transparentIndex: transparentSlot };
}

// normalizePng8 flattens any decoded PNG layout (palette, grayscale,
// grayscale+alpha, truecolor ± alpha) to straight 8-bit RGBA for the
// full-color @jsquash/png path.
function normalizePng8(img: DecodedPng): Uint8Array {
  const out = new Uint8Array(img.width * img.height * 4);
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const [r, g, b, a] = pngPixel16(img, x, y);
      const o = (y * img.width + x) * 4;
      out[o] = r >> 8;
      out[o + 1] = g >> 8;
      out[o + 2] = b >> 8;
      out[o + 3] = a >> 8;
    }
  }
  return out;
}

// normalizePng16 is the 16-bit counterpart for 16-bit sources.
function normalizePng16(img: DecodedPng): Uint16Array {
  const out = new Uint16Array(img.width * img.height * 4);
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const [r, g, b, a] = pngPixel16(img, x, y);
      const o = (y * img.width + x) * 4;
      out[o] = r;
      out[o + 1] = g;
      out[o + 2] = b;
      out[o + 3] = a;
    }
  }
  return out;
}

// optimizeTIFF re-encodes 8-bit TIFF with Deflate; pixels are decoded and
// re-encoded unchanged, only the storage shrinks. 16-bit sources are a
// deliberate reduction vs Go (which re-encodes any depth) — recorded in
// the migration notes.
async function optimizeTiff(data: Uint8Array, signal?: AbortSignal): Promise<StepResult> {
  const UTIF = (await import("utif")).default;
  const buffer = toArrayBuffer(data);
  let ifds: UtifIfd[];
  try {
    ifds = UTIF.decode(buffer);
  } catch (e) {
    throw new Error(`解码失败：${errText(e)}`);
  }
  const ifd = ifds[0];
  if (!ifd) throw new Error("解码失败：TIFF 中没有图像");
  const bits = ifd.t258 as number[] | undefined;
  if (bits && bits.length > 0 && Math.max(...bits) > 8) {
    return skip("暂不支持 16 位 TIFF");
  }
  checkCancelled(signal);
  try {
    UTIF.decodeImage(buffer, ifd);
    const rgba = UTIF.toRGBA8(ifd);
    checkCancelled(signal);
    return { skipped: false, out: encodeTiff({ width: ifd.width, height: ifd.height, rgba }) };
  } catch (e) {
    throw new Error(`编码失败：${errText(e)}`);
  }
}

// optimizeGIF re-encodes a single-frame GIF with its original palette.
// Multi-frame GIFs are skipped: decoding through the single-frame path
// would drop frames.
function optimizeGif(data: Uint8Array): StepResult {
  let parsed: ReturnType<typeof parseGIF>;
  try {
    parsed = parseGIF(toArrayBuffer(data));
  } catch (e) {
    throw new Error(`解码失败：${errText(e)}`);
  }
  const frameCount = parsed.frames.filter((frame) => "image" in frame).length;
  if (frameCount > 1) return skip("GIF 动图不支持优化");
  const frames = decompressFrames(parsed, true);
  const frame = frames[0];
  if (!frame) throw new Error("解码失败：GIF 中没有图像");
  // gifuct flattens the Graphic Control Extension onto the frame.
  const transparentIndex = frame.transparentIndex ?? -1;
  return {
    skipped: false,
    out: encodeGifIndexed(
      frame.dims.width,
      frame.dims.height,
      frame.colorTable,
      new Uint8Array(frame.pixels),
      transparentIndex,
    ),
  };
}

// optimizeWebP re-encodes a static WebP losslessly (VP8L). Animated WebP
// is skipped by byte sniffing before any decode.
async function optimizeWebp(data: Uint8Array, signal?: AbortSignal): Promise<StepResult> {
  if (isAnimatedWebP(data)) return skip("WebP 动图不支持优化");
  checkCancelled(signal);
  const [{ default: decode }, { default: encode }] = await Promise.all([
    import("@jsquash/webp/decode"),
    import("@jsquash/webp/encode"),
  ]);
  let image: ImageData;
  try {
    image = await decode(toArrayBuffer(data));
  } catch (e) {
    throw new Error(`解码失败：${errText(e)}`);
  }
  checkCancelled(signal);
  try {
    const buffer = await encode(image, { lossless: 1 });
    return { skipped: false, out: new Uint8Array(buffer) };
  } catch (e) {
    throw new Error(`编码失败：${errText(e)}`);
  }
}
