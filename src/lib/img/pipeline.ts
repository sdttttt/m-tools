// The convert/resize pipeline, ported from internal/imgfmt.Run: decode →
// optional resize (Lanczos3) → white-flatten for JPEG targets → encode.
// Results come back as a Blob; the page owns saving and naming.

import { decodeImageBytes, readFileBytes, rgbaToCanvas } from "./decode";
import { encodeCanvasJpeg, encodeCanvasPng, encodeWebp } from "./encoders/jpeg";
import { encodeBmp } from "./encoders/bmp";
import { encodeGif } from "./encoders/gif";
import { encodeTiff } from "./encoders/tiff";
import { flattenWhiteRgba, hasAlphaRGBA } from "./pixel";
import { detectFormat, headerDims } from "./probe";
import { cancelError, resolveSize, resizeRgba } from "./resize";
import {
  asBlobPart,
  QUALITY_LEVELS,
  errText,
  type ImageResult,
  type ImgFormat,
  type QualityLevel,
  type RgbaImage,
} from "./types";

// Every format is a usable conversion target in the browser build —
// WebP needs no compile tag here (Go's webpFormat gate).
export const TARGET_FORMATS: readonly ImgFormat[] = [
  "jpg",
  "png",
  "gif",
  "webp",
  "bmp",
  "tiff",
] as const;

// ConvertOptions asks for one format conversion; the output keeps the
// source pixel size — resizing lives in resizeImage.
export interface ConvertOptions {
  targetFormat: ImgFormat;
  quality: QualityLevel;
}

// ResizeOptions adds the size request: mode percent sizes by a percentage
// of the source (aspect always kept); mode exact uses width/height, where
// an empty axis is derived from the source ratio when lock is set. The
// target format doubles as the output format.
export interface ResizeOptions extends ConvertOptions {
  mode: "percent" | "exact";
  percent: number;
  width: number;
  height: number;
  lock: boolean;
}

function checkCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw cancelError();
}

function throwUnsupportedTarget(target: string): never {
  throw new Error(`不支持的目标格式 "${target}"`);
}

// convertImage converts one image to the requested format at its original
// size (no resizing — batch rows call this once per image).
export async function convertImage(
  file: File,
  opts: ConvertOptions,
  signal?: AbortSignal,
): Promise<ImageResult> {
  if (!TARGET_FORMATS.includes(opts.targetFormat)) throwUnsupportedTarget(opts.targetFormat);
  checkCancelled(signal);
  const data = await readFileBytes(file);
  return runPipeline(data, opts, 0, 0, signal);
}

// resizeImage adjusts one image's size (and optionally its format). The
// source dimensions come from the header (Go probes first, exactly like
// this), resolveSize does the percent/exact/lock math, invalid input
// throws with the same Chinese messages as the Go service.
export async function resizeImage(
  file: File,
  opts: ResizeOptions,
  signal?: AbortSignal,
): Promise<ImageResult> {
  if (!TARGET_FORMATS.includes(opts.targetFormat)) throwUnsupportedTarget(opts.targetFormat);
  checkCancelled(signal);
  const data = await readFileBytes(file);
  const det = detectFormat(data);
  if (!det.format) throw new Error(det.message || "无法识别的图片格式");
  const dims = headerDims(data, det.format);
  if (!dims) throw new Error("解码失败：损坏的文件头");
  const size = resolveSize(
    opts.mode,
    opts.width,
    opts.height,
    opts.percent,
    opts.lock,
    dims.width,
    dims.height,
  );
  checkCancelled(signal);
  return runPipeline(data, opts, size.width, size.height, signal);
}

// runPipeline executes the full pipeline for one file: decode, resize,
// flatten, encode (Go imgfmt.Run, file writes swapped for a Blob).
async function runPipeline(
  data: Uint8Array,
  opts: ConvertOptions,
  width: number,
  height: number,
  signal?: AbortSignal,
): Promise<ImageResult> {
  const start = performance.now();
  const det = detectFormat(data);
  // decodeImageBytes throws user-facing 解码失败 errors already.
  const src = await decodeImageBytes(data, det.format ?? "");
  checkCancelled(signal);

  const out = await resizeRgba(src, width, height, signal);
  checkCancelled(signal);

  let pixels = out;
  if (opts.targetFormat === "jpg" && hasAlphaRGBA(pixels.rgba)) {
    pixels = { width: pixels.width, height: pixels.height, rgba: flattenWhiteRgba(pixels.rgba) };
  }

  const quality = QUALITY_LEVELS[opts.quality] ?? QUALITY_LEVELS.balanced;
  const bytes = await encodeTarget(opts.targetFormat, pixels, quality);
  checkCancelled(signal);

  return {
    blob: new Blob([asBlobPart(bytes)], { type: mimeFor(opts.targetFormat) }),
    format: opts.targetFormat,
    width: pixels.width,
    height: pixels.height,
    sizeBytes: bytes.length,
    durationMs: Math.round(performance.now() - start),
  };
}

async function encodeTarget(
  format: ImgFormat,
  img: RgbaImage,
  quality: number,
): Promise<Uint8Array> {
  try {
    switch (format) {
      case "jpg":
        return await encodeCanvasJpeg(rgbaToCanvas(img), quality);
      case "png":
        return await encodeCanvasPng(rgbaToCanvas(img));
      case "gif":
        return encodeGif(img);
      case "webp":
        return await encodeWebp(img, quality);
      case "bmp":
        return encodeBmp(img);
      case "tiff":
        return encodeTiff(img);
    }
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") throw e;
    throw new Error(`编码失败：${errText(e)}`);
  }
  throwUnsupportedTarget(format);
}

export function mimeFor(format: ImgFormat): string {
  return `image/${format === "jpg" ? "jpeg" : format}`;
}
