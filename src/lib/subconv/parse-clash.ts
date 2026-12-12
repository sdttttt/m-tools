// Clash (mihomo) YAML parsing, ported from internal/subconv/parse_clash.go.
// proxy-groups/rules are ignored: the tool converts bare node tables.

import { load } from "js-yaml";
import { displayName, Proto, type Node, type SubSkipped, createNode, valid } from "./node";
import { asObject, boolOf, errMsg, firstNonEmpty, parsePort, splitList, stringOf } from "./util";

export function parseClash(body: string): { nodes: Node[]; skipped: SubSkipped[] } {
  // Go's yaml.Unmarshal of an empty body yields a zero struct; js-yaml
  // throws on empty sources, so normalize it to the same outcome.
  if (body.trim() === "") throw new Error("未找到 proxies: 列表");
  let doc: unknown;
  try {
    doc = load(body);
  } catch (e) {
    throw new Error(`不是有效的 Clash YAML：${errMsg(e)}`);
  }
  const root = asObject(doc);
  if (doc !== null && !root) throw new Error("不是有效的 Clash YAML：顶层不是映射");
  const proxies = root?.["proxies"];
  if (proxies === undefined || proxies === null) throw new Error("未找到 proxies: 列表");
  if (!Array.isArray(proxies)) throw new Error("不是有效的 Clash YAML：proxies 不是列表");

  const nodes: Node[] = [];
  const skipped: SubSkipped[] = [];
  for (const entry of proxies) {
    const p = asObject(entry) ?? {};
    const n = clashProxyToNode(p);
    if (n === null) {
      skipped.push({
        name: firstNonEmpty(stringOf(p["name"]), stringOf(p["type"]), "未知节点"),
        reason: "不支持的节点类型 " + stringOf(p["type"]),
      });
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

/** Maps one mihomo proxies entry. Unknown types return null. */
function clashProxyToNode(p: Record<string, unknown>): Node | null {
  const n = createNode();
  n.name = stringOf(p["name"]);
  n.server = stringOf(p["server"]);
  n.port = parsePort(p["port"]);
  const tls = boolOf(p["tls"]);
  if (tls) n.security = "tls";

  switch (stringOf(p["type"])) {
    case "vless": {
      n.protocol = Proto.VLESS;
      n.uuid = stringOf(p["uuid"]);
      n.flow = stringOf(p["flow"]);
      n.fingerprint = firstNonEmpty(stringOf(p["client-fingerprint"]), stringOf(p["fingerprint"]));
      const network = stringOf(p["network"]).toLowerCase();
      n.network = network;
      n.security = clashSecurity(p, tls);
      n.sni = clashSNI(p);
      n.insecure = boolOf(p["skip-cert-verify"]);
      n.alpn = clashALPN(p["alpn"]);
      const reality = asObject(p["reality-opts"]);
      if (reality) {
        n.publicKey = stringOf(reality["public-key"]);
        n.shortID = stringOf(reality["short-id"]);
      }
      clashTransport(p, n, network);
      break;
    }
    case "vmess": {
      n.protocol = Proto.VMESS;
      n.uuid = stringOf(p["uuid"]);
      // Go's firstNonEmpty2: first present key's string value, then parsed.
      n.alterId = parsePort(firstNonEmpty(stringOf(p["alterId"]), stringOf(p["alter-id"])));
      n.cipher = firstNonEmpty(stringOf(p["cipher"]), "auto");
      const network = stringOf(p["network"]).toLowerCase();
      n.network = network;
      n.security = clashSecurity(p, tls);
      n.sni = clashSNI(p);
      n.insecure = boolOf(p["skip-cert-verify"]);
      n.alpn = clashALPN(p["alpn"]);
      clashTransport(p, n, network);
      break;
    }
    case "trojan": {
      n.protocol = Proto.TROJAN;
      n.password = stringOf(p["password"]);
      const network = stringOf(p["network"]).toLowerCase();
      n.network = network;
      n.sni = clashSNI(p);
      n.insecure = boolOf(p["skip-cert-verify"]);
      n.alpn = clashALPN(p["alpn"]);
      clashTransport(p, n, network);
      break;
    }
    case "ss":
    case "shadowsocks": {
      n.protocol = Proto.SS;
      n.cipher = stringOf(p["cipher"]);
      n.password = stringOf(p["password"]);
      n.plugin = stringOf(p["plugin"]);
      n.pluginOpts = clashPluginOpts(p["plugin-opts"]);
      break;
    }
    case "hysteria2": {
      n.protocol = Proto.HY2;
      n.password = stringOf(p["password"]);
      n.sni = clashSNI(p);
      n.insecure = boolOf(p["skip-cert-verify"]);
      n.alpn = clashALPN(p["alpn"]);
      n.obfs = stringOf(p["obfs"]);
      n.obfsPassword = stringOf(p["obfs-password"]);
      break;
    }
    case "tuic": {
      n.protocol = Proto.TUIC;
      n.uuid = stringOf(p["uuid"]);
      n.password = stringOf(p["password"]);
      n.congestionControl = firstNonEmpty(stringOf(p["congestion-controller"]), "cubic");
      n.udpRelayMode = stringOf(p["udp-relay-mode"]);
      n.sni = clashSNI(p);
      n.insecure = boolOf(p["skip-cert-verify"]);
      n.alpn = clashALPN(p["alpn"]);
      n.disableSNI = boolOf(p["disable-sni"]);
      break;
    }
    case "anytls": {
      n.protocol = Proto.ANYTLS;
      n.password = stringOf(p["password"]);
      n.sni = clashSNI(p);
      n.insecure = boolOf(p["skip-cert-verify"]);
      n.fingerprint = firstNonEmpty(stringOf(p["client-fingerprint"]), stringOf(p["fingerprint"]));
      n.alpn = clashALPN(p["alpn"]);
      break;
    }
    default:
      return null;
  }
  return n;
}

/** Reads the vless/vmess security mode; reality beats tls. */
function clashSecurity(p: Record<string, unknown>, tls: boolean): string {
  if (asObject(p["reality-opts"])) return "reality";
  if (tls) return "tls";
  return "none";
}

/** Reads sni / servername (both spellings exist in the wild). */
function clashSNI(p: Record<string, unknown>): string {
  return firstNonEmpty(stringOf(p["sni"]), stringOf(p["servername"]));
}

/** Accepts a list or a comma-joined string. */
function clashALPN(v: unknown): string[] {
  if (typeof v === "string") return splitList(v);
  if (Array.isArray(v)) {
    const out: string[] = [];
    for (const item of v) {
      const s = stringOf(item);
      if (s !== "") out.push(s);
    }
    return out;
  }
  return [];
}

/** Fills ws/grpc fields from ws-opts / grpc-opts / h2-opts. */
function clashTransport(p: Record<string, unknown>, n: Node, network: string): void {
  switch (network) {
    case "ws":
    case "http":
    case "h2": {
      const ws = asObject(p["ws-opts"]);
      if (ws) {
        n.path = stringOf(ws["path"]);
        const headers = asObject(ws["headers"]);
        if (headers) n.host = stringOf(headers["Host"]);
      }
      // h2-opts carries its own host list.
      const h2 = asObject(p["h2-opts"]);
      if (h2) {
        n.path = firstNonEmpty(n.path, stringOf(h2["path"]));
        const hosts = h2["host"];
        if (Array.isArray(hosts) && hosts.length > 0) n.host = stringOf(hosts[0]);
      }
      break;
    }
    case "grpc": {
      const grpc = asObject(p["grpc-opts"]);
      if (grpc) n.serviceName = stringOf(grpc["grpc-service-name"]);
      break;
    }
  }
}

/**
 * Renders plugin-opts back into the "k=v;k=v" form used by share links.
 * Go iterates a map (random order); insertion order here is the YAML
 * document order, which is deterministic and semantically equivalent.
 */
function clashPluginOpts(v: unknown): string {
  const opts = asObject(v);
  if (!opts) return "";
  const parts: string[] = [];
  for (const [k, val] of Object.entries(opts)) {
    parts.push(k + "=" + stringOf(val));
  }
  return parts.join(";");
}
