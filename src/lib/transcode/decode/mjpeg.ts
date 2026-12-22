// MJPEG decoder adapter: Motion-JPEG tracks (common in camera AVI/MOV
// files) are plain JPEG stills — each sample decodes through the browser's
// native image path, no WASM needed. Frames wrap into VideoFrames so the
// encode side stays uniform.

import type { VideoDecoderAdapter } from "../core/decoder";
import type { DecoderConfigData, DecodedFrame, EncodedSample } from "../core/types";
import { asBlobPart } from "../core/types";

export const MJPEG_DECODER: VideoDecoderAdapter = {
  kinds: ["mjpeg"],

  async probe(): Promise<boolean> {
    return typeof createImageBitmap === "function" && typeof VideoFrame === "function";
  },

  async decode(
    chunks: AsyncIterable<EncodedSample>,
    _config: DecoderConfigData,
    out: (frame: DecodedFrame) => void,
    signal: AbortSignal,
  ): Promise<void> {
    for await (const sample of chunks) {
      signal.throwIfAborted();
      await out(await decodeJpegFrame(sample));
    }
  },
};

async function decodeJpegFrame(sample: EncodedSample): Promise<DecodedFrame> {
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(new Blob([asBlobPart(sample.data)]));
    const frame = new VideoFrame(bitmap, {
      timestamp: sample.timestampUs,
      duration: sample.durationUs > 0 ? sample.durationUs : undefined,
    });
    const wrapped: DecodedFrame = {
      resource: frame,
      timestampUs: sample.timestampUs < 0 ? 0 : sample.timestampUs,
      durationUs: sample.durationUs,
      width: frame.displayWidth,
      height: frame.displayHeight,
      close: () => frame.close(),
    };
    return wrapped;
  } catch (err) {
    throw new Error(
      `MJPEG 帧解码失败（第 ${Math.round(sample.timestampUs / 1000)}ms 附近）：${err instanceof Error ? err.message : String(err)}`,
    );
  } finally {
    bitmap?.close();
  }
}
