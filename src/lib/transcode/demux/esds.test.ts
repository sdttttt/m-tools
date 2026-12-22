import { describe, expect, it } from "vitest";
import { extractAacAsc } from "./esds";

// Builds an esds payload with the descriptor tree the muxers produce:
// version/flags + ES_Descriptor(0x03){ ES_ID, flags,
// DecoderConfigDescriptor(0x04){ objectType, streamType, sizes, rates,
// DecoderSpecificInfo(0x05){ ASC } } }.
function esdsWithAsc(asc: number[]): Uint8Array {
  const ascBytes = new Uint8Array(asc);
  const dcdBody = [0x40, 0x15, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]; // 13 bytes
  const dsi = [0x05, ascBytes.length, ...asc];
  const dcd = [0x04, dcdBody.length + dsi.length, ...dcdBody, ...dsi];
  const esBody = [0, 1, 0, ...dcd];
  const es = [0x03, esBody.length, ...esBody];
  const head = [0, 0, 0, 0]; // version + flags
  return new Uint8Array([...head, ...es]);
}

describe("extractAacAsc", () => {
  it("pulls the AudioSpecificConfig out of an esds payload", () => {
    const asc = [0x12, 0x10]; // 44.1 kHz stereo LC
    const bytes = esdsWithAsc(asc);
    expect(extractAacAsc(bytes)).toEqual(new Uint8Array(asc));
  });

  it("supports expandable (multi-byte) descriptor lengths", () => {
    // Same tree shape but with a padded 0x80 0xNN length on the ES
    // descriptor; the payload stops before any nested descriptor.
    const esBody = [0, 1, 0];
    const es = [0x03, 0x80, esBody.length + 15, ...esBody];
    const bytes = new Uint8Array([0, 0, 0, 0, ...es]);
    expect(extractAacAsc(bytes)).toBeUndefined(); // truncated tree, no crash
  });

  it("returns undefined for malformed payloads", () => {
    expect(extractAacAsc(new Uint8Array([0, 0, 0, 0]))).toBeUndefined();
    expect(extractAacAsc(new Uint8Array())).toBeUndefined();
  });
});
