import { describe, expect, it } from "vitest";
import { buildAudioSpecificConfig } from "./aac";

describe("buildAudioSpecificConfig", () => {
  it("builds the classic 44.1 kHz stereo LC header", () => {
    // AOT 2 (00010) freq idx 4 (0100) channels 2 (0010) → 0x12 0x10
    expect(buildAudioSpecificConfig(44_100, 2)).toEqual(new Uint8Array([0x12, 0x10]));
  });

  it("builds headers for other common rates", () => {
    // 48 kHz stereo: AOT 2 (00010) freq idx 3 (0011) ch 2 (0010) → 0x13 0x10?
    // byte1 = 00010 001 = 0x11, byte2 = 1 0010 000 = 0x90
    expect(buildAudioSpecificConfig(48_000, 2)).toEqual(new Uint8Array([0x11, 0x90]));
    // 96 kHz mono: freq idx 0 → byte1 = 00010 000 = 0x10, byte2 = 0 0001 000 = 0x08
    expect(buildAudioSpecificConfig(96_000, 1)).toEqual(new Uint8Array([0x10, 0x08]));
  });

  it("rejects rates outside the table", () => {
    expect(() => buildAudioSpecificConfig(44_056, 2)).toThrow("采样率");
  });
});
