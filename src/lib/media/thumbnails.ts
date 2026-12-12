// Filmstrip thumbnails for the trim timeline, the WebCodecs counterpart of
// Thumbnails in ffmpeg/thumb.go: count stills spread evenly over the whole
// video, scaled to the requested width, as JPEG data URLs. A frame that
// fails degrades to an empty string placeholder, matching the desktop
// "solid track" fallback.

import { decodeRange, parseVideo, planSamples } from "./demux";
import type { ParsedVideo } from "./demux";
import { createCanvas2d } from "./gif";
import { ensureDecoderSupported } from "./probe";
import { beginMediaTask, endMediaTask, mergeSignals, abortError } from "./task";
import { clampThumbParams } from "./types";

// JPEG -q:v 4 on the desktop encoder; 0.8 lands in the same visual range.
const JPEG_QUALITY = 0.8;

// Standard base64 (RFC 4648), the same alphabet Go's StdEncoding uses.
export function bytesToBase64(bytes: Uint8Array): string {
  const table = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]!;
    const b1 = i + 1 < bytes.length ? bytes[i + 1]! : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2]! : 0;
    out += table[b0 >> 2];
    out += table[((b0 & 3) << 4) | (b1 >> 4)];
    out += i + 1 < bytes.length ? table[((b1 & 15) << 2) | (b2 >> 6)] : "=";
    out += i + 2 < bytes.length ? table[b2 & 63] : "=";
  }
  return out;
}

function canvasToJpegBlob(canvas: OffscreenCanvas | HTMLCanvasElement): Promise<Blob> {
  if ("convertToBlob" in canvas) {
    return canvas.convertToBlob({ type: "image/jpeg", quality: JPEG_QUALITY });
  }
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("JPEG 编码失败"))),
      "image/jpeg",
      JPEG_QUALITY,
    ),
  );
}

// Thumbnail target height for a given width (like scale=W:-2, even).
function thumbHeight(video: ParsedVideo, width: number): number {
  return Math.max(2, Math.round((width * video.height) / video.width / 2) * 2);
}

// Evenly samples count frames across the whole video. One media task at a
// time (shared guard with convert/preview); slots that fail become ""
// placeholders so the filmstrip keeps its shape.
export async function videoThumbnails(file: File, count: number, width: number): Promise<string[]> {
  const params = clampThumbParams(count, width);
  const controller = beginMediaTask("缩略图");
  const linked = mergeSignals(controller);
  try {
    const video = await parseVideo(file);
    await ensureDecoderSupported(video);
    if (video.durationSec <= 0) throw new Error("缩略图：视频时长无效");

    // A frame rate of count/duration samples the whole clip evenly, like
    // the desktop fps=count/duration filter.
    const plan = planSamples(video.samples, {
      startSec: 0,
      durationSec: video.durationSec,
      fps: params.count / video.durationSec,
    });
    const out: string[] = Array.from({ length: params.count }, () => "");
    const slots = plan.slots.slice(0, params.count);
    let slot = 0;
    for await (const frame of decodeRange(video, plan.from, plan.to, linked.signal)) {
      try {
        while (slot < slots.length && video.samples[slots[slot]!]!.ctsUs === frame.timestamp) {
          try {
            const height = thumbHeight(video, params.width);
            const { canvas, ctx } = createCanvas2d(params.width, height);
            ctx.drawImage(frame, 0, 0, canvas.width, canvas.height);
            const blob = await canvasToJpegBlob(canvas);
            const bytes = new Uint8Array(await blob.arrayBuffer());
            out[slot] = "data:image/jpeg;base64," + bytesToBase64(bytes);
          } catch {
            // keep the empty placeholder for this slot
          }
          slot++;
        }
      } finally {
        frame.close();
      }
    }
    return out;
  } catch (e) {
    if (controller.signal.aborted) throw abortError("缩略图");
    throw e;
  } finally {
    linked.dispose();
    endMediaTask();
  }
}
