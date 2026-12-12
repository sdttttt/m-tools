// Optimizer branch tests against Go imgopt's optimize_test.go semantics:
// PNG palette/full-color split, JPEG metadata strip, static/animated GIF,
// BMP and unknown skip, animated WebP sniffing, the strict-smaller
// guardrail and the TIFF (UTIF decode + own encoder) round trip. The
// @jsquash fallback branches are browser-only (wasm) — their pure
// building blocks are covered here directly.

import { decode as decodePng, encode as encodePng, type DecodedPng } from "fast-png";
import { GIFEncoder } from "gifenc";
import { describe, expect, it } from "vitest";
import { encodeIndexedPng } from "./encoders/png-palette";
import { encodeTiff } from "./encoders/tiff";
import { optimizeImage, palettizePng } from "./optimize";
import { containsAcTL } from "./probe";
import { asBlobPart } from "./types";

function file(data: Uint8Array, name = "img.bin"): File {
  return new File([asBlobPart(data)], name);
}

// Build an 8/16-bit RGBA PNG with a stored (level 0) deflate stream so a
// palette re-encode is guaranteed to shrink it.
function pngBytes(
  width: number,
  height: number,
  fill: (x: number, y: number) => readonly [number, number, number, number],
  depth: 8 | 16 = 8,
): Uint8Array {
  const channels = 4;
  const data =
    depth === 8
      ? new Uint8Array(width * height * channels)
      : new Uint16Array(width * height * channels);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const px = fill(x, y);
      for (let c = 0; c < channels; c++) data[(y * width + x) * channels + c] = px[c]!;
    }
  }
  return encodePng({ width, height, data, depth, channels }, { zlib: { level: 0 } });
}

// Pixel accessor matching optimize.ts's semantics (16-bit straight
// channels; premultiplied equals straight for opaque pixels).
function pixels16(img: DecodedPng, x: number, y: number): [number, number, number, number] {
  const scale = img.depth === 16 ? 1 : 257;
  if (img.palette) {
    const entry = img.palette[Number(img.data[y * img.width + x])]!;
    const a = entry.length > 3 ? entry[3]! : 255;
    return [entry[0]! * 257, entry[1]! * 257, entry[2]! * 257, a * 257];
  }
  const i = (y * img.width + x) * img.channels;
  const v = (c: number): number => Number(img.data[i + c]) * scale;
  switch (img.channels) {
    case 1:
      return [v(0), v(0), v(0), 65535];
    case 2:
      return [v(0), v(0), v(0), v(1)];
    case 3:
      return [v(0), v(1), v(2), 65535];
    default:
      return [v(0), v(1), v(2), v(3)];
  }
}

function expectPixelsEqual(
  src: [number, number, number, number][],
  out: Uint8Array,
  w: number,
  h: number,
): void {
  const decoded = decodePng(out);
  expect(decoded.width).toBe(w);
  expect(decoded.height).toBe(h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      expect(pixels16(decoded, x, y)).toEqual(src[y * w + x]!);
    }
  }
}

function twoFrameGif(): Uint8Array {
  const encoder = GIFEncoder();
  encoder.writeFrame(new Uint8Array(64).fill(0), 8, 8, {
    palette: [
      [255, 0, 0],
      [0, 0, 0],
    ],
  });
  encoder.writeFrame(new Uint8Array(64).fill(1), 8, 8);
  encoder.finish();
  return encoder.bytes();
}

// Minimal classic-TIFF bytes with a single 16-bit BitsPerSample entry.
function tiff16Bytes(): Uint8Array {
  const out = new Uint8Array(8 + 2 + 12 + 4);
  out[0] = 0x49;
  out[1] = 0x49;
  out[2] = 0x2a;
  out[3] = 0x00;
  out[4] = 8; // IFD offset
  out.set([1, 0], 8); // entry count
  out.set([258 & 0xff, 258 >> 8], 10); // BitsPerSample (tag 258, LE)
  out.set([3, 0], 12); // SHORT
  out.set([1, 0, 0, 0], 14); // count
  out.set([16, 0, 0, 0], 18); // value 16
  return out;
}

describe("palettizePng (Go palettedCandidate)", () => {
  it("palettizes a few unique opaque colors", () => {
    const w = 40;
    const h = 40;
    const src: [number, number, number, number][] = Array.from({ length: w * h });
    const decoded = decodePng(
      pngBytes(w, h, (x, y) => {
        const c =
          (Math.floor(x / 10) + Math.floor(y / 10)) % 2 === 0
            ? ([200, 10, 10, 255] as const)
            : ([10, 200, 10, 255] as const);
        src[y * w + x] = [c[0] * 257, c[1] * 257, c[2] * 257, 65535];
        return c;
      }),
    );
    const candidate = palettizePng(decoded);
    expect(candidate).not.toBeNull();
    expect(candidate!.palette.length).toBe(2);
    expect(candidate!.transparentIndex).toBe(-1);
    // Palette output must decode back to the exact source pixels.
    expectPixelsEqual(src, encodeIndexedPng(candidate!), w, h);
  });

  it("rejects over 256 unique colors", () => {
    const decoded = decodePng(pngBytes(64, 64, (x, y) => [x * 4, y * 4, (x * y) % 256, 255]));
    expect(palettizePng(decoded)).toBeNull();
  });

  it("rejects partial alpha (antialiased edges would shimmer)", () => {
    const decoded = decodePng(
      pngBytes(20, 20, (x) => (x < 10 ? ([1, 2, 3, 128] as const) : ([4, 5, 6, 255] as const))),
    );
    expect(palettizePng(decoded)).toBeNull();
  });

  it("collapses full transparency into one palette slot", () => {
    const w = 4;
    const h = 4;
    const src: [number, number, number, number][] = [];
    const decoded = decodePng(
      pngBytes(w, h, (x) => {
        const c = x < 2 ? ([255, 0, 0, 255] as const) : ([9, 9, 9, 0] as const);
        // Transparent pixels compare premultiplied (all zeros) — same as
        // Go's color equality on RGBA values.
        src.push(c[3] === 0 ? [0, 0, 0, 0] : [c[0] * 257, c[1] * 257, c[2] * 257, 65535]);
        return c;
      }),
    );
    const candidate = palettizePng(decoded)!;
    expect(candidate.palette.length).toBe(2);
    expect(candidate.transparentIndex).toBe(1);
    expect(candidate.palette[1]).toEqual({ r: 0, g: 0, b: 0 });
    expectPixelsEqual(src, encodeIndexedPng(candidate), w, h);
  });

  it("16-bit colors beyond 8-bit precision fall back (verify fails)", () => {
    const decoded = decodePng(pngBytes(2, 2, () => [0x1234, 0x5678, 0x9abc, 0xffff] as const, 16));
    expect(palettizePng(decoded)).toBeNull();
  });

  it("16-bit full-range opaque colors palettize losslessly", () => {
    const exact = decodePng(pngBytes(2, 2, () => [0xffff, 0x0000, 0x0000, 0xffff] as const, 16));
    expect(palettizePng(exact)).not.toBeNull();
    // 0xff00 red vs palette 0xff → 0xff00 ≠ 0xffff → mismatch → null.
    const off = decodePng(pngBytes(2, 2, () => [0xffff, 0x0000, 0xff00, 0xffff] as const, 16));
    expect(palettizePng(off)).toBeNull();
  });
});

describe("optimizeImage", () => {
  it("shrinks a wasteful PNG through the palette path, pixels intact", async () => {
    const w = 40;
    const h = 40;
    const src: [number, number, number, number][] = Array.from({ length: w * h });
    const png = pngBytes(w, h, (x, y) => {
      const c =
        (Math.floor(x / 10) + Math.floor(y / 10)) % 2 === 0
          ? ([200, 10, 10, 255] as const)
          : ([10, 200, 10, 255] as const);
      src[y * w + x] = [c[0] * 257, c[1] * 257, c[2] * 257, 65535];
      return c;
    });
    const res = await optimizeImage(file(png, "four.png"));
    expect(res.format).toBe("png");
    expect(res.skipReason).toBe("");
    expect(res.notNeeded).toBe(false);
    expect(res.blob).not.toBeNull();
    expect(res.optimizedBytes).toBeLessThan(res.originalBytes);
    expectPixelsEqual(src, new Uint8Array(await res.blob!.arrayBuffer()), w, h);
    // The optimized output must itself be an indexed PNG.
    expect(decodePng(new Uint8Array(await res.blob!.arrayBuffer())).palette).not.toBeUndefined();
  });

  it("palette path handles 16-bit full-range colors (output indexed)", async () => {
    const src: [number, number, number, number][] = [];
    const png = pngBytes(
      4,
      4,
      () => {
        const c = [0xffff, 0x0000, 0x0000, 0xffff] as const;
        src.push([c[0], c[1], c[2], c[3]]);
        return c;
      },
      16,
    );
    const res = await optimizeImage(file(png, "deep.png"));
    expect(res.blob).not.toBeNull();
    // The palette path writes an 8-bit indexed PNG whose palette entries
    // scale back to the exact 16-bit source values (0xff → 0xffff).
    const out = decodePng(new Uint8Array(await res.blob!.arrayBuffer()));
    expect(out.depth).toBe(8);
    expect(out.palette).not.toBeUndefined();
    expect(pixels16(out, 0, 0)).toEqual([65535, 0, 0, 65535]);
    expect(src.length).toBe(16);
  });

  it("skips APNG before decoding (Go TestOptimizeAPNGSkipped)", async () => {
    const base = pngBytes(8, 8, () => [10, 20, 30, 255]);
    const data = new Uint8Array(base.length + 20);
    data.set(base.subarray(0, 33), 0);
    data.set(new TextEncoder().encode("acTL\x00\x00\x00\x08\x00\x00\x00\x01\x00\x00\x00\x02"), 33);
    data.set(base.subarray(33), 33 + 20);
    expect(containsAcTL(data)).toBe(true);
    const res = await optimizeImage(file(data, "apng.png"));
    expect(res.skipReason).toBe("APNG 动图不支持优化");
    expect(res.blob).toBeNull();
    expect(res.format).toBe("png");
  });

  it("strips JPEG metadata byte-level (Go TestOptimizeJPEGStripsMetadata)", async () => {
    const parts: number[][] = [[0xff, 0xd8]];
    const app1Payload = [
      ...new TextEncoder().encode("Exif\x00\x00"),
      ...Array.from({ length: 400 }, () => 0),
    ];
    const app1Len = app1Payload.length + 2;
    parts.push([0xff, 0xe1, (app1Len >> 8) & 0xff, app1Len & 0xff], app1Payload);
    parts.push([0xff, 0xfe, 0x00, 0x08, 99, 111, 109, 109, 101, 110]); // COM
    const dqt: number[] = Array.from({ length: 67 }, () => 0);
    dqt[0] = 0x00;
    parts.push([0xff, 0xdb, 0x00, 0x43], dqt);
    parts.push([0xff, 0xd9]);
    const jpeg = new Uint8Array(parts.flat());

    const res = await optimizeImage(file(jpeg, "meta.jpg"));
    expect(res.skipReason).toBe("");
    expect(res.blob).not.toBeNull();
    expect(res.format).toBe("jpg");
    expect(res.optimizedBytes).toBeLessThan(res.originalBytes);
    const out = new TextDecoder().decode(await res.blob!.arrayBuffer());
    expect(out).not.toContain("Exif");
    expect(out).not.toContain("commen");
    expect(await res.blob!.arrayBuffer()).toBeTruthy();
    const bytes = new Uint8Array(await res.blob!.arrayBuffer());
    expect(bytes[0]).toBe(0xff);
    expect(bytes[1]).toBe(0xd8);
    expect([...bytes.subarray(bytes.length - 2)]).toEqual([0xff, 0xd9]); // EOI kept
  });

  it("never writes a non-smaller JPEG (metadata-free)", async () => {
    // SOI + APP0 + DQT + SOS + entropy + EOI: the strip removes only the
    // tiny APP0, and the guardrail compares sizes as Go does.
    const jpeg = new Uint8Array([
      0xff,
      0xd8,
      0xff,
      0xe0,
      0x00,
      0x04,
      0x4a,
      0x46,
      0xff,
      0xdb,
      0x00,
      0x43,
      ...Array.from({ length: 67 }, () => 3),
      0xff,
      0xda,
      0x00,
      0x02,
      0x11,
      0x22,
      0x33,
      0xff,
      0xd9,
    ]);
    const res = await optimizeImage(file(jpeg, "plain.jpg"));
    expect(res.skipReason).toBe("");
    if (res.blob) {
      expect(res.optimizedBytes).toBeLessThan(res.originalBytes);
    } else {
      expect(res.notNeeded).toBe(true);
      expect(res.optimizedBytes).toBe(res.originalBytes);
    }
  });

  it("skips animated GIFs (Go TestOptimizeAnimatedGIFFSkipped)", async () => {
    const res = await optimizeImage(file(twoFrameGif(), "anim.gif"));
    expect(res.skipReason).toBe("GIF 动图不支持优化");
    expect(res.blob).toBeNull();
    expect(res.format).toBe("gif");
  });

  it("re-encodes static GIFs and never grows them", async () => {
    const { encodeGifIndexed } = await import("./encoders/gif");
    const src = encodeGifIndexed(
      8,
      8,
      [
        [255, 0, 0],
        [0, 0, 0],
      ],
      new Uint8Array(64).fill(0),
      -1,
    );
    const res = await optimizeImage(file(src, "still.gif"));
    expect(res.skipReason).toBe("");
    // Deterministic same-encoder round trip → identical bytes → the
    // guardrail reports 已是最优 without writing (never a bigger file).
    expect(res.notNeeded).toBe(true);
    expect(res.blob).toBeNull();
    expect(res.optimizedBytes).toBe(res.originalBytes);
  });

  it("skips BMP (Go TestOptimizeBMPRejected)", async () => {
    const bmp = new Uint8Array([
      0x42, 0x4d, 58, 0, 0, 0, 0, 0, 0, 0, 54, 0, 0, 0, 40, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0,
      24, 0, 0, 0, 0, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 0, 0, 0,
    ]);
    const res = await optimizeImage(file(bmp, "t.bmp"));
    expect(res.skipReason).toBe("BMP 是无压缩格式，没有可优化的空间");
    expect(res.blob).toBeNull();
    expect(res.format).toBe("bmp");
  });

  it("skips unrecognized bytes (Go TestOptimizeUnknownSkipped)", async () => {
    const res = await optimizeImage(file(new TextEncoder().encode("not an image at all")));
    expect(res.skipReason).toBe("无法识别的图片格式");
    expect(res.blob).toBeNull();
    expect(res.format).toBe("");
  });

  it("skips unknown RIFF containers with the specific hint", async () => {
    const riff = new Uint8Array([
      ...new TextEncoder().encode("RIFF"),
      24,
      0,
      0,
      0,
      ...new TextEncoder().encode("WAVE"),
    ]);
    const res = await optimizeImage(file(riff));
    expect(res.skipReason).toBe("不支持该 RIFF 容器格式");
    expect(res.blob).toBeNull();
  });

  it("skips animated WebP by byte sniffing", async () => {
    const webp = new Uint8Array([
      ...new TextEncoder().encode("RIFF"),
      30,
      0,
      0,
      0,
      ...new TextEncoder().encode("WEBP"),
      ...new TextEncoder().encode("VP8X"),
      10,
      0,
      0,
      0,
      0x02,
      0,
      0,
      0, // animation flag
      7,
      0,
      0,
      11,
      0,
      0,
    ]);
    const res = await optimizeImage(file(webp, "anim.webp"));
    expect(res.skipReason).toBe("WebP 动图不支持优化");
    expect(res.blob).toBeNull();
    expect(res.format).toBe("webp");
  });

  it("round-trips TIFF through UTIF decode + own encoder", async () => {
    const img = new Uint8Array(3 * 2 * 4);
    for (let i = 0; i < 6; i++) {
      img[i * 4] = (i * 11) % 256;
      img[i * 4 + 1] = (i * 29) % 256;
      img[i * 4 + 2] = (i * 53) % 256;
      img[i * 4 + 3] = 255;
    }
    const tiff = encodeTiff({ width: 3, height: 2, rgba: img });
    const res = await optimizeImage(file(tiff, "a.tiff"));
    expect(res.skipReason).toBe("");
    // Decode → re-encode is byte-deterministic → guardrail keeps it.
    expect(res.notNeeded).toBe(true);
    expect(res.blob).toBeNull();
    expect(res.optimizedBytes).toBe(res.originalBytes);
  });

  it("skips 16-bit TIFF with the reduction reason", async () => {
    const res = await optimizeImage(file(tiff16Bytes(), "deep.tiff"));
    expect(res.skipReason).toBe("暂不支持 16 位 TIFF");
    expect(res.blob).toBeNull();
    expect(res.format).toBe("tiff");
  });

  it("throws a hard 解码失败 error on corrupt PNG bytes", async () => {
    // PNG signature with garbage inside: fast-png decode fails — a hard
    // error, matching Go's 解码失败 wrap (not a skip row).
    const corrupt = new Uint8Array(64);
    corrupt.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    await expect(optimizeImage(file(corrupt, "broken.png"))).rejects.toThrow(/解码失败/);
  });
});
