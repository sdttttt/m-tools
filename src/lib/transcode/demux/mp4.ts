// ISO-BMFF demuxer (MP4 / MOV / M4V / 3GP) on top of mp4box.js, shaped to
// the DemuxerAdapter contract. Parsing mirrors the Mp4Gif tool's demux
// (chunked appendBuffer with mdat retained) but iterates every sample with
// timestamps instead of planning a trim window, and also exposes the first
// audio track for remux/re-encode.

import { createFile, MP4BoxBuffer } from "mp4box";
import type { Movie, Track } from "mp4box";
import type { AudioCodecKind, ContainerKind, VideoCodecKind } from "../types";
import type { DemuxerAdapter, DemuxSession } from "../core/demuxer";
import type {
  AudioTrackInfo,
  DecoderConfigData,
  DemuxInfo,
  EncodedSample,
  Source,
  VideoTrackInfo,
} from "../core/types";
import { extensionMatches, rotationFromMatrix } from "../core/strategy";
import { esdsAudioObjectType, extractAacAsc } from "./esds";

const ISO_TOP_TYPES = new Set(["ftyp", "moov", "mdat", "styp", "free", "skip", "wide", "pnot"]);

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
  return readU32(bytes, off) * 4294967296 + readU32(bytes, off + 4);
}

// Walks the first top-level boxes looking for an ISO-BMFF signature.
function sniffIsoBmff(head: Uint8Array): boolean {
  let off = 0;
  let found = false;
  for (let i = 0; i < 4 && !found; i++) {
    if (off + 8 > head.length) break;
    let size = readU32(head, off);
    const type = readType(head, off + 4);
    if (!type) break;
    if (type === "ftyp" || type === "moov" || type === "mdat" || type === "styp") found = true;
    else if (!ISO_TOP_TYPES.has(type)) break;
    if (size === 1) {
      if (off + 16 > head.length) break;
      size = readU64(head, off + 8);
      if (size < 16) break;
    } else if (size === 0) {
      break;
    } else if (size < 8) {
      break;
    }
    off += size;
  }
  return found;
}

// Fixed part of a visual sample entry before its first child box (see
// ISO/IEC 14496-12); audio sample entries stop 28 bytes in.
const VISUAL_ENTRY_HEADER = 86;
const AUDIO_ENTRY_HEADER = 28;

function findChildBox(entry: Uint8Array, from: number, fourcc: string): Uint8Array | undefined {
  let off = from;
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

// AVCC → Annex B for samples without a decoder record (avc3-style tracks).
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

// Completes avc1 codec strings from an AVCDecoderConfigurationRecord.
function avcProfileString(description: Uint8Array): string | null {
  if (description.length < 4 || description[0] !== 1) return null;
  const hex = (v: number) => (v + 0x100).toString(16).slice(1).toUpperCase();
  return `avc1.${hex(description[1]!)}${hex(description[2]!)}${hex(description[3]!)}`;
}

function videoKindOf(codec: string): VideoCodecKind | null {
  const base = codec.split(".")[0] ?? "";
  switch (base) {
    case "avc1":
    case "avc2":
    case "avc3":
    case "avc4":
      return "h264";
    case "hvc1":
    case "hev1":
      return "hevc";
    case "av01":
      return "av1";
    case "vp08":
      return "vp8";
    case "vp09":
      return "vp9";
    case "jpeg":
      return "mjpeg";
    case "mp4v":
      return "mpeg4asp";
    case "s263":
    case "h263":
      return "h263";
    default:
      return null;
  }
}

function audioKindOf(codec: string): AudioCodecKind {
  const base = codec.split(".")[0] ?? "";
  if (base === "mp4a") return "aac"; // esds decides AAC vs MP3-in-mp4a later
  if (base === "mp3" || base === ".mp3") return "mp3";
  if (base === "opus") return "opus";
  if (base === "ac-3") return "ac3";
  return "other";
}

const RECORD_FOURCC: Partial<Record<VideoCodecKind, string>> = {
  h264: "avcC",
  hevc: "hvcC",
  av1: "av1C",
  vp8: "vpcC",
  vp9: "vpcC",
};

// mp4box types spell track audio as snake_case; keep a structural view for
// the boundary so our types stay clean.
interface Mp4AudioInfo {
  sample_rate?: number;
  channel_count?: number;
}

const CHUNK_BYTES = 8 * 1024 * 1024;

class Mp4Session implements DemuxSession {
  readonly info: DemuxInfo;
  private readonly mp4: ReturnType<typeof createFile>;
  private readonly videoTrackId: number;
  private readonly audioTrackId: number | null;
  private readonly annexB: boolean;
  private readonly audioAsc: Uint8Array | undefined;
  private closed = false;

  constructor(
    mp4: ReturnType<typeof createFile>,
    info: DemuxInfo,
    videoTrackId: number,
    audioTrackId: number | null,
    annexB: boolean,
    audioAsc: Uint8Array | undefined,
  ) {
    this.mp4 = mp4;
    this.info = info;
    this.videoTrackId = videoTrackId;
    this.audioTrackId = audioTrackId;
    this.annexB = annexB;
    this.audioAsc = audioAsc;
  }

  videoChunks(track: number): AsyncIterable<EncodedSample> {
    if (track !== this.info.videoTracks[0]?.track) return emptyStream();
    return this.chunkStream(this.videoTrackId, (info, data) => {
      const bytes = this.annexB ? avccToAnnexB(data) : data;
      return {
        data: bytes,
        type: info.isSync ? "key" : "delta",
        timestampUs: info.ctsUs,
        dtsUs: info.dtsUs,
        durationUs: info.durationUs,
      };
    });
  }

  audioChunks(track: number): AsyncIterable<EncodedSample> {
    if (track !== this.info.audioTracks[0]?.track || this.audioTrackId == null) {
      return emptyStream();
    }
    return this.chunkStream(this.audioTrackId, (info, data) => ({
      data,
      type: info.isSync ? "key" : "delta",
      timestampUs: info.ctsUs,
      durationUs: info.durationUs,
    }));
  }

  decoderConfig(track: number): DecoderConfigData | null {
    const vt = this.info.videoTracks[0];
    if (!vt || vt.track !== track) return null;
    return {
      codec: vt.codecString ?? "",
      description: vt.description,
      codedWidth: vt.width,
      codedHeight: vt.height,
      annexB: this.annexB,
    };
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    try {
      // mp4box keeps parsed boxes around; dropping the reference lets the
      // GC reclaim them. No explicit dispose API exists.
      void this.mp4;
    } catch {
      // Ignore — nothing to recover here.
    }
  }

  private async *chunkStream(
    trackId: number,
    toSample: (info: SampleTiming, data: Uint8Array) => EncodedSample,
  ): AsyncGenerator<EncodedSample> {
    const infos = this.mp4.getTrackSamplesInfo(trackId) ?? [];
    for (let i = 0; i < infos.length; i++) {
      if (this.closed) return;
      const timing = timingOf(infos[i] as Mp4SampleInfo);
      const data = this.mp4.getTrackSample(trackId, i)?.data;
      if (!data || data.length === 0) continue;
      yield toSample(timing, data);
    }
  }
}

interface SampleTiming {
  ctsUs: number;
  dtsUs: number;
  durationUs: number;
  isSync: boolean;
}

function timingOf(raw: Mp4SampleInfo): SampleTiming {
  const scale = raw.timescale > 0 ? raw.timescale : 1;
  return {
    ctsUs: Math.max(0, Math.round((raw.cts / scale) * 1e6)),
    dtsUs: Math.round((raw.dts / scale) * 1e6),
    durationUs: Math.max(0, Math.round((raw.duration / scale) * 1e6)),
    isSync: raw.is_sync,
  };
}

// getTrackSamplesInfo rows (structural — mp4box spells these snake_case).
interface Mp4SampleInfo {
  cts: number;
  dts: number;
  duration: number;
  timescale: number;
  is_sync: boolean;
}

async function* emptyStream(): AsyncGenerator<EncodedSample> {}

export const MP4_DEMUXER: DemuxerAdapter = {
  container: "mp4" satisfies ContainerKind,
  canHandle(name: string, head: Uint8Array): boolean {
    if (sniffIsoBmff(head)) return true;
    return extensionMatches(name, ["mp4"]);
  },

  async open(source: Source): Promise<DemuxSession> {
    const head = new Uint8Array(await source.slice(0, 256).arrayBuffer());
    if (!sniffIsoBmff(head)) {
      throw new Error("暂不支持该视频容器格式（支持 MP4 / MOV / M4V / 3GP）");
    }

    // keepMdatData=true keeps sample bytes readable after parsing.
    const mp4 = createFile(true);
    const state: { ready: Movie | null; error: string | null } = { ready: null, error: null };
    mp4.onReady = (info) => {
      state.ready = info;
    };
    mp4.onError = (_module: string, message: string) => {
      state.error ??= message;
    };

    let offset = 0;
    while (offset < source.size) {
      const end = Math.min(offset + CHUNK_BYTES, source.size);
      const chunk = await source.slice(offset, end).arrayBuffer();
      mp4.appendBuffer(MP4BoxBuffer.fromArrayBuffer(chunk, offset));
      offset = end;
      if (state.error) break;
    }
    mp4.flush();

    if (state.error) throw new Error(`视频文件解析失败：${state.error}`);
    const movie = state.ready;
    if (!movie) throw new Error("无法解析视频文件（文件可能不完整或已损坏）");

    const vTrack: Track | undefined = movie.videoTracks[0];
    if (!vTrack) throw new Error("文件中没有视频轨道");

    // Video track: codec kind, description record, sample table.
    const kind = videoKindOf(vTrack.codec ?? "");
    if (!kind) throw new Error(`不支持的视频编码格式（${vTrack.codec ?? "未知"}）`);
    const entry = mp4.getTrackById(vTrack.id)?.mdia.minf.stbl?.stsd?.entries[0];
    const fourcc = RECORD_FOURCC[kind];
    const description =
      entry && fourcc ? await readEntryBox(source, entry, fourcc, VISUAL_ENTRY_HEADER) : undefined;

    let codecString = vTrack.codec ?? "";
    if (kind === "h264" && description && !codecString.includes(".")) {
      codecString = avcProfileString(description) ?? codecString;
    }

    const rawSamples = (mp4.getTrackSamplesInfo(vTrack.id) ?? []) as Mp4SampleInfo[];
    if (rawSamples.length === 0) throw new Error("文件中没有视频帧");

    const width = vTrack.video?.width ?? 0;
    const height = vTrack.video?.height ?? 0;
    if (width <= 0 || height <= 0) throw new Error("无法读取视频尺寸");

    let maxEndUs = 0;
    for (let i = 0; i < rawSamples.length; i++) {
      const t = timingOf(rawSamples[i]!);
      maxEndUs = Math.max(maxEndUs, t.ctsUs + t.durationUs);
    }

    let durationSec = vTrack.timescale > 0 ? vTrack.duration / vTrack.timescale : 0;
    if (!(durationSec > 0)) durationSec = maxEndUs / 1e6;
    if (!(durationSec > 0) && movie.timescale > 0) durationSec = movie.duration / movie.timescale;
    if (!(durationSec > 0)) throw new Error("无法读取视频时长（元数据不完整）");

    const samplesDurationSec =
      vTrack.timescale > 0 && vTrack.samples_duration > 0
        ? vTrack.samples_duration / vTrack.timescale
        : 0;
    let fps = samplesDurationSec > 0 ? rawSamples.length / samplesDurationSec : 0;
    if (!(fps > 0)) fps = rawSamples.length / durationSec;

    const videoInfo: VideoTrackInfo = {
      track: vTrack.id,
      codec: kind,
      codecString,
      description,
      width,
      height,
      rotationDeg: rotationFromMatrix(vTrack.matrix),
      fps: fps > 0 ? fps : 0,
      frameCount: rawSamples.length,
      durationUs: Math.round(durationSec * 1e6),
    };

    // Audio track: best effort — missing/unusable audio never fails the job.
    const aTrack: Track | undefined = movie.audioTracks[0];
    let audioInfo: AudioTrackInfo | null = null;
    let audioAsc: Uint8Array | undefined;
    let audioTrackId: number | null = null;
    if (aTrack) {
      const aBase = audioKindOf(aTrack.codec ?? "");
      // mp4a sample entries ride both AAC (esds object type 0x40) and MP3
      // (0x69/0x6B). The object type decides: muxing MP3 bytes as AAC
      // corrupts the passthrough track, so reclassify those as mp3 — the
      // reencode/fallback pipes handle them properly.
      const aEntry = mp4.getTrackById(aTrack.id)?.mdia.minf.stbl?.stsd?.entries[0];
      const esds =
        aBase === "aac" && aEntry
          ? await readEntryBox(source, aEntry, "esds", AUDIO_ENTRY_HEADER)
          : undefined;
      const oti = esds ? esdsAudioObjectType(esds) : null;
      const aKind: AudioCodecKind = aBase === "aac" && oti != null && oti !== 0x40 ? "mp3" : aBase;
      const aRaw = (aTrack as unknown as { audio?: Mp4AudioInfo }).audio;
      const sampleRate = aRaw?.sample_rate ?? 0;
      const channels = aRaw?.channel_count ?? 0;
      if (aKind !== "other" && sampleRate > 0 && channels > 0) {
        if (aKind === "aac" && esds) {
          audioAsc = extractAacAsc(esds);
        }
        audioInfo = {
          track: aTrack.id,
          codec: aKind,
          codecString: aTrack.codec,
          description: audioAsc,
          sampleRate,
          channels,
        };
        audioTrackId = aTrack.id;
      }
    }

    const info: DemuxInfo = {
      container: "mp4",
      durationUs: Math.round(durationSec * 1e6),
      videoTracks: [videoInfo],
      audioTracks: audioInfo ? [audioInfo] : [],
    };

    const annexB = !description && (kind === "h264" || kind === "hevc");
    return new Mp4Session(mp4, info, vTrack.id, audioTrackId, annexB, audioAsc);
  },
};

// Sample entry boxes may sit past the parse slice mp4box keeps around; read
// them straight from the file by their byte range.
async function readEntryBox(
  source: Source,
  entry: { start?: number; size?: number },
  fourcc: string,
  headerBytes: number,
): Promise<Uint8Array | undefined> {
  if (entry.start == null || entry.size == null || entry.size <= headerBytes + 8) return undefined;
  const bytes = new Uint8Array(
    await source.slice(entry.start, entry.start + entry.size).arrayBuffer(),
  );
  return findChildBox(bytes, headerBytes, fourcc);
}
