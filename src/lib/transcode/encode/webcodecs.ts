// WebCodecs video encoder base shared by the three target implementations
// (encode/h264.ts, h265.ts, av1.ts). A target plugs in a codec-string probe
// sequence and mux-side details; the base handles capability probing with
// hardware-preference fallback, frame scaling, GOP placement, progress and
// cancellation.

import type { EncodeTarget } from "../types";
import { TARGET_UNAVAILABLE_HINTS } from "../types";
import { probeSequenceFor } from "../core/codec";
import { videoBitrateBps } from "../core/bitrate";
import { resolveDimensions } from "../core/strategy";
import type { VideoEncoderAdapter, EncodeParams, EncoderPick, EncodeHooks } from "../core/encoder";
import type { ChunkMeta, EncodedSample } from "../core/types";
import { copyBufferSource } from "../core/types";

export interface WebCodecsEncoderSpec {
  target: EncodeTarget;
  /** H.264 packs NALUs in AVCC (length-prefixed) for MP4. */
  avcFormat?: "avc";
  /** Probe software encoders first (Chromium's bundled OpenH264 / libaom).
   * Hardware H.264 encoders may emit B-frames, whose negative composition
   * offsets the MP4 muxer cannot represent — so H.264 prefers software
   * and only falls back to hardware. */
  softwareFirst: boolean;
  /** Retry probing with a software encoder preference after the platform
   * probe fails (no effect when softwareFirst is set). */
  softwareRetry: boolean;
  /** Keyframe interval in seconds. */
  gopSeconds: number;
}

interface ProbeAttempt {
  codecString: string;
  hardwareAcceleration?: NonNullable<VideoEncoderConfig["hardwareAcceleration"]>;
}

// Encoder backpressure: don't run too far ahead of the hardware.
const MAX_ENCODE_QUEUE = 4;

/** Decode-order DTS reconstruction for B-frame encoders: chunks arrive in
 * decode order carrying presentation timestamps (which dip backwards on
 * B-frames). Assign DTS by arrival (frame-duration steps, strictly
 * increasing); composition offsets (PTS − DTS) then stay non-negative,
 * which the MP4 muxer's ctts v0 requires. Pure logic, vitest-covered. */
export function createDtsTracker(frameDurationUs: number): (cts: number) => number {
  const step = frameDurationUs > 0 ? frameDurationUs : 33_333;
  let nextDtsUs = 0;
  let lastDts = -1;
  return (cts: number) => {
    let dts = Math.min(cts, nextDtsUs);
    if (dts <= lastDts) dts = lastDts + 1;
    lastDts = dts;
    nextDtsUs = dts + step;
    return dts;
  };
}

export function createWebCodecsEncoder(spec: WebCodecsEncoderSpec): VideoEncoderAdapter {
  const buildConfig = (
    attempt: ProbeAttempt,
    dims: { width: number; height: number },
    bitrateBps: number,
  ): VideoEncoderConfig => {
    const config: VideoEncoderConfig = {
      codec: attempt.codecString,
      width: dims.width,
      height: dims.height,
      bitrate: bitrateBps,
      latencyMode: "quality",
    };
    if (attempt.hardwareAcceleration) config.hardwareAcceleration = attempt.hardwareAcceleration;
    if (spec.avcFormat) config.avc = { format: spec.avcFormat };
    return config;
  };

  return {
    target: spec.target,

    async pick(params: EncodeParams): Promise<EncoderPick | null> {
      if (typeof VideoEncoder === "undefined") return null;
      // Quarter-turn rotation swaps the output aspect: the level tables,
      // bitrate and size cap all run on the upright (post-rotation) dims.
      const rotation = (((params.rotationDeg ?? 0) % 360) + 360) % 360;
      const swap = rotation === 90 || rotation === 270;
      const dims = resolveDimensions(
        swap ? params.height : params.width,
        swap ? params.width : params.height,
        params.maxHeight,
      );
      const fps = params.fps > 0 ? params.fps : 30;
      const bitrateBps = videoBitrateBps(dims.width, dims.height, fps, spec.target, params.quality);
      const codecStrings = probeSequenceFor(spec.target, dims.width, dims.height, fps);

      const attempts: ProbeAttempt[] = [];
      if (spec.softwareFirst) {
        for (const codecString of codecStrings) {
          attempts.push({ codecString, hardwareAcceleration: "prefer-software" });
        }
      }
      for (const codecString of codecStrings) {
        attempts.push({ codecString });
      }
      if (!spec.softwareFirst && spec.softwareRetry) {
        for (const codecString of codecStrings) {
          attempts.push({ codecString, hardwareAcceleration: "prefer-software" });
        }
      }

      for (const attempt of attempts) {
        try {
          const support = await VideoEncoder.isConfigSupported(
            buildConfig(attempt, dims, bitrateBps),
          );
          if (support.supported) {
            return {
              codecString: attempt.codecString,
              bitrateBps,
              width: dims.width,
              height: dims.height,
              rotationDeg: rotation,
              gopFrames: Math.max(1, Math.round(fps * spec.gopSeconds)),
              expectedFrames: 0,
              frameDurationUs: Math.max(1, Math.round(1e6 / fps)),
            };
          }
        } catch {
          // Unsupported strings throw on some platforms — keep probing.
        }
      }
      return null;
    },

    async encode(frames, pick, hooks) {
      if (typeof VideoEncoder === "undefined") {
        throw new Error(TARGET_UNAVAILABLE_HINTS[spec.target]);
      }
      const samples: { sample: EncodedSample; meta: ChunkMeta }[] = [];
      let description: Uint8Array | undefined;
      let failure: Error | null = null;
      let wake: (() => void) | null = null;
      // B 帧重建：硬件编码器（Firefox 的 MF H.264 等）按解码序输出，
      // 时间戳是显示序（PTS）且回跳。按到达序重建 DTS，组合偏移 =
      // PTS − DTS 恒非负，ctts v0 即可正确表达显示序。
      const trackDts = createDtsTracker(pick.frameDurationUs > 0 ? pick.frameDurationUs : 33_333);

      const encoder = new VideoEncoder({
        output: (chunk, meta) => {
          const cts = chunk.timestamp < 0 ? 0 : chunk.timestamp;
          const dts = trackDts(cts);
          const data = new Uint8Array(chunk.byteLength);
          chunk.copyTo(data);
          if (!description && meta?.decoderConfig?.description) {
            description = copyBufferSource(meta.decoderConfig.description);
          }
          samples.push({
            sample: {
              data,
              type: chunk.type === "key" ? "key" : "delta",
              timestampUs: cts,
              dtsUs: dts,
              durationUs: chunk.duration ?? 0,
            },
            meta: description ? { description } : {},
          });
          wake?.();
          wake = null;
        },
        error: (e) => {
          failure = new Error(`视频编码失败：${e.message}`);
          wake?.();
          wake = null;
        },
      });

      const config = buildConfig(
        { codecString: pick.codecString },
        { width: pick.width, height: pick.height },
        pick.bitrateBps,
      );
      encoder.configure(config);

      const check = () => {
        if (failure) throw failure;
        hooks.signal.throwIfAborted();
      };

      let framesDone = 0;
      const scaled = pick.width;
      const scaledHeight = pick.height;
      const rotation = pick.rotationDeg ?? 0;
      const swap = rotation === 90 || rotation === 270;
      let canvas: OffscreenCanvas | null = null;

      try {
        for await (const decoded of frames) {
          check();
          let frame: VideoFrame;
          if (rotation === 0 && decoded.width === scaled && decoded.height === scaledHeight) {
            frame = decoded.resource as VideoFrame;
          } else {
            // Downscale (and rotate, per the source's display matrix)
            // through a canvas; never upscale.
            canvas ??= new OffscreenCanvas(scaled, scaledHeight);
            canvas.width = scaled;
            canvas.height = scaledHeight;
            const ctx = canvas.getContext("2d");
            if (!ctx) throw new Error("无法创建缩放缓存（OffscreenCanvas 不可用）");
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = "high";
            const source = decoded.resource as VideoFrame;
            if (rotation === 0) {
              ctx.drawImage(source, 0, 0, scaled, scaledHeight);
            } else {
              // Scale the coded frame to the output aspect, then spin it
              // around the canvas center; for quarter turns the swapped
              // output dims make the scale exact.
              const s = swap ? scaled / decoded.height : scaled / decoded.width;
              const drawW = decoded.width * s;
              const drawH = decoded.height * s;
              ctx.translate(scaled / 2, scaledHeight / 2);
              ctx.rotate((rotation * Math.PI) / 180);
              ctx.drawImage(source, -drawW / 2, -drawH / 2, drawW, drawH);
            }
            frame = new VideoFrame(canvas, {
              timestamp: decoded.timestampUs,
              duration: decoded.durationUs > 0 ? decoded.durationUs : undefined,
            });
            source.close();
          }

          const isKey = framesDone % pick.gopFrames === 0;
          encoder.encode(frame, { keyFrame: isKey });
          frame.close();
          framesDone++;

          // Wait for encoder capacity while draining produced samples.
          while (encoder.encodeQueueSize > MAX_ENCODE_QUEUE) {
            check();
            if (samples.length > 0) drain(samples, hooks);
            await new Promise<void>((resolve) => {
              wake = resolve;
              encoder.ondequeue = () => resolve();
            });
            encoder.ondequeue = null;
            wake = null;
          }
          if (samples.length > 0) drain(samples, hooks);
          if (pick.expectedFrames > 0) {
            hooks.onLocalProgress(Math.min(1, framesDone / pick.expectedFrames));
          } else {
            hooks.onLocalProgress(0);
          }
        }
        check();
        try {
          await encoder.flush();
        } catch {
          check();
          throw new Error("视频编码收尾失败");
        }
        drain(samples, hooks);
        hooks.onLocalProgress(1);
        return { frames: framesDone };
      } finally {
        encoder.ondequeue = null;
        wake = null;
        if (encoder.state !== "closed") encoder.close();
        samples.length = 0;
      }
    },
  };
}

// Forwards produced samples to the hooks (the pipeline normalizes + muxes).
function drain(samples: { sample: EncodedSample; meta: ChunkMeta }[], hooks: EncodeHooks): void {
  while (samples.length > 0) {
    const item = samples.shift()!;
    hooks.onSample(item.sample, item.meta);
  }
}
