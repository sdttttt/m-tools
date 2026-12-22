// Target bitrate policy: bits-per-pixel per quality tier, scaled by the
// codec's efficiency factor and clamped to sane bounds. Pure logic.

import type { EncodeTarget, QualityTier } from "../types";
import { bitsPerPixel, codecBitrateFactor } from "./codec";

const MIN_BPS = 256_000;
const MAX_BPS = 48_000_000;

/** Video bitrate in bits per second for the given picture and quality. */
export function videoBitrateBps(
  width: number,
  height: number,
  fps: number,
  target: EncodeTarget,
  quality: QualityTier,
): number {
  const rate = Math.max(1, Math.round(fps || 30));
  const raw = width * height * rate * bitsPerPixel(quality) * codecBitrateFactor(target);
  // Round to kbps granularity so configs and logs stay readable.
  const kbps = Math.round(Math.min(MAX_BPS, Math.max(MIN_BPS, raw)) / 1000);
  return kbps * 1000;
}
