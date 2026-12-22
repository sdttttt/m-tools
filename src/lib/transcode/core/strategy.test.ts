import { describe, expect, it } from "vitest";
import {
  detectContainer,
  extensionMatches,
  planTranscode,
  resolveDimensions,
  rotationFromMatrix,
  selectAudio,
  type AudioCaps,
  type TranscodeCaps,
} from "./strategy";
import type { AudioCodecKind, EncodeTarget } from "../types";
import type { AudioTrackInfo, VideoTrackInfo } from "./types";
import type { TranscodeOptions } from "../types";

const HEAD = (bytes: number[]): Uint8Array => new Uint8Array(bytes);
const ASCII = (text: string): Uint8Array => new Uint8Array([...text].map((c) => c.charCodeAt(0)));

const ftypHead = (): Uint8Array => {
  const bytes = new Uint8Array(12);
  bytes.set([0, 0, 0, 8], 0);
  bytes.set(ASCII("ftyp"), 4);
  return bytes;
};

const video = (over: Partial<VideoTrackInfo> = {}): VideoTrackInfo => ({
  track: 0,
  codec: "h264",
  codecString: "avc1.640028",
  width: 1920,
  height: 1080,
  fps: 30,
  frameCount: 300,
  durationUs: 10_000_000,
  ...over,
});

const audio = (over: Partial<AudioTrackInfo> = {}): AudioTrackInfo => ({
  track: 1,
  codec: "aac",
  description: new Uint8Array([0x12, 0x10]),
  sampleRate: 44_100,
  channels: 2,
  ...over,
});

const options = (over: Partial<TranscodeOptions> = {}): TranscodeOptions => ({
  target: "h264",
  quality: "balanced",
  keepAudio: true,
  ...over,
});

const fullAudioCaps: AudioCaps = {
  muxAudioCodecs: ["aac", "opus"],
  audioDecoderCodecs: ["aac", "mp3", "opus", "vorbis"],
  aacEncode: true,
  opusEncode: true,
  webAudio: true,
};

const fullCaps: TranscodeCaps = {
  containers: ["mp4", "avi", "flv", "mkv", "webm", "mpegps", "mpegts"],
  nativeVideo: ["h264", "hevc", "vp8", "vp9", "av1", "mjpeg"],
  wasmVideo: ["mpeg2", "mpeg4asp", "h263"],
  encodeTargets: ["h264", "h265", "av1"],
  audio: fullAudioCaps,
};

describe("detectContainer", () => {
  it("sniffs ISO-BMFF by box type", () => {
    expect(detectContainer("clip.mp4", ftypHead())).toBe("mp4");
    expect(detectContainer("clip.mov", ftypHead())).toBe("mp4");
  });

  it("sniffs RIFF/AVI, FLV, EBML, MPEG-TS/PS, ASF and RM", () => {
    const riff = new Uint8Array(16);
    riff.set(ASCII("RIFF"), 0);
    riff.set(ASCII("AVI "), 8);
    expect(detectContainer("a.avi", riff)).toBe("avi");
    expect(detectContainer("a.flv", ASCII("FLV\x01\x05"))).toBe("flv");
    const ebml = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]);
    expect(detectContainer("a.mkv", ebml)).toBe("mkv");
    expect(detectContainer("a.webm", ebml)).toBe("webm");
    const ts = new Uint8Array(400);
    ts[0] = 0x47;
    ts[188] = 0x47;
    ts[376] = 0x47;
    expect(detectContainer("a.ts", ts)).toBe("mpegts");
    expect(detectContainer("a.mpg", HEAD([0, 0, 1, 0xba, 0x44]))).toBe("mpegps");
    expect(detectContainer("a.wmv", HEAD([0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11]))).toBe(
      "asf",
    );
    expect(detectContainer("a.rm", ASCII(".RMF"))).toBe("rm");
  });

  it("falls back to the extension when the magic bytes are unusual", () => {
    const junk = HEAD([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(detectContainer("home-video.m4v", junk)).toBe("mp4");
    expect(detectContainer("home-video.avi", junk)).toBe("avi");
  });

  it("sniffs MPEG-TS within the 256-byte head window callers pass", () => {
    // The old third-sync check read index 376 — past the head callers
    // actually provide, so magic detection could never fire.
    const ts = new Uint8Array(256);
    ts[0] = 0x47;
    ts[188] = 0x47;
    expect(detectContainer("a.ts", ts)).toBe("mpegts");
    const short = new Uint8Array(64);
    short[0] = 0x47;
    // Too short for the sync pitch; an unknown extension gets no fallback.
    expect(detectContainer("a.dat", short)).toBeNull();
  });

  it("returns null for unknown files", () => {
    expect(detectContainer("photo.png", HEAD([0x89, 0x50, 0x4e, 0x47]))).toBeNull();
  });

  it("matches extensions per kind", () => {
    expect(extensionMatches("a.mov", ["mp4"])).toBe(true);
    expect(extensionMatches("a.mpeg", ["mpegps"])).toBe(true);
    expect(extensionMatches("a.mkv", ["webm"])).toBe(false);
  });
});

describe("selectAudio", () => {
  it("passes AAC through untouched", () => {
    expect(selectAudio(audio(), true, fullAudioCaps)).toEqual({ strategy: "passthrough" });
  });

  it("re-encodes other decodable codecs", () => {
    const mp3 = audio({ codec: "mp3" });
    expect(selectAudio(mp3, true, fullAudioCaps)).toEqual({ strategy: "reencode" });
  });

  it("re-encodes to opus when aac encoding is missing", () => {
    const caps = { ...fullAudioCaps, aacEncode: false };
    const mp3 = audio({ codec: "mp3" });
    expect(selectAudio(mp3, true, caps)).toEqual({ strategy: "reencode" });
  });

  it("falls back to WebAudio when AudioDecoder lacks the codec", () => {
    const caps = { ...fullAudioCaps, audioDecoderCodecs: ["aac"] as AudioCodecKind[] };
    const vorbis = audio({ codec: "vorbis" });
    expect(selectAudio(vorbis, true, caps)).toEqual({ strategy: "fallback" });
  });

  it("drops undecodable codecs with a Chinese reason", () => {
    const plan = selectAudio(audio({ codec: "ac3" }), true, fullAudioCaps);
    expect(plan.strategy).toBe("drop");
    expect(plan.reason).toContain("AC-3");
  });

  it("drops when the user asked for no audio", () => {
    expect(selectAudio(audio(), false, fullAudioCaps)).toEqual({
      strategy: "drop",
      reason: "已按要求丢弃音轨",
    });
  });

  it("drops silently when there is no audio track", () => {
    expect(selectAudio(null, true, fullAudioCaps)).toEqual({ strategy: "drop" });
  });
});

describe("resolveDimensions", () => {
  it("keeps the source size without a cap", () => {
    expect(resolveDimensions(1920, 1080)).toEqual({ width: 1920, height: 1080 });
  });

  it("never upscales and aligns to even values", () => {
    expect(resolveDimensions(640, 360, 1080)).toEqual({ width: 640, height: 360 });
    expect(resolveDimensions(1919, 1079, undefined)).toEqual({ width: 1918, height: 1078 });
    expect(resolveDimensions(1920, 2160, 1080)).toEqual({ width: 960, height: 1080 });
    expect(resolveDimensions(1279, 719, 720)).toEqual({ width: 1278, height: 718 });
  });
});

describe("planTranscode", () => {
  it("plans a plain MP4 → H.264 conversion with passthrough audio", () => {
    const result = planTranscode(video(), audio(), "mp4", options(), fullCaps);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.videoKind).toBe("h264");
    expect(result.plan.dimensions).toEqual({ width: 1920, height: 1080 });
    expect(result.plan.audio).toEqual({ strategy: "passthrough" });
    expect(result.plan.audioTrack).toBe(1);
  });

  it("rejects unknown containers", () => {
    const result = planTranscode(video(), audio(), "rm", options(), fullCaps);
    expect(result).toEqual({ ok: false, error: "暂不支持该视频容器格式" });
  });

  it("rejects undecodable codecs with the codec label", () => {
    const result = planTranscode(video({ codec: "mpeg2" }), null, "mp4", options(), {
      ...fullCaps,
      wasmVideo: [],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("MPEG-2");
  });

  it("rejects unavailable encode targets", () => {
    const result = planTranscode(video(), audio(), "mp4", options({ target: "av1" }), {
      ...fullCaps,
      encodeTargets: ["h264"],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("AV1");
  });

  it("rejects a null target with a Chinese error instead of crashing", () => {
    const result = planTranscode(
      video(),
      audio(),
      "mp4",
      options({ target: null as unknown as EncodeTarget }),
      fullCaps,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("无法编码");
  });

  it("nulls the audio track when dropped", () => {
    const result = planTranscode(video(), audio(), "mp4", options({ keepAudio: false }), fullCaps);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.audioTrack).toBeNull();
  });
});

describe("rotationFromMatrix", () => {
  it("reads the standard mp4 rotation matrices", () => {
    // [a b u c d v tx ty w] — the linear part decides the display rotation.
    expect(rotationFromMatrix([1, 0, 0, 0, 1, 0, 0, 0, 1])).toBe(0);
    expect(rotationFromMatrix([0, 1, 0, -1, 0, 0, 1080, 0, 1])).toBe(90);
    expect(rotationFromMatrix([-1, 0, 0, 0, -1, 0, 1920, 1080, 1])).toBe(180);
    expect(rotationFromMatrix([0, -1, 0, 1, 0, 0, 0, 1920, 1])).toBe(270);
  });

  it("treats missing, truncated and degenerate matrices as upright", () => {
    expect(rotationFromMatrix(undefined)).toBe(0);
    expect(rotationFromMatrix([])).toBe(0);
    expect(rotationFromMatrix([0, 0, 0, 0, 0, 0, 0, 0, 1])).toBe(0);
    expect(rotationFromMatrix([5, 0, 0, 0, 5, 0, 0, 0, 1])).toBe(0);
  });
});
