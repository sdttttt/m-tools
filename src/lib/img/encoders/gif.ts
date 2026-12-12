// GIF encoding through gifenc: the convert pipeline quantizes straight
// RGBA to 256 colors (gifenc's median-cut, standing in for Go's default
// 256-color path), while the optimizer re-encodes a static GIF with its
// original palette — the pixel data never changes there.

import { GIFEncoder, applyPalette, quantize } from "gifenc";
import type { RgbaImage } from "../types";

// encodeGif encodes straight RGBA as a single-frame 256-color GIF.
export function encodeGif(img: RgbaImage): Uint8Array {
  const encoder = GIFEncoder();
  const palette = quantize(img.rgba, 256);
  const index = applyPalette(img.rgba, palette);
  encoder.writeFrame(index, img.width, img.height, { palette });
  encoder.finish();
  return encoder.bytes();
}

// encodeGifIndexed re-encodes already-indexed pixel data with a given
// palette (Go optimizeGIF keeps the source palette). transparentIndex < 0
// writes no transparency; otherwise the Graphic Control Extension flags
// that entry — exactly what Go's gif encoder does for a transparent
// palette entry.
export function encodeGifIndexed(
  width: number,
  height: number,
  palette: number[][],
  index: Uint8Array,
  transparentIndex: number,
): Uint8Array {
  const encoder = GIFEncoder();
  encoder.writeFrame(index, width, height, {
    palette,
    transparent: transparentIndex >= 0,
    transparentIndex: transparentIndex >= 0 ? transparentIndex : 0,
  });
  encoder.finish();
  return encoder.bytes();
}
