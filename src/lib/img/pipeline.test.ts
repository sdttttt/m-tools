// Pipeline validation-layer tests (node-runnable): target-format checks,
// source sniffing and resolveSize integration run before any browser
// decode, so the error semantics are covered here. The decode/resize/
// encode glue itself needs canvas APIs and is verified via bun run dev.

import { encode as encodePng } from "fast-png";
import { describe, expect, it } from "vitest";
import { convertImage, mimeFor, resizeImage, TARGET_FORMATS } from "./pipeline";
import { asBlobPart } from "./types";

function png(): Uint8Array {
  return encodePng({
    width: 8,
    height: 6,
    data: new Uint8Array(8 * 6 * 4).fill(200),
    depth: 8,
    channels: 4,
  });
}

function file(data: Uint8Array, name: string): File {
  return new File([asBlobPart(data)], name);
}

describe("convertImage validation", () => {
  it("rejects unknown target formats before reading the file", async () => {
    await expect(
      convertImage(file(png(), "a.png"), { targetFormat: "heic" as never, quality: "high" }),
    ).rejects.toThrow('不支持的目标格式 "heic"');
  });

  it("lists all six targets in the browser build", () => {
    expect(TARGET_FORMATS).toEqual(["jpg", "png", "gif", "webp", "bmp", "tiff"]);
  });

  it("maps format ids to mime subtypes", () => {
    expect(mimeFor("jpg")).toBe("image/jpeg");
    expect(mimeFor("png")).toBe("image/png");
  });
});

describe("resizeImage validation", () => {
  it("rejects out-of-range percentages with the Go message", async () => {
    await expect(
      resizeImage(file(png(), "a.png"), {
        targetFormat: "png",
        quality: "balanced",
        mode: "percent",
        percent: 0,
        width: 0,
        height: 0,
        lock: true,
      }),
    ).rejects.toThrow("比例需在 1–400 之间");
    await expect(
      resizeImage(file(png(), "a.png"), {
        targetFormat: "png",
        quality: "balanced",
        mode: "percent",
        percent: 401,
        width: 0,
        height: 0,
        lock: true,
      }),
    ).rejects.toThrow("比例需在 1–400 之间");
  });

  it("rejects negative dimensions", async () => {
    await expect(
      resizeImage(file(png(), "a.png"), {
        targetFormat: "png",
        quality: "balanced",
        mode: "exact",
        percent: 100,
        width: -1,
        height: 0,
        lock: true,
      }),
    ).rejects.toThrow("宽高不能为负数");
  });

  it("rejects unrecognized sources with the sniff reason", async () => {
    await expect(
      resizeImage(file(new TextEncoder().encode("junk"), "junk.png"), {
        targetFormat: "png",
        quality: "balanced",
        mode: "percent",
        percent: 50,
        width: 0,
        height: 0,
        lock: true,
      }),
    ).rejects.toThrow("无法识别的图片格式");
  });

  it("rejects broken headers after a recognized magic", async () => {
    const broken = new Uint8Array(64);
    broken.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    await expect(
      resizeImage(file(broken, "broken.png"), {
        targetFormat: "png",
        quality: "balanced",
        mode: "percent",
        percent: 50,
        width: 0,
        height: 0,
        lock: true,
      }),
    ).rejects.toThrow("解码失败：损坏的文件头");
  });
});
