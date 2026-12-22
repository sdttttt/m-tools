// AV1 target: Chromium desktop ships a software libaom encoder (plus
// hardware encoders where present); Firefox and Safari have none, so the
// probe keeps this target gated there.

import { createWebCodecsEncoder } from "./webcodecs";

export const AV1_ENCODER = createWebCodecsEncoder({
  target: "av1",
  softwareFirst: false,
  softwareRetry: true,
  gopSeconds: 5,
});
