// sing-box (>=1.8) emission, ported from internal/subconv/emit_box.go: a
// bare JSON object with only the outbounds array, ready to be merged into a
// full config. Field order follows the Go jpair lists; JS objects keep
// insertion order so JSON.stringify replaces the custom ordered marshaler.

import { displayName, Proto, tlsSecurity, type Node, type SubSkipped } from "./node";
import { errMsg, firstNonEmpty } from "./util";

export function emitSingBox(nodes: Node[]): { output: string; skipped: SubSkipped[] } {
  const used = new Map<string, number>();
  const items: Record<string, unknown>[] = [];
  const skipped: SubSkipped[] = [];
  for (const n of nodes) {
    let ob: Record<string, unknown>;
    try {
      ob = singBoxNode(n);
    } catch (e) {
      skipped.push({ name: displayName(n), reason: errMsg(e) });
      continue;
    }
    ob["tag"] = uniqueTag(used, displayName(n));
    items.push(ob);
  }

  const cfg: Record<string, unknown> = { outbounds: items };
  // Go marshals then json.Indents; stringify(pretty) produces the same shape.
  return { output: JSON.stringify(cfg, null, 2) + "\n", skipped };
}

/** Builds the ordered field object of one outbound; tag added by the caller. */
function singBoxNode(n: Node): Record<string, unknown> {
  const type = sbType(n.protocol);
  if (type === "") throw new Error(`未知协议 "${n.protocol}"`);
  const ob: Record<string, unknown> = {
    type,
    server: n.server,
    server_port: n.port,
  };

  switch (n.protocol) {
    case Proto.VLESS: {
      const transport = sbTransport(n);
      ob["uuid"] = n.uuid;
      if (n.flow !== "") ob["flow"] = n.flow;
      addTLS(ob, n);
      addTransport(ob, transport);
      break;
    }
    case Proto.VMESS: {
      const transport = sbTransport(n);
      ob["uuid"] = n.uuid;
      ob["security"] = firstNonEmpty(n.cipher, "auto");
      ob["alter_id"] = n.alterId;
      addTLS(ob, n);
      addTransport(ob, transport);
      break;
    }
    case Proto.TROJAN: {
      const transport = sbTransport(n);
      ob["password"] = n.password;
      addTLS(ob, n);
      addTransport(ob, transport);
      break;
    }
    case Proto.SS: {
      if (n.plugin !== "" && n.plugin !== "obfs-local" && n.plugin !== "v2ray-plugin") {
        throw new Error(`sing-box 不支持 Shadowsocks 插件（${n.plugin}）`);
      }
      ob["method"] = n.cipher;
      ob["password"] = n.password;
      if (n.plugin !== "") {
        ob["plugin"] = n.plugin;
        ob["plugin_opts"] = n.pluginOpts;
      }
      break;
    }
    case Proto.HY2: {
      ob["password"] = n.password;
      addTLS(ob, n);
      if (n.obfs !== "") {
        ob["obfs"] = {
          type: n.obfs,
          password: n.obfsPassword,
        };
      }
      break;
    }
    case Proto.TUIC: {
      ob["uuid"] = n.uuid;
      ob["password"] = n.password;
      ob["congestion_control"] = firstNonEmpty(n.congestionControl, "cubic");
      if (n.udpRelayMode !== "") ob["udp_relay_mode"] = n.udpRelayMode;
      if (n.zeroRTT) ob["zero_rtt_handshake"] = true;
      addTLS(ob, n);
      break;
    }
    case Proto.ANYTLS: {
      ob["password"] = n.password;
      addTLS(ob, n);
      break;
    }
  }
  return ob;
}

/** Maps the internal protocol id to the sing-box outbound type. */
function sbType(protocol: string): string {
  if (protocol === Proto.SS) return "shadowsocks";
  return protocol; // vless/vmess/trojan/tuic/anytls match directly
}

function addTLS(ob: Record<string, unknown>, n: Node): void {
  const security = tlsSecurity(n);
  if (security !== "tls" && security !== "reality") return;
  const tls: Record<string, unknown> = { enabled: true };
  if (n.sni !== "") tls["server_name"] = n.sni;
  if (n.insecure) tls["insecure"] = true;
  if (n.alpn.length > 0) tls["alpn"] = [...n.alpn];
  if (n.fingerprint !== "") {
    // uTLS parroting lives in the utls block since sing-box 1.8.
    tls["utls"] = { enabled: true, fingerprint: n.fingerprint };
  }
  if (n.disableSNI) tls["disable_sni"] = true;
  if (security === "reality") {
    tls["reality"] = {
      enabled: true,
      public_key: n.publicKey,
      short_id: n.shortID,
    };
  }
  ob["tls"] = tls;
}

function addTransport(
  ob: Record<string, unknown>,
  transport: Record<string, unknown> | undefined,
): void {
  // sbTransport returns the already-keyed { transport: {...} } pair.
  if (transport) Object.assign(ob, transport);
}

/** Builds the transport block; tcp/absent means no block. */
function sbTransport(n: Node): Record<string, unknown> | undefined {
  switch (n.network) {
    case "":
    case "tcp":
      return undefined;
    case "ws": {
      const tr: Record<string, unknown> = { type: "ws" };
      if (n.path !== "") tr["path"] = n.path;
      if (n.host !== "") tr["headers"] = { Host: n.host };
      return { transport: tr };
    }
    case "grpc":
      return {
        transport: {
          type: "grpc",
          service_name: n.serviceName,
        },
      };
    case "http":
    case "h2": {
      // The HTTP transport carries its authority in a host list, not in
      // headers like WebSocket.
      const tr: Record<string, unknown> = {
        type: "http",
        path: n.path,
      };
      if (n.host !== "") tr["host"] = [n.host];
      return { transport: tr };
    }
    case "httpupgrade": {
      const tr: Record<string, unknown> = { type: "httpupgrade" };
      if (n.path !== "") tr["path"] = n.path;
      if (n.host !== "") tr["host"] = n.host;
      return { transport: tr };
    }
    default:
      throw new Error(`传输层 ${n.network} 不受 sing-box 支持`);
  }
}

/** Appends a numeric suffix when a tag repeats, so outbounds stay referable. */
function uniqueTag(used: Map<string, number>, tag: string): string {
  const count = used.get(tag) ?? 0;
  if (count === 0) {
    used.set(tag, 1);
    return tag;
  }
  const next = count + 1;
  used.set(tag, next);
  return `${tag}-${next}`;
}
