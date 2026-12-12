// Shared types for the web image pipeline, ported from internal/imgfmt
// (format registry + wire types) and the imgconv/imgresize/imgopt services.

export type ImgFormat = "jpg" | "png" | "gif" | "webp" | "bmp" | "tiff";

// The page's quality choice; only JPEG/WebP targets use the level
// (Go imgfmt.QualityLevels).
export type QualityLevel = "high" | "balanced" | "compact";

export const QUALITY_LEVELS: Record<QualityLevel, number> = {
  high: 92,
  balanced: 82,
  compact: 62,
};

// One probed image row (Go imgfmt.Info). Probing never fails: unsupported
// sources come back with supported=false and a Chinese skipReason.
export interface ImageInfo {
  file: File;
  format: string;
  width: number;
  height: number;
  sizeBytes: number;
  hasAlpha: boolean;
  supported: boolean;
  skipReason: string;
}

// One finished convert/resize run (Go imgfmt.Result, blob instead of a
// written file — the page owns saving/naming).
export interface ImageResult {
  blob: Blob;
  format: ImgFormat;
  width: number;
  height: number;
  sizeBytes: number;
  durationMs: number;
}

// One optimization attempt (Go imgopt.Result). blob is null when the run
// was skipped (skipReason set) or found nothing to shave (notNeeded).
export interface OptimizeOutcome {
  blob: Blob | null;
  format: ImgFormat;
  originalBytes: number;
  optimizedBytes: number;
  durationMs: number;
  notNeeded: boolean;
  skipReason: string;
}

// Straight (non-premultiplied) 8-bit RGBA pixel buffer — the common
// currency between decoding, resizing and the byte-level encoders.
export interface RgbaImage {
  width: number;
  height: number;
  rgba: Uint8Array;
}

// User-facing error text from an unknown throw value.
export function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

// TS 7's BlobPart wants ArrayBuffer-backed views; our byte buffers are
// always plain ArrayBuffers at runtime.
export function asBlobPart(data: Uint8Array): BlobPart {
  return data as Uint8Array<ArrayBuffer>;
}
