// Unit vectors for the two hand-written codecs the port depends on:
// the Go-compatible base64 (both alphabets, padding optional) and the
// net/url subset (escape modes, query values, share-URL parsing).

import { describe, expect, it } from "vitest";
import { decodeBase64, decodeBase64Lines, encodeBase64 } from "./base64";
import { utf8Bytes, utf8Text } from "./utf8";
import { Query, escapeComponent, joinHostPort, parseShareURL, unescapeComponent } from "./url";

describe("base64", () => {
  it("matches known vectors", () => {
    expect(encodeBase64(utf8Bytes("hello"), false, true)).toBe("aGVsbG8=");
    expect(encodeBase64(utf8Bytes("hello"), false, false)).toBe("aGVsbG8");
    expect(encodeBase64(Uint8Array.from([0xfb, 0xff]), false, true)).toBe("+/8=");
    expect(encodeBase64(Uint8Array.from([0xfb, 0xff]), true, true)).toBe("-_8=");
    expect(encodeBase64(utf8Bytes("a"), false, true)).toBe("YQ==");
    expect(encodeBase64(utf8Bytes("a"), true, false)).toBe("YQ");
  });

  it("decodes both alphabets, padded or not, whitespace stripped", () => {
    const bytes = utf8Bytes("vless://节点@例子.com:443");
    for (const urlSafe of [false, true]) {
      for (const pad of [false, true]) {
        const enc = encodeBase64(bytes, urlSafe, pad);
        expect(utf8Text(decodeBase64(enc))).toBe("vless://节点@例子.com:443");
      }
    }
    // decodeBase64 removes only the outer whitespace, like Go.
    expect(utf8Text(decodeBase64("  aGVsbG8= \n"))).toBe("hello");
  });

  it("rejects invalid input like Go", () => {
    expect(() => decodeBase64("a!c")).toThrow("base64 解码失败");
    expect(() => decodeBase64("ab=c")).toThrow("base64 解码失败");
    expect(() => decodeBase64("abcde")).toThrow("base64 解码失败");
    // Go's StdEncoding decodes "" to empty bytes without error.
    expect(decodeBase64("").length).toBe(0);
  });

  it("decodeBase64Lines requires share links in the payload", () => {
    const wrapped = encodeBase64(utf8Bytes("vless://x@y:443\ntrojan://p@z:443"), false, true);
    expect(decodeBase64Lines(wrapped)).toBe("vless://x@y:443\ntrojan://p@z:443");
    // Newlines/spaces inside the blob are stripped before decoding.
    const spaced = wrapped.slice(0, 8) + "\n" + wrapped.slice(8);
    expect(decodeBase64Lines(spaced)).toBe("vless://x@y:443\ntrojan://p@z:443");
    // "helloworld" decodes to bytes but carries no "://".
    expect(() => decodeBase64Lines("hello world")).toThrow("解码结果不含节点链接");
  });
});

describe("url escaping", () => {
  it("escapes userinfo like Go's Userinfo.string", () => {
    expect(escapeComponent("p@ss/word", "userinfo")).toBe("p%40ss%2Fword");
    // $ & + , ; = stay raw in userinfo; : @ / ? do not.
    expect(escapeComponent("a$b&c+d,e;f=g", "userinfo")).toBe("a$b&c+d,e;f=g");
    expect(escapeComponent("a:b", "userinfo")).toBe("a%3Ab");
  });

  it("escapes query values like url.Values.Encode", () => {
    expect(escapeComponent("a b&c=d/e", "query")).toBe("a+b%26c%3Dd%2Fe");
    expect(escapeComponent("obfs=http;obfs-host=h.com", "query")).toBe(
      "obfs%3Dhttp%3Bobfs-host%3Dh.com",
    );
  });

  it("keeps reserved characters raw in fragments", () => {
    expect(escapeComponent("节点 #1 & more/plus", "fragment")).toBe(
      "%E8%8A%82%E7%82%B9%20%231%20&%20more/plus",
    );
    // Go escapes !'()* even in fragments.
    expect(escapeComponent("a!b'c(d)e", "fragment")).toBe("a%21b%27c%28d%29e");
  });

  it("unescapes symmetrically, '+' → space only in queries", () => {
    expect(unescapeComponent("a+b", true)).toBe("a b");
    expect(unescapeComponent("a+b", false)).toBe("a+b");
    expect(unescapeComponent("%E8%8A%82%E7%82%B9%20%231", false)).toBe("节点 #1");
    expect(() => unescapeComponent("%zz", false)).toThrow("invalid URL escape");
    expect(() => unescapeComponent("%2", false)).toThrow("invalid URL escape");
  });
});

describe("query values", () => {
  it("parses like Go's ParseQuery and encodes sorted", () => {
    const q = Query.parse("b=2&a=1&a=first-dup&flag&empty=&a%3Db=x");
    expect(q.get("a")).toBe("1");
    expect(q.values("a")).toEqual(["1", "first-dup"]);
    expect(q.get("flag")).toBe("");
    expect(q.values("flag")).toEqual([""]);
    expect(q.values("missing")).toBeUndefined();
    // Encoded '=' in the key stays part of the key (raw '=' splits first).
    expect(q.get("a=b")).toBe("x");
    expect(q.get("empty")).toBe("");
    // Encode sorts keys bytewise like url.Values.Encode.
    expect(
      Query.encode([
        ["z", "1"],
        ["a", "2"],
        ["serviceName", "s"],
        ["sid", "x"],
      ]),
    ).toBe("a=2&serviceName=s&sid=x&z=1");
  });

  it("skips malformed segments but keeps the rest", () => {
    const q = Query.parse("good=1&bad=%zz&also=2");
    expect(q.get("good")).toBe("1");
    expect(q.get("also")).toBe("2");
    expect(q.values("bad")).toBeUndefined();
  });
});

describe("share URL parsing", () => {
  it("splits fragment, query, userinfo and host like url.Parse", () => {
    const u = parseShareURL(
      "11111111-1111-1111-1111-111111111111@a.com:443?security=reality&sni=www.example.com#节点",
    );
    expect(u.userinfo?.username).toBe("11111111-1111-1111-1111-111111111111");
    expect(u.hostname).toBe("a.com");
    expect(u.port).toBe("443");
    expect(u.query.get("security")).toBe("reality");
    expect(u.fragment).toBe("节点");
  });

  it("handles passwords, IPv6 brackets and empty authorities", () => {
    const pw = parseShareURL("uuid:secret@h.example.com:8443/x?y=1#f");
    expect(pw.userinfo?.hasPassword).toBe(true);
    expect(pw.userinfo?.password).toBe("secret");
    const v6 = parseShareURL("[::1]:9443?sni=a");
    expect(v6.hostname).toBe("::1");
    expect(v6.port).toBe("9443");
    const bare = parseShareURL("");
    expect(bare.host).toBe("");
    expect(bare.userinfo).toBe(null);
  });

  it("rejects the hosts Go rejects", () => {
    expect(() => parseShareURL("u@h:44x")).toThrow("invalid port");
    expect(() => parseShareURL("[::1")).toThrow("missing ']' in host");
    expect(() => parseShareURL("u@h ost")).toThrow("in host name");
  });

  it("joins host ports with IPv6 brackets", () => {
    expect(joinHostPort("::1", 443)).toBe("[::1]:443");
    expect(joinHostPort("[::1]", 443)).toBe("[::1]:443");
    expect(joinHostPort("example.com", 80)).toBe("example.com:80");
  });
});
