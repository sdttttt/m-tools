// MP4 muxer adapter on top of mp4-muxer (MIT). The raw chunk API keeps the
// neutral EncodedSample shape — no WebCodecs chunk objects cross the
// boundary. Track configs accumulate before the first sample; the muxer is
// constructed lazily with whatever configs are registered by then. Isolated
// here so a future self-written muxer can drop in behind the same interface.

import { Muxer, ArrayBufferTarget } from "mp4-muxer";
import type { MuxerAdapter } from "../core/muxer";
import type { ChunkMeta, VideoTrackConfig } from "../core/types";
import type { AudioTrackConfig } from "../core/types";

export function createMp4Muxer(): MuxerAdapter {
  let target: ArrayBufferTarget | null = new ArrayBufferTarget();
  let muxer: Muxer<ArrayBufferTarget> | null = null;
  let videoConfig: VideoTrackConfig | null = null;
  let audioConfig: AudioTrackConfig | null = null;

  const ensureMuxer = (): Muxer<ArrayBufferTarget> => {
    if (!muxer) {
      if (!target) throw new Error("封装器已关闭");
      muxer = new Muxer({
        target,
        fastStart: "in-memory",
        firstTimestampBehavior: "offset",
        video: videoConfig
          ? {
              codec: videoConfig.codecId,
              width: videoConfig.width,
              height: videoConfig.height,
              frameRate: videoConfig.frameRate,
            }
          : undefined,
        audio: audioConfig
          ? {
              codec: audioConfig.codecId,
              numberOfChannels: audioConfig.channels,
              sampleRate: audioConfig.sampleRate,
            }
          : undefined,
      });
    }
    return muxer;
  };

  const videoMetadata = (
    config: VideoTrackConfig,
    meta: ChunkMeta | undefined,
  ): EncodedVideoChunkMetadata | undefined => {
    if (!meta?.description) return undefined;
    return {
      decoderConfig: {
        codec: config.codecString,
        description: meta.description,
      } as unknown as VideoDecoderConfig,
    };
  };

  const audioMetadata = (
    config: AudioTrackConfig,
    meta: ChunkMeta | undefined,
  ): EncodedAudioChunkMetadata => {
    const description = meta?.description ?? config.description;
    const codec = config.codecId === "aac" ? "mp4a.40.2" : "opus";
    return {
      decoderConfig: { codec, description } as unknown as AudioDecoderConfig,
    };
  };

  return {
    addVideo(config) {
      videoConfig = config;
    },

    addAudio(config) {
      audioConfig = config;
    },

    addVideoSample(sample, meta) {
      if (!videoConfig) throw new Error("视频轨道未配置");
      ensureMuxer().addVideoChunkRaw(
        sample.data,
        sample.type,
        sample.timestampUs,
        sample.durationUs,
        videoMetadata(videoConfig, meta),
        sample.dtsUs != null ? Math.max(0, sample.timestampUs - sample.dtsUs) : 0,
      );
    },

    addAudioSample(sample, meta) {
      if (!audioConfig) throw new Error("音频轨道未配置");
      ensureMuxer().addAudioChunkRaw(
        sample.data,
        sample.type,
        sample.timestampUs,
        sample.durationUs,
        audioMetadata(audioConfig, meta),
      );
    },

    async finalize() {
      if (!muxer || !target) throw new Error("封装器未初始化");
      muxer.finalize();
      const blob = new Blob([target.buffer], { type: "video/mp4" });
      muxer = null;
      target = null;
      return blob;
    },

    abort() {
      muxer = null;
      target = null;
    },
  };
}

/** Audio codec ids the muxer can write (drives the strategy selector). */
export const MP4_MUX_AUDIO_CODECS = ["aac", "opus"] as const;
