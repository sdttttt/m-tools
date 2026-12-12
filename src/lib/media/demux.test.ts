import { describe, expect, it } from "vitest";
import {
  avccToAnnexB,
  avcProfileString,
  codecKind,
  findRecordBox,
  planSamples,
  sniffIsoBmff,
} from "./demux";
import type { SampleMeta } from "./demux";

// Samples at 100 ms intervals: sample i lives at i*100ms.
function clip(count: number, intervalUs = 100000, syncEvery = 1e9): SampleMeta[] {
  return Array.from({ length: count }, (_, i) => ({
    index: i,
    ctsUs: i * intervalUs,
    dtsUs: i * intervalUs,
    durationUs: intervalUs,
    isSync: i % syncEvery === 0,
  }));
}

describe("sniffIsoBmff", () => {
  function box(type: string, extra = 0): Uint8Array {
    const bytes = new Uint8Array(8 + extra);
    new DataView(bytes.buffer).setUint32(0, 8 + extra);
    for (let i = 0; i < 4; i++) bytes[4 + i] = type.charCodeAt(i);
    return bytes;
  }

  it("accepts MP4-family signatures", () => {
    expect(sniffIsoBmff(box("ftyp", 16))).toBe(true);
    expect(sniffIsoBmff(box("moov"))).toBe(true);
    expect(sniffIsoBmff(box("mdat"))).toBe(true);
    expect(sniffIsoBmff(box("styp"))).toBe(true);
  });

  it("rejects other containers", () => {
    expect(sniffIsoBmff(box("RIFF"))).toBe(false);
    // EBML magic (WebM/MKV)
    expect(sniffIsoBmff(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe(
      false,
    );
    expect(sniffIsoBmff(new Uint8Array([0, 1, 2, 3]))).toBe(false);
    expect(sniffIsoBmff(new Uint8Array())).toBe(false);
  });
});

describe("planSamples", () => {
  it("picks the nearest sample per output tick", () => {
    const plan = planSamples(clip(10), { startSec: 0, durationSec: 1, fps: 5 });
    expect(plan.slots).toEqual([0, 2, 4, 6, 8]);
    expect(plan.from).toBe(0);
    expect(plan.to).toBe(8);
    expect(plan.delayMs).toBe(200);
  });

  it("rounds to the nearest frame in time", () => {
    // t=190ms is nearest the 200ms frame; the window holds exactly one tick
    const plan = planSamples(clip(10), { startSec: 0.19, durationSec: 0.05, fps: 5 });
    expect(plan.slots).toEqual([2]);
  });

  it("walks back to the nearest keyframe for the decode start", () => {
    const samples = clip(10, 100000, 4); // sync every 4th frame
    const plan = planSamples(samples, { startSec: 0.5, durationSec: 0.3, fps: 10 });
    expect(plan.from).toBeLessThan(5);
    expect(samples[plan.from]!.isSync).toBe(true);
  });

  it("spans to the end when duration is omitted", () => {
    const plan = planSamples(clip(10), { startSec: 0, durationSec: 0, fps: 5 });
    expect(plan.slots).toEqual([0, 2, 4, 6, 8]);
  });

  it("clamps the trim window to the video end", () => {
    const plan = planSamples(clip(10), { startSec: 0.8, durationSec: 5, fps: 5 });
    expect(plan.slots).toEqual([8]);
  });

  it("keeps output length when the target fps exceeds the sample rate", () => {
    const plan = planSamples(clip(5, 200000), { startSec: 0, durationSec: 1, fps: 10 });
    expect(plan.slots).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
    expect(plan.from).toBe(0);
    expect(plan.to).toBe(4);
  });

  it("keeps one frame when nothing fits inside the window", () => {
    const plan = planSamples(clip(10), { startSec: 5, durationSec: 0.05, fps: 5 });
    expect(plan.slots).toHaveLength(1);
  });

  it("handles an empty sample table", () => {
    const plan = planSamples([], { startSec: 0, durationSec: 1, fps: 8 });
    expect(plan.slots).toEqual([]);
    expect(plan.to).toBe(-1);
  });
});

describe("findRecordBox", () => {
  it("extracts the record payload from a sample entry", () => {
    const entry = new Uint8Array(128);
    const view = new DataView(entry.buffer);
    // child box right after the visual entry's fixed fields (offset 86):
    // size 12 = 8 header + 4 payload, type "avcC"
    view.setUint32(86, 12);
    entry.set([0x61, 0x76, 0x63, 0x43], 90);
    entry.set([1, 2, 3, 4], 94);
    expect(findRecordBox(entry, "avcC")).toEqual(new Uint8Array([1, 2, 3, 4]));
  });

  it("returns undefined for missing or malformed children", () => {
    const entry = new Uint8Array(128);
    const view = new DataView(entry.buffer);
    view.setUint32(86, 16);
    entry.set([0x70, 0x61, 0x73, 0x70], 90); // "pasp", not a record
    expect(findRecordBox(entry, "avcC")).toBeUndefined();
    const bad = new Uint8Array(96);
    new DataView(bad.buffer).setUint32(86, 0); // invalid box size
    expect(findRecordBox(bad, "avcC")).toBeUndefined();
    expect(findRecordBox(new Uint8Array(40), "avcC")).toBeUndefined();
  });
});

describe("avccToAnnexB", () => {
  it("replaces length prefixes with start codes", () => {
    const data = new Uint8Array([0, 0, 0, 2, 0x67, 0x11, 0, 0, 0, 1, 0x68]);
    expect(avccToAnnexB(data, 4)).toEqual(
      new Uint8Array([0, 0, 0, 1, 0x67, 0x11, 0, 0, 0, 1, 0x68]),
    );
  });

  it("supports other length prefix sizes", () => {
    const data = new Uint8Array([0x00, 0x02, 0xab, 0xcd]);
    expect(avccToAnnexB(data, 2)).toEqual(new Uint8Array([0, 0, 0, 1, 0xab, 0xcd]));
  });

  it("rejects corrupted length prefixes", () => {
    expect(() => avccToAnnexB(new Uint8Array([0, 0, 0, 9, 1, 2, 3, 4, 5, 6, 7]), 4)).toThrow();
    expect(() => avccToAnnexB(new Uint8Array(), 4)).toThrow();
  });
});

describe("avcProfileString", () => {
  it("builds the codec string from the avcC record", () => {
    const record = new Uint8Array([1, 0x64, 0x00, 0x28, 0xff, 0xe1, 0x00]);
    expect(avcProfileString(record)).toBe("avc1.640028");
  });

  it("rejects non-records", () => {
    expect(avcProfileString(new Uint8Array([2, 1, 2, 3]))).toBeNull();
    expect(avcProfileString(new Uint8Array([1, 2]))).toBeNull();
  });
});

describe("codecKind", () => {
  it("classifies codec strings", () => {
    expect(codecKind("avc1.640028")).toBe("h264");
    expect(codecKind("avc3")).toBe("h264");
    expect(codecKind("hvc1.1.6.L93.B0")).toBe("hevc");
    expect(codecKind("hev1.1.6.L93.B0")).toBe("hevc");
    expect(codecKind("av01.0.04M.08")).toBe("av1");
    expect(codecKind("vp09.00.10.08")).toBe("vp9");
    expect(codecKind("mp4v.20.9")).toBe("other");
  });
});
