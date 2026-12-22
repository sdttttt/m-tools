// Transcode tool entry: composition root. This is the only file that names
// concrete implementations; everything else (core/, the adapters) works
// against the interfaces. Exposes the browser-facing API the page uses:
// capability probing, file probing and the conversion entry.

import { MP4_DEMUXER } from "./demux/mp4";
import { WEB_CODECS_DECODER } from "./decode/webcodecs";
import { MJPEG_DECODER } from "./decode/mjpeg";
import { H264_ENCODER } from "./encode/h264";
import { H265_ENCODER } from "./encode/h265";
import { AV1_ENCODER } from "./encode/av1";
import { createMp4Muxer, MP4_MUX_AUDIO_CODECS } from "./mux/mp4-muxer-adapter";
import { createPassthroughPipe } from "./audio/passthrough";
import { createReencodePipe } from "./audio/reencode";
import { createFallbackPipe } from "./audio/fallback";
import type { AudioCodecKind, EncodeTarget, TranscodeOptions, TranscodeProgress } from "./types";
import { beginTranscodeTask, cancelTranscodeTask, endTranscodeTask } from "./task";
import type { TranscodeAdapters } from "./core/pipeline";
import { transcodeVideo } from "./core/pipeline";
import { detectContainer, type TranscodeCaps } from "./core/strategy";
import type { DemuxerAdapter } from "./core/demuxer";
import type { AudioTrackInfo, VideoTrackInfo } from "./core/types";

const DEMUXERS: readonly DemuxerAdapter[] = [MP4_DEMUXER];
const ENCODERS = [H264_ENCODER, H265_ENCODER, AV1_ENCODER];

// Firefox has no AAC encoder; the probe picks Opus there before the first
// conversion runs.
let REENCODE_CODEC: "aac" | "opus" = "aac";

const STATIC_AUDIO_DECODERS: AudioCodecKind[] = ["aac", "mp3", "opus", "vorbis", "flac"];

const ADAPTERS: TranscodeAdapters = {
  demuxers: DEMUXERS,
  decoders: [WEB_CODECS_DECODER, MJPEG_DECODER],
  encoders: ENCODERS,
  muxer: () => createMp4Muxer(),
  audioPipe: (strategy, source) => {
    switch (strategy) {
      case "passthrough":
        return createPassthroughPipe(source);
      case "reencode":
        return createReencodePipe(source, REENCODE_CODEC);
      case "fallback":
        return createFallbackPipe();
    }
  },
  caps: {
    containers: DEMUXERS.map((d) => d.container),
    nativeVideo: [...new Set([...WEB_CODECS_DECODER.kinds, ...MJPEG_DECODER.kinds])],
    wasmVideo: [],
    encodeTargets: ENCODERS.map((e) => e.target),
    audio: {
      muxAudioCodecs: [...MP4_MUX_AUDIO_CODECS],
      audioDecoderCodecs: STATIC_AUDIO_DECODERS,
      aacEncode: true,
      opusEncode: true,
      webAudio: true,
    },
  },
};

// ---------------------------------------------------------------------------
// Capability probing (browser-dependent; runs once per page load)

async function encodeAvailable(target: EncodeTarget): Promise<boolean> {
  const encoder = ENCODERS.find((e) => e.target === target);
  if (!encoder) return false;
  try {
    const pick = await encoder.pick({
      width: 1920,
      height: 1080,
      fps: 30,
      quality: "balanced",
    });
    return pick != null;
  } catch {
    return false;
  }
}

async function audioEncodeAvailable(codec: "aac" | "opus"): Promise<boolean> {
  if (typeof AudioEncoder === "undefined") return false;
  try {
    const support = await AudioEncoder.isConfigSupported(
      codec === "aac"
        ? { codec: "mp4a.40.2", sampleRate: 44_100, numberOfChannels: 2 }
        : { codec: "opus", sampleRate: 48_000, numberOfChannels: 2 },
    );
    return support.supported === true;
  } catch {
    return false;
  }
}

/** Probes what this browser can do; the page uses the result to enable
 * target options and to drive the strategy selector's audio branches. */
export async function probeTranscodeCaps(): Promise<TranscodeCaps> {
  const [h264, h265, av1, aacEncode, opusEncode] = await Promise.all([
    encodeAvailable("h264"),
    encodeAvailable("h265"),
    encodeAvailable("av1"),
    audioEncodeAvailable("aac"),
    audioEncodeAvailable("opus"),
  ]);
  REENCODE_CODEC = aacEncode ? "aac" : opusEncode ? "opus" : "aac";

  const audioDecoderCodecs: AudioCodecKind[] = [];
  if (typeof AudioDecoder !== "undefined") {
    const candidates: [AudioCodecKind, string][] = [
      ["aac", "mp4a.40.2"],
      ["mp3", "mp3"],
      ["opus", "opus"],
      ["vorbis", "vorbis"],
      ["flac", "flac"],
    ];
    await Promise.all(
      candidates.map(async ([kind, codec]) => {
        try {
          const support = await AudioDecoder.isConfigSupported({
            codec,
            sampleRate: 44_100,
            numberOfChannels: 2,
          });
          if (support.supported) audioDecoderCodecs.push(kind);
        } catch {
          // Not supported here.
        }
      }),
    );
  }

  const targets: Record<EncodeTarget, boolean> = { h264, h265, av1 };
  return {
    ...ADAPTERS.caps,
    encodeTargets: ADAPTERS.caps.encodeTargets.filter((t) => targets[t]),
    audio: {
      ...ADAPTERS.caps.audio,
      audioDecoderCodecs: audioDecoderCodecs.length > 0 ? audioDecoderCodecs : ["aac"],
      aacEncode,
      opusEncode,
      webAudio: typeof AudioContext === "function" || typeof OfflineAudioContext === "function",
    },
  };
}

// ---------------------------------------------------------------------------
// File probing (batch rows)

export interface VideoProbeRow {
  file: File;
  supported: boolean;
  skipReason: string;
  container: string;
  video: VideoTrackInfo | null;
  audio: AudioTrackInfo | null;
  durationUs: number;
}

/** Opens the file's container far enough to describe its tracks; a failure
 * becomes an unsupported row instead of rejecting the pick. */
export async function probeVideoFile(file: File): Promise<VideoProbeRow> {
  const empty: VideoProbeRow = {
    file,
    supported: false,
    skipReason: "读取失败",
    container: "",
    video: null,
    audio: null,
    durationUs: 0,
  };
  try {
    const head = new Uint8Array(await file.slice(0, 256).arrayBuffer());
    const container = detectContainer(file.name, head);
    const demuxer = container ? DEMUXERS.find((d) => d.container === container) : undefined;
    if (!demuxer) {
      return { ...empty, skipReason: "暂不支持该视频容器格式" };
    }
    const session = await demuxer.open(file);
    try {
      const info = session.info;
      const video = info.videoTracks[0] ?? null;
      if (!video) {
        return { ...empty, skipReason: "文件中没有视频轨道" };
      }
      return {
        file,
        supported: true,
        skipReason: "",
        container: container ?? "",
        video,
        audio: info.audioTracks[0] ?? null,
        durationUs: info.durationUs,
      };
    } finally {
      session.close();
    }
  } catch (err) {
    return { ...empty, skipReason: err instanceof Error ? err.message : "读取失败" };
  }
}

// ---------------------------------------------------------------------------
// Conversion entry (task-guarded)

export interface TranscodeRun {
  /** Resolves with the muxed MP4 blob and stats. */
  run(): Promise<{ blob: Blob; frames: number; durationUs: number }>;
  /** Aborts the run; the promise rejects with a Chinese AbortError. */
  cancel(): void;
}

/** Starts one conversion under the single-task guard. */
export function startTranscode(
  file: File,
  options: TranscodeOptions,
  onProgress?: (progress: TranscodeProgress) => void,
): TranscodeRun {
  const controller = beginTranscodeTask();
  const promise = transcodeVideo(
    { source: file, options, onProgress, signal: controller.signal },
    ADAPTERS,
  ).finally(() => endTranscodeTask());
  return {
    run: () => promise,
    cancel: () => cancelTranscodeTask(),
  };
}

export { TARGET_UNAVAILABLE_HINTS, TARGET_LABELS } from "./types";
export { describeCodecString } from "./core/codec";
export { isCancelError } from "./task";

export type { TranscodeOptions, TranscodeProgress, TranscodeCaps };
export type { AudioTrackInfo, VideoTrackInfo };
