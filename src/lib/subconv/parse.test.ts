// Ports of TestParseV2RayBlob, TestParseV2RayCountsBadLines,
// TestParseClashFullConfig and TestParseSingBoxFullConfig from
// internal/subconv/subconv_test.go.

import { describe, expect, it } from "vitest";
import { encodeBase64 } from "./base64";
import { utf8Bytes } from "./utf8";
import { parseV2Ray } from "./parse-uri";
import { parseClash } from "./parse-clash";
import { parseSingBox } from "./parse-singbox";

describe("v2ray parsing", () => {
  it("decodes a base64-wrapped subscription", () => {
    const inner = "trojan://pass@trojan.example.com:443?sni=trojan.example.com#节点A\n";
    // base64.URLEncoding with padding, as the Go test builds it.
    const blob = encodeBase64(utf8Bytes(inner), true, true);
    const { nodes, skipped } = parseV2Ray(blob);
    expect(skipped.length).toBe(0);
    expect(nodes.length).toBe(1);
    expect(nodes[0]?.name).toBe("节点A");
    expect(nodes[0]?.sni).toBe("trojan.example.com");
  });

  it("reports malformed lines as skipped instead of aborting", () => {
    const body = "not-a-link\nvless://11111111-1111-1111-1111-111111111111@a.com:443#ok\n";
    const { nodes, skipped } = parseV2Ray(body);
    expect(nodes.length).toBe(1);
    expect(skipped.length).toBe(1);
  });
});

describe("clash full configs", () => {
  it("extracts only proxies and skips unknown types", () => {
    const body = `port: 7890
mode: rule
proxies:
  - name: hy2 node
    type: hysteria2
    server: hy2.example.com
    port: 443
    password: hy2-pass
    sni: hy2.example.com
    obfs: salamander
    obfs-password: obfs-pass
  - name: weird
    type: socks5
    server: 10.0.0.1
    port: 1080
proxy-groups:
  - name: g
    type: select
    proxies: [hy2 node]
rules: [MATCH,g]
`;
    const { nodes, skipped } = parseClash(body);
    expect(nodes.length).toBe(1);
    expect(skipped.length).toBe(1);
    const n = nodes[0]!;
    expect(n.protocol).toBe("hysteria2");
    expect(n.obfs).toBe("salamander");
    expect(n.obfsPassword).toBe("obfs-pass");
    expect(skipped[0]?.reason).toContain("socks5");
    expect(skipped[0]?.name).toBe("weird");
  });
});

describe("singbox full configs", () => {
  it("extracts only outbounds and skips built-in types", () => {
    const body = `{
  "log": {"level": "warn"},
  "inbounds": [{"type": "mixed", "tag": "in", "listen": "127.0.0.1", "listen_port": 2080}],
  "outbounds": [
    {"type": "vless", "tag": "reality node", "server": "v.example.com", "server_port": 443,
     "uuid": "11111111-1111-1111-1111-111111111111", "flow": "xtls-rprx-vision",
     "tls": {"enabled": true, "server_name": "www.example.com", "utls": {"enabled": true, "fingerprint": "chrome"},
             "reality": {"enabled": true, "public_key": "pbk", "short_id": "sid"}}},
    {"type": "selector", "tag": "pick", "outbounds": ["reality node"]},
    {"type": "urltest", "tag": "auto", "outbounds": ["reality node"]},
    {"type": "tuic", "tag": "tuic node", "server": "t.example.com", "server_port": 443,
     "uuid": "44444444-4444-4444-4444-444444444444", "password": "tp",
     "congestion_control": "bbr", "udp_relay_mode": "quic",
     "tls": {"enabled": true, "alpn": ["h3"]}}
  ],
  "route": {"final": "pick"}
}`;
    const { nodes, skipped } = parseSingBox(body);
    expect(nodes.length).toBe(2);
    expect(skipped.length).toBe(2);
    const r = nodes[0]!;
    expect(r.security).toBe("reality");
    expect(r.publicKey).toBe("pbk");
    expect(r.shortID).toBe("sid");
    expect(r.flow).toBe("xtls-rprx-vision");
    const tu = nodes[1]!;
    expect(tu.congestionControl).toBe("bbr");
    expect(tu.udpRelayMode).toBe("quic");
    expect(tu.alpn).toEqual(["h3"]);
  });
});
