// The muxer abstraction: implementations live in ../mux/ (currently the
// mp4-muxer adapter, later a self-written MP4 muxer behind the same
// interface). Consumes neutral samples; emits one Blob.

import type { AudioTrackConfig, ChunkMeta, EncodedSample, VideoTrackConfig } from "./types";

export interface MuxerAdapter {
  addVideo(config: VideoTrackConfig): void;
  addAudio(config: AudioTrackConfig): void;
  addVideoSample(sample: EncodedSample, meta?: ChunkMeta): void;
  addAudioSample(sample: EncodedSample, meta?: ChunkMeta): void;
  /** Finishes the file and returns the muxed blob. */
  finalize(): Promise<Blob>;
  /** Frees internal buffers when the run fails or is cancelled. */
  abort(): void;
}
