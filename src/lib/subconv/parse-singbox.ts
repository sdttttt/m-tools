// sing-box (>=1.8) JSON parsing, ported from internal/subconv/parse_box.go.
// Full configs with inbounds/route/dns are accepted — only outbounds are
// read. Built-in outbound types (selector, urltest, direct, block, dns) and
// unknown protocols land in skipped.

import { displayName, Proto, type Node, type SubSkipped, createNode, valid } from "./node";
import { asObject, boolOf, errMsg, firstNonEmpty, parsePort, stringOf } from "./util";

export function parseSingBox(body: string): { nodes: Node[]; skipped: SubSkipped[] } {
  let doc: unknown;
  try {
    doc = JSON.parse(body);
  } catch (e) {
    throw new Error(`不是有效的 sing-box JSON：${errMsg(e)}`);
  }
  // Go unmarshals into a struct: non-object roots fail, null roots pass.
  const root = asObject(doc);
  if (doc !== null && !root) throw new Error("不是有效的 sing-box JSON：顶层不是对象");
  const outbounds = root?.["outbounds"];
  if (outbounds === undefined || outbounds === null) throw new Error("未找到 outbounds 数组");
  if (!Array.isArray(outbounds)) throw new Error("不是有效的 sing-box JSON：outbounds 不是数组");

  const nodes: Node[] = [];
  const skipped: SubSkipped[] = [];
  for (const entry of outbounds) {
    const ob = asObject(entry) ?? {};
    const n = singBoxOutboundToNode(ob);
    if (n === null) {
      let name = firstNonEmpty(stringOf(ob["tag"]), stringOf(ob["server"]));
      if (name === "") name = "未知节点";
      skipped.push({ name, reason: "不支持的出站类型 " + stringOf(ob["type"]) });
      continue;
    }
    if (!valid(n)) {
      skipped.push({ name: displayName(n), reason: "字段不完整（缺少服务器、端口或认证信息）" });
      continue;
    }
    nodes.push(n);
  }
  return { nodes, skipped };
}

/** Maps one sing-box outbound. Built-in and unknown outbound types return null. */
function singBoxOutboundToNode(ob: Record<string, unknown>): Node | null {
  const n = createNode();
  n.name = stringOf(ob["tag"]);
  n.server = stringOf(ob["server"]);
  n.port = parsePort(ob["server_port"]);

  const tls = asObject(ob["tls"]);
  const readTLS = (): void => {
    if (!tls) return;
    if (!boolOf(tls["enabled"])) return;
    n.security = "tls";
    n.sni = stringOf(tls["server_name"]);
    n.insecure = boolOf(tls["insecure"]);
    n.alpn = stringSliceOf(tls["alpn"]);
    // uTLS parroting lives in the utls block since sing-box 1.8; tolerate
    // the legacy flat fingerprint string too.
    n.fingerprint = stringOf(tls["fingerprint"]);
    const utls = asObject(tls["utls"]);
    if (utls) n.fingerprint = firstNonEmpty(stringOf(utls["fingerprint"]), n.fingerprint);
    n.disableSNI = boolOf(tls["disable_sni"]);
    const reality = asObject(tls["reality"]);
    if (reality && boolOf(reality["enabled"])) {
      n.security = "reality";
      n.publicKey = stringOf(reality["public_key"]);
      n.shortID = stringOf(reality["short_id"]);
    }
  };

  switch (stringOf(ob["type"])) {
    case "vless": {
      n.protocol = Proto.VLESS;
      n.uuid = stringOf(ob["uuid"]);
      n.flow = stringOf(ob["flow"]);
      readTLS();
      if (n.security === "") n.security = "none";
      singBoxTransport(ob, n);
      break;
    }
    case "vmess": {
      n.protocol = Proto.VMESS;
      n.uuid = stringOf(ob["uuid"]);
      n.alterId = parsePort(ob["alter_id"]);
      n.cipher = firstNonEmpty(stringOf(ob["security"]), "auto");
      readTLS();
      if (n.security === "") n.security = "none";
      singBoxTransport(ob, n);
      break;
    }
    case "trojan": {
      n.protocol = Proto.TROJAN;
      n.password = stringOf(ob["password"]);
      readTLS();
      if (n.security === "") n.security = "tls";
      singBoxTransport(ob, n);
      break;
    }
    case "shadowsocks": {
      n.protocol = Proto.SS;
      n.cipher = stringOf(ob["method"]);
      n.password = stringOf(ob["password"]);
      n.plugin = stringOf(ob["plugin"]);
      n.pluginOpts = stringOf(ob["plugin_opts"]);
      break;
    }
    case "hysteria2": {
      n.protocol = Proto.HY2;
      n.password = stringOf(ob["password"]);
      readTLS();
      const obfs = asObject(ob["obfs"]);
      if (obfs) {
        n.obfs = stringOf(obfs["type"]);
        n.obfsPassword = stringOf(obfs["password"]);
      }
      break;
    }
    case "tuic": {
      n.protocol = Proto.TUIC;
      n.uuid = stringOf(ob["uuid"]);
      n.password = stringOf(ob["password"]);
      n.congestionControl = firstNonEmpty(stringOf(ob["congestion_control"]), "cubic");
      n.udpRelayMode = stringOf(ob["udp_relay_mode"]);
      n.zeroRTT = boolOf(ob["zero_rtt_handshake"]);
      readTLS();
      break;
    }
    case "anytls": {
      n.protocol = Proto.ANYTLS;
      n.password = stringOf(ob["password"]);
      readTLS();
      break;
    }
    default:
      return null;
  }
  return n;
}

/** Fills the ws/grpc/http fields from a sing-box transport block. */
function singBoxTransport(ob: Record<string, unknown>, n: Node): void {
  const tr = asObject(ob["transport"]);
  if (!tr) {
    n.network = "tcp";
    return;
  }
  const t = stringOf(tr["type"]).toLowerCase();
  n.network = t;
  switch (t) {
    case "ws":
    case "httpupgrade": {
      n.path = stringOf(tr["path"]);
      const headers = asObject(tr["headers"]);
      if (headers) n.host = stringOf(headers["Host"]);
      if (n.host === "") n.host = firstNonEmpty(stringOf(tr["host"]), n.host);
      break;
    }
    case "http": {
      n.path = stringOf(tr["path"]);
      // The HTTP transport carries its authority in a host list.
      const hosts = stringSliceOf(tr["host"]);
      if (hosts.length > 0) n.host = hosts[0] ?? "";
      if (n.host === "") {
        const headers = asObject(tr["headers"]);
        if (headers) n.host = stringOf(headers["Host"]);
      }
      break;
    }
    case "grpc": {
      n.serviceName = stringOf(tr["service_name"]);
      break;
    }
    default:
      // tcp and anything unrecognized keep their network value so the
      // emitters can decide whether they can represent it.
      break;
  }
}

/** Reads a JSON string array. */
function stringSliceOf(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const item of v) {
    const s = stringOf(item);
    if (s !== "") out.push(s);
  }
  return out;
}
