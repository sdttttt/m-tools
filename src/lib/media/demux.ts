// Container and sample layer: parse MP4/MOV/M4V with mp4box.js, plan which
// samples to decode (nearest frame per output slot, like the ffmpeg fps
// filter), extract the decoder configuration record and drive VideoDecoder.

import { createFile, MP4BoxBuffer } from "mp4box";
import type { Movie, SampleEntry, Track } from "mp4box";

// Container acceptance: everything mp4box.js can parse (the ISO-BMFF
// family: MP4 / MOV / M4V). WebM/MKV (EBML) and AVI have no box structure
// and are rejected before parsing starts.
const ISO_TOP_LEVEL_TYPES = new Set(["ftyp", "moov", "mdat", "styp", "free", "skip", "wide"]);

// Walks the first top-level boxes looking for an ISO-BMFF signature.
export function sniffIsoBmff(head: Uint8Array): boolean {
  let off = 0;
  let found = false;
  for (let i = 0; i < 4 && !found; i++) {
    if (off + 8 > head.length) break;
    let size = readU32(head, off);
    const type = readType(head, off + 4);
    if (!type) break;
    if (type === "ftyp" || type === "moov" || type === "mdat" || type === "styp") found = true;
    else if (!ISO_TOP_LEVEL_TYPES.has(type)) break;
    if (size === 1) {
      // 64-bit extended size: parse it so long boxes don't stop the walk.
      if (off + 16 > head.length) break;
      size = readU64(head, off + 8);
      if (size < 16) break;
    } else if (size === 0) {
      break; // box extends to the end of the file
    } else if (size < 8) {
      break;
    }
    off += size;
  }
  return found;
}

function readType(bytes: Uint8Array, off: number): string | null {
  if (off + 4 > bytes.length) return null;
  let s = "";
  for (let i = 0; i < 4; i++) {
    const c = bytes[off + i]!;
    if (c < 0x20 || c > 0x7e) return null;
    s += String.fromCharCode(c);
  }
  return s;
}

function readU32(bytes: Uint8Array, off: number): number {
  return (
    ((bytes[off]! << 24) | (bytes[off + 1]! << 16) | (bytes[off + 2]! << 8) | bytes[off + 3]!) >>> 0
  );
}

function readU64(bytes: Uint8Array, off: number): number {
  const hi = readU32(bytes, off);
  const lo = readU32(bytes, off + 4);
  return hi * 4294967296 + lo;
}

// Fixed part of a visual sample entry before its first child box: 8 header
// bytes, 6 reserved, 2 data_reference_index, 16 visual pre-defined fields,
// then width/height (4), resolutions (8), reserved (4), frame_count (2),
// compressorname (32), depth (2), pre_defined (2).
const VISUAL_ENTRY_HEADER = 86;

// Finds a child box (avcC/hvcC/av1C/vpcC) inside a sample entry and returns
// its payload — the decoder configuration record WebCodecs configure()
// expects as `description`.
export function findRecordBox(entry: Uint8Array, fourcc: string): Uint8Array | undefined {
  let off = VISUAL_ENTRY_HEADER;
  while (off + 8 <= entry.length) {
    const size = readU32(entry, off);
    const type = readType(entry, off + 4);
    if (!type) return undefined;
    if (size < 8 || off + size > entry.length) return undefined;
    if (type === fourcc) return entry.slice(off + 8, off + size);
    off += size;
  }
  return undefined;
}

// AVCC → Annex B. MP4 stores H.264/HEVC NAL units length-prefixed; without
// a decoder record WebCodecs expects start-code framing. Used only when the
// sample entry carries no avcC/hvcC (avc3/hev1 style in-band parameters).
export function avccToAnnexB(data: Uint8Array, lengthSize = 4): Uint8Array {
  let total = 0;
  let count = 0;
  for (let off = 0; off + lengthSize <= data.length; count++) {
    let len = 0;
    for (let i = 0; i < lengthSize; i++) len = (len << 8) | data[off + i]!;
    if (len <= 0 || off + lengthSize + len > data.length) {
      throw new Error("视频样本数据损坏（NALU 长度非法）");
    }
    total += 4 + len;
    off += lengthSize + len;
  }
  if (count === 0) throw new Error("视频样本数据损坏（没有 NALU）");
  const out = new Uint8Array(total);
  let w = 0;
  for (let off = 0; off + lengthSize <= data.length;) {
    let len = 0;
    for (let i = 0; i < lengthSize; i++) len = (len << 8) | data[off + i]!;
    out[w++] = 0;
    out[w++] = 0;
    out[w++] = 0;
    out[w++] = 1;
    out.set(data.subarray(off + lengthSize, off + lengthSize + len), w);
    w += len;
    off += lengthSize + len;
  }
  return out;
}

// Builds the full avc1 codec string (profile/compat/level) from an
// AVCDecoderConfigurationRecord, for tracks whose codec string lacks the
// parameter suffix.
export function avcProfileString(description: Uint8Array): string | null {
  if (description.length < 4 || description[0] !== 1) return null;
  const hex = (v: number) => (v + 0x100).toString(16).slice(1);
  return `avc1.${hex(description[1]!)}${hex(description[2]!)}${hex(description[3]!)}`;
}

export type CodecKind = "h264" | "hevc" | "av1" | "vp9" | "other";

export function codecKind(codec: string): CodecKind {
  const base = codec.split(".")[0] ?? "";
  switch (base) {
    case "avc1":
    case "avc2":
    case "avc3":
    case "avc4":
      return "h264";
    case "hvc1":
    case "hev1":
    case "hvc2":
    case "hev2":
      return "hevc";
    case "av01":
      return "av1";
    case "vp08":
    case "vp09":
      return "vp9";
    default:
      return "other";
  }
}

const RECORD_FOURCC: Partial<Record<CodecKind, string>> = {
  h264: "avcC",
  hevc: "hvcC",
  av1: "av1C",
  vp9: "vpcC",
};

// Light per-sample metadata (decode order). Timestamps are microseconds,
// the unit WebCodecs uses.
export interface SampleMeta {
  index: number;
  ctsUs: number;
  dtsUs: number;
  durationUs: number;
  isSync: boolean;
}

export interface ParsedVideo {
  /** Codec string for VideoDecoder, e.g. "avc1.640028". */
  codec: string;
  kind: CodecKind;
  width: number;
  height: number;
  /** Average frame rate from the sample table (may be 0). */
  fps: number;
  durationSec: number;
  frameCount: number;
  /** Decoder configuration record (AVCC/HVCC/…), when the file has one. */
  description?: Uint8Array;
  /** True when samples need AVCC→Annex B conversion (no record present). */
  annexB: boolean;
  /** Sample table in decode order. */
  samples: SampleMeta[];
  /** Sample payload bytes for one decode-order index. */
  readSample(index: number): Uint8Array;
}

const CHUNK_BYTES = 8 * 1024 * 1024;

// Parses the whole file (chunked appendBuffer, keeping mdat bytes so
// samples stay readable) and describes its first video track.
export async function parseVideo(file: File): Promise<ParsedVideo> {
  const head = new Uint8Array(await file.slice(0, 256).arrayBuffer());
  if (!sniffIsoBmff(head)) {
    throw new Error("暂不支持该视频容器格式（支持 MP4 / MOV / M4V）");
  }

  // keepMdatData=true: without it mp4box discards mdat bytes and samples
  // can no longer be read once parsing finishes.
  const mp4 = createFile(true);
  const state: { ready: Movie | null; error: string | null } = { ready: null, error: null };
  mp4.onReady = (info) => {
    state.ready = info;
  };
  mp4.onError = (_module, message) => {
    state.error ??= message;
  };

  let offset = 0;
  while (offset < file.size) {
    const end = Math.min(offset + CHUNK_BYTES, file.size);
    const chunk = await file.slice(offset, end).arrayBuffer();
    mp4.appendBuffer(MP4BoxBuffer.fromArrayBuffer(chunk, offset));
    offset = end;
    if (state.error) break;
  }
  mp4.flush();

  if (state.error) throw new Error(`视频文件解析失败：${state.error}`);
  const movie = state.ready;
  if (!movie) throw new Error("无法解析视频文件（文件可能不完整或已损坏）");
  const track: Track | undefined = movie.videoTracks[0];
  if (!track) throw new Error("文件中没有视频轨道");
  const trak = mp4.getTrackById(track.id);
  if (!trak) throw new Error("无法读取视频轨道信息");

  const kind = codecKind(track.codec);
  const description = await extractDescription(file, trak.mdia.minf.stbl?.stsd?.entries[0], kind);

  let codec = track.codec;
  if (kind === "h264" && description && !codec.includes(".")) {
    codec = avcProfileString(description) ?? codec;
  }

  const rawSamples = mp4.getTrackSamplesInfo(track.id);
  const samples: SampleMeta[] = rawSamples.map((s, i) => {
    const scale = s.timescale > 0 ? s.timescale : 1;
    return {
      index: i,
      ctsUs: Math.max(0, Math.round((s.cts / scale) * 1e6)),
      dtsUs: Math.round((s.dts / scale) * 1e6),
      durationUs: Math.max(0, Math.round((s.duration / scale) * 1e6)),
      isSync: s.is_sync,
    };
  });
  if (samples.length === 0) throw new Error("文件中没有视频帧");

  const width = track.video?.width ?? 0;
  const height = track.video?.height ?? 0;
  if (width <= 0 || height <= 0) throw new Error("无法读取视频尺寸");

  let maxEndUs = 0;
  for (const s of samples) maxEndUs = Math.max(maxEndUs, s.ctsUs + s.durationUs);

  let durationSec = track.timescale > 0 ? track.duration / track.timescale : 0;
  if (!(durationSec > 0)) durationSec = maxEndUs / 1e6;
  if (!(durationSec > 0) && movie.timescale > 0) durationSec = movie.duration / movie.timescale;
  if (!(durationSec > 0)) throw new Error("无法读取视频时长（元数据不完整）");

  const samplesDurationSec =
    track.timescale > 0 && track.samples_duration > 0
      ? track.samples_duration / track.timescale
      : 0;
  let fps = samplesDurationSec > 0 ? samples.length / samplesDurationSec : 0;
  if (!(fps > 0)) fps = samples.length / durationSec;

  const readSample = (index: number): Uint8Array => {
    const data = mp4.getTrackSample(track.id, index)?.data;
    if (!data || data.length === 0) throw new Error(`读取视频样本失败（帧 #${index}）`);
    return data;
  };

  return {
    codec,
    kind,
    width,
    height,
    fps: fps > 0 ? fps : 0,
    durationSec,
    frameCount: samples.length,
    description,
    annexB: !description && (kind === "h264" || kind === "hevc"),
    samples,
    readSample,
  };
}

async function extractDescription(
  file: File,
  entry: SampleEntry | undefined,
  kind: CodecKind,
): Promise<Uint8Array | undefined> {
  const fourcc = RECORD_FOURCC[kind];
  if (!fourcc || !entry || entry.start == null || entry.size <= VISUAL_ENTRY_HEADER + 8)
    return undefined;
  const bytes = new Uint8Array(
    await file.slice(entry.start, entry.start + entry.size).arrayBuffer(),
  );
  return findRecordBox(bytes, fourcc);
}

// Decoder backpressure: keep at most this many chunks queued.
const MAX_DECODE_QUEUE = 16;

// Decodes samples [from, to] (decode order) and yields VideoFrames in
// presentation order. Throws on decoder errors or abort; always closes the
// decoder and any undelivered frames.
export async function* decodeRange(
  video: ParsedVideo,
  from: number,
  to: number,
  signal?: AbortSignal,
): AsyncGenerator<VideoFrame> {
  if (typeof VideoDecoder === "undefined") {
    throw new Error("当前浏览器不支持 WebCodecs，无法解码视频");
  }
  const config: VideoDecoderConfig = { codec: video.codec };
  if (video.description) config.description = video.description;

  const pending: VideoFrame[] = [];
  let failure: Error | null = null;
  let wake: (() => void) | null = null;
  const decoder = new VideoDecoder({
    output: (frame) => {
      pending.push(frame);
      wake?.();
      wake = null;
    },
    error: (e) => {
      failure = new Error(`视频解码失败：${e.message}`);
      wake?.();
      wake = null;
    },
  });
  decoder.configure(config);

  const check = () => {
    if (failure) throw failure;
    signal?.throwIfAborted();
  };

  try {
    for (let i = from; i <= to; i++) {
      check();
      const meta = video.samples[i];
      if (!meta) break;
      const data = video.readSample(i);
      decoder.decode(
        new EncodedVideoChunk({
          type: meta.isSync ? "key" : "delta",
          timestamp: meta.ctsUs,
          duration: meta.durationUs,
          data: video.annexB ? avccToAnnexB(data) : data,
        }),
      );
      while (decoder.decodeQueueSize > MAX_DECODE_QUEUE) {
        check();
        if (pending.length > 0) break;
        await new Promise<void>((resolve) => {
          wake = resolve;
          decoder.ondequeue = () => resolve();
        });
        decoder.ondequeue = null;
        wake = null;
      }
      while (pending.length > 0) {
        const frame = pending.shift();
        if (frame) yield frame;
      }
    }
    check();
    try {
      await decoder.flush();
    } catch {
      check();
      throw new Error("视频解码失败");
    }
    while (pending.length > 0) {
      const frame = pending.shift();
      if (frame) yield frame;
    }
    check();
  } finally {
    decoder.ondequeue = null;
    wake = null;
    if (decoder.state !== "closed") decoder.close();
    for (const frame of pending) frame.close();
    pending.length = 0;
  }
}

export interface PlanRequest {
  startSec: number;
  durationSec: number;
  fps: number;
}

export interface SamplePlan {
  /** First sample index to feed the decoder (inclusive). */
  from: number;
  /** Last sample index to feed the decoder (inclusive). */
  to: number;
  /** Output slots: the sample providing pixels for each output frame. */
  slots: number[];
  /** Frame delay for the GIF encoder, in milliseconds. */
  delayMs: number;
}

// Picks output frames like the ffmpeg fps filter: one target per
// 1/fps tick inside [start, start+duration), each mapped to the sample
// nearest in presentation time. Slots may repeat a sample (lower target fps
// than the sample rate) so the output keeps its length. The decode range
// starts at the nearest sync sample at or before the first used frame.
export function planSamples(samples: SampleMeta[], req: PlanRequest): SamplePlan {
  const rate = Math.max(1, Math.floor(req.fps || 1));
  const delayMs = Math.max(1, Math.round(1000 / rate));
  if (samples.length === 0) return { from: 0, to: -1, slots: [], delayMs };

  let maxEndUs = 0;
  for (const s of samples) maxEndUs = Math.max(maxEndUs, s.ctsUs + s.durationUs);

  const startUs = Math.max(0, req.startSec) * 1e6;
  const requestedEndUs =
    req.durationSec > 0 ? startUs + req.durationSec * 1e6 : Number.POSITIVE_INFINITY;
  const endUs = Math.min(requestedEndUs, maxEndUs);
  const stepUs = 1e6 / rate;

  const byCts = [...samples].sort((a, b) => a.ctsUs - b.ctsUs || a.index - b.index);
  const slots: number[] = [];
  for (let k = 0; ; k++) {
    const t = startUs + k * stepUs;
    if (t >= endUs) break;
    slots.push(nearestIndexByCts(byCts, t));
  }
  if (slots.length === 0) {
    // Nothing fits inside the window: keep the frame nearest to the start.
    slots.push(nearestIndexByCts(byCts, startUs));
  }

  let from = slots[0]!;
  let to = slots[0]!;
  for (const idx of slots) {
    from = Math.min(from, idx);
    to = Math.max(to, idx);
  }
  while (from > 0 && !samples[from]!.isSync) from--;
  return { from, to, slots, delayMs };
}

function nearestIndexByCts(sorted: SampleMeta[], t: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid]!.ctsUs < t) lo = mid + 1;
    else hi = mid;
  }
  const after = sorted[lo];
  const before = sorted[lo - 1];
  if (!before) return after!.index;
  if (!after) return before.index;
  return Math.abs(after.ctsUs - t) < Math.abs(before.ctsUs - t) ? after.index : before.index;
}
