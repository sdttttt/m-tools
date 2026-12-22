// AudioSpecificConfig (ASC) construction for AAC streams: the two-byte
// header that esds (muxer) and AudioDecoderConfig (decoder) both expect.
// Pure byte logic.

/** MPEG-4 sampling frequency index table (ISO 14496-3 Table 1.16). */
const FREQ_INDEX: { rate: number; index: number }[] = [
  { rate: 96_000, index: 0 },
  { rate: 88_200, index: 1 },
  { rate: 64_000, index: 2 },
  { rate: 48_000, index: 3 },
  { rate: 44_100, index: 4 },
  { rate: 32_000, index: 5 },
  { rate: 24_000, index: 6 },
  { rate: 22_050, index: 7 },
  { rate: 16_000, index: 8 },
  { rate: 12_000, index: 9 },
  { rate: 11_025, index: 10 },
  { rate: 8_000, index: 11 },
  { rate: 7_350, index: 12 },
];

/** Builds the 2-byte ASC for an AAC-LC stream at the given rate/channels. */
export function buildAudioSpecificConfig(sampleRate: number, channels: number): Uint8Array {
  const entry = FREQ_INDEX.find((e) => e.rate === sampleRate);
  if (!entry) throw new Error(`不支持的音频采样率：${sampleRate} Hz`);
  const ch = Math.min(7, Math.max(1, Math.round(channels)));
  // 5 bits AOT (2 = AAC-LC) + 4 bits freq index + 4 bits channel config.
  const byte1 = (2 << 3) | (entry.index >> 1);
  const byte2 = ((entry.index & 1) << 7) | (ch << 3); // GASpecific bits = 0
  return new Uint8Array([byte1, byte2]);
}
