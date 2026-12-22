import { describe, expect, it } from "vitest";
import { videoBitrateBps } from "./bitrate";

describe("videoBitrateBps", () => {
  it("computes bits-per-pixel × codec factor", () => {
    // 1920*1080*30 * 0.10 (high) = 6,220,800
    expect(videoBitrateBps(1920, 1080, 30, "h264", "high")).toBe(6_221_000);
    // balanced: 0.06 → 3,732,480
    expect(videoBitrateBps(1920, 1080, 30, "h264", "balanced")).toBe(3_732_000);
    // compact: 0.032 → 1,990,656
    expect(videoBitrateBps(1920, 1080, 30, "h264", "compact")).toBe(1_991_000);
    // h265 reaches the same quality at ~60% of the h264 bitrate
    expect(videoBitrateBps(1920, 1080, 30, "h265", "balanced")).toBe(2_239_000);
    // av1 at ~50%
    expect(videoBitrateBps(1920, 1080, 30, "av1", "balanced")).toBe(1_866_000);
  });

  it("defaults the frame rate when unknown", () => {
    expect(videoBitrateBps(1280, 720, 0, "h264", "balanced")).toBe(
      videoBitrateBps(1280, 720, 30, "h264", "balanced"),
    );
  });

  it("clamps to sane bounds", () => {
    expect(videoBitrateBps(16, 16, 1, "h264", "compact")).toBe(256_000);
    expect(videoBitrateBps(7680, 4320, 60, "h264", "high")).toBe(48_000_000);
  });
});
