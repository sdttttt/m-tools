// Web image pipeline for the three image tools (convert / resize /
// optimize), ported from the Go imgfmt/imgconv/imgresize/imgopt services.
// The pages import the public surface from here (or from ~/lib/img, which
// re-exports everything below).

export type {
  ImageInfo,
  ImageResult,
  ImgFormat,
  OptimizeOutcome,
  QualityLevel,
  RgbaImage,
} from "./types";
export { QUALITY_LEVELS, errText } from "./types";

// Probing (Go imgfmt.Probe + detect).
export { probeImage, detectFormat, headerDims, containsAcTL, isAnimatedWebP } from "./probe";
export type { DetectResult, HeaderDims } from "./probe";

// Pixel helpers.
export { hasAlphaRGBA, flattenWhiteRgba } from "./pixel";

// Convert / resize pipeline (Go imgfmt.Run + imgresize.resolveSize).
export { convertImage, resizeImage, TARGET_FORMATS, mimeFor } from "./pipeline";
export type { ConvertOptions, ResizeOptions } from "./pipeline";
export { resolveSize, roundRatio, MAX_PERCENT, isCancelError } from "./resize";

// Lossless optimization (Go imgopt).
export { optimizeImage, palettizePng } from "./optimize";

// JPEG metadata stripping (Go imgopt.optimizeJPEG).
export { stripJpegMetadata } from "./jpegmeta";

// Low-level byte encoders shared by the pipeline and the optimizer.
export { encodeIndexedPng, crc32 } from "./encoders/png-palette";
export type { IndexedPng, Rgb8 } from "./encoders/png-palette";
export { encodeBmp } from "./encoders/bmp";
export { encodeTiff } from "./encoders/tiff";
export { encodeGif, encodeGifIndexed } from "./encoders/gif";
export { encodeWebp, encodeCanvasJpeg, encodeCanvasPng } from "./encoders/jpeg";
