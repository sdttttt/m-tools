// Resize math (line-by-line port of Go imgresize.resolveSize) plus the
// browser resampler. resolveSize/roundRatio are pure; resizeRgba runs in
// the browser through pica (Lanczos3 — at or above the CatmullRom quality
// the Go pipeline used).

import pica from "pica";
import { createCanvas, rgbaToCanvas, u8View } from "./decode";
import type { RgbaImage } from "./types";

// Caps the percentage input so a typo cannot ask for a gigapixel image;
// 400% of a photo is already generous (Go imgresize maxPercent).
export const MAX_PERCENT = 400;

// roundRatio scales base by value/factor with rounding (integer ratio
// math, so 300×200 at width 901 → 601, not 600 from stacked truncation).
export function roundRatio(base: number, factor: number, value: number): number {
  if (factor <= 0) return 0;
  return Math.trunc((base * value + Math.trunc(factor / 2)) / factor);
}

// resolveSize computes the output pixel size: either an explicit
// width/height, or a percentage of the source size (srcW×srcH). When lock
// is set and only one axis is given explicitly, the other follows the
// source aspect ratio. Percent mode always keeps the ratio. Throws on
// invalid input with the Go service's Chinese messages.
export function resolveSize(
  mode: string,
  width: number,
  height: number,
  percent: number,
  lock: boolean,
  srcW: number,
  srcH: number,
): { width: number; height: number } {
  let w = width;
  let h = height;
  if (mode === "percent") {
    if (percent <= 0 || percent > MAX_PERCENT) {
      throw new Error(`比例需在 1–${MAX_PERCENT} 之间`);
    }
    w = Math.trunc((srcW * percent) / 100);
    h = Math.trunc((srcH * percent) / 100);
  } else {
    if (width < 0 || height < 0) {
      throw new Error("宽高不能为负数");
    }
    if (lock && (width === 0) !== (height === 0)) {
      // One axis given, aspect locked: derive the other from the source
      // ratio. A derived axis of 0 (degenerate source) stays 0 and keeps
      // the source size.
      if (width > 0) {
        h = roundRatio(srcH, srcW, width);
      } else if (height > 0) {
        w = roundRatio(srcW, srcH, height);
      }
    }
  }
  if (w <= 0 || h <= 0) {
    w = 0;
    h = 0;
  }
  return { width: w, height: h };
}

// abortPromise turns an AbortSignal into pica's cancelToken: the resize is
// terminated when the signal fires.
function abortPromise(signal?: AbortSignal): Promise<never> | undefined {
  if (!signal) return undefined;
  return new Promise((_, reject) => {
    if (signal.aborted) {
      reject(cancelError());
      return;
    }
    signal.addEventListener("abort", () => reject(cancelError()), { once: true });
  });
}

// A cancellation-flavored error so pages can distinguish it from failures.
export function cancelError(): Error {
  const err = new Error("任务已取消");
  err.name = "AbortError";
  return err;
}

export function isCancelError(e: unknown): boolean {
  return e instanceof Error && e.name === "AbortError";
}

// resizeRgba resamples an RGBA image to exactly width×height (aspect is
// the caller's responsibility). An axis left at 0 keeps the source size
// on that axis; matching the source size skips the resample entirely
// (Go imgfmt.Resize). Upscaling is allowed.
export async function resizeRgba(
  img: RgbaImage,
  width: number,
  height: number,
  signal?: AbortSignal,
): Promise<RgbaImage> {
  const targetW = width > 0 ? width : img.width;
  const targetH = height > 0 ? height : img.height;
  if (targetW === img.width && targetH === img.height) return img;
  const srcCanvas = rgbaToCanvas(img);
  const dstCanvas = createCanvas(targetW, targetH);
  const instance = pica();
  const outCanvas = await instance.resize(srcCanvas, dstCanvas, {
    filter: "lanczos3",
    cancelToken: abortPromise(signal),
  });
  const ctx = outCanvas.getContext("2d");
  if (!ctx) throw new Error("无法创建画布上下文");
  const data = ctx.getImageData(0, 0, targetW, targetH);
  return { width: targetW, height: targetH, rgba: u8View(data.data) };
}
