import { describe, expect, it } from "vitest";
import { normalizeLayoutMode } from "./layout";

describe("normalizeLayoutMode", () => {
  it("accepts the two stored modes", () => {
    expect(normalizeLayoutMode("grid")).toBe("grid");
    expect(normalizeLayoutMode("sidebar")).toBe("sidebar");
  });

  it("falls back to grid for unknown or missing values", () => {
    expect(normalizeLayoutMode(null)).toBe("grid");
    expect(normalizeLayoutMode("")).toBe("grid");
    expect(normalizeLayoutMode("compact")).toBe("grid");
    expect(normalizeLayoutMode("SIDEBAR")).toBe("grid");
  });
});
