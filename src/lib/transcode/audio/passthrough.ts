// Audio passthrough: forwards the source's AAC samples to the muxer
// untouched (zero loss, zero decode cost). The demuxer already extracted
// the AudioSpecificConfig; it rides on the first chunk's metadata.

import type { AudioPipeAdapter } from "../core/audio";
import type { AudioTrackConfig, AudioTrackInfo, EncodedSample } from "../core/types";

export function createPassthroughPipe(source: AudioTrackInfo): AudioPipeAdapter {
  const config: AudioTrackConfig = {
    codecId: "aac",
    sampleRate: source.sampleRate,
    channels: source.channels,
    description: source.description,
  };
  return {
    strategy: "passthrough",
    prepare: async () => config,
    async *transform(chunks: AsyncIterable<EncodedSample>, signal: AbortSignal) {
      for await (const sample of chunks) {
        signal.throwIfAborted();
        yield sample;
      }
    },
  };
}
