// Ports of TestConvertAuto and TestConvertRejectsGarbage from
// internal/subconv/subconv_test.go, against the page-facing surface.

import { describe, expect, it } from "vitest";
import { convertSubscription } from "./convert";
import { emitClash } from "./emit-clash";
import { sniffSubscription } from "./sniff";
import { sampleNodes } from "./sample";

describe("convert", () => {
  it("runs the full auto-detect pipeline over a mixed clash input", () => {
    const clash = emitClash(sampleNodes()).output;
    const res = convertSubscription(clash, "auto", "singbox");
    // Go asserted res.From == "clash"; the port exposes the sniff directly.
    expect(sniffSubscription(clash)).toBe("clash");
    expect(res.nodeNames.length).toBe(8);
    expect(res.skipped).toEqual([]);
    for (const name of res.nodeNames) {
      expect(name).not.toBe("");
    }

    const back = convertSubscription(res.output, "auto", "clash");
    expect(sniffSubscription(res.output)).toBe("singbox");
    expect(back.nodeNames.length).toBe(8);
    expect(back.skipped).toEqual([]);
  });

  it("surfaces clear errors for non-subscription input", () => {
    expect(() => convertSubscription("hello world", "auto", "clash")).toThrow(
      "未找到可识别的节点链接",
    );
    expect(() => convertSubscription("vless://a@b:443#n", "auto", "bamboo")).toThrow(
      "不支持的目标格式",
    );
    expect(() => convertSubscription("", "auto", "clash")).toThrow("订阅内容为空");
  });

  it("reports unknown source formats like Go", () => {
    expect(() => convertSubscription("vless://a@b:443#n", "bamboo", "clash")).toThrow(
      'unknown input format "bamboo" (want v2ray|clash|singbox)',
    );
  });
});
