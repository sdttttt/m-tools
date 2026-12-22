// Progress mapping: fixed stage weights over the three pipeline stages
// (demux 10 / transcode 80 / mux 10), mirroring the Mp4Gif tool's weights
// so both video tools feel consistent. Pure logic.

import type { TranscodeProgress, TranscodeStage } from "../types";

const WEIGHTS: Record<TranscodeStage, number> = { demux: 10, transcode: 80, mux: 10 };
const STARTS: Record<TranscodeStage, number> = { demux: 0, transcode: 10, mux: 90 };

/** Maps a stage-local 0..1 value to the global 0..100 scale. */
export function stageProgress(stage: TranscodeStage, local01: number): number {
  const clamped = Math.min(1, Math.max(0, local01));
  return Math.round((STARTS[stage] + WEIGHTS[stage] * clamped) * 10) / 10;
}

/** Local encode progress from the frame count (0 when the total is unknown). */
export function encodeLocalProgress(framesDone: number, framesTotal: number): number {
  if (framesTotal <= 0) return 0;
  return Math.min(1, framesDone / framesTotal);
}

export function makeProgress(stage: TranscodeStage, local01: number): TranscodeProgress {
  return { stage, value: stageProgress(stage, local01) };
}
