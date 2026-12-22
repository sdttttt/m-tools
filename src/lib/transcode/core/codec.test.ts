import { describe, expect, it } from "vitest";
import {
  av1CodecString,
  av1LevelFor,
  describeCodecString,
  h264CodecString,
  h264LevelFor,
  hevcCodecString,
  hevcLevelFor,
  muxCodecIdFor,
  probeSequenceFor,
} from "./codec";

describe("h264LevelFor", () => {
  it("maps classic resolutions to their canonical levels", () => {
    expect(h264LevelFor(1280, 720, 30)).toBe("3.1");
    expect(h264LevelFor(1920, 1080, 30)).toBe("4.0");
    expect(h264LevelFor(1920, 1080, 60)).toBe("4.2");
    expect(h264LevelFor(3840, 2160, 30)).toBe("5.1");
  });

  it("falls back to the top level for oversized pictures", () => {
    expect(h264LevelFor(7680, 4320, 60)).toBe("5.2");
  });

  it("defaults the frame rate when unknown", () => {
    expect(h264LevelFor(1920, 1080, 0)).toBe("4.0");
  });
});

describe("h264CodecString", () => {
  it("builds avc1 strings from profile and level", () => {
    expect(h264CodecString("high", "4.0")).toBe("avc1.640028");
    expect(h264CodecString("main", "4.0")).toBe("avc1.4D0028");
    expect(h264CodecString("baseline", "3.1")).toBe("avc1.42001F");
    expect(h264CodecString("baseline", "4.0")).toBe("avc1.420028");
    expect(h264CodecString("high", "5.1")).toBe("avc1.640033");
  });

  it("orders candidates high → main → baseline at the computed level", () => {
    const seq = probeSequenceFor("h264", 1920, 1080, 30);
    expect(seq).toEqual(["avc1.640028", "avc1.4D0028", "avc1.420028"]);
  });
});

describe("hevcLevelFor", () => {
  it("maps sizes and rates to level ids", () => {
    expect(hevcLevelFor(1280, 720, 30)).toBe(93);
    expect(hevcLevelFor(1920, 1080, 30)).toBe(120);
    // 1080p60 fits level 4.1's luma sample rate (140,328,960).
    expect(hevcLevelFor(1920, 1080, 60)).toBe(123);
    expect(hevcLevelFor(3840, 2160, 30)).toBe(153);
  });

  it("builds hev1 strings", () => {
    expect(hevcCodecString(120)).toBe("hev1.1.6.L120.B0");
    expect(probeSequenceFor("h265", 1920, 1080, 30)).toEqual(["hev1.1.6.L120.B0"]);
  });
});

describe("av1LevelFor", () => {
  it("uses conservative level classes", () => {
    expect(av1LevelFor(1280, 720, 30)).toBe("08");
    expect(av1LevelFor(1920, 1080, 30)).toBe("08");
    // 60 fps doubles the effective pixel count → next level class.
    expect(av1LevelFor(1920, 1080, 60)).toBe("12");
    expect(av1LevelFor(2560, 1440, 30)).toBe("12");
    expect(av1LevelFor(3840, 2160, 30)).toBe("13");
  });

  it("builds av01 strings", () => {
    expect(av1CodecString("08")).toBe("av01.0.08M.08");
    expect(probeSequenceFor("av1", 1920, 1080, 30)).toEqual(["av01.0.08M.08"]);
  });
});

describe("describeCodecString", () => {
  it("describes avc1 profile and level", () => {
    expect(describeCodecString("avc1.640028")).toBe("H.264 High@4.0");
    expect(describeCodecString("avc1.42001F")).toBe("H.264 Baseline@3.1");
  });

  it("describes hev1 and av01 levels", () => {
    expect(describeCodecString("hev1.1.6.L120.B0")).toBe("H.265 Main@4.0");
    expect(describeCodecString("av01.0.08M.08")).toBe("AV1 Main@4.0");
  });

  it("passes unknown strings through", () => {
    expect(describeCodecString("vp09.00.10.08")).toBe("vp09.00.10.08");
  });
});

describe("muxCodecIdFor", () => {
  it("maps targets to muxer codec ids", () => {
    expect(muxCodecIdFor("h264")).toBe("avc");
    expect(muxCodecIdFor("h265")).toBe("hevc");
    expect(muxCodecIdFor("av1")).toBe("av1");
  });
});
