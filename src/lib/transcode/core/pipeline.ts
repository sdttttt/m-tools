// The orchestration heart: wires the abstract adapters into the running
// pipeline (sniff → open → plan → probe → decode → encode → mux) without
// knowing any concrete implementation. Adapters are injected, so the whole
// orchestration runs under vitest with fake adapters.

import type { TranscodeOptions, TranscodeProgress } from "../types";
import type { DemuxerAdapter } from "./demuxer";
import type { VideoDecoderAdapter } from "./decoder";
import type { VideoEncoderAdapter } from "./encoder";
import type { MuxerAdapter } from "./muxer";
import type { AudioPipeAdapter } from "./audio";
import { detectContainer, planTranscode, type TranscodeCaps } from "./strategy";
import { makeProgress } from "./progress";
import type {
  AudioTrackConfig,
  AudioTrackInfo,
  DecodedFrame,
  EncodedSample,
  Source,
} from "./types";

/** Everything the pipeline needs from the implementation layer. */
export interface TranscodeAdapters {
  demuxers: readonly DemuxerAdapter[];
  decoders: readonly VideoDecoderAdapter[];
  encoders: readonly VideoEncoderAdapter[];
  muxer(): MuxerAdapter;
  /** Returns the pipe for the chosen strategy, or null (audio dropped). */
  audioPipe(
    strategy: "passthrough" | "reencode" | "fallback",
    source: AudioTrackInfo,
  ): AudioPipeAdapter | null;
  /** Static capability description the planner decides against. */
  caps: TranscodeCaps;
}

export interface TranscodeInput {
  source: Source;
  options: TranscodeOptions;
  onProgress?(progress: TranscodeProgress): void;
  signal: AbortSignal;
}

export interface TranscodeResult {
  blob: Blob;
  frames: number;
  durationUs: number;
  /** File name suggestion: source stem + .mp4. */
  filename: string;
}

const HEAD_BYTES = 256;

export async function transcodeVideo(
  input: TranscodeInput,
  adapters: TranscodeAdapters,
): Promise<TranscodeResult> {
  const { source, options, onProgress, signal } = input;

  // 0. Container sniff.
  const head = new Uint8Array(await source.slice(0, HEAD_BYTES).arrayBuffer());
  const container = detectContainer(source.name, head);
  if (!container || !adapters.demuxers.some((d) => d.container === container)) {
    throw new Error("暂不支持该视频容器格式（支持 MP4 / MOV / M4V / 3GP 等）");
  }
  const demuxer = adapters.demuxers.find((d) => d.container === container)!;

  // 1. Open + plan.
  onProgress?.(makeProgress("demux", 0.2));
  const session = await demuxer.open(source);
  try {
    const info = session.info;
    const video = info.videoTracks[0];
    if (!video) throw new Error("文件中没有视频轨道");
    const audio = info.audioTracks[0] ?? null;
    const planned = planTranscode(video, audio, container, options, adapters.caps);
    if (!planned.ok) throw new Error(planned.error);
    const plan = planned.plan;
    onProgress?.(makeProgress("demux", 1));

    // 2. Pick the encoder (codec string + scaled dimensions + bitrate).
    const encoder = adapters.encoders.find((e) => e.target === options.target);
    if (!encoder) throw new Error("当前浏览器无法编码所选目标格式");
    const pick = await encoder.pick({
      width: video.width,
      height: video.height,
      fps: video.fps,
      quality: options.quality,
      maxHeight: options.maxHeight,
      rotationDeg: video.rotationDeg,
    });
    if (!pick) throw new Error("当前浏览器无法编码所选目标格式（缺少可用编码器）");
    // The pipeline owns the frame count; the encoder only maps progress.
    pick.expectedFrames = video.frameCount;

    // 3. Wire the muxer. mp4-muxer's frameRate hint must be a positive
    // integer; fractional sources (NTSC 29.97…) omit it and rely on the
    // per-sample durations the normalizer fills from the real rate.
    const muxer = adapters.muxer();
    muxer.addVideo({
      codecId: plan.target === "h264" ? "avc" : plan.target === "h265" ? "hevc" : "av1",
      codecString: pick.codecString,
      width: pick.width,
      height: pick.height,
      frameRate: Number.isInteger(video.fps) && video.fps > 0 ? video.fps : undefined,
    });

    // 4. Audio pipe (passthrough/reencode/fallback), if planned. prepare()
    // resolves the muxer track config first (the fallback decodes the whole
    // stream there); a null config means the audio is dropped.
    const audioInfo = plan.audioTrack != null ? audio : null;
    const pipe =
      plan.audio.strategy !== "drop" && audioInfo && plan.audioTrack != null
        ? adapters.audioPipe(plan.audio.strategy, audioInfo)
        : null;
    let audioConfig: AudioTrackConfig | null = null;
    if (pipe && audioInfo && plan.audioTrack != null) {
      audioConfig = await pipe.prepare(session.audioChunks(plan.audioTrack), audioInfo, signal);
      if (audioConfig) muxer.addAudio(audioConfig);
    }

    // 5. Decode → encode, samples normalized on the way to the muxer.
    const decoder = adapters.decoders.find((d) => d.kinds.includes(plan.videoKind));
    if (!decoder) throw new Error("当前浏览器无法解码该视频编码格式");
    const config = session.decoderConfig(plan.videoTrack) ?? { codec: video.codecString ?? "" };
    // 独立的视频/音频归一化器：共享实例会让音轨时间线被视频状态串扰。
    // 视频不钳位单调——B 帧的解码序时间戳回跳是合法信息，由 DTS/组合
    // 偏移承载显示序。
    const videoNormalizer = createSampleNormalizer(video.fps, { monotonic: false });
    const audioNormalizer = createSampleNormalizer(0);

    let framesDone = 0;
    const channel = new FrameChannel();
    const decoding = decoder
      .decode(session.videoChunks(plan.videoTrack), config, (frame) => channel.push(frame), signal)
      .then(
        () => channel.end(),
        (err) => channel.fail(err),
      );
    try {
      const result = await encoder.encode(channel.drain(), pick, {
        onSample: (sample, meta) => {
          muxer.addVideoSample(videoNormalizer.normalize(sample), meta ?? undefined);
        },
        onLocalProgress: (local) => onProgress?.(makeProgress("transcode", local)),
        signal,
      });
      await decoding;
      framesDone = result.frames;
    } catch (err) {
      channel.abortPending();
      throw err;
    }
    if (framesDone === 0) throw new Error("没有可转换的视频帧");

    // 6. Audio through its pipe. mp4-muxer's in-memory fast start tolerates
    // per-track arrival order, so audio after video is fine.
    if (pipe && audioConfig && plan.audioTrack != null) {
      let metaSent = false;
      for await (const sample of pipe.transform(session.audioChunks(plan.audioTrack), signal)) {
        signal.throwIfAborted();
        muxer.addAudioSample(
          audioNormalizer.normalize(sample),
          metaSent ? undefined : { description: audioConfig.description },
        );
        metaSent = true;
      }
    }

    // 7. Finalize.
    onProgress?.(makeProgress("mux", 0.3));
    const blob = await muxer.finalize();
    onProgress?.(makeProgress("mux", 1));
    return {
      blob,
      frames: framesDone,
      durationUs: info.durationUs,
      filename: `${stemOf(source.name)}.mp4`,
    };
  } finally {
    session.close();
  }
}

/** Async frame queue between the decoder callback and the encoder iterable.
 * Bounded at `highWater`: the producer's push blocks once the consumer is
 * that far behind, so a fast hardware decoder cannot buffer an unbounded
 * backlog of frames ahead of a slow encoder (each 1080p VideoFrame is
 * megabytes — hundreds of queued frames OOM the tab on long videos).
 * `abortPending` closes unconsumed frames when either side fails. */
export class FrameChannel {
  private frames: DecodedFrame[] = [];
  private failure: unknown = null;
  private finished = false;
  private consumerWake: (() => void) | null = null;
  private producerWake: (() => void) | null = null;

  constructor(private readonly highWater = 16) {}

  /** Producer side. Resolves once the frame is buffered (after waiting for
   * the consumer when the queue is full); closes the frame instead when the
   * channel finished (abort/failure) while the push was waiting. */
  async push(frame: DecodedFrame): Promise<void> {
    while (this.frames.length >= this.highWater && !this.finished) {
      await new Promise<void>((resolve) => {
        this.producerWake = resolve;
      });
    }
    if (this.finished) {
      frame.close();
      return;
    }
    this.frames.push(frame);
    this.consumerWake?.();
    this.consumerWake = null;
  }

  end(): void {
    this.finished = true;
    this.wakeAll();
  }

  fail(err: unknown): void {
    this.failure = err;
    this.finished = true;
    this.wakeAll();
  }

  abortPending(): void {
    for (const frame of this.frames.splice(0)) frame.close();
    this.finished = true;
    this.wakeAll();
  }

  async *drain(): AsyncGenerator<DecodedFrame> {
    for (;;) {
      while (this.frames.length > 0) {
        const frame = this.frames.shift()!;
        // One frame consumed — let a blocked producer resume.
        this.producerWake?.();
        this.producerWake = null;
        yield frame;
      }
      if (this.finished) {
        if (this.failure) throw this.failure;
        return;
      }
      await new Promise<void>((resolve) => {
        this.consumerWake = resolve;
      });
    }
  }

  private wakeAll(): void {
    this.consumerWake?.();
    this.consumerWake = null;
    this.producerWake?.();
    this.producerWake = null;
  }
}

/** Timestamp sanitation between adapters and the muxer: rebase to zero,
 * optionally enforce monotonic presentation timestamps (audio; video with
 * B-frames must keep the natural decode-order dips), fill missing
 * durations (constant-rate fallback), keep B-frame dts for the
 * composition offset. One instance per stream; call in stream order. */
export function createSampleNormalizer(
  sourceRate: number,
  opts?: { monotonic?: boolean },
): {
  normalize(sample: EncodedSample): EncodedSample;
} {
  let base: number | null = null;
  let prevTs = 0;
  let lastDelta = 0;
  const frameUs = sourceRate > 0 ? Math.round(1e6 / sourceRate) : 0;
  return {
    normalize(sample: EncodedSample): EncodedSample {
      let ts = Number.isFinite(sample.timestampUs) ? Math.max(0, sample.timestampUs) : 0;
      if (base == null) base = ts;
      ts -= base;
      if (opts?.monotonic !== false && ts < prevTs) ts = prevTs;

      let duration = sample.durationUs > 0 ? sample.durationUs : 0;
      if (duration === 0) duration = lastDelta > 0 ? lastDelta : frameUs;
      lastDelta = duration > 0 ? duration : lastDelta;

      const dts = sample.dtsUs != null ? Math.max(0, sample.dtsUs - (base ?? 0)) : ts;
      prevTs = ts;
      return {
        data: sample.data,
        type: sample.type,
        timestampUs: ts,
        dtsUs: dts,
        durationUs: duration,
      };
    },
  };
}

function stemOf(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name;
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(0, dot) : base;
}
