import { describe, expect, it } from "vitest";
import { encodeLocalProgress, makeProgress, stageProgress } from "./progress";

describe("stageProgress", () => {
  it("applies the 10/80/10 stage weights", () => {
    expect(stageProgress("demux", 0)).toBe(0);
    expect(stageProgress("demux", 1)).toBe(10);
    expect(stageProgress("transcode", 0)).toBe(10);
    expect(stageProgress("transcode", 0.5)).toBe(50);
    expect(stageProgress("transcode", 1)).toBe(90);
    expect(stageProgress("mux", 0)).toBe(90);
    expect(stageProgress("mux", 1)).toBe(100);
  });

  it("clamps local values into 0..1", () => {
    expect(stageProgress("transcode", -0.5)).toBe(10);
    expect(stageProgress("transcode", 2)).toBe(90);
  });
});

describe("encodeLocalProgress", () => {
  it("maps frame counts and handles unknown totals", () => {
    expect(encodeLocalProgress(0, 300)).toBe(0);
    expect(encodeLocalProgress(150, 300)).toBe(0.5);
    expect(encodeLocalProgress(300, 300)).toBe(1);
    expect(encodeLocalProgress(5, 0)).toBe(0);
  });
});

describe("makeProgress", () => {
  it("builds progress events", () => {
    expect(makeProgress("transcode", 0.25)).toEqual({ stage: "transcode", value: 30 });
  });
});
