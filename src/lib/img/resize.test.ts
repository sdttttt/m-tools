// resolveSize / roundRatio against the Go imgresize service tests
// (internal/imgresize/service_test.go) — same table, same expectations.

import { describe, expect, it } from "vitest";
import { MAX_PERCENT, resolveSize, roundRatio } from "./resize";

describe("resolveSize percent mode", () => {
  it("scales both axes by the percentage", () => {
    expect(resolveSize("percent", 0, 0, 50, true, 800, 600)).toEqual({ width: 400, height: 300 });
  });

  it("truncates like Go integer division", () => {
    // 33% of 100x33 = 33x10 (33*33/100 = 10.89 → 10).
    expect(resolveSize("percent", 0, 0, 33, true, 100, 33)).toEqual({ width: 33, height: 10 });
  });

  it("rejects 0%", () => {
    expect(() => resolveSize("percent", 0, 0, 0, true, 800, 600)).toThrow("比例需在 1–400 之间");
  });

  it("rejects over the cap", () => {
    expect(() => resolveSize("percent", 0, 0, MAX_PERCENT + 1, true, 800, 600)).toThrow();
    expect(() => resolveSize("percent", 0, 0, 401, true, 800, 600)).toThrow("比例需在 1–400 之间");
  });

  it("accepts the cap itself", () => {
    expect(resolveSize("percent", 0, 0, 400, true, 800, 600)).toEqual({
      width: 3200,
      height: 2400,
    });
  });
});

describe("resolveSize exact mode", () => {
  it("takes both axes as-is", () => {
    expect(resolveSize("exact", 320, 240, 0, false, 800, 600)).toEqual({ width: 320, height: 240 });
  });

  it("derives the missing axis from the source ratio when locked", () => {
    expect(resolveSize("exact", 400, 0, 0, true, 800, 600)).toEqual({ width: 400, height: 300 });
    expect(resolveSize("exact", 0, 150, 0, true, 800, 600)).toEqual({ width: 200, height: 150 });
  });

  it("rounds the derived axis (no stacked truncation)", () => {
    expect(resolveSize("exact", 901, 0, 0, true, 300, 200)).toEqual({ width: 901, height: 601 });
  });

  it("keeps source size when unlocked and one axis is empty", () => {
    expect(resolveSize("exact", 400, 0, 0, false, 800, 600)).toEqual({ width: 0, height: 0 });
  });

  it("rejects negative input", () => {
    expect(() => resolveSize("exact", -1, 0, 0, true, 800, 600)).toThrow("宽高不能为负数");
    expect(() => resolveSize("exact", 0, -5, 0, false, 800, 600)).toThrow("宽高不能为负数");
  });

  it("resolves all-zero exact requests to keep-source (0x0)", () => {
    expect(resolveSize("exact", 0, 0, 0, true, 800, 600)).toEqual({ width: 0, height: 0 });
  });

  it("collapses degenerate results to 0x0 (keep source)", () => {
    // A derived axis of 0 from a degenerate source stays 0 → keep size.
    expect(resolveSize("exact", 100, 0, 0, true, 0, 0)).toEqual({ width: 0, height: 0 });
  });
});

describe("roundRatio", () => {
  it.each([
    { base: 600, factor: 800, value: 400, want: 300 },
    { base: 200, factor: 300, value: 901, want: 601 },
    { base: 33, factor: 100, value: 33, want: 11 },
    { base: 0, factor: 0, value: 5, want: 0 },
  ])("roundRatio($base,$factor,$value) = $want", ({ base, factor, value, want }) => {
    expect(roundRatio(base, factor, value)).toBe(want);
  });
});
