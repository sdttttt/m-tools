// Ports of TestURIRoundTrip / TestClashRoundTrip / TestSingBoxRoundTrip
// from internal/subconv/subconv_test.go: emit the sample set in each
// format, parse it back, compare every field.

import { describe, expect, it } from "vitest";
import { emitV2Ray } from "./emit-uri";
import { emitClash } from "./emit-clash";
import { emitSingBox } from "./emit-singbox";
import { assertRoundTrip, sampleNodes } from "./sample";

describe("round trips", () => {
  it("v2ray: emit the sample set and parse it back", () => {
    const want = sampleNodes();
    const out = emitV2Ray(want);
    expect(out.skipped).toEqual([]);
    assertRoundTrip("v2ray", out.output, want);
  });

  it("clash: emit the sample set and parse it back", () => {
    const want = sampleNodes();
    const out = emitClash(want);
    expect(out.skipped).toEqual([]);
    assertRoundTrip("clash", out.output, want);
  });

  it("singbox: emit the sample set and parse it back", () => {
    const want = sampleNodes();
    const out = emitSingBox(want);
    expect(out.skipped).toEqual([]);
    assertRoundTrip("singbox", out.output, want);
  });

  it("singbox tags stay unique when names repeat", () => {
    // uniqueTag guards the emitted outbounds against duplicate tags.
    const node = sampleNodes()[0]!;
    const out = emitSingBox([node, { ...node, name: node.name }]);
    expect(out.skipped).toEqual([]);
    expect(out.output).toContain(`"tag": "${node.name}"`);
    expect(out.output).toContain(`"tag": "${node.name}-2"`);
  });
});
