import { describe, expect, it } from "vitest";
import {
  transcodeVideo,
  createSampleNormalizer,
  FrameChannel,
  type TranscodeAdapters,
} from "./pipeline";
import type { DemuxerAdapter, DemuxSession } from "./demuxer";
import type { VideoDecoderAdapter } from "./decoder";
import type { VideoEncoderAdapter } from "./encoder";
import type { MuxerAdapter } from "./muxer";
import type { AudioPipeAdapter } from "./audio";
import type { DecoderConfigData, DecodedFrame, EncodedSample, Source } from "./types";
import { asBlobPart } from "./types";
import type { TranscodeCaps } from "./strategy";

// ---------------------------------------------------------------------------
// Fakes: an in-memory demux/decode/encode/mux stack, enough to exercise the
// whole orchestration (ordering, cancellation, frame accounting) in node.

const FRAME_COUNT = 10;
const FRAME_US = 33_333;

let frameSeq = 0;
const frameLog = { created: 0, closed: 0 };

function makeFrame(timestampUs: number): DecodedFrame {
  frameLog.created++;
  const resource = { id: ++frameSeq };
  return {
    resource,
    timestampUs,
    durationUs: FRAME_US,
    width: 320,
    height: 240,
    close: () => {
      frameLog.closed++;
    },
  };
}

function fakeSource(name = "clip.mp4", bytes?: Uint8Array): Source {
  const head = bytes ?? new Uint8Array([0, 0, 0, 8, 102, 116, 121, 112]);
  return {
    name,
    size: 12_345,
    slice: () => new Blob([asBlobPart(head)]),
  };
}

function makeEncoded(i: number): EncodedSample {
  return {
    data: new Uint8Array([i % 256]),
    type: "key",
    timestampUs: i * FRAME_US,
    durationUs: FRAME_US,
  };
}

const session: DemuxSession = {
  info: {
    container: "mp4",
    durationUs: FRAME_COUNT * FRAME_US,
    videoTracks: [
      {
        track: 0,
        codec: "h264",
        codecString: "avc1.640028",
        width: 320,
        height: 240,
        fps: 30,
        frameCount: FRAME_COUNT,
        durationUs: FRAME_COUNT * FRAME_US,
      },
    ],
    audioTracks: [
      {
        track: 1,
        codec: "aac",
        description: new Uint8Array([0x12, 0x10]),
        sampleRate: 44_100,
        channels: 2,
      },
    ],
  },
  async *videoChunks(track: number): AsyncGenerator<EncodedSample> {
    if (track !== 0) return;
    for (let i = 0; i < FRAME_COUNT; i++) yield makeEncoded(i);
  },
  async *audioChunks(): AsyncGenerator<EncodedSample> {
    yield { data: new Uint8Array([1]), type: "key", timestampUs: 0, durationUs: 23_000 };
    yield { data: new Uint8Array([2]), type: "key", timestampUs: 23_000, durationUs: 23_000 };
  },
  decoderConfig(): DecoderConfigData | null {
    return { codec: "avc1.640028" };
  },
  close: () => {},
};

const demuxer: DemuxerAdapter = {
  container: "mp4",
  canHandle: () => true,
  open: async () => session,
};

const decoder: VideoDecoderAdapter = {
  kinds: ["h264"],
  probe: async () => true,
  async decode(chunks, _config, out, signal) {
    for await (const chunk of chunks) {
      signal.throwIfAborted();
      out(makeFrame(chunk.timestampUs));
    }
  },
};

function makeEncoder(failAfter?: number): VideoEncoderAdapter & { seen: DecodedFrame[] } {
  const seen: DecodedFrame[] = [];
  return {
    seen,
    target: "h264",
    pick: async () => ({
      codecString: "avc1.640028",
      bitrateBps: 1_000_000,
      width: 320,
      height: 240,
      gopFrames: 240,
      expectedFrames: FRAME_COUNT,
      frameDurationUs: FRAME_US,
    }),
    async encode(frames, pick, hooks) {
      let index = 0;
      for await (const frame of frames) {
        hooks.signal.throwIfAborted();
        seen.push(frame);
        frame.close();
        hooks.onSample(
          {
            data: new Uint8Array([index]),
            type: "key",
            timestampUs: frame.timestampUs,
            durationUs: frame.durationUs,
          },
          { description: new Uint8Array([1, 2, 3]) },
        );
        index++;
        hooks.onLocalProgress(index / Math.max(1, pick.expectedFrames));
        if (failAfter != null && index >= failAfter) {
          hooks.signal.throwIfAborted();
          throw new Error("编码器测试故障");
        }
      }
      return { frames: index };
    },
  };
}

interface MuxRecord {
  video: number[];
  audio: number[];
  audioTs: number[];
  videoConfig?: Record<string, unknown>;
  audioConfig?: Record<string, unknown>;
}

function makeMuxer(record: MuxRecord): MuxerAdapter {
  return {
    addVideo: (config) => {
      record.videoConfig = { ...config };
    },
    addAudio: (config) => {
      record.audioConfig = { ...config };
    },
    addVideoSample: (sample) => {
      record.video.push(sample.data[0] ?? -1);
    },
    addAudioSample: (sample) => {
      record.audio.push(sample.data[0] ?? -1);
      record.audioTs.push(sample.timestampUs);
    },
    finalize: async () => new Blob([JSON.stringify(record)]),
    abort: () => {},
  };
}

const passthroughPipe: AudioPipeAdapter = {
  strategy: "passthrough",
  prepare: async () => ({
    codecId: "aac",
    sampleRate: 44_100,
    channels: 2,
    description: new Uint8Array([0x12, 0x10]),
  }),
  transform: (chunks) => chunks,
};

const caps: TranscodeCaps = {
  containers: ["mp4"],
  nativeVideo: ["h264"],
  wasmVideo: [],
  encodeTargets: ["h264", "h265", "av1"],
  audio: {
    muxAudioCodecs: ["aac", "opus"],
    audioDecoderCodecs: ["aac"],
    aacEncode: true,
    opusEncode: true,
    webAudio: true,
  },
};

function makeAdapters(encoder: VideoEncoderAdapter): TranscodeAdapters {
  return {
    demuxers: [demuxer],
    decoders: [decoder],
    encoders: [encoder],
    muxer: () => makeMuxer(muxRecord),
    audioPipe: () => passthroughPipe,
    caps,
  };
}

const muxRecord: MuxRecord = { video: [], audio: [], audioTs: [] };
const options = { target: "h264" as const, quality: "balanced" as const, keepAudio: true };

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe("transcodeVideo orchestration", () => {
  it("runs the full pipeline and muxes every frame and audio sample", async () => {
    frameLog.created = 0;
    frameLog.closed = 0;
    muxRecord.video = [];
    muxRecord.audio = [];
    muxRecord.audioTs = [];
    const encoder = makeEncoder();
    const progress: number[] = [];
    const controller = new AbortController();

    const result = await transcodeVideo(
      {
        source: fakeSource(),
        options,
        onProgress: (p) => progress.push(p.value),
        signal: controller.signal,
      },
      makeAdapters(encoder),
    );

    expect(result.frames).toBe(FRAME_COUNT);
    expect(result.filename).toBe("clip.mp4");
    expect(muxRecord.video).toEqual(Array.from({ length: FRAME_COUNT }, (_, i) => i));
    expect(muxRecord.audio).toEqual([1, 2]);
    // 音轨时间线独立归一（0 起点单调），不被视频状态串扰。
    expect(muxRecord.audioTs).toEqual([0, 23_000]);
    expect(muxRecord.videoConfig).toMatchObject({
      codecId: "avc",
      width: 320,
      height: 240,
      frameRate: 30,
    });
    expect(progress[0]).toBeLessThanOrEqual(10);
    expect(progress[progress.length - 1]).toBe(100);
    expect(progress).toContain(50);
    // Every frame the decoder created was closed by the encoder.
    expect(frameLog.created).toBe(FRAME_COUNT);
    expect(frameLog.closed).toBe(FRAME_COUNT);
    await settle();
    expect(frameLog.closed).toBe(frameLog.created);
  });

  it("omits the muxer frameRate hint for fractional sources (NTSC 29.97)", async () => {
    muxRecord.video = [];
    const fractional: DemuxerAdapter = {
      container: "mp4",
      canHandle: () => true,
      open: async () => ({
        ...session,
        info: {
          ...session.info,
          videoTracks: [{ ...session.info.videoTracks[0]!, fps: 29.920212765957448 }],
        },
      }),
    };
    const adapters = { ...makeAdapters(makeEncoder()), demuxers: [fractional] };
    const result = await transcodeVideo(
      { source: fakeSource(), options, signal: new AbortController().signal },
      adapters,
    );
    expect(result.frames).toBe(FRAME_COUNT);
    expect(muxRecord.videoConfig).toMatchObject({ width: 320, height: 240 });
    expect(muxRecord.videoConfig?.frameRate).toBeUndefined();
  });

  it("reconstructs DTS for B-frame encoder output (decode order)", async () => {
    muxRecord.video = [];
    const encoder = makeEncoder();
    // 使输出为解码序（I P B B）：时间戳回跳一次。
    const ctsSequence = [0, 66_666, 33_333, 99_999];
    let index = 0;
    encoder.encode = async (frames, picked, hooks) => {
      let emitted = 0;
      for await (const frame of frames) {
        hooks.signal.throwIfAborted();
        frame.close();
        if (emitted >= ctsSequence.length) continue;
        const cts = ctsSequence[emitted]!;
        hooks.onSample(
          {
            data: new Uint8Array([emitted]),
            type: emitted === 0 ? "key" : "delta",
            timestampUs: cts,
            dtsUs: cts,
            durationUs: FRAME_US,
          },
          { description: new Uint8Array([9]) },
        );
        emitted++;
      }
      return { frames: emitted };
    };
    const adapters = makeAdapters(encoder);
    const result = await transcodeVideo(
      { source: fakeSource(), options, signal: new AbortController().signal },
      adapters,
    );
    expect(result.frames).toBe(4);
    // 管线不再钳位视频 PTS：解码序原样进封装，显示序由 DTS/组合偏移表达。
    expect(muxRecord.video).toEqual([0, 1, 2, 3]);
  });

  it("rejects unknown containers before opening the demuxer", async () => {
    const adapters = makeAdapters(makeEncoder());
    const pngHead = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    await expect(
      transcodeVideo(
        { source: fakeSource("photo.png", pngHead), options, signal: new AbortController().signal },
        adapters,
      ),
    ).rejects.toThrow("暂不支持该视频容器格式");
  });

  it("rejects with the planner's Chinese reason when the target is unavailable", async () => {
    const adapters = makeAdapters(makeEncoder());
    adapters.caps = { ...caps, encodeTargets: [] };
    await expect(
      transcodeVideo(
        { source: fakeSource(), options, signal: new AbortController().signal },
        adapters,
      ),
    ).rejects.toThrow("无法编码");
  });

  it("rejects when the encoder probe finds no codec", async () => {
    const encoder = makeEncoder();
    encoder.pick = async () => null;
    await expect(
      transcodeVideo(
        { source: fakeSource(), options, signal: new AbortController().signal },
        makeAdapters(encoder),
      ),
    ).rejects.toThrow("缺少可用编码器");
  });

  it("closes every frame when the encoder fails mid-run", async () => {
    frameLog.created = 0;
    frameLog.closed = 0;
    const encoder = makeEncoder(3);
    await expect(
      transcodeVideo(
        { source: fakeSource(), options, signal: new AbortController().signal },
        makeAdapters(encoder),
      ),
    ).rejects.toThrow("编码器测试故障");
    await settle();
    expect(frameLog.created).toBeGreaterThan(0);
    expect(frameLog.closed).toBe(frameLog.created);
  });

  it("propagates cancellation and still closes all frames", async () => {
    frameLog.created = 0;
    frameLog.closed = 0;
    const controller = new AbortController();
    const encoder = makeEncoder();
    const run = transcodeVideo(
      { source: fakeSource(), options, signal: controller.signal },
      makeAdapters(encoder),
    );
    controller.abort(new DOMException("转码已取消", "AbortError"));
    await expect(run).rejects.toThrow();
    await settle();
    expect(frameLog.closed).toBe(frameLog.created);
  });
});

describe("createSampleNormalizer", () => {
  it("rebases to zero, keeps monotonic order and fills durations", () => {
    const normalize = createSampleNormalizer(30);
    const a = normalize.normalize({
      data: new Uint8Array(1),
      type: "key",
      timestampUs: 1_000,
      durationUs: 0,
    });
    const b = normalize.normalize({
      data: new Uint8Array(1),
      type: "key",
      timestampUs: 34_000,
      durationUs: 0,
    });
    const c = normalize.normalize({
      data: new Uint8Array(1),
      type: "key",
      timestampUs: 30_000,
      durationUs: 0,
    });
    expect(a.timestampUs).toBe(0);
    expect(b.timestampUs).toBe(33_000);
    // Out-of-order sample clamps to the previous timestamp.
    expect(c.timestampUs).toBe(33_000);
  });

  it("keeps dts for the composition offset and rebases it too", () => {
    const normalize = createSampleNormalizer(0);
    const out = normalize.normalize({
      data: new Uint8Array(1),
      type: "key",
      timestampUs: 5_000,
      dtsUs: 3_000,
      durationUs: 33_333,
    });
    expect(out.timestampUs).toBe(0);
    expect(out.dtsUs).toBe(0);
    expect(out.durationUs).toBe(33_333);
  });
});

describe("FrameChannel", () => {
  it("blocks the producer at the high-water mark until the consumer drains", async () => {
    frameLog.closed = 0;
    const channel = new FrameChannel(2);
    await channel.push(makeFrame(0));
    await channel.push(makeFrame(33_333));
    let pushed = false;
    const third = channel.push(makeFrame(66_666)).then(() => {
      pushed = true;
    });
    await settle();
    expect(pushed).toBe(false);

    const iterator = channel.drain();
    const first = await iterator.next();
    expect(first.value?.timestampUs).toBe(0);
    await third;
    expect(pushed).toBe(true);

    channel.end();
    const rest = await iterator.next();
    expect(rest.value?.timestampUs).toBe(33_333);
    expect((await iterator.next()).value?.timestampUs).toBe(66_666);
    expect((await iterator.next()).done).toBe(true);
  });

  it("closes queued and in-flight frames on abortPending", async () => {
    frameLog.closed = 0;
    const channel = new FrameChannel(1);
    await channel.push(makeFrame(0));
    let settled = false;
    const blocked = channel.push(makeFrame(1)).then(() => {
      settled = true;
    });
    await settle();
    expect(settled).toBe(false);
    channel.abortPending();
    await blocked;
    expect(settled).toBe(true);
    // Queued frame closed by abortPending; the in-flight one by push itself.
    expect(frameLog.closed).toBe(2);
  });

  it("wakes a blocked producer on fail and reports the error to the consumer", async () => {
    frameLog.closed = 0;
    const channel = new FrameChannel(1);
    await channel.push(makeFrame(0));
    const blocked = channel.push(makeFrame(33_333));
    const iterator = channel.drain();
    expect((await iterator.next()).done).toBe(false);
    channel.fail(new Error("测试故障"));
    // Buffered frames still drain first (encode what was decoded), then
    // the consumer sees the decoder's failure.
    expect((await iterator.next()).done).toBe(false);
    await expect(iterator.next()).rejects.toThrow("测试故障");
    await blocked;
  });
});
