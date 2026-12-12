// BMP encoder: uncompressed BITMAPINFOHEADER with bottom-up rows. Opaque
// sources get 24bpp BGR; sources with any transparency get 32bpp BGRA —
// the same switch x/image/bmp's encoder makes.

import { hasAlphaRGBA } from "../pixel";
import type { RgbaImage } from "../types";

function le16(out: Uint8Array, offset: number, value: number): void {
  out[offset] = value & 0xff;
  out[offset + 1] = (value >>> 8) & 0xff;
}

function le32(out: Uint8Array, offset: number, value: number): void {
  out[offset] = value & 0xff;
  out[offset + 1] = (value >>> 8) & 0xff;
  out[offset + 2] = (value >>> 16) & 0xff;
  out[offset + 3] = (value >>> 24) & 0xff;
}

export function encodeBmp(img: RgbaImage): Uint8Array {
  const { width: w, height: h, rgba } = img;
  const bpp = hasAlphaRGBA(rgba) ? 32 : 24;
  // Rows are padded to 4-byte boundaries (32bpp never needs padding).
  const rowSize = Math.ceil((w * bpp) / 32) * 4;
  const pixelBytes = rowSize * h;
  const pixelOffset = 14 + 40;
  const total = pixelOffset + pixelBytes;

  const out = new Uint8Array(total);
  out[0] = 0x42; // "B"
  out[1] = 0x4d; // "M"
  le32(out, 2, total); // file size
  le32(out, 10, pixelOffset);
  le32(out, 14, 40); // BITMAPINFOHEADER
  le32(out, 18, w);
  le32(out, 22, h); // positive height → bottom-up rows
  le16(out, 26, 1); // planes
  le16(out, 28, bpp);
  le32(out, 30, 0); // compression: BI_RGB
  le32(out, 34, pixelBytes);

  for (let y = 0; y < h; y++) {
    const srcRow = h - 1 - y; // bottom-up row order
    let di = pixelOffset + y * rowSize;
    for (let x = 0; x < w; x++) {
      const si = (srcRow * w + x) * 4;
      out[di++] = rgba[si + 2]!; // B
      out[di++] = rgba[si + 1]!; // G
      out[di++] = rgba[si]!; // R
      if (bpp === 32) out[di++] = rgba[si + 3]!; // A
    }
    // Padding bytes stay zero from the initial allocation.
  }
  return out;
}
