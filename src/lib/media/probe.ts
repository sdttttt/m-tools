// Video probe: parse the container with mp4box.js and confirm the browser
// can actually decode the codec. Container support is ISO-BMFF only
// (MP4 / MOV / M4V); codec support is whatever VideoDecoder reports at
// runtime (H.264 everywhere, HEVC/AV1/VP9 depend on the platform).

import { codecKind, parseVideo } from "./demux";
import type { ParsedVideo } from "./demux";
import type { VideoInfo } from "./types";

// Friendly codec names for the unsupported-codec error messages.
const CODEC_LABELS: Record<string, string> = {
  h264: "H.264/AVC",
  hevc: "H.265/HEVC",
  av1: "AV1",
  vp9: "VP9",
};

export function codecLabel(codec: string): string {
  const label = CODEC_LABELS[codecKind(codec)];
  return label ?? codec;
}

// Throws with a Chinese reason when the current browser cannot decode this
// track. Also runs before long pipelines so conversions fail fast.
export async function ensureDecoderSupported(video: ParsedVideo): Promise<void> {
  if (typeof VideoDecoder === "undefined") {
    throw new Error("当前浏览器不支持 WebCodecs，无法解码视频");
  }
  const config: VideoDecoderConfig = { codec: video.codec };
  if (video.description) config.description = video.description;
  let ok = false;
  try {
    ok = (await VideoDecoder.isConfigSupported(config)).supported === true;
  } catch {
    ok = false; // syntactically invalid codec strings reject outright
  }
  if (!ok) throw new Error(unsupportedMessage(video));
}

function unsupportedMessage(video: ParsedVideo): string {
  return `当前浏览器不支持解码该视频编码（${codecLabel(video.codec)}）`;
}

// Reads a video's metadata. Throws with a Chinese reason when the container
// or codec is unsupported; fps is estimated from the sample table.
export async function probeVideo(file: File): Promise<VideoInfo> {
  const video = await parseVideo(file);
  await ensureDecoderSupported(video);
  return {
    width: video.width,
    height: video.height,
    durationSec: video.durationSec,
    fps: video.fps,
    videoCodec: video.codec,
  };
}
