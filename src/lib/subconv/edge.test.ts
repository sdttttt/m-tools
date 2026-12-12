// Edge-case regression tests. Every expectation here was cross-verified
// against the original Go implementation (internal/subconv) by parsing the
// same inputs through both and comparing the node/skip/error tables.

import { describe, expect, it } from "vitest";
import { parseV2Ray } from "./parse-uri";
import { parseClash } from "./parse-clash";
import { parseSingBox } from "./parse-singbox";
import { convertSubscription } from "./convert";
import { detect } from "./sniff";
import { makeNode } from "./sample";
import { encodeBase64 } from "./base64";
import { utf8Bytes } from "./utf8";

function vmessLink(): string {
  const payload = JSON.stringify({
    v: "2",
    ps: "vmess 串口",
    add: "v.example.com",
    port: "8443",
    id: "33333333-3333-3333-3333-333333333333",
    aid: "0",
    net: "ws",
    type: "none",
    host: "cdn.example.com",
    path: "/v2",
    tls: "tls",
    sni: "cdn.example.com",
    alpn: "h2,http/1.1",
    fp: "chrome",
    scy: "auto",
  });
  return "vmess://" + encodeBase64(utf8Bytes(payload), true, false);
}

function b64Std(text: string): string {
  return encodeBase64(utf8Bytes(text), false, true);
}

describe("v2ray quirks", () => {
  it("lowercases security/type and accepts alias spellings", () => {
    const line =
      "vless://11111111-1111-1111-1111-111111111111@a.com:443?security=REALITY&pbk=pk&sid=si&spx=/&fp=ch&flow=f&type=WS&path=%2Fp&host=h.example.com&serviceName=srv&alpn=h2,%20h3&allow_insecure=1&skip_cert_verify=0#大小写与别名";
    const { nodes } = parseV2Ray(line);
    expect(nodes.length).toBe(1);
    expect(nodes[0]).toEqual(
      makeNode({
        name: "大小写与别名",
        protocol: "vless",
        server: "a.com",
        port: 443,
        uuid: "11111111-1111-1111-1111-111111111111",
        network: "ws",
        security: "reality",
        alpn: ["h2", "h3"],
        fingerprint: "ch",
        insecure: true, // allow_insecure=1 wins over skip_cert_verify=0
        publicKey: "pk",
        shortID: "si",
        spiderX: "/",
        flow: "f",
        path: "/p",
        host: "h.example.com",
        serviceName: "srv",
      }),
    );
  });

  it("parses a vmess payload with string port and aid", () => {
    const { nodes } = parseV2Ray(vmessLink());
    expect(nodes.length).toBe(1);
    expect(nodes[0]).toEqual(
      makeNode({
        name: "vmess 串口",
        protocol: "vmess",
        server: "v.example.com",
        port: 8443,
        uuid: "33333333-3333-3333-3333-333333333333",
        cipher: "auto",
        network: "ws",
        security: "tls",
        sni: "cdn.example.com",
        alpn: ["h2", "http/1.1"],
        fingerprint: "chrome",
        path: "/v2",
        host: "cdn.example.com",
      }),
    );
  });

  it("parses the legacy ss form and keeps the @ quirk", () => {
    const inner = "aes-128-gcm:pa:ss@word@legacy.example.com:8388";
    const link = "ss://" + b64Std(inner) + "#legacy 节点";
    const { nodes } = parseV2Ray(link);
    expect(nodes.length).toBe(1);
    expect(nodes[0]).toEqual(
      makeNode({
        name: "legacy 节点",
        protocol: "shadowsocks",
        server: "word@legacy.example.com", // first @ splits userinfo
        port: 8388,
        cipher: "aes-128-gcm",
        password: "pa:ss",
      }),
    );
  });

  it("parses a wrapped subscription with scheme quirks and skips bad lines", () => {
    const inner = [
      "vless://11111111-1111-1111-1111-111111111111@a.com:443?allowInsecure=1&peer=peer.example.com&type=ws&path=/p&host=h.example.com#允许不安全",
      "hy2://hy2-pass@hy2.example.com:443?obfs=salamander&obfs_password=obfs-pass&sni=hy2.example.com&insecure=1#hy2 名字",
      "anytls://anytls-pass@anytls.example.com?sni=anytls.example.com&fp=firefox#anytls 名字",
      "tuic://44444444-4444-4444-4444-444444444444:tuic-pass@tuic.example.com:443?congestion_control=bbr&udp_relay_mode=native&zero_rtt_handshake=1&disable_sni=1&alpn=h3#tuic 名字",
      "垃圾行 not a link",
    ].join("\n");
    const { nodes, skipped } = parseV2Ray(encodeBase64(utf8Bytes(inner), true, true));
    expect(skipped).toEqual([{ name: "垃圾行 not a link", reason: "无法识别的链接类型" }]);
    expect(nodes[0]).toEqual(
      makeNode({
        name: "允许不安全",
        protocol: "vless",
        server: "a.com",
        port: 443,
        uuid: "11111111-1111-1111-1111-111111111111",
        network: "ws",
        security: "none",
        sni: "peer.example.com", // peer is the sni fallback
        insecure: true, // allowInsecure camelCase spelling
        path: "/p",
        host: "h.example.com",
      }),
    );
    expect(nodes[1]?.obfs).toBe("salamander");
    expect(nodes[1]?.obfsPassword).toBe("obfs-pass");
    expect(nodes[2]?.port).toBe(443); // anytls spec default
    expect(nodes[3]).toEqual(
      makeNode({
        name: "tuic 名字",
        protocol: "tuic",
        server: "tuic.example.com",
        port: 443,
        uuid: "44444444-4444-4444-4444-444444444444",
        password: "tuic-pass",
        alpn: ["h3"],
        congestionControl: "bbr",
        udpRelayMode: "native",
        zeroRTT: true,
        disableSNI: true,
      }),
    );
  });

  it("turns '+' in names into a space like Go's QueryUnescape", () => {
    const { nodes } = parseV2Ray("trojan://pw@t.example.com:443?security=none#a+b");
    expect(nodes[0]?.name).toBe("a b");
  });

  it("prefers obfs-password and accepts the underscore spelling", () => {
    const { nodes } = parseV2Ray("hy2://p@h.example.com:443?obfs-password=dp#x");
    expect(nodes[0]?.obfsPassword).toBe("dp");
  });

  it("treats a bare zero_rtt_handshake flag as true", () => {
    const { nodes } = parseV2Ray("tuic://u:p@h.example.com:443?zero_rtt_handshake&sni=s#x");
    expect(nodes[0]?.zeroRTT).toBe(true);
    expect(nodes[0]?.sni).toBe("s");
  });

  it("rejects single-bad-line bodies with the no-nodes error", () => {
    // Go discards the skip list when the body yields no node at all.
    expect(() =>
      parseV2Ray("vless://11111111-1111-1111-1111-111111111111@a.com:44x#badport"),
    ).toThrow("未找到可识别的节点链接");
    expect(() => parseV2Ray("socks5://user@h:1080#x")).toThrow("未找到可识别的节点链接");
    expect(() => parseV2Ray("vmess://@@@not-base64@@@")).toThrow("未找到可识别的节点链接");
    expect(() => parseV2Ray("vmess://" + b64Std("{}"))).toThrow("未找到可识别的节点链接");
    expect(() => parseV2Ray("ss://bm5ubg==@h.example.com:8388#x")).toThrow(
      "未找到可识别的节点链接",
    );
  });

  it("rejects a doubly-encoded payload blob", () => {
    // base64 of a base64 string decodes to text without "://", so the raw
    // body is treated as a (failing) link list — Go behaves identically.
    const blob = b64Std(vmessLink().slice("vmess://".length));
    expect(detect(blob)).toBe("v2ray");
    expect(() => parseV2Ray(blob)).toThrow("未找到可识别的节点链接");
  });
});

describe("clash quirks", () => {
  it("accepts an empty proxies list", () => {
    const { nodes, skipped } = parseClash("proxies: []\n");
    expect(nodes).toEqual([]);
    expect(skipped).toEqual([]);
  });

  it("errors when the proxies key is missing", () => {
    expect(() => parseClash("port: 7890\n")).toThrow("未找到 proxies: 列表");
  });

  it("errors on a non-mapping root like Go's unmarshal", () => {
    expect(() => parseClash("just a string")).toThrow("不是有效的 Clash YAML");
  });

  it("errors on invalid YAML", () => {
    expect(() => parseClash("proxies: [unclosed\n")).toThrow("不是有效的 Clash YAML");
  });

  it("skips entries with incomplete credentials", () => {
    const { nodes, skipped } = parseClash(
      "proxies:\n  - name: bad\n    type: vless\n    server: v.example.com\n    port: 0\n    uuid: x\n",
    );
    expect(nodes).toEqual([]);
    expect(skipped).toEqual([{ name: "bad", reason: "字段不完整（缺少服务器、端口或认证信息）" }]);
  });
});

describe("singbox quirks", () => {
  it("ignores a disabled tls block and defaults trojan to tls", () => {
    const { nodes } = parseSingBox(
      '{"outbounds": [{"type": "trojan", "tag": "t", "server": "s.example.com", "server_port": 443, "password": "p", "tls": {"enabled": false, "server_name": "ignored"}}]}',
    );
    expect(nodes[0]).toEqual(
      makeNode({
        name: "t",
        protocol: "trojan",
        server: "s.example.com",
        port: 443,
        password: "p",
        network: "tcp",
        security: "tls",
      }),
    );
  });

  it("reads all transport variants and keeps unknown ones", () => {
    const { nodes } = parseSingBox(`{"outbounds": [
      {"type": "vless", "tag": "ws", "server": "a.example.com", "server_port": 443, "uuid": "u1", "transport": {"type": "ws", "path": "/ws", "headers": {"Host": "h.example.com"}}},
      {"type": "vmess", "tag": "grpc", "server": "b.example.com", "server_port": 443, "uuid": "u2", "security": "zero", "alter_id": 8, "transport": {"type": "grpc", "service_name": "svc"}},
      {"type": "trojan", "tag": "http", "server": "c.example.com", "server_port": 443, "password": "p", "transport": {"type": "http", "path": "/x", "host": ["l1.example.com", "l2.example.com"], "headers": {"Host": "fallback"}}},
      {"type": "vless", "tag": "httpupgrade", "server": "d.example.com", "server_port": 443, "uuid": "u3", "transport": {"type": "httpupgrade", "path": "/up", "host": "up.example.com"}},
      {"type": "vless", "tag": "kcp-unsupported", "server": "e.example.com", "server_port": 443, "uuid": "u4", "transport": {"type": "kcp"}}
    ]}`);
    expect(nodes.length).toBe(5);
    expect(nodes[0]).toEqual(
      makeNode({
        name: "ws",
        protocol: "vless",
        server: "a.example.com",
        port: 443,
        uuid: "u1",
        network: "ws",
        security: "none",
        path: "/ws",
        host: "h.example.com",
      }),
    );
    expect(nodes[1]).toEqual(
      makeNode({
        name: "grpc",
        protocol: "vmess",
        server: "b.example.com",
        port: 443,
        uuid: "u2",
        cipher: "zero",
        alterId: 8,
        network: "grpc",
        security: "none",
        serviceName: "svc",
      }),
    );
    expect(nodes[2]?.host).toBe("l1.example.com"); // host list beats headers
    expect(nodes[3]).toEqual(
      makeNode({
        name: "httpupgrade",
        protocol: "vless",
        server: "d.example.com",
        port: 443,
        uuid: "u3",
        network: "httpupgrade",
        security: "none",
        path: "/up",
        host: "up.example.com",
      }),
    );
    expect(nodes[4]?.network).toBe("kcp"); // kept so emitters can reject it
  });

  it("accepts the legacy flat fingerprint and disable_sni", () => {
    const { nodes } = parseSingBox(
      '{"outbounds": [{"type": "vless", "tag": "legacy", "server": "s.example.com", "server_port": 443, "uuid": "u", "tls": {"enabled": true, "server_name": "s.example.com", "fingerprint": "ios", "disable_sni": true}}]}',
    );
    expect(nodes[0]?.fingerprint).toBe("ios");
    expect(nodes[0]?.disableSNI).toBe(true);
  });

  it("errors for missing or malformed outbounds", () => {
    expect(() => parseSingBox('{"log": {"level": "warn"}}')).toThrow("未找到 outbounds 数组");
    expect(() => parseSingBox('{"outbounds": [broken}')).toThrow("不是有效的 sing-box JSON");
    expect(() => parseSingBox('{"outbounds": 3}')).toThrow("不是有效的 sing-box JSON");
    expect(() => parseSingBox("just a string")).toThrow("不是有效的 sing-box JSON");
  });
});

describe("convert edge errors", () => {
  it("reports unknown source formats with Go's message", () => {
    expect(() =>
      convertSubscription(
        "vless://11111111-1111-1111-1111-111111111111@a.com:443#n",
        "bamboo",
        "clash",
      ),
    ).toThrow('unknown input format "bamboo" (want v2ray|clash|singbox)');
  });

  it("does not normalize the quoted target format", () => {
    expect(() => convertSubscription("x", "auto", " BAMBOO ")).toThrow(
      '不支持的目标格式 " BAMBOO "',
    );
  });
});
