// Share-link parsing, ported line-by-line from internal/subconv/parse_uri.go
// (plus parseV2Ray from parse.go). Supported schemes: vless, vmess, trojan,
// ss (SIP002 + legacy), hysteria2/hy2, tuic, anytls.

import { decodeBase64, decodeBase64Lines } from "./base64";
import { displayName, Proto, type Node, type SubSkipped, createNode, valid } from "./node";
import {
  errMsg,
  firstNonEmpty,
  parsePort as parsePortOf,
  splitList,
  sscanfInt,
  strconvParseBool as parseBoolStrict,
  truncate,
} from "./util";
import { parseShareURL, unescapeComponent, type ShareURL } from "./url";
import { utf8Text } from "./utf8";

/**
 * Parse a v2rayN-style subscription: a base64 blob (possibly wrapped) whose
 * decoded content is one share link per line. Malformed lines are reported
 * per node in skipped; a body-level error throws.
 */
export function parseV2Ray(body: string): { nodes: Node[]; skipped: SubSkipped[] } {
  let text = body.trim();
  try {
    text = decodeBase64Lines(text);
  } catch {
    // Not a base64 blob — treat the body as a plain link list.
  }
  const nodes: Node[] = [];
  const skipped: SubSkipped[] = [];
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("#")) continue;
    let n: Node;
    try {
      n = parseURI(line);
    } catch (e) {
      skipped.push({ name: truncate(line, 48), reason: errMsg(e) });
      continue;
    }
    if (!valid(n)) {
      skipped.push({ name: displayName(n), reason: "字段不完整（缺少服务器、端口或认证信息）" });
      continue;
    }
    nodes.push(n);
  }
  if (nodes.length === 0) throw new Error("未找到可识别的节点链接");
  return { nodes, skipped };
}

/** Parse a single share link into a Node. Throws with a user-facing message. */
export function parseURI(raw: string): Node {
  if (raw.startsWith("vless://")) return parseVLESS(raw.slice("vless://".length));
  if (raw.startsWith("vmess://")) return parseVMess(raw.slice("vmess://".length));
  if (raw.startsWith("trojan://")) return parseTrojan(raw.slice("trojan://".length));
  if (raw.startsWith("ss://")) return parseSS(raw.slice("ss://".length));
  if (raw.startsWith("hysteria2://")) return parseHY2(raw.slice("hysteria2://".length));
  if (raw.startsWith("hy2://")) return parseHY2(raw.slice("hy2://".length));
  if (raw.startsWith("tuic://")) return parseTUIC(raw.slice("tuic://".length));
  if (raw.startsWith("anytls://")) return parseAnyTLS(raw.slice("anytls://".length));
  throw new Error("无法识别的链接类型");
}

// vless://uuid@host:port?security=reality&pbk=...#name
function parseVLESS(rest: string): Node {
  const u = parseShareURL(rest);
  const n = createNode();
  n.protocol = Proto.VLESS;
  n.name = nameOf(u);
  n.server = u.hostname;
  n.port = portOf(u);
  n.uuid = u.userinfo?.username ?? "";
  n.security = q(u, "security").toLowerCase();
  n.sni = firstNonEmpty(q(u, "sni"), q(u, "peer"));
  n.fingerprint = q(u, "fp");
  n.flow = q(u, "flow");
  n.insecure = insecureOf(u);
  n.alpn = splitList(q(u, "alpn"));
  n.publicKey = q(u, "pbk");
  n.shortID = q(u, "sid");
  n.spiderX = q(u, "spx");
  n.network = q(u, "type").toLowerCase();
  n.path = q(u, "path");
  n.host = firstNonEmpty(q(u, "host"), q(u, "authority"));
  n.serviceName = q(u, "serviceName");
  if (n.security === "") n.security = "none";
  return n;
}

// vmess://<base64 JSON> in the v2rayN payload shape.
function parseVMess(rest: string): Node {
  let payload = rest.trim();
  payload = payload.split("#", 1)[0] ?? ""; // tolerate a stray fragment
  let json: string;
  try {
    json = utf8Text(decodeBase64(payload));
  } catch {
    throw new Error("vmess 负载不是有效的 base64：base64 解码失败");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (e) {
    throw new Error(`vmess 负载不是有效的 JSON：${errMsg(e)}`);
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("vmess 负载不是有效的 JSON：顶层不是对象");
  }
  const vj = parsed as Record<string, unknown>;
  // Go's json.Unmarshal rejects non-string values for the string fields.
  for (const key of [
    "ps",
    "add",
    "id",
    "net",
    "type",
    "host",
    "path",
    "tls",
    "sni",
    "alpn",
    "fp",
    "scy",
  ]) {
    const v = vj[key];
    if (v !== undefined && typeof v !== "string") {
      throw new Error(`vmess 负载不是有效的 JSON：字段 ${key} 应为字符串`);
    }
  }
  const str = (key: string): string => {
    const v = vj[key];
    return typeof v === "string" ? v : "";
  };
  const n = createNode();
  n.protocol = Proto.VMESS;
  n.name = str("ps");
  n.server = str("add");
  n.port = parsePortOf(vj["port"]);
  n.uuid = str("id");
  n.alterId = parsePortOf(vj["aid"]);
  n.network = str("net").toLowerCase();
  n.security = str("tls").toLowerCase();
  n.sni = firstNonEmpty(str("sni"), str("host"));
  n.fingerprint = str("fp");
  n.cipher = str("scy");
  n.path = str("path");
  if (n.cipher === "") n.cipher = "auto";
  if (n.network === "") n.network = "tcp";
  if (n.security === "") n.security = "none";
  n.alpn = splitList(str("alpn"));
  // ws/h2 host header; for grpc the host field doubles as authority.
  if (n.network === "ws" || n.network === "h2" || n.network === "http") {
    n.host = str("host");
  } else if (n.network === "grpc") {
    n.serviceName = firstNonEmpty(str("path"), str("host"));
  }
  return n;
}

// trojan://password@host:port?sni=...#name
function parseTrojan(rest: string): Node {
  const u = parseShareURL(rest);
  const n = createNode();
  n.protocol = Proto.TROJAN;
  n.name = nameOf(u);
  n.server = u.hostname;
  n.port = portOf(u);
  n.password = u.userinfo?.username ?? "";
  n.security = "tls";
  n.sni = firstNonEmpty(q(u, "sni"), q(u, "peer"));
  n.fingerprint = q(u, "fp");
  n.insecure = insecureOf(u);
  n.alpn = splitList(q(u, "alpn"));
  n.network = q(u, "type").toLowerCase();
  n.path = q(u, "path");
  n.host = firstNonEmpty(q(u, "host"), q(u, "authority"));
  n.serviceName = q(u, "serviceName");
  if (n.network === "") n.network = "tcp";
  return n;
}

/**
 * ss:// in the SIP002 form ss://base64(method:password)@host:port/?plugin=
 * ...#name plus the legacy ss://base64(method:password@host:port)#name form.
 */
function parseSS(rest: string): Node {
  // Split off the name fragment first so URL parsing never chokes on
  // unencoded '#' in names; Go uses QueryUnescape here and drops errors.
  let name = "";
  let r = rest;
  const hash = r.lastIndexOf("#");
  if (hash >= 0) {
    try {
      name = unescapeComponent(r.slice(hash + 1), true);
    } catch {
      name = "";
    }
    r = r.slice(0, hash);
  }
  const u = parseShareURL(r);

  const n = createNode();
  n.protocol = Proto.SS;
  n.name = name;
  if (u.userinfo !== null && u.host !== "") {
    // SIP002: userinfo carries base64(method:password).
    let decoded: string;
    try {
      decoded = utf8Text(decodeBase64(u.userinfo.username));
    } catch {
      throw new Error("ss 用户信息不是有效的 base64(method:password)：base64 解码失败");
    }
    const colon = decoded.indexOf(":");
    if (colon < 0) throw new Error("ss 用户信息缺少 method:password 结构");
    n.cipher = decoded.slice(0, colon);
    n.password = decoded.slice(colon + 1);
    n.server = u.hostname;
    n.port = portOf(u);
    [n.plugin, n.pluginOpts] = pluginOf(q(u, "plugin"));
    return n;
  }

  // Legacy: the whole authority after ss:// is base64(method:password@host:port).
  if (r === "") throw new Error("ss 链接为空");
  let authority = r;
  const slash = authority.indexOf("/");
  if (slash >= 0) authority = authority.slice(0, slash);
  let inner: string;
  try {
    inner = utf8Text(decodeBase64(authority));
  } catch {
    throw new Error("ss 链接不是有效的 base64：base64 解码失败");
  }
  let plugin = "";
  const pluginStart = inner.indexOf("/?");
  if (pluginStart >= 0) {
    plugin = inner.slice(pluginStart + 2);
    inner = inner.slice(0, pluginStart);
  }
  const at = inner.indexOf("@");
  if (at < 0) throw new Error("ss 链接缺少 @ 分隔");
  const userinfo = inner.slice(0, at);
  const hostport = inner.slice(at + 1);
  const userColon = userinfo.indexOf(":");
  if (userColon < 0) throw new Error("ss 链接缺少 method:password");
  n.cipher = userinfo.slice(0, userColon);
  n.password = userinfo.slice(userColon + 1);
  const hostColon = hostport.indexOf(":");
  if (hostColon >= 0) {
    n.server = hostport.slice(0, hostColon);
    n.port = sscanfInt(hostport.slice(hostColon + 1));
  }
  if (plugin !== "") {
    if (plugin.startsWith("plugin=")) plugin = plugin.slice("plugin=".length);
    [n.plugin, n.pluginOpts] = pluginOf(plugin);
  }
  return n;
}

// hysteria2:// and hy2://auth@host:port?sni=&obfs=salamander...#name
function parseHY2(rest: string): Node {
  const u = parseShareURL(rest);
  const n = createNode();
  n.protocol = Proto.HY2;
  n.name = nameOf(u);
  n.server = u.hostname;
  n.port = portOf(u);
  n.password = u.userinfo?.username ?? "";
  n.sni = firstNonEmpty(q(u, "sni"), q(u, "peer"));
  n.insecure = insecureOf(u);
  n.alpn = splitList(q(u, "alpn"));
  n.fingerprint = q(u, "fp");
  n.obfs = q(u, "obfs");
  n.obfsPassword = firstNonEmpty(q(u, "obfs-password"), q(u, "obfs_password"));
  return n;
}

// tuic://uuid:password@host:port?congestion_control=...#name
function parseTUIC(rest: string): Node {
  const u = parseShareURL(rest);
  const n = createNode();
  n.protocol = Proto.TUIC;
  n.name = nameOf(u);
  n.server = u.hostname;
  n.port = portOf(u);
  n.sni = firstNonEmpty(q(u, "sni"), q(u, "peer"));
  n.insecure = insecureOf(u);
  n.disableSNI = boolQuery(u, "disable_sni");
  n.uuid = u.userinfo?.username ?? "";
  n.password = u.userinfo?.hasPassword ? u.userinfo.password : "";
  n.alpn = splitList(q(u, "alpn"));
  n.fingerprint = q(u, "fp");
  n.congestionControl = firstNonEmpty(q(u, "congestion_control"), q(u, "congestion-controller"));
  n.udpRelayMode = firstNonEmpty(q(u, "udp_relay_mode"), q(u, "udp-relay-mode"));
  n.zeroRTT = boolQuery(u, "zero_rtt_handshake");
  return n;
}

// anytls://password@host[:port]/?sni=&insecure=1#name
function parseAnyTLS(rest: string): Node {
  const u = parseShareURL(rest);
  const n = createNode();
  n.protocol = Proto.ANYTLS;
  n.name = nameOf(u);
  n.server = u.hostname;
  n.port = portOf(u);
  n.password = u.userinfo?.username ?? "";
  n.sni = q(u, "sni");
  n.insecure = insecureOf(u);
  n.alpn = splitList(q(u, "alpn"));
  n.fingerprint = q(u, "fp");
  if (n.port === 0) n.port = 443; // per the anytls URI spec, port defaults to 443
  return n;
}

/** Reads one query value, tolerating the underscore/dash spelling split. */
function q(u: ShareURL, key: string): string {
  const v = u.query.get(key);
  if (v !== "") return v;
  return u.query.get(key.replaceAll("_", "-"));
}

/** Decodes the URI fragment as the display name (Go's QueryUnescape). */
function nameOf(u: ShareURL): string {
  if (u.fragment === "") return "";
  try {
    return unescapeComponent(u.fragment, true);
  } catch {
    return u.fragment;
  }
}

/** Reads the port, defaulting to 0 when absent so valid() can reject. */
function portOf(u: ShareURL): number {
  return sscanfInt(u.port);
}

/** Accepts every common spelling of allow_insecure. */
function insecureOf(u: ShareURL): boolean {
  return (
    boolQuery(u, "insecure") ||
    boolQuery(u, "allow_insecure") ||
    boolQuery(u, "allowInsecure") ||
    boolQuery(u, "skip_cert_verify")
  );
}

/** Parses a query flag present with no value or with 1/true. */
function boolQuery(u: ShareURL, key: string): boolean {
  const values = u.query.values(key);
  if (!values) return false;
  const first = values[0];
  if (values.length === 0 || first === undefined || first === "") return true;
  const b = parseBoolStrict(first);
  return b !== undefined && b;
}

/** Splits an ss plugin value "obfs-local;obfs=http;..." into name and options. */
function pluginOf(v: string): [string, string] {
  if (v === "") return ["", ""];
  const parts = v.split(";");
  return [parts[0] ?? "", parts.slice(1).join(";")];
}
