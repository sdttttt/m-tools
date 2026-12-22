// WebAudio fallback: decodeAudioData handles the odd sources the codec
// pipeline can't route (odd PCM flavours, ADTS quirks, …). The whole audio
// stream is small relative to video, so decode it fully in prepare(), then
// encode 4K-frame blocks in transform().

import type { AudioPipeAdapter } from "../core/audio";
import type { AudioTrackConfig, EncodedSample } from "../core/types";
import { buildAudioSpecificConfig } from "./aac";

async function concatChunks(
  chunks: AsyncIterable<EncodedSample>,
  signal: AbortSignal,
): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let total = 0;
  for await (const sample of chunks) {
    signal.throwIfAborted();
    parts.push(sample.data);
    total += sample.data.length;
  }
  const all = new Uint8Array(total);
  let off = 0;
  for (const part of parts) {
    all.set(part, off);
    off += part.length;
  }
  return all;
}

async function decodeWithWebAudio(bytes: Uint8Array): Promise<AudioBuffer> {
  const Ctor = typeof OfflineAudioContext === "function" ? OfflineAudioContext : AudioContext;
  const ctx = new Ctor(1, 1, 44_100);
  try {
    return await ctx.decodeAudioData(bytes.buffer as ArrayBuffer);
  } catch (err) {
    throw new Error(`浏览器无法解码该音轨：${err instanceof Error ? err.message : String(err)}`);
  } finally {
    // OfflineAudioContext has no close() in some DOM lib revisions.
    if ("close" in ctx) {
      void (ctx as unknown as { close?: () => Promise<void> }).close?.();
    }
  }
}

export function createFallbackPipe(): AudioPipeAdapter {
  let decoded: AudioBuffer | null = null;
  return {
    strategy: "fallback",
    async prepare(chunks, _source, signal) {
      const bytes = await concatChunks(chunks, signal);
      signal.throwIfAborted();
      const buffer = await decodeWithWebAudio(bytes);
      signal.throwIfAborted();
      decoded = buffer;
      const config: AudioTrackConfig = {
        codecId: "aac",
        sampleRate: buffer.sampleRate,
        channels: buffer.numberOfChannels,
        description: buildAudioSpecificConfig(buffer.sampleRate, buffer.numberOfChannels),
      };
      return config;
    },
    async *transform(_chunks, signal) {
      const buffer = decoded;
      if (!buffer) throw new Error("音频兜底管线未初始化");
      const encoder = new AudioEncoder({
        output: (chunk) => {
          const data = new Uint8Array(chunk.byteLength);
          chunk.copyTo(data);
          outputs.push({
            data,
            type: "key",
            timestampUs: chunk.timestamp < 0 ? 0 : chunk.timestamp,
            durationUs: chunk.duration ?? 0,
          });
        },
        error: (e) => {
          throw new Error(`音频编码失败：${e.message}`);
        },
      });
      const channels = buffer.numberOfChannels;
      const rate = buffer.sampleRate;
      encoder.configure({
        codec: "mp4a.40.2",
        sampleRate: rate,
        numberOfChannels: channels,
        bitrate: 160_000 * channels,
      });

      const outputs: EncodedSample[] = [];
      const CHUNK_FRAMES = 4096;
      const planes: Float32Array[] = [];
      for (let p = 0; p < channels; p++) planes.push(buffer.getChannelData(p));

      let tsUs = 0;
      try {
        for (let start = 0; start < buffer.length; start += CHUNK_FRAMES) {
          signal.throwIfAborted();
          const frames = Math.min(CHUNK_FRAMES, buffer.length - start);
          const flat = new Float32Array(frames * channels);
          for (let p = 0; p < channels; p++) {
            flat.set(planes[p]!.subarray(start, start + frames), p * frames);
          }
          encoder.encode(
            new AudioData({
              format: "f32-planar",
              sampleRate: rate,
              numberOfFrames: frames,
              numberOfChannels: channels,
              timestamp: tsUs,
              data: flat,
            }),
          );
          tsUs += Math.round((frames / rate) * 1e6);
          while (encoder.encodeQueueSize > 8) {
            await new Promise<void>((resolve) => {
              encoder.ondequeue = () => resolve();
            });
            encoder.ondequeue = null;
          }
          while (outputs.length > 0) yield outputs.shift()!;
        }
        await encoder.flush();
        while (outputs.length > 0) yield outputs.shift()!;
      } finally {
        if (encoder.state !== "closed") encoder.close();
        outputs.length = 0;
        decoded = null;
      }
    },
  };
}
