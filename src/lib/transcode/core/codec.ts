// Codec-string construction and probing sequences, per encoding type. These
// are the pure-logic hearts of the encode implementations: level selection
// runs off ITU/behavior tables and the final strings are always re-validated
// by VideoEncoder.isConfigSupported at runtime, so a conservative table is
// safe — the probe decides, the tables only order the candidates.

import type { EncodeTarget, QualityTier } from "../types";

// ---------------------------------------------------------------------------
// H.264 (avc1.PPCCLL: profile / constraints / level, each one hex byte)

export type H264Profile = "baseline" | "main" | "high";

const H264_PROFILE_BYTE: Record<H264Profile, number> = { baseline: 66, main: 77, high: 100 };

/** Annex A limits: max frame size and frame rate in macroblocks (16×16). */
const H264_LEVELS: { level: string; maxFS: number; maxMBPS: number }[] = [
  { level: "3.0", maxFS: 1620, maxMBPS: 40_500 },
  { level: "3.1", maxFS: 3600, maxMBPS: 108_000 },
  { level: "3.2", maxFS: 5120, maxMBPS: 216_000 },
  { level: "4.0", maxFS: 8192, maxMBPS: 245_760 },
  { level: "4.1", maxFS: 8192, maxMBPS: 245_760 },
  { level: "4.2", maxFS: 8704, maxMBPS: 522_240 },
  { level: "5.0", maxFS: 22_080, maxMBPS: 589_824 },
  { level: "5.1", maxFS: 36_864, maxMBPS: 983_040 },
  { level: "5.2", maxFS: 36_864, maxMBPS: 2_073_600 },
];

/** Smallest H.264 level that fits the picture size and macroblock rate. */
export function h264LevelFor(width: number, height: number, fps: number): string {
  const rate = Math.max(1, Math.round(fps || 30));
  const mbWidth = Math.ceil(width / 16);
  const mbHeight = Math.ceil(height / 16);
  const mbCount = mbWidth * mbHeight;
  const mbps = mbCount * rate;
  for (const spec of H264_LEVELS) {
    if (mbCount <= spec.maxFS && mbps <= spec.maxMBPS) return spec.level;
  }
  return "5.2";
}

export function h264CodecString(profile: H264Profile, level: string): string {
  const hex = (v: number) => (v + 0x100).toString(16).slice(1).toUpperCase();
  const levelByte = Math.round(Number(level) * 10);
  return `avc1.${hex(H264_PROFILE_BYTE[profile])}00${hex(levelByte)}`;
}

/** Probe sequence for the target size: High, then Main, then Baseline —
 * all at the computed level. Baseline matters most for the software
 * encoder path: OpenH264 only encodes Baseline/Main, so pinning Baseline
 * to 3.1 would make every software probe fail at 1080p and silently
 * fall back to hardware (which may emit B-frames). */
export function h264ProbeSequence(width: number, height: number, fps: number): string[] {
  const level = h264LevelFor(width, height, fps);
  return [
    h264CodecString("high", level),
    h264CodecString("main", level),
    h264CodecString("baseline", level),
  ];
}

// ---------------------------------------------------------------------------
// H.265 (hev1.1.6.L<levelIdc>.B0: Main profile, tier L)

const HEVC_LEVELS: { idc: number; maxLumaPS: number; maxLumaSR: number }[] = [
  { idc: 93, maxLumaPS: 983_040, maxLumaSR: 39_321_600 }, //  3.1
  { idc: 120, maxLumaPS: 2_228_224, maxLumaSR: 70_164_480 }, // 4.0
  { idc: 123, maxLumaPS: 2_228_224, maxLumaSR: 140_328_960 }, // 4.1
  { idc: 126, maxLumaPS: 2_228_224, maxLumaSR: 196_608_000 }, // 4.2
  { idc: 150, maxLumaPS: 8_912_896, maxLumaSR: 209_510_400 }, // 5.0
  { idc: 153, maxLumaPS: 8_912_896, maxLumaSR: 417_792_000 }, // 5.1
];

/** HEVC level_idc for the target size (93 = 3.1 … 153 = 5.1). */
export function hevcLevelFor(width: number, height: number, fps: number): number {
  const rate = Math.max(1, Math.round(fps || 30));
  const pixels = width * height;
  const perSecond = pixels * rate;
  for (const spec of HEVC_LEVELS) {
    if (pixels <= spec.maxLumaPS && perSecond <= spec.maxLumaSR) return spec.idc;
  }
  return 153;
}

export function hevcCodecString(levelIdc: number): string {
  return `hev1.1.6.L${levelIdc}.B0`;
}

export function hevcProbeSequence(width: number, height: number, fps: number): string[] {
  return [hevcCodecString(hevcLevelFor(width, height, fps))];
}

// ---------------------------------------------------------------------------
// AV1 (av01.0.<levelSeq><tier>.<bitDepth>; Main profile, Main tier, 8 bit).
// Level seq numbers: 4.0 → "08", 4.2 → "10", 5.0 → "12", 5.1 → "13",
// 5.3 → "15". Over-specifying the level is always safe; the runtime probe
// revalidates, so this table is a conservative cap, not a spec claim.

/** Pixel-area ceilings per level seq (our policy; probe decides). */
const AV1_LEVELS: { seq: string; maxPixels: number }[] = [
  { seq: "08", maxPixels: 2_296_576 }, // 1080p class
  { seq: "12", maxPixels: 4_194_304 }, // 1440p class
  { seq: "13", maxPixels: 8_847_360 }, // 4K class
  { seq: "15", maxPixels: Number.POSITIVE_INFINITY }, // 8K class
];

export function av1LevelFor(width: number, height: number, fps: number): string {
  const rate = Math.max(1, Math.round(fps || 30));
  // 60 fps inputs get bumped one level class so the pixel rate stays sane.
  const pixels = width * height * (rate > 45 ? 2 : 1);
  for (const spec of AV1_LEVELS) {
    if (pixels <= spec.maxPixels) return spec.seq;
  }
  return "15";
}

export function av1CodecString(levelSeq: string, bitDepth = 8): string {
  return `av01.0.${levelSeq}M.${String(bitDepth).padStart(2, "0")}`;
}

export function av1ProbeSequence(width: number, height: number, fps: number): string[] {
  return [av1CodecString(av1LevelFor(width, height, fps))];
}

// ---------------------------------------------------------------------------
// Shared helpers

/** Ordered codec-string candidates for an encode target at a given size. */
export function probeSequenceFor(
  target: EncodeTarget,
  width: number,
  height: number,
  fps: number,
): string[] {
  switch (target) {
    case "h264":
      return h264ProbeSequence(width, height, fps);
    case "h265":
      return hevcProbeSequence(width, height, fps);
    case "av1":
      return av1ProbeSequence(width, height, fps);
  }
}

/** Container-level codec id each target muxes into. */
export function muxCodecIdFor(target: EncodeTarget): "avc" | "hevc" | "av1" {
  switch (target) {
    case "h264":
      return "avc";
    case "h265":
      return "hevc";
    case "av1":
      return "av1";
  }
}

/** Short human-readable form for UI badges, e.g. "H.264 High@4.0". */
export function describeCodecString(codec: string): string {
  const [family = "", ...rest] = codec.split(".");
  if (family.startsWith("avc") && rest.length >= 1) {
    // avc1.PPCCLL: profile / constraints / level in one 6-digit hex segment.
    const seg = rest[0] ?? "";
    if (seg.length >= 6) {
      const profileByte = parseInt(seg.slice(0, 2), 16);
      const levelByte = parseInt(seg.slice(4, 6), 16);
      const profile =
        profileByte === 100
          ? "High"
          : profileByte === 77
            ? "Main"
            : profileByte === 66
              ? "Baseline"
              : "";
      return `H.264 ${profile}@${(levelByte / 10).toFixed(1)}`.trim();
    }
  }
  if ((family === "hev1" || family === "hvc1") && rest.length >= 3) {
    const idc = parseInt((rest[2] ?? "").replace(/^L/, ""), 10);
    if (Number.isFinite(idc) && idc > 0) return `H.265 Main@${(idc / 30).toFixed(1)}`;
  }
  if (family === "av01") {
    const level = rest[1] ?? "";
    return `AV1 Main@${(parseInt(level, 10) / 2).toFixed(1)}`;
  }
  return codec;
}

/** Source quality tier → bits per pixel (H.264 baseline; other targets scale). */
export function bitsPerPixel(quality: QualityTier): number {
  switch (quality) {
    case "high":
      return 0.1;
    case "balanced":
      return 0.06;
    case "compact":
      return 0.032;
  }
}

/** Modern codecs reach the same perceived quality at lower bitrate. */
export function codecBitrateFactor(target: EncodeTarget): number {
  switch (target) {
    case "h264":
      return 1;
    case "h265":
      return 0.6;
    case "av1":
      return 0.5;
  }
}
