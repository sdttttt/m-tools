import { describe, expect, it } from "vitest";
import { encodePercent, palettePercent, pickPaletteTargets, scaledSize } from "./gif";

describe("scaledSize", () => {
  it("scales down keeping the aspect ratio with an even height", () => {
    expect(scaledSize(1920, 1080, 480)).toEqual({ w: 480, h: 270 });
    expect(scaledSize(1280, 720, 320)).toEqual({ w: 320, h: 180 });
  });

  it("rounds odd heights to even like scale=w:-2", () => {
    expect(scaledSize(320, 180, 100)).toEqual({ w: 100, h: 56 });
  });

  it("never upscales", () => {
    expect(scaledSize(120, 90, 480)).toEqual({ w: 120, h: 90 });
  });

  it("rejects invalid source sizes", () => {
    expect(() => scaledSize(0, 100, 480)).toThrow();
    expect(() => scaledSize(100, 0, 480)).toThrow();
  });
});

describe("pickPaletteTargets", () => {
  const cts = (index: number) => index * 1000;

  it("uses every slot below the cap", () => {
    const targets = pickPaletteTargets([3, 1, 2], cts, 5);
    expect(targets).toEqual(new Set([3000, 1000, 2000]));
  });

  it("spreads evenly across long clips", () => {
    const slots = Array.from({ length: 200 }, (_, i) => i);
    const targets = pickPaletteTargets(slots, cts, 10);
    expect(targets.size).toBe(10);
    expect(targets.has(cts(0))).toBe(true);
    expect(targets.has(cts(100))).toBe(true);
    expect(targets.has(cts(180))).toBe(true);
  });
});

describe("progress mapping", () => {
  it("maps the palette pass into 0..30", () => {
    expect(palettePercent(0, 100)).toBe(0);
    expect(palettePercent(50, 100)).toBe(15);
    expect(palettePercent(100, 100)).toBe(30);
  });

  it("maps the encode pass into 30..100", () => {
    expect(encodePercent(0, 100)).toBe(30);
    expect(encodePercent(50, 100)).toBe(65);
    expect(encodePercent(100, 100)).toBe(100);
  });

  it("clamps and handles empty ranges", () => {
    expect(palettePercent(20, 10)).toBe(30);
    expect(encodePercent(-5, 10)).toBe(30);
    expect(palettePercent(0, 0)).toBe(30);
    expect(encodePercent(0, 0)).toBe(100);
  });
});
