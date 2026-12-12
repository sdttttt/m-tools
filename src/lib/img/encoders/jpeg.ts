// Canvas-based JPEG/PNG encoding (the browser's native encoders replace
// Go's image/jpeg and image/png) and the WebP bridge to @jsquash/webp,
// whose wasm module loads lazily on first use (bundler integration per
// its README — vite picks up the .wasm assets automatically).

import type { RgbaImage } from "../types";

async function canvasToBlob(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  mime: string,
  quality?: number,
): Promise<Blob> {
  if (typeof OffscreenCanvas !== "undefined" && canvas instanceof OffscreenCanvas) {
    return canvas.convertToBlob({ type: mime, quality });
  }
  return new Promise((resolve, reject) => {
    (canvas as HTMLCanvasElement).toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("浏览器编码器返回空结果"));
      },
      mime,
      quality,
    );
  });
}

async function canvasBytes(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  mime: string,
  quality?: number,
): Promise<Uint8Array> {
  const blob = await canvasToBlob(canvas, mime, quality);
  return new Uint8Array(await blob.arrayBuffer());
}

export async function encodeCanvasJpeg(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  quality: number,
): Promise<Uint8Array> {
  return canvasBytes(canvas, "image/jpeg", quality / 100);
}

export async function encodeCanvasPng(
  canvas: HTMLCanvasElement | OffscreenCanvas,
): Promise<Uint8Array> {
  return canvasBytes(canvas, "image/png");
}

// encodeWebp encodes straight RGBA as lossy WebP at the given quality
// (0-100, Go imgfmt's webp quality levels).
export async function encodeWebp(img: RgbaImage, quality: number): Promise<Uint8Array> {
  const { default: encode } = await import("@jsquash/webp/encode");
  const imageData = new ImageData(new Uint8ClampedArray(img.rgba), img.width, img.height);
  const buffer = await encode(imageData, { quality });
  return new Uint8Array(buffer);
}
