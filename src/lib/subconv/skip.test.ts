// Ports of TestSingBoxSkipsUnsupportedSSPlugin and
// TestClashSkipsUnsupportedTransport from internal/subconv/subconv_test.go.

import { describe, expect, it } from "vitest";
import { emitSingBox } from "./emit-singbox";
import { emitClash } from "./emit-clash";
import { makeNode } from "./sample";

describe("skip statistics", () => {
  it("singbox skips ss plugins beyond obfs-local/v2ray-plugin", () => {
    const node = makeNode({
      name: "ss gost",
      protocol: "shadowsocks",
      server: "ss.example.com",
      port: 8388,
      cipher: "aes-128-gcm",
      password: "p",
      plugin: "gost-plugin",
      pluginOpts: "mode=websocket",
    });
    const out = emitSingBox([node]);
    expect(out.output).toContain("outbounds");
    expect(out.skipped.length).toBe(1);
    expect(out.skipped[0]?.reason).toContain("gost-plugin");

    // obfs-local rides along as plugin/plugin_opts.
    node.plugin = "obfs-local";
    node.pluginOpts = "obfs=http;obfs-host=h.com";
    const pass = emitSingBox([node]);
    expect(pass.skipped).toEqual([]);
    expect(pass.output).toContain('"plugin": "obfs-local"');
    expect(pass.output).toContain('"plugin_opts": "obfs=http;obfs-host=h.com"');
  });

  it("clash skips transports mihomo has no mapping for", () => {
    const node = makeNode({
      name: "kcp",
      protocol: "vmess",
      server: "kcp.example.com",
      port: 443,
      uuid: "33333333-3333-3333-3333-333333333333",
      network: "kcp",
    });
    const out = emitClash([node]);
    expect(out.skipped.length).toBe(1);
    expect(out.skipped[0]?.reason).toContain("kcp");
  });
});
