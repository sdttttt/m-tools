// TIFF encoder tests: IFD structure checks plus pixel round trips through
// fflate's zlib inflate — and, when UTIF loads in node, through the same
// third-party decoder the pipeline uses for TIFF sources.

import { unzlibSync } from "fflate";
import { describe, expect, it } from "vitest";
import { encodeTiff } from "./tiff";
import type { RgbaImage } from "../types";

function solid(w: number, h: number): RgbaImage {
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    rgba[i * 4] = (i * 11) % 256;
    rgba[i * 4 + 1] = (i * 29) % 256;
    rgba[i * 4 + 2] = (i * 53) % 256;
    rgba[i * 4 + 3] = 255;
  }
  return { width: w, height: h, rgba };
}

function le16(d: Uint8Array, o: number): number {
  return d[o]! | (d[o + 1]! << 8);
}

function le32(d: Uint8Array, o: number): number {
  return (d[o]! | (d[o + 1]! << 8) | (d[o + 2]! << 16) | (d[o + 3]! << 24)) >>> 0;
}

describe("encodeTiff", () => {
  const img = solid(3, 2);
  const out = encodeTiff(img);

  it("writes a little-endian classic TIFF header", () => {
    expect([out[0], out[1]]).toEqual([0x49, 0x49]); // "II"
    expect(le16(out, 2)).toBe(42);
    expect(le32(out, 4)).toBe(8); // IFD at offset 8
  });

  it("emits sorted tags with the expected values", () => {
    const ifd = 8;
    const count = le16(out, ifd);
    expect(count).toBe(11);
    let prevTag = 0;
    const values = new Map<number, { type: number; value: number; offset: number }>();
    for (let i = 0; i < count; i++) {
      const base = ifd + 2 + i * 12;
      const tag = le16(out, base);
      expect(tag).toBeGreaterThan(prevTag);
      prevTag = tag;
      const type = le16(out, base + 2);
      const cnt = le32(out, base + 4);
      const field = le32(out, base + 8);
      values.set(tag, { type, value: type === 3 ? field & 0xffff : field, offset: field });
      expect(cnt).toBe(tag === 258 ? 4 : 1);
    }
    expect(values.get(256)).toMatchObject({ type: 4, value: 3 }); // width
    expect(values.get(257)).toMatchObject({ type: 4, value: 2 }); // height
    expect(values.get(259)).toMatchObject({ value: 8 }); // Deflate
    expect(values.get(262)).toMatchObject({ value: 2 }); // RGB
    expect(values.get(277)).toMatchObject({ value: 4 }); // RGBA
    expect(values.get(278)).toMatchObject({ value: 2 }); // RowsPerStrip
    expect(values.get(284)).toMatchObject({ value: 1 }); // chunky
    expect(values.get(338)).toMatchObject({ value: 2 }); // unassociated alpha
    const bpsOffset = values.get(258)!.offset;
    expect([
      le16(out, bpsOffset),
      le16(out, bpsOffset + 2),
      le16(out, bpsOffset + 4),
      le16(out, bpsOffset + 6),
    ]).toEqual([8, 8, 8, 8]);
    expect(values.get(279)!.value).toBe(out.length - values.get(273)!.offset); // StripByteCounts
    expect(le32(out, ifd + 2 + count * 12)).toBe(0); // no next IFD
  });

  it("inflates the strip back to the exact RGBA pixels", () => {
    const ifd = 8;
    const count = le16(out, ifd);
    let stripOffset = 0;
    let stripBytes = 0;
    for (let i = 0; i < count; i++) {
      const base = ifd + 2 + i * 12;
      const tag = le16(out, base);
      if (tag === 273) stripOffset = le32(out, base + 8);
      if (tag === 279) stripBytes = le32(out, base + 8);
    }
    const inflated = unzlibSync(out.subarray(stripOffset, stripOffset + stripBytes));
    expect([...inflated]).toEqual([...img.rgba]);
  });

  it("decodes through UTIF — the pipeline's own TIFF reader", async () => {
    const { default: UTIF } = await import("utif");
    const buffer = out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
    const ifds = UTIF.decode(buffer);
    expect(ifds.length).toBe(1);
    UTIF.decodeImage(buffer, ifds[0]!);
    expect(ifds[0]!.width).toBe(3);
    expect(ifds[0]!.height).toBe(2);
    expect([...UTIF.toRGBA8(ifds[0]!)]).toEqual([...img.rgba]);
  });
});
