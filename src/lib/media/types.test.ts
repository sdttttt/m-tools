import { describe, expect, it } from "vitest";
import {
  clampPreviewRequest,
  clampThumbParams,
  normalizeGifRequest,
  QUALITY_PROFILES,
} from "./types";
import type { GifRequest } from "./types";

const REQ: GifRequest = {
  startSec: 0,
  durationSec: 10,
  fps: 12,
  maxWidth: 320,
  quality: "balanced",
};

describe("normalizeGifRequest", () => {
  it("applies the desktop defaults", () => {
    const n = normalizeGifRequest(
      { startSec: 0, durationSec: 10, fps: 0, maxWidth: 0, quality: "compact" },
      { fps: 0, width: 0 },
    );
    expect(n.fps).toBe(8);
    expect(n.maxWidth).toBe(240);
  });

  it("clamps fps and width to the accepted ranges", () => {
    const low = normalizeGifRequest({ ...REQ, fps: 3, maxWidth: 50 }, { fps: 0, width: 0 });
    expect(low.fps).toBe(5);
    expect(low.maxWidth).toBe(100);
    const high = normalizeGifRequest({ ...REQ, fps: 60, maxWidth: 4000 }, { fps: 0, width: 0 });
    expect(high.fps).toBe(30);
    expect(high.maxWidth).toBe(1920);
  });

  it("never exceeds the source fps (duplicated frames only grow the file)", () => {
    expect(normalizeGifRequest(REQ, { fps: 12, width: 0 }).fps).toBe(12);
    expect(normalizeGifRequest({ ...REQ, fps: 30 }, { fps: 15, width: 0 }).fps).toBe(15);
    // a source fps below the floor still yields the floor, like max(5, int)
    expect(normalizeGifRequest({ ...REQ, fps: 30 }, { fps: 3, width: 0 }).fps).toBe(5);
    // fractional source fps is floored like Go's int conversion
    expect(normalizeGifRequest({ ...REQ, fps: 30 }, { fps: 12.9, width: 0 }).fps).toBe(12);
    expect(normalizeGifRequest(REQ, { fps: 0, width: 0 }).fps).toBe(12);
  });

  it("never exceeds the source width (no upscaling)", () => {
    expect(normalizeGifRequest(REQ, { fps: 0, width: 200 }).maxWidth).toBe(200);
    expect(normalizeGifRequest(REQ, { fps: 0, width: 0 }).maxWidth).toBe(320);
  });

  it("clamps negative trim values to zero", () => {
    const n = normalizeGifRequest({ ...REQ, startSec: -1, durationSec: -5 }, { fps: 0, width: 0 });
    expect(n.startSec).toBe(0);
    expect(n.durationSec).toBe(0);
  });
});

describe("clampPreviewRequest", () => {
  it("caps length, width and fps from above only", () => {
    const capped = clampPreviewRequest({
      startSec: 5,
      durationSec: 30,
      fps: 24,
      maxWidth: 640,
      quality: "high",
    });
    expect(capped).toEqual({
      startSec: 5,
      durationSec: 3,
      fps: 15,
      maxWidth: 320,
      quality: "high",
    });
  });

  it("lets smaller requests through untouched", () => {
    const small = clampPreviewRequest({
      startSec: 0,
      durationSec: 1.5,
      fps: 10,
      maxWidth: 200,
      quality: "compact",
    });
    expect(small).toEqual({
      startSec: 0,
      durationSec: 1.5,
      fps: 10,
      maxWidth: 200,
      quality: "compact",
    });
  });

  it("caps non-positive values like the desktop Preview", () => {
    const zeros = clampPreviewRequest({
      startSec: 0,
      durationSec: 0,
      fps: 0,
      maxWidth: 0,
      quality: "balanced",
    });
    expect(zeros).toEqual({
      startSec: 0,
      durationSec: 3,
      fps: 15,
      maxWidth: 320,
      quality: "balanced",
    });
  });
});

describe("QUALITY_PROFILES", () => {
  // The desktop pipeline: high & balanced use the diff-weighted palette +
  // sierra2_4a dithering; compact uses the full palette + bayer, smaller files.
  it("maps quality to the ffmpeg palettegen/paletteuse settings", () => {
    expect(QUALITY_PROFILES.high).toEqual({ palette: "motion", dither: "sierra2_4a" });
    expect(QUALITY_PROFILES.balanced).toEqual({ palette: "motion", dither: "sierra2_4a" });
    expect(QUALITY_PROFILES.compact).toEqual({ palette: "full", dither: "bayer" });
  });
});

describe("clampThumbParams", () => {
  it("clamps count and width to the filmstrip ranges", () => {
    expect(clampThumbParams(0, 10)).toEqual({ count: 1, width: 32 });
    expect(clampThumbParams(100, 9999)).toEqual({ count: 30, width: 640 });
    expect(clampThumbParams(12, 160)).toEqual({ count: 12, width: 160 });
    expect(clampThumbParams(Number.NaN, Number.NaN)).toEqual({ count: 1, width: 32 });
  });
});
