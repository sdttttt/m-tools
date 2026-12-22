// H.264 target: High → Main → Baseline codec strings, AVCC framing for the
// MP4 muxer, and a software-encoder retry (Chromium bundles OpenH264) so
// H.264 output works even without a hardware encoder.

import { createWebCodecsEncoder } from "./webcodecs";

export const H264_ENCODER = createWebCodecsEncoder({
  target: "h264",
  avcFormat: "avc",
  // OpenH264 (software) never emits B-frames, and hardware H.264 encoders
  // sometimes do — which the MP4 muxer cannot represent. Prefer software,
  // fall back to hardware when no software encoder exists (Firefox).
  softwareFirst: true,
  softwareRetry: false,
  gopSeconds: 4,
});
