// Cross-layer types and Chinese label tables for the transcode tool. These
// are shared by core/ (the abstractions) and the implementations; the page
// imports the labels for its controls and error copy.

/** Output codec families the tool can produce (probe-gated per browser). */
export type EncodeTarget = "h264" | "h265" | "av1";

/** Picture quality tiers, mirroring the image tools' three levels. */
export type QualityTier = "high" | "balanced" | "compact";

/** Container families the tool can (or will) read. */
export type ContainerKind =
  | "mp4"
  | "avi"
  | "flv"
  | "mkv"
  | "webm"
  | "mpegps"
  | "mpegts"
  | "asf"
  | "rm";

/** Video codec families by encoding type. "native" kinds ride WebCodecs,
 * "wasm" kinds need the libav.js decoder (phase 2), "shortcut" MJPEG is
 * decoded frame-by-frame as plain JPEG. */
export type VideoCodecKind =
  | "h264"
  | "hevc"
  | "vp8"
  | "vp9"
  | "av1"
  | "mjpeg"
  | "mpeg2"
  | "mpeg4asp"
  | "h263";

export type AudioCodecKind =
  | "aac"
  | "mp3"
  | "opus"
  | "vorbis"
  | "flac"
  | "pcm"
  | "ac3"
  | "amr"
  | "other";

/** How the audio track is carried into the output. */
export type AudioStrategy = "passthrough" | "reencode" | "fallback" | "drop";

export interface TranscodeOptions {
  target: EncodeTarget;
  quality: QualityTier;
  /** Height cap in pixels; undefined keeps the source size (never upscales). */
  maxHeight?: number;
  keepAudio: boolean;
}

export type TranscodeStage = "demux" | "transcode" | "mux";

export interface TranscodeProgress {
  stage: TranscodeStage;
  /** Global progress 0..100, weights: demux 10 / transcode 80 / mux 10. */
  value: number;
}

export const TARGET_LABELS: Record<EncodeTarget, string> = {
  h264: "H.264",
  h265: "H.265",
  av1: "AV1",
};

/** One line of "why" shown next to an unavailable encode target. */
export const TARGET_UNAVAILABLE_HINTS: Record<EncodeTarget, string> = {
  h264: "当前浏览器缺少 H.264 编码器",
  h265: "当前浏览器无法编码 H.265（需要硬件编码器）",
  av1: "当前浏览器无法编码 AV1",
};

export const QUALITY_LABELS: Record<QualityTier, string> = {
  high: "高画质",
  balanced: "均衡",
  compact: "紧凑（体积小）",
};

export const CONTAINER_LABELS: Record<ContainerKind, string> = {
  mp4: "MP4 / MOV / M4V / 3GP",
  avi: "AVI",
  flv: "FLV",
  mkv: "MKV",
  webm: "WebM",
  mpegps: "MPEG-PS（mpg/vob）",
  mpegts: "MPEG-TS（ts）",
  asf: "ASF/WMV",
  rm: "RM/RMVB",
};

export const VIDEO_CODEC_LABELS: Record<VideoCodecKind, string> = {
  h264: "H.264",
  hevc: "H.265 (HEVC)",
  vp8: "VP8",
  vp9: "VP9",
  av1: "AV1",
  mjpeg: "MJPEG",
  mpeg2: "MPEG-2",
  mpeg4asp: "MPEG-4 ASP (Xvid/DivX)",
  h263: "H.263",
};

export const AUDIO_CODEC_LABELS: Record<AudioCodecKind, string> = {
  aac: "AAC",
  mp3: "MP3",
  opus: "Opus",
  vorbis: "Vorbis",
  flac: "FLAC",
  pcm: "PCM",
  ac3: "AC-3",
  amr: "AMR",
  other: "未知音频",
};

export const AUDIO_STRATEGY_LABELS: Record<AudioStrategy, string> = {
  passthrough: "直拷（无损）",
  reencode: "重编码",
  fallback: "兜底解码重编",
  drop: "丢弃",
};
