// MPEG-4 descriptor parsing: pulls the AudioSpecificConfig (ASC) out of an
// esds box payload. Pure byte logic so it runs under vitest.

// Reads an MPEG-4 descriptor length (expandable 1+ bytes, high bit = more).
function readDescriptorLength(
  bytes: Uint8Array,
  off: number,
): { length: number; end: number } | null {
  let length = 0;
  let pos = off;
  for (let i = 0; i < 4; i++) {
    if (pos >= bytes.length) return null;
    const b = bytes[pos]!;
    length = (length << 7) | (b & 0x7f);
    pos++;
    if ((b & 0x80) === 0) return { length, end: pos };
  }
  return null;
}

// Fixed header sizes between a descriptor's length field and its nested
// descriptors (ISO 14496-1):
//  ES_Descriptor (0x03): ES_ID(2) + flags(1) [+ optional IDs per flags]
//  DecoderConfigDescriptor (0x04): objectType(1) + streamType(1) +
//    bufferSizeDB(3) + maxBitrate(4) + avgBitrate(4) = 13
function nestedOffset(
  tag: number,
  bytes: Uint8Array,
  bodyStart: number,
  bodyEnd: number,
): number | null {
  if (bodyStart >= bodyEnd) return null;
  if (tag === 0x03) {
    let skip = 3;
    if (bodyStart + 2 < bodyEnd) {
      const flags = bytes[bodyStart + 2]!;
      if (flags & 0x80) skip += 2; // dependsOn_ES_ID
      if (flags & 0x40) skip += 2; // OCR_ES_ID
    }
    return skip;
  }
  if (tag === 0x04) return 13;
  return null;
}

// Finds a descriptor of `tag` in [from, to) and returns its body range.
function findDescriptor(
  bytes: Uint8Array,
  from: number,
  to: number,
  tag: number,
): { bodyStart: number; bodyEnd: number } | null {
  if (from >= to) return null;
  if (bytes[from] !== tag) return null;
  const len = readDescriptorLength(bytes, from + 1);
  if (!len) return null;
  const bodyStart = len.end;
  const bodyEnd = bodyStart + len.length;
  if (bodyEnd > to) return null;
  return { bodyStart, bodyEnd };
}

// Descends the strict ES → DecoderConfig → DecoderSpecificInfo tree.
function findSpecificInfo(
  bytes: Uint8Array,
  from: number,
  to: number,
  tag: number,
): { start: number; length: number } | null {
  const found = findDescriptor(bytes, from, to, tag);
  if (!found) return null;
  if (tag === 0x05) return { start: found.bodyStart, length: found.bodyEnd - found.bodyStart };
  const offset = nestedOffset(tag, bytes, found.bodyStart, found.bodyEnd);
  if (offset == null) return null;
  return findSpecificInfo(
    bytes,
    found.bodyStart + offset,
    found.bodyEnd,
    tag === 0x03 ? 0x04 : 0x05,
  );
}

/**
 * Extracts the AudioSpecificConfig bytes from a complete esds box payload
 * (version/flags included). Returns undefined when the box does not carry
 * a DecoderSpecificInfo — the caller then muddles through without ASC.
 */
export function extractAacAsc(esds: Uint8Array): Uint8Array | undefined {
  if (esds.length < 5) return undefined;
  const found = findSpecificInfo(esds, 4, esds.length, 0x03);
  if (!found || found.length <= 0 || found.start + found.length > esds.length) return undefined;
  return esds.slice(found.start, found.start + found.length);
}

/** Reads the DecoderConfigDescriptor's objectTypeIndication from an esds
 * box payload (version/flags included). 0x40 = MPEG-4 AAC (ASC rides in
 * its DecoderSpecificInfo); 0x69/0x6B are MPEG audio — MP3 bytes in an
 * mp4a sample entry, which must not be muxed as AAC. null = unusable box;
 * the caller keeps its existing codec assumption. */
export function esdsAudioObjectType(esds: Uint8Array): number | null {
  if (esds.length < 5) return null;
  const es = findDescriptor(esds, 4, esds.length, 0x03);
  if (!es) return null;
  const offset = nestedOffset(0x03, esds, es.bodyStart, es.bodyEnd);
  if (offset == null) return null;
  const config = findDescriptor(esds, es.bodyStart + offset, es.bodyEnd, 0x04);
  if (!config || config.bodyStart >= config.bodyEnd) return null;
  return esds[config.bodyStart]!;
}
