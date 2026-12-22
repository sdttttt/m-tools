import { describe, expect, it } from "vitest";
import { esdsAudioObjectType, extractAacAsc } from "./esds";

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

describe("esdsAudioObjectType", () => {
  // Same tree shape as esdsWithAsc, but the object type byte is a parameter.
  const esdsWithOti = (oti: number, withDsi: boolean): Uint8Array => {
    const dcdBody = [oti, 0x15, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    const dsi = withDsi ? [0x05, 2, 0x12, 0x10] : [];
    const dcd = [0x04, dcdBody.length + dsi.length, ...dcdBody, ...dsi];
    const esBody = [0, 1, 0, ...dcd];
    const es = [0x03, esBody.length, ...esBody];
    return new Uint8Array([0, 0, 0, 0, ...es]);
  };

  it("reports 0x40 for MPEG-4 AAC", () => {
    expect(esdsAudioObjectType(esdsWithOti(0x40, true))).toBe(0x40);
    expect(esdsAudioObjectType(esdsWithOti(0x40, false))).toBe(0x40);
  });

  it("reports MPEG audio object types for MP3-in-mp4a", () => {
    expect(esdsAudioObjectType(esdsWithOti(0x69, false))).toBe(0x69);
    expect(esdsAudioObjectType(esdsWithOti(0x6b, false))).toBe(0x6b);
  });

  it("returns null for unusable payloads", () => {
    expect(esdsAudioObjectType(new Uint8Array())).toBeNull();
    expect(esdsAudioObjectType(new Uint8Array([0, 0, 0, 0]))).toBeNull();
  });
});
