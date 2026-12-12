import { describe, expect, it } from "vitest";
import {
  applyBayerDither,
  bayerMatrix,
  createPaletteEngine,
  nearestIndex,
  sampleStride,
} from "./palette";
import type { FramePixels } from "./palette";

describe("bayerMatrix", () => {
  it("builds the standard 8x8 matrix", () => {
    const m = bayerMatrix(8);
    expect(m).toHaveLength(8);
    const flat = m.flat();
    expect(new Set(flat).size).toBe(64);
    expect(Math.min(...flat)).toBe(0);
    expect(Math.max(...flat)).toBe(63);
    expect(m[0]).toEqual([0, 32, 8, 40, 2, 34, 10, 42]);
    expect(m[1]![0]).toBe(48);
  });
});

describe("applyBayerDither", () => {
  const mono = [
    [0, 0, 0],
    [255, 255, 255],
  ];

  it("dithers mid-gray into the ordered bayer pattern", () => {
    const data = new Uint8ClampedArray(2 * 2 * 4).fill(128);
    const indices = applyBayerDither(data, mono, 2, 2);
    expect(Array.from(indices)).toEqual([0, 1, 1, 0]);
  });

  it("maps exact palette colors without dither noise", () => {
    const data = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]);
    const indices = applyBayerDither(data, mono, 2, 1);
    expect(Array.from(indices)).toEqual([1, 0]);
  });
});

describe("nearestIndex", () => {
  it("finds the closest palette color", () => {
    const palette = [
      [0, 0, 0],
      [200, 200, 200],
      [255, 0, 0],
    ];
    expect(nearestIndex(palette, 190, 190, 190)).toBe(1);
    expect(nearestIndex(palette, 10, 5, 0)).toBe(0);
    expect(nearestIndex(palette, 255, 10, 0)).toBe(2);
  });
});

describe("sampleStride", () => {
  it("stays at 1 within the pixel budget", () => {
    expect(sampleStride(320 * 240, 4)).toBe(1);
  });

  it("raises the stride above the budget", () => {
    // 320*240*64 ≈ 4.9M points → sqrt(4.9M/512k) ≈ 3.1 → stride 4
    expect(sampleStride(320 * 240, 64)).toBe(4);
  });
});

describe("createPaletteEngine", () => {
  function solid(r: number, g: number, b: number): FramePixels {
    const data = new Uint8ClampedArray(2 * 2 * 4);
    for (let i = 0; i < 4; i++) {
      data[i * 4] = r;
      data[i * 4 + 1] = g;
      data[i * 4 + 2] = b;
      data[i * 4 + 3] = 255;
    }
    return { data, width: 2, height: 2 };
  }

  it("builds a palette covering both solid colors (bayer path)", () => {
    const engine = createPaletteEngine([solid(255, 0, 0), solid(0, 0, 255)], "compact");
    expect(engine.palette.length).toBeGreaterThan(0);
    expect(engine.palette.length).toBeLessThanOrEqual(256);
    const idx = engine.indicesFor(solid(255, 0, 0).data, 2, 2);
    expect(idx).toHaveLength(4);
    const red = engine.palette[idx[0]!]!;
    expect(red[0]).toBeGreaterThan(200);
    expect(red[1]).toBeLessThan(55);
    expect(red[2]).toBeLessThan(55);
    const idx2 = engine.indicesFor(solid(0, 0, 255).data, 2, 2);
    const blue = engine.palette[idx2[3]!]!;
    expect(blue[2]).toBeGreaterThan(200);
    expect(blue[0]).toBeLessThan(55);
  });

  it("builds a palette covering both solid colors (sierra path)", () => {
    const engine = createPaletteEngine([solid(255, 0, 0), solid(0, 128, 0)], "balanced");
    const idx = engine.indicesFor(solid(255, 0, 0).data, 2, 2);
    const red = engine.palette[idx[0]!]!;
    expect(red[0]).toBeGreaterThan(200);
    expect(red[1]).toBeLessThan(100);
    const idx2 = engine.indicesFor(solid(0, 128, 0).data, 2, 2);
    const green = engine.palette[idx2[3]!]!;
    expect(green[1]).toBeGreaterThan(80);
  });

  it("falls back to a one-color palette without frames", () => {
    const engine = createPaletteEngine([], "high");
    expect(engine.palette).toEqual([[0, 0, 0]]);
    expect(Array.from(engine.indicesFor(new Uint8ClampedArray(16), 2, 2))).toEqual([0, 0, 0, 0]);
  });
});
