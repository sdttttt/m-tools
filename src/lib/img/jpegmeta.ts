// Byte-level JPEG metadata stripping, ported line-for-line from Go
// imgopt.optimizeJPEG: APPn (E0-EF) and COM (FE) segments are removed
// without re-encoding — pixels, quantization tables and Huffman tables are
// untouched, so the output decodes to the exact same image.

export function stripJpegMetadata(data: Uint8Array): Uint8Array {
  if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) {
    throw new Error("解码失败：非法 JPEG");
  }
  const parts: Uint8Array[] = [];
  parts.push(data.slice(0, 2)); // SOI
  let pos = 2;
  while (pos < data.length) {
    // Byte-stuffing means real markers start with FF followed by a
    // non-zero, non-FF byte; scan to the next candidate.
    if (data[pos] !== 0xff) {
      pos++;
      continue;
    }
    if (pos + 1 < data.length && data[pos + 1] === 0xff) {
      pos++;
      continue;
    }
    if (pos + 1 >= data.length) break;
    const marker = data[pos + 1]!;
    // Standalone markers without payload: RSTn (D0-D7) and TEM; EOI (D9)
    // and SOS (DA) end the metadata region.
    if (
      marker === 0xd9 ||
      marker === 0xda ||
      marker === 0x01 ||
      (marker >= 0xd0 && marker <= 0xd7)
    ) {
      // Copy everything from here on (entropy-coded data included)
      // verbatim; nothing after SOS carries removable metadata.
      parts.push(data.slice(pos));
      pos = data.length;
      break;
    }
    if (marker === 0xff || marker === 0x00) {
      pos += 2;
      continue;
    }
    if (pos + 4 > data.length) {
      // Truncated length field: copy the rest verbatim, keep the file
      // decodable rather than "fixing" it.
      parts.push(data.slice(pos));
      break;
    }
    const segLen = (data[pos + 2]! << 8) | data[pos + 3]!;
    const isMeta = (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe;
    if (isMeta && segLen >= 2 && pos + 2 + segLen <= data.length) {
      pos += 2 + segLen;
      continue;
    }
    const end = pos + 2 + segLen;
    if (end > data.length) {
      parts.push(data.slice(pos));
      break;
    }
    parts.push(data.slice(pos, pos + 2 + segLen));
    pos = end;
  }
  return concat(parts);
}

function concat(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}
