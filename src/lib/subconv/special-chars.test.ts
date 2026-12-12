// Port of TestNameWithSpecialChars from internal/subconv/subconv_test.go:
// names and passwords with URL-reserved characters survive the loop.

import { describe, expect, it } from "vitest";
import { emitV2Ray } from "./emit-uri";
import { parseV2Ray } from "./parse-uri";
import { makeNode } from "./sample";

describe("special characters", () => {
  it("survives URL-fragment encoding round trips", () => {
    const nodes = [
      makeNode({
        name: "节点 #1 & more/plus",
        protocol: "trojan",
        server: "t.example.com",
        port: 443,
        password: "p@ss/word",
        sni: "t.example.com",
        security: "tls",
      }),
    ];
    const out = emitV2Ray(nodes);
    expect(out.skipped).toEqual([]);
    const back = parseV2Ray(out.output);
    expect(back.skipped).toEqual([]);
    expect(back.nodes[0]?.name).toBe(nodes[0]!.name);
    expect(back.nodes[0]?.password).toBe(nodes[0]!.password);
  });

  it("keeps names intact through vmess JSON payloads", () => {
    // vmess carries the name inside the base64 JSON, not the fragment.
    const nodes = [
      makeNode({
        name: '名字 with "quotes" & <html> 日本語',
        protocol: "vmess",
        server: "v.example.com",
        port: 443,
        uuid: "33333333-3333-3333-3333-333333333333",
        cipher: "auto",
      }),
    ];
    const out = emitV2Ray(nodes);
    expect(out.skipped).toEqual([]);
    const back = parseV2Ray(out.output);
    expect(back.skipped).toEqual([]);
    expect(back.nodes[0]?.name).toBe(nodes[0]!.name);
    expect(back.nodes[0]?.uuid).toBe(nodes[0]!.uuid);
  });
});
