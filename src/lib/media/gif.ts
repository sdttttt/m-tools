// The main video→GIF pipeline, a browser equivalent of the desktop two-pass
// palettegen/paletteuse run in ffmpeg/gif.go: pass 1 decodes the trim range
// and collects a bounded sample of scaled frames to build the global
// palette (weighted 0..30% like the desktop palette pass), pass 2 decodes
// again, dithers against that palette and writes the GIF (30..100%).

import { GIFEncoder } from "gifenc";
import { decodeRange, parseVideo, planSamples } from "./demux";
import { createPaletteEngine } from "./palette";
import type { FramePixels } from "./palette";
import { ensureDecoderSupported } from "./probe";
import { beginMediaTask, endMediaTask, mergeSignals, abortError } from "./task";
import type { ClipPreview, GifProgress, GifRequest, GifResult } from "./types";
import { clampPreviewRequest, normalizeGifRequest } from "./types";

// Palette building samples a bounded number of frames spread evenly over
// the clip: the decoder must run through the whole range anyway (later
// frames reference earlier ones), but holding every scaled frame in memory
// would blow up on long clips. 64 frames at the default width ≈ 8 MB.
const PALETTE_SAMPLE_FRAMES = 64;

// Picks which palette slots to sample: all of them when the clip is short,
// otherwise an even spread across the clip.
export function pickPaletteTargets(
  slots: number[],
  ctsByIndex: (index: number) => number,
  max: number,
): Set<number> {
  const targets = new Set<number>();
  if (slots.length <= max) {
    for (const idx of slots) targets.add(ctsByIndex(idx));
    return targets;
  }
  for (let k = 0; k < max; k++) {
    targets.add(ctsByIndex(slots[Math.floor((k * slots.length) / max)]!));
  }
  return targets;
}

// Mirrors ffmpeg's scale=w:-2: fixed width, height derived from the source
// aspect ratio and rounded to an even number. Never upscales.
export function scaledSize(srcW: number, srcH: number, maxWidth: number): { w: number; h: number } {
  if (srcW <= 0 || srcH <= 0) throw new Error("视频尺寸无效");
  const w = Math.max(2, Math.min(srcW, Math.max(2, Math.floor(maxWidth))));
  const h = Math.max(2, Math.round((w * srcH) / srcW / 2) * 2);
  return { w, h };
}

// Progress mapping mirrors the desktop stageReporter: palette analysis owns
// 0..30 of the overall percent, encoding owns 30..100.
export function palettePercent(done: number, total: number): number {
  return stagePercent(done, total, 0, 30);
}

export function encodePercent(done: number, total: number): number {
  return stagePercent(done, total, 30, 100);
}

function stagePercent(done: number, total: number, from: number, to: number): number {
  const pct = total > 0 ? Math.min(Math.max(done / total, 0), 1) : 1;
  return from + pct * (to - from);
}

export function createCanvas2d(
  w: number,
  h: number,
): {
  canvas: OffscreenCanvas | HTMLCanvasElement;
  ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
} {
  if (typeof OffscreenCanvas !== "undefined") {
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (ctx) return { canvas, ctx };
  }
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("无法创建画布上下文");
  return { canvas, ctx };
}

function frameToPixels(frame: VideoFrame, w: number, h: number): FramePixels {
  const { ctx } = createCanvas2d(w, h);
  ctx.drawImage(frame, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

interface RunOptions {
  signal?: AbortSignal;
  onProgress?: (p: GifProgress) => void;
}

interface RunResult {
  blob: Blob;
  width: number;
  height: number;
  frames: number;
}

async function runPipeline(file: File, req: GifRequest, opts: RunOptions): Promise<RunResult> {
  const video = await parseVideo(file);
  await ensureDecoderSupported(video);

  const norm = normalizeGifRequest(req, { fps: video.fps, width: video.width });
  const plan = planSamples(video.samples, {
    startSec: norm.startSec,
    durationSec: norm.durationSec,
    fps: norm.fps,
  });
  if (plan.slots.length === 0) throw new Error("截取范围内没有视频帧，请调整截取范围");
  const size = scaledSize(video.width, video.height, norm.maxWidth);
  const ctsOf = (index: number) => video.samples[index]!.ctsUs;
  const rangeLen = plan.to - plan.from + 1;

  // Pass 1: decode the range, keep an even sample of frames for the palette.
  const paletteCts = pickPaletteTargets(plan.slots, ctsOf, PALETTE_SAMPLE_FRAMES);
  const paletteFrames: FramePixels[] = [];
  let decoded = 0;
  for await (const frame of decodeRange(video, plan.from, plan.to, opts.signal)) {
    decoded++;
    try {
      if (paletteCts.has(frame.timestamp)) {
        paletteFrames.push(frameToPixels(frame, size.w, size.h));
      }
    } finally {
      frame.close();
    }
    opts.onProgress?.({ stage: "palette", percent: palettePercent(decoded, rangeLen) });
  }

  const engine = createPaletteEngine(paletteFrames, norm.quality);
  paletteFrames.length = 0; // pixels are consumed; free them before encoding

  // Pass 2: decode again, map to the palette and write the GIF.
  const gif = GIFEncoder();
  let written = 0;
  let slotCursor = 0;
  let decoded2 = 0;
  for await (const frame of decodeRange(video, plan.from, plan.to, opts.signal)) {
    decoded2++;
    try {
      // Frames arrive in presentation order and slots ascend with them;
      // one decoded frame may fill several slots when the target fps is
      // below the sample rate.
      let indices: Uint8Array | null = null;
      while (slotCursor < plan.slots.length && ctsOf(plan.slots[slotCursor]!) === frame.timestamp) {
        if (!indices) {
          const pixels = frameToPixels(frame, size.w, size.h);
          indices = engine.indicesFor(pixels.data, pixels.width, pixels.height);
        }
        const first = written === 0;
        gif.writeFrame(indices, size.w, size.h, {
          delay: plan.delayMs,
          repeat: 0,
          ...(first ? { palette: engine.palette } : {}),
        });
        written++;
        slotCursor++;
      }
    } finally {
      frame.close();
    }
    opts.onProgress?.({ stage: "encode", percent: encodePercent(decoded2, rangeLen) });
  }

  if (written === 0) throw new Error("截取范围内没有可用的视频帧，请调整截取范围");
  gif.finish();
  const bytes = gif.bytes();
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  return {
    blob: new Blob([copy], { type: "image/gif" }),
    width: size.w,
    height: size.h,
    frames: written,
  };
}

// Converts the trimmed range to a looping GIF. One media task runs at a
// time; an already-running task makes this reject with
// "已有任务在运行，请先取消" until cancelMediaTask() is called.
export async function convertToGif(
  file: File,
  req: GifRequest,
  onProgress?: (p: GifProgress) => void,
  signal?: AbortSignal,
): Promise<GifResult> {
  const controller = beginMediaTask("转换");
  const linked = mergeSignals(controller, signal);
  const start = performance.now();
  try {
    const res = await runPipeline(file, req, { signal: linked.signal, onProgress });
    return { ...res, durationMs: Math.round(performance.now() - start) };
  } catch (e) {
    if (controller.signal.aborted) throw abortError("转换");
    throw e;
  } finally {
    linked.dispose();
    endMediaTask();
  }
}

// Renders a quick low-resolution preview of the clip range: same quality
// choice as a conversion, but capped to 3 s / 320 px / 15 fps, matching the
// desktop Preview.
export async function previewClip(
  file: File,
  req: GifRequest,
  signal?: AbortSignal,
): Promise<ClipPreview> {
  const controller = beginMediaTask("预览");
  const linked = mergeSignals(controller, signal);
  const capped = clampPreviewRequest(req);
  const start = performance.now();
  try {
    const res = await runPipeline(file, capped, { signal: linked.signal });
    return {
      ...res,
      durationSec: capped.durationSec,
      sizeBytes: res.blob.size,
      durationMs: Math.round(performance.now() - start),
    };
  } catch (e) {
    if (controller.signal.aborted) throw abortError("预览");
    throw e;
  } finally {
    linked.dispose();
    endMediaTask();
  }
}
