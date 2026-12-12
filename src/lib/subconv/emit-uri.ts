// Share-link emission, ported from internal/subconv/emit_uri.go. One share
// link per node, whole text base64-wrapped for the v2ray subscription form.
// Query keys come out sorted because Go's url.Values.Encode sorts them.

import { encodeSubscriptionBlob, encodeBase64 } from "./base64";
import { displayName, Proto, type Node, type SubSkipped } from "./node";
import { errMsg } from "./util";
import { escapeComponent, joinHostPort, Query } from "./url";
import { utf8Bytes } from "./utf8";

export function emitV2Ray(nodes: Node[]): { output: string; skipped: SubSkipped[] } {
  const lines: string[] = [];
  const skipped: SubSkipped[] = [];
  for (const n of nodes) {
    try {
      lines.push(nodeToURI(n));
    } catch (e) {
      skipped.push({ name: displayName(n), reason: errMsg(e) });
    }
  }
  return { output: encodeSubscriptionBlob(lines.join("\n")), skipped };
}

/** Renders one node back into its share link form. */
function nodeToURI(n: Node): string {
  switch (n.protocol) {
    case Proto.VLESS:
      return vlessURI(n);
    case Proto.VMESS:
      return vmessURI(n);
    case Proto.TROJAN:
      return trojanURI(n);
    case Proto.SS:
      return ssURI(n);
    case Proto.HY2:
      return hy2URI(n);
    case Proto.TUIC:
      return tuicURI(n);
    case Proto.ANYTLS:
      return anytlsURI(n);
  }
  throw new Error(`未知协议 "${n.protocol}"`);
}

/** vless://uuid@host:port?security=...#name */
function vlessURI(n: Node): string {
  const v: [string, string][] = [];
  // vless links omit security=none; only tls/reality are meaningful.
  if (n.security !== "" && n.security !== "none") v.push(["security", n.security]);
  setIf(v, "sni", n.sni);
  setIf(v, "alpn", n.alpn.join(","));
  setIf(v, "fp", n.fingerprint);
  setIf(v, "flow", n.flow);
  setIf(v, "pbk", n.publicKey);
  setIf(v, "sid", n.shortID);
  setIf(v, "spx", n.spiderX);
  setIf(v, "type", n.network);
  setIf(v, "path", n.path);
  setIf(v, "host", n.host);
  setIf(v, "serviceName", n.serviceName);
  setInsecure(v, n.insecure);
  return assembleURL("vless", n.uuid, n, v);
}

/**
 * vmess://<base64 JSON>. Go marshals a map, which sorts keys; insert them
 * in sorted order so the payload stays byte-identical.
 */
function vmessURI(n: Node): string {
  let network = n.network;
  if (network === "" || network === "httpupgrade") network = "tcp";
  const tls = n.security === "tls" ? "tls" : "";
  const vj: Record<string, unknown> = {
    add: n.server,
    aid: String(n.alterId),
    alpn: n.alpn.join(","),
    fp: n.fingerprint,
    host: vmessHost(n),
    id: n.uuid,
    net: network,
    path: n.path,
    port: String(n.port),
    ps: n.name,
    scy: n.cipher,
    sni: n.sni,
    tls,
    type: "none",
    v: 2,
  };
  return "vmess://" + encodeBase64(utf8Bytes(JSON.stringify(vj)), true, false);
}

/** Folds the host header / grpc authority into vmess's single host field. */
function vmessHost(n: Node): string {
  if (n.network === "grpc") return n.serviceName;
  return n.host;
}

/** trojan://password@host:port?...#name — password rides in the userinfo. */
function trojanURI(n: Node): string {
  const v: [string, string][] = [];
  setIf(v, "sni", n.sni);
  setIf(v, "alpn", n.alpn.join(","));
  setIf(v, "fp", n.fingerprint);
  setIf(v, "type", n.network);
  setIf(v, "path", n.path);
  setIf(v, "host", n.host);
  setIf(v, "serviceName", n.serviceName);
  setInsecure(v, n.insecure);
  return assembleURL("trojan", n.password, n, v);
}

/** ss://base64(method:password)@host:port with optional plugin query. */
function ssURI(n: Node): string {
  const userinfo = encodeBase64(utf8Bytes(n.cipher + ":" + n.password), true, false);
  let out = `ss://${userinfo}@${joinHostPort(n.server, n.port)}`;
  if (n.plugin !== "") {
    let plugin = n.plugin;
    if (n.pluginOpts !== "") plugin += ";" + n.pluginOpts;
    const qs = Query.encode([["plugin", plugin]]);
    if (qs !== "") out += "?" + qs;
  }
  if (n.name !== "") out += "#" + escapeComponent(n.name, "fragment");
  return out;
}

/** hy2://auth@host:port?...#name */
function hy2URI(n: Node): string {
  const v: [string, string][] = [];
  setIf(v, "sni", n.sni);
  setIf(v, "alpn", n.alpn.join(","));
  setIf(v, "fp", n.fingerprint);
  setIf(v, "obfs", n.obfs);
  setIf(v, "obfs-password", n.obfsPassword);
  setInsecure(v, n.insecure);
  return assembleURL("hy2", n.password, n, v);
}

/** tuic://uuid:password@host:port?...#name */
function tuicURI(n: Node): string {
  const v: [string, string][] = [];
  setIf(v, "congestion_control", n.congestionControl);
  setIf(v, "udp_relay_mode", n.udpRelayMode);
  setIf(v, "alpn", n.alpn.join(","));
  setIf(v, "sni", n.sni);
  setIf(v, "fp", n.fingerprint);
  setInsecure(v, n.insecure);
  if (n.zeroRTT) v.push(["zero_rtt_handshake", "1"]);
  if (n.disableSNI) v.push(["disable_sni", "1"]);
  const qs = Query.encode(v);
  const userinfo = `${escapeComponent(n.uuid, "userinfo")}:${escapeComponent(n.password, "userinfo")}`;
  return `tuic://${userinfo}@${joinHostPort(n.server, n.port)}${qs ? "?" + qs : ""}${fragmentOf(n)}`;
}

/** anytls://password@host:port?...#name */
function anytlsURI(n: Node): string {
  const v: [string, string][] = [];
  setIf(v, "sni", n.sni);
  setIf(v, "alpn", n.alpn.join(","));
  setIf(v, "fp", n.fingerprint);
  setInsecure(v, n.insecure);
  return assembleURL("anytls", n.password, n, v);
}

/** scheme://user@host[:port]?query#fragment, the shape url.URL.String gives. */
function assembleURL(scheme: string, user: string, n: Node, query: [string, string][]): string {
  const qs = Query.encode(query);
  return (
    `${scheme}://${escapeComponent(user, "userinfo")}@${joinHostPort(n.server, n.port)}` +
    `${qs ? "?" + qs : ""}${fragmentOf(n)}`
  );
}

function fragmentOf(n: Node): string {
  return n.name !== "" ? "#" + escapeComponent(n.name, "fragment") : "";
}

/** Sets a query entry only when the value is non-empty. */
function setIf(v: [string, string][], key: string, val: string): void {
  if (val !== "") v.push([key, val]);
}

/** Emits insecure=1, the spelling every client accepts. */
function setInsecure(v: [string, string][], insecure: boolean): void {
  if (insecure) v.push(["insecure", "1"]);
}
