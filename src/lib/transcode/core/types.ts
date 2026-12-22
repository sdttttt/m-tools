// Layer contracts shared by every transcode implementation. The types here
// are deliberately free of WebCodecs objects: EncodedSample and
// DecoderConfigData are neutral byte-level shapes so core/ stays testable
// under node and implementations can be swapped freely. Browser types
// (VideoFrame / EncodedVideoChunk / …) live inside the implementation files
// only; DecodedFrame wraps them as an opaque resource.

import type { AudioCodecKind, ContainerKind, VideoCodecKind } from "../types";

/** Anything a demuxer can read bytes from. File satisfies this shape. */
export interface Source {
  readonly name: string;
  readonly size: number;
  slice(start?: number, end?: number): Blob;
}

/** One encoded sample (video or audio), timestamps in microseconds. */
export interface EncodedSample {
  data: Uint8Array;
  type: "key" | "delta";
  /** Presentation timestamp (cts), microseconds. */
  timestampUs: number;
  /** Decode timestamp; defaults to timestampUs when there are no B-frames. */
  dtsUs?: number;
  /** Sample duration in microseconds (0 = unknown). */
  durationUs: number;
}

/** Decoder configuration: codec string plus the container's record. */
export interface DecoderConfigData {
  codec: string;
  description?: Uint8Array;
  codedWidth?: number;
  codedHeight?: number;
  /** H.264/HEVC without a record: samples are Annex-B framed. */
  annexB?: boolean;
}

/** Metadata carried alongside samples (mp4-style description records). */
export interface ChunkMeta {
  description?: Uint8Array;
}

export interface VideoTrackInfo {
  track: number;
  codec: VideoCodecKind;
  /** Raw codec string from the container, e.g. "avc1.640028". */
  codecString?: string;
  /** Decoder configuration record (avcC/hvcC/av1C/vpcC payload). */
  description?: Uint8Array;
  width: number;
  height: number;
  /** Display rotation from the track's transformation matrix, degrees
   * (0/90/180/270). Phone portrait videos are coded landscape with a
   * quarter-turn matrix; the encode side bakes the rotation into pixels. */
  rotationDeg?: number;
  /** Average frame rate (fps); 0 when the container does not say. */
  fps: number;
  frameCount: number;
  durationUs: number;
}

export interface AudioTrackInfo {
  track: number;
  codec: AudioCodecKind;
  codecString?: string;
  /** AudioSpecificConfig (AAC), OpusHead, … — muxer needs this. */
  description?: Uint8Array;
  sampleRate: number;
  channels: number;
}

export interface DemuxInfo {
  container: ContainerKind;
  durationUs: number;
  videoTracks: VideoTrackInfo[];
  audioTracks: AudioTrackInfo[];
}

/** A decoded frame: `resource` holds the backend's frame object (VideoFrame,
 * ImageBitmap) as an opaque handle the encode side casts back; `close()`
 * releases it exactly once. The pipeline never touches the pixels. */
export interface DecodedFrame {
  readonly resource: unknown;
  readonly timestampUs: number;
  readonly durationUs: number;
  readonly width: number;
  readonly height: number;
  close(): void;
}

/** Copies a byte source into a fresh, ArrayBuffer-backed Uint8Array (the
 * DOM lib's BufferSource type is wider than the Blob/typed-array
 * constructors accept in TS 5.7+). */
export function copyBufferSource(src: AllowSharedBufferSource): Uint8Array<ArrayBuffer> {
  if (src instanceof ArrayBuffer) return new Uint8Array(src.slice(0));
  const view = src as ArrayBufferView;
  const out = new Uint8Array(view.byteLength);
  const dv = new DataView(view.buffer as ArrayBuffer, view.byteOffset, view.byteLength);
  for (let i = 0; i < out.length; i++) out[i] = dv.getUint8(i);
  return out;
}

/** Fresh full copy of a byte array as a Blob part (avoids the
 * ArrayBufferLike/ArrayBuffer variance mismatch in BlobPart). */
export function asBlobPart(data: Uint8Array): BlobPart {
  return new Uint8Array(data).buffer as ArrayBuffer;
}

export interface VideoTrackConfig {
  /** Container-level codec id (the muxer's vocabulary). */
  codecId: "avc" | "hevc" | "av1";
  codecString: string;
  width: number;
  height: number;
  frameRate?: number;
  description?: Uint8Array;
}

export interface AudioTrackConfig {
  codecId: "aac" | "opus";
  sampleRate: number;
  channels: number;
  description?: Uint8Array;
}
