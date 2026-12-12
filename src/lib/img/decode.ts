// Browser-side decoding glue: createImageBitmap covers jpg/png/gif/bmp/webp
// natively (animated GIFs come out as their first frame — the Go pipeline's
// semantics), TIFF rides on UTIF. All functions here may call browser APIs;
// node tests only exercise the pure modules that never import runtime code
// from this file at module scope.

import type { UtifIfd } from "utif";
import { asBlobPart, type RgbaImage } from "./types";

// Current engines cap canvas dimensions at 16384 per axis; larger targets
// fail here with a readable error instead of a broken canvas.
const MAX_CANVAS_DIM = 16384;

// readFileBytes reads a picked File fully; read failures surface as a
// user-facing error (Go's os.ReadFile error path).
export async function readFileBytes(file: File): Promise<Uint8Array> {
  try {
    return new Uint8Array(await file.arrayBuffer());
  } catch {
    throw new Error("读取文件失败");
  }
}

// decodeImageBytes decodes source bytes into straight 8-bit RGBA. The
// format is the sniffed source id; TIFF needs UTIF, everything else goes
// through the browser's native decoder.
export async function decodeImageBytes(data: Uint8Array, format: string): Promise<RgbaImage> {
  if (format === "tiff") return decodeTiff(data);
  return decodeWithBrowser(data);
}

async function decodeWithBrowser(data: Uint8Array): Promise<RgbaImage> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(new Blob([asBlobPart(data)]));
  } catch (e) {
    throw new Error(`解码失败：${e instanceof Error ? e.message : "浏览器无法解码该图片"}`);
  }
  try {
    return bitmapToRgba(bitmap);
  } finally {
    bitmap.close();
  }
}

async function decodeTiff(data: Uint8Array): Promise<RgbaImage> {
  const UTIF = (await import("utif")).default;
  const buffer = toArrayBuffer(data);
  let ifds: UtifIfd[];
  try {
    ifds = UTIF.decode(buffer);
  } catch (e) {
    throw new Error(`解码失败：${e instanceof Error ? e.message : String(e)}`);
  }
  const ifd = ifds[0];
  if (!ifd) throw new Error("解码失败：TIFF 中没有图像");
  try {
    UTIF.decodeImage(buffer, ifd);
    const rgba = UTIF.toRGBA8(ifd);
    return { width: ifd.width, height: ifd.height, rgba };
  } catch (e) {
    throw new Error(`解码失败：${e instanceof Error ? e.message : String(e)}`);
  }
}

function toArrayBuffer(data: Uint8Array): ArrayBuffer {
  const buffer = data.buffer;
  if (data.byteOffset === 0 && data.byteLength === buffer.byteLength) {
    return buffer as ArrayBuffer;
  }
  return buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
}

// createCanvas allocates a 2D canvas with the engine size check.
export function createCanvas(width: number, height: number): HTMLCanvasElement | OffscreenCanvas {
  if (width > MAX_CANVAS_DIM || height > MAX_CANVAS_DIM) {
    throw new Error(`图片尺寸超出浏览器画布上限（${MAX_CANVAS_DIM} 像素），无法处理`);
  }
  if (typeof OffscreenCanvas !== "undefined") {
    return new OffscreenCanvas(width, height);
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function context2d(
  canvas: HTMLCanvasElement | OffscreenCanvas,
): CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("无法创建画布上下文");
  return ctx;
}

// u8View reinterprets a canvas ImageData buffer as a plain Uint8Array —
// same bytes, no copy (getImageData hands back a clamped array).
export function u8View(data: Uint8ClampedArray): Uint8Array {
  return new Uint8Array(data.buffer as ArrayBuffer, data.byteOffset, data.byteLength);
}

// bitmapToRgba draws a decoded bitmap onto a canvas and reads it back as
// straight RGBA.
export function bitmapToRgba(bitmap: ImageBitmap): RgbaImage {
  const canvas = createCanvas(bitmap.width, bitmap.height);
  const ctx = context2d(canvas);
  ctx.drawImage(bitmap, 0, 0);
  const imageData = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
  return { width: bitmap.width, height: bitmap.height, rgba: u8View(imageData.data) };
}

// rgbaToCanvas wraps an RGBA buffer for canvas-based encoders.
export function rgbaToCanvas(img: RgbaImage): HTMLCanvasElement | OffscreenCanvas {
  const canvas = createCanvas(img.width, img.height);
  const ctx = context2d(canvas);
  ctx.putImageData(new ImageData(new Uint8ClampedArray(img.rgba), img.width, img.height), 0, 0);
  return canvas;
}
