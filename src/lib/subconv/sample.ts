// Ports of the shared test helpers from internal/subconv/subconv_test.go:
// one sample node per protocol, the unordered plugin-opts comparison and
// the full round-trip assertion.

import { expect } from "vitest";
import { displayName, type Node, createNode } from "./node";
import { parseSubscription, type SubFormat } from "./convert";
import { tlsSecurity } from "./node";

/** Builds a zero-valued node with the given overrides. */
export function makeNode(partial: Partial<Node>): Node {
  return { ...createNode(), ...partial };
}

/** One node per supported protocol, covering the field variety each allows. */
export function sampleNodes(): Node[] {
  return [
    makeNode({
      name: "reality-节点",
      protocol: "vless",
      server: "vless.example.com",
      port: 443,
      uuid: "11111111-1111-1111-1111-111111111111",
      network: "tcp",
      security: "reality",
      sni: "www.example.com",
      alpn: ["h2", "http/1.1"],
      fingerprint: "chrome",
      flow: "xtls-rprx-vision",
      publicKey: "pbk123",
      shortID: "abcd",
      spiderX: "/",
      insecure: false,
    }),
    makeNode({
      name: "ws 节点",
      protocol: "vless",
      server: "vless-ws.example.com",
      port: 8443,
      uuid: "22222222-2222-2222-2222-222222222222",
      network: "ws",
      security: "tls",
      sni: "cdn.example.com",
      path: "/ws",
      host: "cdn.example.com",
    }),
    makeNode({
      name: "vmess aead",
      protocol: "vmess",
      server: "vmess.example.com",
      port: 443,
      uuid: "33333333-3333-3333-3333-333333333333",
      cipher: "auto",
      network: "ws",
      security: "tls",
      sni: "vmess.example.com",
      path: "/v2",
      host: "vmess.example.com",
    }),
    makeNode({
      name: "trojan grpc",
      protocol: "trojan",
      server: "trojan.example.com",
      port: 443,
      password: "trojan-pass",
      network: "grpc",
      security: "tls",
      sni: "trojan.example.com",
      serviceName: "grpc-service",
    }),
    makeNode({
      name: "ss obfs",
      protocol: "shadowsocks",
      server: "ss.example.com",
      port: 8388,
      cipher: "aes-128-gcm",
      password: "ss-pass",
      plugin: "obfs-local",
      pluginOpts: "obfs=http;obfs-host=www.example.com",
    }),
    makeNode({
      name: "hy2 salamander",
      protocol: "hysteria2",
      server: "hy2.example.com",
      port: 443,
      password: "hy2-pass",
      sni: "hy2.example.com",
      obfs: "salamander",
      obfsPassword: "obfs-pass",
      insecure: true,
    }),
    makeNode({
      name: "tuic 节点",
      protocol: "tuic",
      server: "tuic.example.com",
      port: 443,
      uuid: "44444444-4444-4444-4444-444444444444",
      password: "tuic-pass",
      congestionControl: "bbr",
      udpRelayMode: "native",
      sni: "tuic.example.com",
      alpn: ["h3"],
    }),
    makeNode({
      name: "anytls 节点",
      protocol: "anytls",
      server: "anytls.example.com",
      port: 443,
      password: "anytls-pass",
      sni: "anytls.example.com",
      fingerprint: "firefox",
    }),
  ];
}

/** Compares plugin options as unordered k=v sets: the clash direction
 * round-trips them through a YAML map whose key order varies. */
export function normPluginOpts(s: string): string {
  if (s === "") return "";
  return s.split(";").sort().join(";");
}

function normNet(s: string): string {
  return s === "tcp" ? "" : s;
}

// TLS-only protocols normalize empty to tls on the way back.
function normSec(n: Node): string {
  if (n.security === "") return tlsSecurity(n);
  return n.security;
}

/** Parses emitted output back and checks every field survived the loop. */
export function assertRoundTrip(to: SubFormat, output: string, want: Node[]): void {
  const { nodes, skipped } = parseSubscription(output, to);
  expect(skipped).toEqual([]);
  expect(nodes.length).toBe(want.length);
  for (const [i, w] of want.entries()) {
    const g = nodes[i];
    if (!g) throw new Error(`re-parse ${to}: missing node ${i}`);
    expect(
      { index: i, protocol: g.protocol, server: g.server, port: g.port },
      `node ${i} (${w.name}) endpoint`,
    ).toEqual({ index: i, protocol: w.protocol, server: w.server, port: w.port });
    expect(g.name, `node ${i} name`).toBe(w.name);
    expect({ uuid: g.uuid, password: g.password, cipher: g.cipher }, `node ${i} creds`).toEqual({
      uuid: w.uuid,
      password: w.password,
      cipher: w.cipher,
    });
    expect(
      { sni: g.sni, net: normNet(g.network), path: g.path, host: g.host },
      `node ${i} transport`,
    ).toEqual({ sni: w.sni, net: normNet(w.network), path: w.path, host: w.host });
    expect(
      { sec: normSec(g), pbk: g.publicKey, sid: g.shortID, flow: g.flow },
      `node ${i} security`,
    ).toEqual({ sec: normSec(w), pbk: w.publicKey, sid: w.shortID, flow: w.flow });
    expect(
      {
        obfs: g.obfs,
        obfsPassword: g.obfsPassword,
        cc: g.congestionControl,
        udp: g.udpRelayMode,
      },
      `node ${i} proto fields`,
    ).toEqual({
      obfs: w.obfs,
      obfsPassword: w.obfsPassword,
      cc: w.congestionControl,
      udp: w.udpRelayMode,
    });
    expect(g.serviceName, `node ${i} grpc`).toBe(w.serviceName);
    expect({ plugin: g.plugin, opts: normPluginOpts(g.pluginOpts) }, `node ${i} plugin`).toEqual({
      plugin: w.plugin,
      opts: normPluginOpts(w.pluginOpts),
    });
  }
}

// Re-export for tests that only want the display helper.
export { displayName };
