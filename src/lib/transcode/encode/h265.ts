// H.265 (HEVC) target: hardware-only in every browser that exposes it
// (Windows Media Foundation / Apple VideoToolbox). The runtime probe keeps
// it disabled where no encoder exists — Firefox has none at all.

import { createWebCodecsEncoder } from "./webcodecs";

export const H265_ENCODER = createWebCodecsEncoder({
  target: "h265",
  softwareFirst: false,
  softwareRetry: false,
  gopSeconds: 4,
});
