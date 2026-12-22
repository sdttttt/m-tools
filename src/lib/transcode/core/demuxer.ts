// The container abstraction: implementations live in ../demux/ and are
// picked by container kind (see ./strategy.ts). Sessions produce neutral
// EncodedSample streams plus the decoder configuration the container
// carries, so the rest of the pipeline never learns the container format.

import type { ContainerKind } from "../types";
import type { DecoderConfigData, DemuxInfo, EncodedSample, Source } from "./types";

export interface DemuxerAdapter {
  readonly container: ContainerKind;
  /** Magic bytes + file name double check, mirrors the image probe style. */
  canHandle(name: string, head: Uint8Array): boolean;
  open(source: Source): Promise<DemuxSession>;
}

export interface DemuxSession {
  readonly info: DemuxInfo;
  /** Encoded video samples in decode order. */
  videoChunks(track: number): AsyncIterable<EncodedSample>;
  /** Encoded audio samples in decode order. */
  audioChunks(track: number): AsyncIterable<EncodedSample>;
  /** WebCodecs-ready decoder configuration for a track, or null. */
  decoderConfig(track: number): DecoderConfigData | null;
  /** Releases container resources; idempotent. */
  close(): void;
}
