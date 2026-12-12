// Pure pixel helpers (Go imgfmt.AlphaPresent + FlattenWhite semantics).

import { describe, expect, it } from "vitest";
import { flattenWhiteRgba } from "./pixel";

describe("flattenWhiteRgba", () => {
  it("leaves opaque pixels untouched", () => {
    const src = new Uint8Array([10, 20, 30, 255, 200, 100, 50, 255]);
    expect([...flattenWhiteRgba(src)]).toEqual([...src]);
  });

  it("turns fully transparent pixels white", () => {
    const src = new Uint8Array([0, 0, 0, 0]);
    expect([...flattenWhiteRgba(src)]).toEqual([255, 255, 255, 255]);
  });

  it("blends partial alpha over white", () => {
    // r' = round((r*a + 255*(255-a)) / 255); with a=128, r=0 the red term
    // vanishes: round(255*127 / 255) = 128.
    const out = flattenWhiteRgba(new Uint8Array([0, 255, 30, 128]));
    expect(out[0]).toBe(Math.round((255 * 127) / 255));
    expect(out[1]).toBe(255);
    expect(out[2]).toBe(Math.round((30 * 128 + 255 * 127) / 255));
    expect(out[3]).toBe(255);
  });

  it("does not mutate the source", () => {
    const src = new Uint8Array([0, 0, 0, 0]);
    flattenWhiteRgba(src);
    expect([...src]).toEqual([0, 0, 0, 0]);
  });
});
