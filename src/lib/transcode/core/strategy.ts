// Pure decision layer: container sniffing, audio strategy selection and
// the transcode plan (which adapters the pipeline will wire together).
// Everything here is table-driven and unit-tested; implementations only
// provide their capability flags, never make decisions themselves.

import type {
  AudioCodecKind,
  AudioStrategy,
  ContainerKind,
  EncodeTarget,
  TranscodeOptions,
  VideoCodecKind,
} from "../types";
import { AUDIO_CODEC_LABELS, VIDEO_CODEC_LABELS } from "../types";
import type { AudioTrackConfig, AudioTrackInfo, VideoTrackInfo } from "./types";

// ---------------------------------------------------------------------------
// Container sniffing (magic bytes first, extension as tiebreaker)

const MP4_TOP_TYPES = new Set(["ftyp", "moov", "mdat", "styp", "wide", "free", "skip", "pnot"]);

function readType(bytes: Uint8Array, off: number): string | null {
  if (off + 4 > bytes.length) return null;
  let s = "";
  for (let i = 0; i < 4; i++) {
    const c = bytes[off + i]!;
    if (c < 0x20 || c > 0x7e) return null;
    s += String.fromCharCode(c);
  }
  return s;
}

function hasAscii(bytes: Uint8Array, off: number, text: string): boolean {
  if (off + text.length > bytes.length) return false;
  for (let i = 0; i < text.length; i++) {
    if (bytes[off + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

function extOf(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name;
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : "";
}

export function extensionMatches(name: string, kinds: ContainerKind[]): boolean {
  const ext = extOf(name);
  const table: Record<ContainerKind, string[]> = {
    mp4: ["mp4", "m4v", "mov", "3gp", "3g2", "m4a"],
    avi: ["avi"],
    flv: ["flv"],
    mkv: ["mkv"],
    webm: ["webm"],
    mpegps: ["mpg", "mpeg", "mpe", "vob", "mp2"],
    mpegts: ["ts", "m2ts", "mts"],
    asf: ["asf", "wmv"],
    rm: ["rm", "rmvb"],
  };
  return kinds.some((k) => table[k].includes(ext));
}

/** Sniffs the container from the file head (256 bytes is plenty). Returns
 * null for unknown formats — the caller shows a Chinese skip reason. */
export function detectContainer(name: string, head: Uint8Array): ContainerKind | null {
  const type = readType(head, 4);
  if (type && MP4_TOP_TYPES.has(type)) return "mp4";
  if (hasAscii(head, 0, "RIFF") && hasAscii(head, 8, "AVI ")) return "avi";
  if (hasAscii(head, 0, "FLV")) return "flv";
  if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) {
    // EBML: doc type decides between Matroska and WebM; extension breaks ties.
    if (extOf(name) === "webm") return "webm";
    if (extOf(name) === "mkv") return "mkv";
    return "mkv";
  }
  // MPEG-TS: 0x47 sync byte repeating at the 188-byte packet pitch. Callers
  // pass a 256-byte head window, so two syncs is all that fits — already
  // specific enough with the extension tiebreak below.
  if (head.length > 188 && head[0] === 0x47 && head[188] === 0x47) return "mpegts";
  // MPEG-PS pack header.
  if (head[0] === 0 && head[1] === 0 && head[2] === 1 && head[3] === 0xba) return "mpegps";
  if (
    head[0] === 0x30 &&
    head[1] === 0x26 &&
    head[2] === 0xb2 &&
    head[3] === 0x75 &&
    head[4] === 0x8e &&
    head[5] === 0x66
  ) {
    return "asf";
  }
  if (hasAscii(head, 0, ".RMF")) return "rm";
  // Magic missed — fall back to the extension alone (some MOV/MP4 variants
  // start with unusual boxes).
  for (const kind of [
    "mp4",
    "avi",
    "flv",
    "mkv",
    "webm",
    "mpegps",
    "mpegts",
    "asf",
    "rm",
  ] as const) {
    if (extensionMatches(name, [kind])) return kind;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Decode support tiers per encoding type

export type DecodeSupport = "native" | "shortcut" | "wasm" | "none";

/** How each source encoding type is decoded. The wasm tier needs the
 * phase-2 libav.js decoder registered; until then it plans as unsupported. */
const DECODE_SUPPORT: Record<VideoCodecKind, DecodeSupport> = {
  h264: "native",
  hevc: "native",
  vp8: "native",
  vp9: "native",
  av1: "native",
  mjpeg: "shortcut",
  mpeg2: "wasm",
  mpeg4asp: "wasm",
  h263: "wasm",
};

export function decodeSupport(kind: VideoCodecKind): DecodeSupport {
  return DECODE_SUPPORT[kind];
}

// ---------------------------------------------------------------------------
// Audio strategy selection

export interface AudioCaps {
  /** Audio codec ids the muxer can write into the target container. */
  muxAudioCodecs: ("aac" | "opus")[];
  /** Source codecs AudioDecoder can decode in this browser. */
  audioDecoderCodecs: AudioCodecKind[];
  /** AudioEncoder can produce AAC. */
  aacEncode: boolean;
  /** AudioEncoder can produce Opus. */
  opusEncode: boolean;
  /** decodeAudioData is available (WebAudio fallback path). */
  webAudio: boolean;
}

export interface AudioPlan {
  strategy: AudioStrategy;
  /** Chinese reason shown on the row when the audio is dropped. */
  reason?: string;
}

const WEB_AUDIO_DECODABLE: AudioCodecKind[] = ["aac", "mp3", "opus", "vorbis", "flac", "pcm"];

/** Picks how the audio track is carried over. Pure and table-driven. */
export function selectAudio(
  audio: AudioTrackInfo | null,
  keepAudio: boolean,
  caps: AudioCaps,
): AudioPlan {
  if (!audio) return { strategy: "drop" };
  if (!keepAudio) return { strategy: "drop", reason: "已按要求丢弃音轨" };

  // Direct copy: zero loss, zero cost — AAC in MP4 is the sweet spot.
  if (audio.codec === "aac" && caps.muxAudioCodecs.includes("aac"))
    return { strategy: "passthrough" };

  // Re-encode through AudioDecoder when the browser can decode the source.
  if (caps.audioDecoderCodecs.includes(audio.codec)) {
    if (caps.aacEncode && caps.muxAudioCodecs.includes("aac")) return { strategy: "reencode" };
    if (caps.opusEncode && caps.muxAudioCodecs.includes("opus")) {
      return { strategy: "reencode" };
    }
  }

  // WebAudio fallback decodes the source bytes, then re-encodes to AAC.
  if (caps.webAudio && WEB_AUDIO_DECODABLE.includes(audio.codec) && caps.aacEncode) {
    return { strategy: "fallback" };
  }

  const label = AUDIO_CODEC_LABELS[audio.codec];
  return { strategy: "drop", reason: `当前浏览器无法解码 ${label} 音轨，已丢弃` };
}

// ---------------------------------------------------------------------------
// Dimension policy

export interface Dimensions {
  width: number;
  height: number;
}

/** Applies the height cap: never upscales, always even (YUV420 needs it). */
export function resolveDimensions(width: number, height: number, maxHeight?: number): Dimensions {
  let w = Math.max(2, Math.round(width));
  let h = Math.max(2, Math.round(height));
  if (maxHeight != null && maxHeight > 0 && h > maxHeight) {
    const scale = maxHeight / h;
    w = Math.round(w * scale);
    h = Math.round(h * scale);
  }
  if (w % 2 !== 0) w -= 1;
  if (h % 2 !== 0) h -= 1;
  return { width: Math.max(2, w), height: Math.max(2, h) };
}

// ---------------------------------------------------------------------------
// Display rotation (ISO-BMFF track matrix)

/** Display rotation in degrees (0/90/180/270) derived from a track's
 * transformation matrix. The linear part [a b; c d] carries the rotation;
 * atan2(b, a) is the clockwise display angle phones write (90° portrait
 * videos are coded landscape with this matrix). Missing or degenerate
 * matrices read as upright. */
export function rotationFromMatrix(matrix?: ArrayLike<number>): number {
  if (!matrix || matrix.length < 2) return 0;
  const a = matrix[0]!;
  const b = matrix[1]!;
  if (a === 0 && b === 0) return 0;
  const deg = Math.round((Math.atan2(b, a) * 180) / Math.PI);
  return ((deg % 360) + 360) % 360;
}

// ---------------------------------------------------------------------------
// Transcode plan

export interface TranscodeCaps {
  /** Container kinds a demuxer implementation is registered for. */
  containers: ContainerKind[];
  /** Video codec kinds the registered decoders cover. */
  nativeVideo: VideoCodecKind[];
  wasmVideo: VideoCodecKind[];
  /** Encode targets whose adapters registered a probe. */
  encodeTargets: EncodeTarget[];
  audio: AudioCaps;
}

export interface TranscodePlan {
  container: ContainerKind;
  videoKind: VideoCodecKind;
  video: VideoTrackInfo;
  target: EncodeTarget;
  dimensions: Dimensions;
  audio: AudioPlan;
  /** Track numbers, resolved at plan time. */
  videoTrack: number;
  audioTrack: number | null;
}

export type PlanResult = { ok: true; plan: TranscodePlan } | { ok: false; error: string };

/** Decides whether (and how) a file can be transcoded with the given
 * capabilities. Every "no" is a Chinese reason the row can show directly.
 * The container kind comes from the caller, which sniffs the file head
 * before opening the demuxer. */
export function planTranscode(
  video: VideoTrackInfo,
  audio: AudioTrackInfo | null,
  container: ContainerKind,
  options: TranscodeOptions,
  caps: TranscodeCaps,
): PlanResult {
  if (!caps.containers.includes(container)) {
    return { ok: false, error: "暂不支持该视频容器格式" };
  }

  const support = decodeSupport(video.codec);
  const decodable =
    support === "native" || support === "shortcut"
      ? caps.nativeVideo.includes(video.codec)
      : caps.wasmVideo.includes(video.codec);
  if (!decodable) {
    const label = VIDEO_CODEC_LABELS[video.codec];
    if (support === "wasm") {
      return { ok: false, error: `暂不支持解码 ${label} 视频（需要较新版本）` };
    }
    return { ok: false, error: `当前浏览器无法解码 ${label} 视频` };
  }

  // 防御性检查：页面层保证非空，但运行时的 null 不能变成 TypeError。
  if (!options.target || !caps.encodeTargets.includes(options.target)) {
    const label = options.target ? options.target.toUpperCase() : "所选";
    return {
      ok: false,
      error: `当前浏览器无法编码${label === "所选" ? "所选目标格式" : ` ${label}`}（页面已禁用该选项）`,
    };
  }

  const audioPlan = selectAudio(audio, options.keepAudio, caps.audio);
  const dimensions = resolveDimensions(video.width, video.height, options.maxHeight);

  return {
    ok: true,
    plan: {
      container,
      videoKind: video.codec,
      video,
      target: options.target,
      dimensions,
      audio: audioPlan,
      videoTrack: video.track,
      audioTrack: audio && audioPlan.strategy !== "drop" ? audio.track : null,
    },
  };
}

/** Audio track config the muxer receives for a passthrough pipe. */
export function passthroughConfig(audio: AudioTrackInfo): AudioTrackConfig {
  return {
    codecId: "aac",
    sampleRate: audio.sampleRate,
    channels: audio.channels,
    description: audio.description,
  };
}
