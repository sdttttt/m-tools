// The video encode abstraction: one implementation per target encoding type
// lives in ../encode/ (h264.ts / h265.ts / av1.ts on top of the WebCodecs
// base). The adapter owns codec-string probing, scaling, GOP placement and
// bitrate; the pipeline only sees picks and neutral samples.

import type { EncodeTarget, QualityTier } from "../types";
import type { ChunkMeta, DecodedFrame, EncodedSample } from "./types";

export interface EncodeParams {
  width: number;
  height: number;
  /** Average source frame rate (0 = unknown; a 30 default is applied). */
  fps: number;
  quality: QualityTier;
  /** Height cap in pixels; undefined keeps the source size. */
  maxHeight?: number;
  /** Display rotation to bake into the pixels (0/90/180/270). The pick's
   * width/height are the post-rotation (upright) output dimensions. */
  rotationDeg?: number;
}

export interface EncoderPick {
  /** The codec string this browser accepted, e.g. "avc1.640028". */
  codecString: string;
  bitrateBps: number;
  /** Encoded (possibly downscaled) dimensions, both even. */
  width: number;
  height: number;
  /** Keyframe interval in frames (from the adapter's GOP policy). */
  gopFrames: number;
  /** Display rotation this pick bakes in (degrees; 0 = upright). */
  rotationDeg?: number;
  /** Expected frame count, for progress mapping (0 = unknown). */
  expectedFrames: number;
  /** Nominal frame duration in µs, for decode-order DTS reconstruction
   * when the encoder emits B-frames (arrival order ≠ display order). */
  frameDurationUs: number;
}

export interface EncodeHooks {
  /** Called for every produced sample, in encode order. */
  onSample(sample: EncodedSample, meta: ChunkMeta): void;
  /** Local progress 0..1 over the encode stage. */
  onLocalProgress(local01: number): void;
  signal: AbortSignal;
}

export interface VideoEncoderAdapter {
  readonly target: EncodeTarget;
  /** Picks a workable codec string for this browser, or null when the
   * target cannot be encoded at all. */
  pick(params: EncodeParams): Promise<EncoderPick | null>;
  /** Encodes the frame stream, pushing samples to the hooks. Resolves
   * after flushing; closes every frame it consumed. */
  encode(
    frames: AsyncIterable<DecodedFrame>,
    pick: EncoderPick,
    hooks: EncodeHooks,
  ): Promise<{ frames: number }>;
}
