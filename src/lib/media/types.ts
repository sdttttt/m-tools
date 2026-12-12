// Video→GIF pipeline contracts: request/result shapes, parameter clamping
// and the quality→strategy table. Every rule here mirrors the desktop
// pipeline this tool replaces: request clamping follows ffmpeg/gif.go
// (normalizeGIF), preview caps follow internal/mp4gif/media.go (Preview),
// and the quality table follows the palettegen/paletteuse split in
// ffmpeg/gif.go.

export type GifQuality = "high" | "balanced" | "compact";

export interface VideoInfo {
  width: number;
  height: number;
  durationSec: number;
  fps: number;
  videoCodec: string;
}

export interface GifRequest {
  startSec: number;
  durationSec: number;
  fps: number;
  maxWidth: number;
  quality: GifQuality;
}

export interface GifProgress {
  stage: "palette" | "encode";
  percent: number;
}

export interface GifResult {
  blob: Blob;
  width: number;
  height: number;
  frames: number;
  durationMs: number;
}

export interface ClipPreview {
  blob: Blob;
  width: number;
  height: number;
  frames: number;
  durationSec: number;
  sizeBytes: number;
  durationMs: number;
}

// Parameter bounds and defaults from normalizeGIF in ffmpeg/gif.go.
export const FPS_DEFAULT = 8;
export const FPS_MIN = 5;
export const FPS_MAX = 30;
export const WIDTH_DEFAULT = 240;
export const WIDTH_MIN = 100;
export const WIDTH_MAX = 1920;

// Preview caps from Preview in internal/mp4gif/media.go: it renders fast
// and stays small enough to inline.
export const PREVIEW_MAX_SEC = 3;
export const PREVIEW_MAX_WIDTH = 320;
export const PREVIEW_MAX_FPS = 15;

// Filmstrip bounds from Thumbnails in ffmpeg/thumb.go.
export const THUMB_COUNT_MIN = 1;
export const THUMB_COUNT_MAX = 30;
export const THUMB_WIDTH_MIN = 32;
export const THUMB_WIDTH_MAX = 640;

// A request with defaults applied and values clamped.
export interface NormalizedGifRequest {
  startSec: number;
  durationSec: number;
  fps: number;
  maxWidth: number;
  quality: GifQuality;
}

// Source properties that cap the request: fps above the source only
// duplicates frames, width above the source only upscales and blurs.
export interface SourceLimits {
  fps: number;
  width: number;
}

// Mirrors normalizeGIF: apply defaults, clamp to the accepted ranges and
// never exceed the source.
export function normalizeGifRequest(req: GifRequest, source: SourceLimits): NormalizedGifRequest {
  let fps = req.fps > 0 ? Math.floor(req.fps) : FPS_DEFAULT;
  fps = Math.min(Math.max(fps, FPS_MIN), FPS_MAX);
  if (source.fps > 0 && fps > Math.floor(source.fps)) {
    fps = Math.max(FPS_MIN, Math.floor(source.fps));
  }

  let maxWidth = req.maxWidth > 0 ? Math.floor(req.maxWidth) : WIDTH_DEFAULT;
  maxWidth = Math.min(Math.max(maxWidth, WIDTH_MIN), WIDTH_MAX);
  if (source.width > 0 && maxWidth > source.width) {
    maxWidth = source.width;
  }

  return {
    startSec: Math.max(0, req.startSec),
    durationSec: Math.max(0, req.durationSec),
    fps,
    maxWidth,
    quality: req.quality,
  };
}

// Mirrors the preview caps in media.go: length, width and fps only cap from
// above — a smaller request passes through and is range-clamped later by
// normalizeGifRequest, exactly like the desktop pipeline.
export function clampPreviewRequest(req: GifRequest): GifRequest {
  return {
    startSec: req.startSec,
    durationSec:
      req.durationSec <= 0 || req.durationSec > PREVIEW_MAX_SEC ? PREVIEW_MAX_SEC : req.durationSec,
    fps: req.fps <= 0 || req.fps > PREVIEW_MAX_FPS ? PREVIEW_MAX_FPS : req.fps,
    maxWidth:
      req.maxWidth <= 0 || req.maxWidth > PREVIEW_MAX_WIDTH ? PREVIEW_MAX_WIDTH : req.maxWidth,
    quality: req.quality,
  };
}

// Per-quality palette strategy, mirroring the two-pass settings chosen in
// ffmpeg/gif.go ConvertGIF: high and balanced build a motion-weighted
// palette and dither with sierra2_4a; compact builds the palette from the
// full frame and uses ordered (bayer) dithering for smaller files.
export type PaletteSource = "motion" | "full";
export type DitherMode = "sierra2_4a" | "bayer";

export interface QualityProfile {
  palette: PaletteSource;
  dither: DitherMode;
}

export const QUALITY_PROFILES: Record<GifQuality, QualityProfile> = {
  high: { palette: "motion", dither: "sierra2_4a" },
  balanced: { palette: "motion", dither: "sierra2_4a" },
  compact: { palette: "full", dither: "bayer" },
};

// Thumbnail parameter clamps from Thumbnails in ffmpeg/thumb.go.
export function clampThumbParams(count: number, width: number): { count: number; width: number } {
  const c = Math.floor(count);
  const w = Math.floor(width);
  return {
    count: Number.isFinite(c)
      ? Math.min(Math.max(c, THUMB_COUNT_MIN), THUMB_COUNT_MAX)
      : THUMB_COUNT_MIN,
    width: Number.isFinite(w)
      ? Math.min(Math.max(w, THUMB_WIDTH_MIN), THUMB_WIDTH_MAX)
      : THUMB_WIDTH_MIN,
  };
}
