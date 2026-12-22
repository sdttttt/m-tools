// WebCodecs video decoder adapter: covers the browser-native encoding types
// (H.264 / HEVC / VP8 / VP9 / AV1). Ported from the Mp4Gif tool's decode
// loop (backpressure + presentation-order drain) into the neutral adapter
// shape, so the pipeline never sees WebCodecs types.

import type { VideoCodecKind } from "../types";
import type { VideoDecoderAdapter } from "../core/decoder";
import type { DecoderConfigData, DecodedFrame, EncodedSample } from "../core/types";

const KINDS: readonly VideoCodecKind[] = ["h264", "hevc", "vp8", "vp9", "av1"];

// Decoder backpressure: keep at most this many chunks queued.
const MAX_DECODE_QUEUE = 16;

export const WEB_CODECS_DECODER: VideoDecoderAdapter = {
  kinds: KINDS,

  async probe(config: DecoderConfigData): Promise<boolean> {
    if (typeof VideoDecoder === "undefined") return false;
    try {
      const support = await VideoDecoder.isConfigSupported({
        codec: config.codec,
        description: config.description,
        codedWidth: config.codedWidth,
        codedHeight: config.codedHeight,
      });
      return support.supported === true;
    } catch {
      return false;
    }
  },

  async decode(
    chunks: AsyncIterable<EncodedSample>,
    config: DecoderConfigData,
    out: (frame: DecodedFrame) => void,
    signal: AbortSignal,
  ): Promise<void> {
    if (typeof VideoDecoder === "undefined") {
      throw new Error("当前浏览器不支持 WebCodecs，无法解码视频");
    }
    const decoderConfig: VideoDecoderConfig = { codec: config.codec };
    if (config.description) decoderConfig.description = config.description;
    if (config.codedWidth) decoderConfig.codedWidth = config.codedWidth;
    if (config.codedHeight) decoderConfig.codedHeight = config.codedHeight;
    if (config.annexB && (config.codec.startsWith("avc") || config.codec.startsWith("hvc"))) {
      // The DOM lib's VideoDecoderConfig predates the avc format field.
      (decoderConfig as { avc?: unknown }).avc = { format: "annexb" };
    }

    const pending: VideoFrame[] = [];
    let failure: Error | null = null;
    let wake: (() => void) | null = null;
    const decoder = new VideoDecoder({
      output: (frame) => {
        pending.push(frame);
        wake?.();
        wake = null;
      },
      error: (e) => {
        failure = new Error(`视频解码失败：${e.message}`);
        wake?.();
        wake = null;
      },
    });
    decoder.configure(decoderConfig);

    const check = () => {
      if (failure) throw failure;
      signal.throwIfAborted();
    };

    try {
      for await (const sample of chunks) {
        check();
        decoder.decode(
          new EncodedVideoChunk({
            type: sample.type,
            timestamp: sample.timestampUs,
            duration: sample.durationUs > 0 ? sample.durationUs : undefined,
            data: sample.data,
          }),
        );
        while (decoder.decodeQueueSize > MAX_DECODE_QUEUE) {
          check();
          if (pending.length > 0) break;
          await new Promise<void>((resolve) => {
            wake = resolve;
            decoder.ondequeue = () => resolve();
          });
          decoder.ondequeue = null;
          wake = null;
        }
        while (pending.length > 0) {
          const frame = pending.shift();
          if (frame) await out(wrapFrame(frame));
        }
      }
      check();
      try {
        await decoder.flush();
      } catch {
        check();
        throw new Error("视频解码失败");
      }
      while (pending.length > 0) {
        const frame = pending.shift();
        if (frame) await out(wrapFrame(frame));
      }
      check();
    } finally {
      decoder.ondequeue = null;
      wake = null;
      if (decoder.state !== "closed") decoder.close();
      for (const frame of pending) frame.close();
      pending.length = 0;
    }
  },
};

function wrapFrame(frame: VideoFrame): DecodedFrame {
  return {
    resource: frame,
    timestampUs: frame.timestamp < 0 ? 0 : frame.timestamp,
    durationUs: frame.duration ?? 0,
    width: frame.displayWidth,
    height: frame.displayHeight,
    // VideoFrame.close() is idempotent per spec.
    close: () => frame.close(),
  };
}
