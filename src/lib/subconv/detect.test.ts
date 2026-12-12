// Port of TestDetect from internal/subconv/subconv_test.go, plus the
// documented null-on-empty deviation of the page-facing sniffer.

import { describe, expect, it } from "vitest";
import { encodeBase64 } from "./base64";
import { utf8Bytes } from "./utf8";
import { detect, sniffSubscription } from "./sniff";

describe("detect", () => {
  // base64.StdEncoding of "vless://x@y:443", the Go test's blob.
  const blob = encodeBase64(utf8Bytes("vless://x@y:443"), false, true);

  const cases: { name: string; body: string; want: "v2ray" | "clash" | "singbox" }[] = [
    { name: "clash yaml", body: "port: 7890\nproxies:\n  - name: a\n", want: "clash" },
    { name: "proxies first", body: "proxies:\n  - name: a\n", want: "clash" },
    { name: "singbox json", body: `{"outbounds":[{"type":"direct"}]}`, want: "singbox" },
    { name: "vless scheme", body: "vless://a@b:443#n\n", want: "v2ray" },
    { name: "hy2 scheme", body: "hy2://p@b:443#n\n", want: "v2ray" },
    { name: "base64 blob", body: blob, want: "v2ray" },
    { name: "plain uri list", body: "trojan://p@b:443#n", want: "v2ray" },
  ];

  for (const c of cases) {
    it(`detects ${c.name}`, () => {
      expect(detect(c.body)).toBe(c.want);
    });
  }

  it("falls back to v2ray on empty input like Go", () => {
    expect(detect("")).toBe("v2ray");
    expect(detect("   \n ")).toBe("v2ray");
  });

  it("page sniffer reports null for empty input", () => {
    expect(sniffSubscription("")).toBe(null);
    expect(sniffSubscription("  ")).toBe(null);
    expect(sniffSubscription("hello world")).toBe("v2ray");
    expect(sniffSubscription("proxies:\n  - name: a\n")).toBe("clash");
  });
});
