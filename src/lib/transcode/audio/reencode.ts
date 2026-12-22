// Audio re-encode: AudioDecoder → AudioData → AudioEncoder (AAC or Opus).
// Used when the source codec can't ride the target container (MP3/Opus/
// Vorbis…) or the muxer lacks a passthrough path for it.

import type { AudioPipeAdapter } from "../core/audio";
import type { AudioTrackConfig, AudioTrackInfo, EncodedSample } from "../core/types";
import { copyBufferSource } from "../core/types";
import { buildAudioSpecificConfig } from "./aac";

// Encoder input is f32-planar; copyTo converts any AudioData format to it.
function toFloat32Planar(data: AudioData): { planes: Float32Array[]; frames: number } {
  const frames = data.numberOfFrames;
  const planes: Float32Array[] = [];
  for (let p = 0; p < data.numberOfChannels; p++) {
    const plane = new Float32Array(frames);
    data.copyTo(plane, { planeIndex: p, format: "f32-planar" });
    planes.push(plane);
  }
  return { planes, frames };
}

export function createReencodePipe(
  source: AudioTrackInfo,
  targetCodec: "aac" | "opus",
): AudioPipeAdapter {
  // AAC output rides the source rate; Opus always runs at 48 kHz.
  const sampleRate = targetCodec === "aac" ? source.sampleRate : 48_000;
  const channels = Math.max(1, source.channels);

  const config: AudioTrackConfig = {
    codecId: targetCodec,
    sampleRate,
    channels,
    description: targetCodec === "aac" ? buildAudioSpecificConfig(sampleRate, channels) : undefined,
  };

  return {
    strategy: "reencode",
    prepare: async () => config,
    async *transform(chunks: AsyncIterable<EncodedSample>, signal: AbortSignal) {
      const encoderCodec = targetCodec === "aac" ? "mp4a.40.2" : "opus";
      let outputDescription = config.description;
      let failure: Error | null = null;
      const outputs: EncodedSample[] = [];
      let wake: (() => void) | null = null;

      const encoder = new AudioEncoder({
        output: (chunk, meta) => {
          const data = new Uint8Array(chunk.byteLength);
          chunk.copyTo(data);
          if (meta?.decoderConfig?.description && !outputDescription) {
            outputDescription = copyBufferSource(meta.decoderConfig.description);
            config.description = outputDescription;
          }
          outputs.push({
            data,
            type: "key",
            timestampUs: chunk.timestamp < 0 ? 0 : chunk.timestamp,
            durationUs: chunk.duration ?? 0,
          });
          wake?.();
          wake = null;
        },
        error: (e) => {
          failure = new Error(`音频编码失败：${e.message}`);
          wake?.();
          wake = null;
        },
      });
      encoder.configure({
        codec: encoderCodec,
        sampleRate,
        numberOfChannels: channels,
        bitrate: 160_000 * channels,
      });

      const check = () => {
        if (failure) throw failure;
        signal.throwIfAborted();
      };

      let timestampBase: number | null = null;
      try {
        const decoder = new AudioDecoder({
          error: (e) => {
            failure = new Error(`音频解码失败：${e.message}`);
            wake?.();
            wake = null;
          },
          output: (data) => {
            try {
              const { planes, frames } = toFloat32Planar(data);
              const flat = new Float32Array(planes.length * frames);
              for (let p = 0; p < planes.length; p++) flat.set(planes[p]!, p * frames);
              let ts = data.timestamp;
              if (timestampBase == null) timestampBase = Math.max(0, ts);
              ts = Math.max(0, ts - timestampBase);
              encoder.encode(
                new AudioData({
                  format: "f32-planar",
                  sampleRate: data.sampleRate,
                  numberOfFrames: frames,
                  numberOfChannels: planes.length,
                  timestamp: ts,
                  data: flat,
                }),
              );
            } finally {
              data.close();
            }
          },
        });
        const decodeCodec =
          source.codec === "aac"
            ? "mp4a.40.2"
            : source.codec === "mp3"
              ? "mp3"
              : source.codec === "opus"
                ? "opus"
                : source.codec === "vorbis"
                  ? "vorbis"
                  : "flac";
        decoder.configure({
          codec: decodeCodec,
          sampleRate: source.sampleRate,
          numberOfChannels: source.channels,
          description: source.description ? copyBufferSource(source.description) : undefined,
        });

        for await (const sample of chunks) {
          check();
          decoder.decode(
            new EncodedAudioChunk({
              type: sample.type,
              timestamp: sample.timestampUs,
              duration: sample.durationUs > 0 ? sample.durationUs : undefined,
              data: sample.data,
            }),
          );
          if (encoder.encodeQueueSize > 8) {
            check();
            if (outputs.length > 0) yield* drainOutputs(outputs);
            await new Promise<void>((resolve) => {
              wake = resolve;
              encoder.ondequeue = () => resolve();
            });
            encoder.ondequeue = null;
            wake = null;
          }
          if (outputs.length > 0) yield* drainOutputs(outputs);
        }
        check();
        await decoder.flush();
        await encoder.flush();
        yield* drainOutputs(outputs);
        check();
      } finally {
        encoder.ondequeue = null;
        wake = null;
        if (encoder.state !== "closed") encoder.close();
        outputs.length = 0;
      }
    },
  };
}

async function* drainOutputs(outputs: EncodedSample[]): AsyncGenerator<EncodedSample> {
  while (outputs.length > 0) {
    yield outputs.shift()!;
  }
}
