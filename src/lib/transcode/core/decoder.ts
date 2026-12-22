// The video decode abstraction: one implementation per encoding type lives
// in ../decode/ (WebCodecs for browser-native codecs, MJPEG via the native
// JPEG path, libav.js WASM for MPEG-2 / MPEG-4 ASP / H.263 later). The
// adapter consumes neutral EncodedSample streams and hands out DecodedFrame
// wrappers; it owns closing frames it produced after the caller is done.

import type { VideoCodecKind } from "../types";
import type { DecoderConfigData, DecodedFrame, EncodedSample } from "./types";

export interface VideoDecoderAdapter {
  /** Encoding types this adapter can decode. */
  readonly kinds: readonly VideoCodecKind[];
  /** True when this browser can decode the given configuration. */
  probe(config: DecoderConfigData): Promise<boolean>;
  /** Decodes the whole stream, pushing frames to `out` in presentation
   * order. `out` may return a promise (frame-queue backpressure); the
   * decoder awaits it before producing the next frame. Rejects with a
   * Chinese error on decoder failure; resolves after flushing the tail.
   * Rejects with the signal's abort reason. */
  decode(
    chunks: AsyncIterable<EncodedSample>,
    config: DecoderConfigData,
    out: (frame: DecodedFrame) => void | Promise<void>,
    signal: AbortSignal,
  ): Promise<void>;
}
