// Palette building and dithering — the browser counterpart of the two-pass
// palettegen/paletteuse pipeline in ffmpeg/gif.go. The global palette comes
// from image-q (WuQuant) over a bounded sample of frames; per-frame mapping
// uses sierra-lite error diffusion for high/balanced (image-q's sierra-lite
// kernel is ffmpeg's sierra2_4a, the paletteuse default) and an ordered
// 8x8 bayer pattern for compact, mirroring the desktop settings.

import { applyPaletteSync, buildPaletteSync, utils } from "image-q";
import type { GifQuality } from "./types";
import { QUALITY_PROFILES } from "./types";

export interface FramePixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

// gifenc color table: a list of [r, g, b] tuples (at most 256).
export type RgbPalette = number[][];

type IqPalette = ReturnType<typeof buildPaletteSync>;

export interface PaletteEngine {
  /** Color table for the GIF global palette. */
  palette: RgbPalette;
  /** Maps one RGBA frame to palette indices. */
  indicesFor(data: Uint8ClampedArray, width: number, height: number): Uint8Array;
}

// Caps the pixel count fed to the quantizer: above the budget every
// stride-th pixel (on both axes) is kept.
export function sampleStride(pixelsPerFrame: number, frames: number, budget = 512000): number {
  const total = pixelsPerFrame * frames;
  if (total <= budget) return 1;
  return Math.max(2, Math.ceil(Math.sqrt(total / budget)));
}

export function createPaletteEngine(frames: FramePixels[], quality: GifQuality): PaletteEngine {
  const profile = QUALITY_PROFILES[quality];
  const iqPalette = buildIqPalette(frames);
  const palette = tuplesOf(iqPalette);
  const indexByColor = colorIndexMap(palette);
  if (!iqPalette) {
    // No sample frames survived decoding: fall back to a one-color palette.
    return {
      palette,
      indicesFor: (_data, width, height) => new Uint8Array(width * height),
    };
  }
  return {
    palette,
    indicesFor: (data, width, height) =>
      profile.dither === "bayer"
        ? applyBayerDither(data, palette, width, height)
        : applySierraDither(data, iqPalette, palette, indexByColor, width, height),
  };
}

function buildIqPalette(frames: FramePixels[]): IqPalette | null {
  if (frames.length === 0) return null;
  const stride = sampleStride(frames[0]!.width * frames[0]!.height, frames.length);
  const containers = [];
  for (const frame of frames) containers.push(pointContainerOf(frame, stride));
  return buildPaletteSync(containers, { paletteQuantization: "wuquant", colors: 256 });
}

function pointContainerOf(frame: FramePixels, stride: number) {
  const { width, height } = frame;
  const dw = stride === 1 ? width : Math.ceil(width / stride);
  const dh = stride === 1 ? height : Math.ceil(height / stride);
  const out = new Uint8Array(dw * dh * 4);
  let w = 0;
  for (let y = 0; y < height; y += stride) {
    for (let x = 0; x < width; x += stride) {
      const src = (y * width + x) * 4;
      out[w++] = frame.data[src]!;
      out[w++] = frame.data[src + 1]!;
      out[w++] = frame.data[src + 2]!;
      out[w++] = 255;
    }
  }
  return utils.PointContainer.fromUint8Array(out, dw, dh);
}

function tuplesOf(iqPalette: IqPalette | null): RgbPalette {
  if (!iqPalette) return [[0, 0, 0]];
  const points = iqPalette.getPointContainer().getPointArray();
  if (points.length === 0) return [[0, 0, 0]];
  return points.map((p) => [Math.round(p.r), Math.round(p.g), Math.round(p.b)]);
}

const keyOf = (r: number, g: number, b: number) => (r << 16) | (g << 8) | b;

// Exact-match lookup from quantized color back to palette index: the
// dithered output colors are palette entries, so the map always hits.
function colorIndexMap(palette: RgbPalette): Map<number, number> {
  const map = new Map<number, number>();
  palette.forEach((tuple, index) => {
    const key = keyOf(tuple[0]!, tuple[1]!, tuple[2]!);
    if (!map.has(key)) map.set(key, index);
  });
  return map;
}

function applySierraDither(
  data: Uint8ClampedArray,
  iqPalette: IqPalette,
  palette: RgbPalette,
  indexByColor: Map<number, number>,
  width: number,
  height: number,
): Uint8Array {
  const container = utils.PointContainer.fromUint8Array(data, width, height);
  // "sierra-lite" is ffmpeg's sierra2_4a kernel (the paletteuse default):
  // 2/4 to the right, 1/4 below-left, 1/4 below.
  const out = applyPaletteSync(container, iqPalette, { imageQuantization: "sierra-lite" });
  const points = out.getPointArray();
  const indices = new Uint8Array(points.length);
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    indices[i] = indexByColor.get(keyOf(p.r, p.g, p.b)) ?? nearestIndex(palette, p.r, p.g, p.b);
  }
  return indices;
}

// Linear nearest-palette-color search in squared RGB distance.
export function nearestIndex(palette: RgbPalette, r: number, g: number, b: number): number {
  let best = 0;
  let bestD = Number.POSITIVE_INFINITY;
  for (let i = 0; i < palette.length; i++) {
    const t = palette[i]!;
    const dr = r - t[0]!;
    const dg = g - t[1]!;
    const db = b - t[2]!;
    const d = dr * dr + dg * dg + db * db;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

// 8x8 ordered Bayer matrix, values 0..63, built by the standard recursive
// construction (each 2n matrix is four scaled copies of the n matrix).
export function bayerMatrix(size = 8): number[][] {
  let matrix = [[0]];
  while (matrix.length < size) {
    const prev = matrix;
    const n = prev.length;
    const next: number[][] = [];
    const offsets = [0, 2, 3, 1];
    for (let y = 0; y < n * 2; y++) {
      const row: number[] = [];
      for (let x = 0; x < n * 2; x++) {
        const base = 4 * prev[y % n]![x % n]!;
        const quadrant = (y >= n ? 2 : 0) + (x >= n ? 1 : 0);
        row.push(base + offsets[quadrant]!);
      }
      next.push(row);
    }
    matrix = next;
  }
  return matrix;
}

// Per-channel ordered-dither amplitude (±~16 of a 0..255 channel around the
// matrix midpoint). A fixed stand-in for ffmpeg's bayer scaling, which
// adapts to local palette spacing.
const BAYER_AMPLITUDE = 32;

export function applyBayerDither(
  data: Uint8ClampedArray,
  palette: RgbPalette,
  width: number,
  height: number,
  matrix = bayerMatrix(),
): Uint8Array {
  const levels = matrix.length * matrix.length;
  const indices = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const row = matrix[y % matrix.length]!;
    for (let x = 0; x < width; x++) {
      const offset = ((row[x % matrix.length]! + 0.5) / levels - 0.5) * BAYER_AMPLITUDE;
      const src = (y * width + x) * 4;
      indices[y * width + x] = nearestIndex(
        palette,
        data[src]! + offset,
        data[src + 1]! + offset,
        data[src + 2]! + offset,
      );
    }
  }
  return indices;
}
