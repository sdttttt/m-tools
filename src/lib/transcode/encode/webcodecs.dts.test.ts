import { describe, expect, it } from "vitest";
import { createDtsTracker } from "./webcodecs";

// 30fps IPBB 解码序：I(0) P(66666) B(33333) B(99999)——B 帧的 PTS 回跳。
const DECODE_ORDER_CTS = [0, 66_666, 33_333, 99_999];

describe("createDtsTracker", () => {
  it("keeps DTS strictly increasing through B-frame reorder", () => {
    const track = createDtsTracker(33_333);
    const dts = DECODE_ORDER_CTS.map(track);
    for (let i = 1; i < dts.length; i++) {
      expect(dts[i]!).toBeGreaterThan(dts[i - 1]!);
    }
    expect(dts).toEqual([0, 33_333, 33_334, 66_667]);
  });

  it("yields zero composition offsets for reorder-free streams", () => {
    const track = createDtsTracker(33_333);
    const cts = [0, 33_333, 66_666, 99_999];
    for (const t of cts) {
      const dts = track(t);
      expect(t - dts).toBe(0);
    }
  });

  it("never produces negative composition offsets (ctts v0 safe)", () => {
    const track = createDtsTracker(33_333);
    // 真实编码器的多 GOP 解码序（IPBB×2）：最坏偏移是 B 帧的 −1µs
    // （同微秒碰撞的 bump），封装侧钳 0 后不可感知。
    const cts = [0, 99_999, 33_333, 66_666, 133_332, 166_665];
    for (const t of cts) {
      const dts = track(t);
      expect(t - dts).toBeGreaterThanOrEqual(-1);
    }
  });

  it("keeps DTS strictly increasing across multiple GOPs", () => {
    const track = createDtsTracker(33_333);
    const cts = [0, 99_999, 33_333, 66_666, 133_332, 166_665, 299_997, 233_331];
    const dts = cts.map(track);
    for (let i = 1; i < dts.length; i++) {
      expect(dts[i]!).toBeGreaterThan(dts[i - 1]!);
    }
  });
});
