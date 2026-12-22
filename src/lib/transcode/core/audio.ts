// The audio abstraction: one implementation per strategy lives in
// ../audio/ (passthrough / reencode / fallback). The factory receives the
// source track info the strategy selector picked and returns a pipe that
// produces muxer-ready samples; a null config (after prepare) means the
// audio is dropped.

import type { AudioStrategy } from "../types";
import type { AudioTrackConfig, AudioTrackInfo, EncodedSample } from "../core/types";

export interface AudioPipeAdapter {
  readonly strategy: AudioStrategy;
  /** Resolves the muxer track config before the first sample is muxed, or
   * null when the audio is dropped. May consume the source stream (the
   * fallback decodes everything here); transform then works off the stored
   * state and ignores its chunks argument. */
  prepare(
    chunks: AsyncIterable<EncodedSample>,
    source: AudioTrackInfo,
    signal: AbortSignal,
  ): Promise<AudioTrackConfig | null>;
  /** Produces muxer-ready samples for the (already prepared) pipe. */
  transform(
    chunks: AsyncIterable<EncodedSample>,
    signal: AbortSignal,
  ): AsyncIterable<EncodedSample>;
}
