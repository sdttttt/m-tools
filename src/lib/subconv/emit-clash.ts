// Clash (mihomo) emission, ported from internal/subconv/emit_clash.go: a
// bare YAML document with only the proxies: key, no proxy-groups or rules.
// Key order is the source of truth here — Go built ordered yaml.Node trees,
// plain JS objects preserve insertion order the same way.

import { dump } from "js-yaml";
import { displayName, Proto, type Node, type SubSkipped } from "./node";
import { errMsg, firstNonEmpty } from "./util";

export function emitClash(nodes: Node[]): { output: string; skipped: SubSkipped[] } {
  const items: Record<string, unknown>[] = [];
  const skipped: SubSkipped[] = [];
  for (const n of nodes) {
    try {
      items.push(clashProxyNode(n));
    } catch (e) {
      skipped.push({ name: displayName(n), reason: errMsg(e) });
    }
  }
  const doc: Record<string, unknown> = { proxies: items };
  return { output: dump(doc, { indent: 2, noRefs: true, lineWidth: 80 }), skipped };
}

/** Builds one ordered proxies entry. */
function clashProxyNode(n: Node): Record<string, unknown> {
  clashTransportOK(n);

  const p: Record<string, unknown> = {};
  const addCommon = (typeName: string): void => {
    p["name"] = n.name;
    p["type"] = typeName;
    p["server"] = n.server;
    p["port"] = n.port;
  };
  const addTLS = (sniKey: string): void => {
    if (n.security === "tls" || n.security === "reality") {
      p["tls"] = true;
      p[sniKey] = n.sni;
      p["skip-cert-verify"] = n.insecure;
      if (n.alpn.length > 0) p["alpn"] = [...n.alpn];
      if (n.fingerprint !== "") p["client-fingerprint"] = n.fingerprint;
    }
    if (n.security === "reality") {
      p["reality-opts"] = {
        "public-key": n.publicKey,
        "short-id": n.shortID,
      };
    }
  };
  const addNetwork = (): void => {
    switch (n.network) {
      case "ws": {
        p["network"] = "ws";
        const ws: Record<string, unknown> = { path: n.path };
        if (n.host !== "") ws["headers"] = { Host: n.host };
        p["ws-opts"] = ws;
        break;
      }
      case "grpc": {
        p["network"] = "grpc";
        p["grpc-opts"] = { "grpc-service-name": n.serviceName };
        break;
      }
      case "http":
      case "h2": {
        p["network"] = "h2";
        const h2: Record<string, unknown> = { path: n.path };
        if (n.host !== "") h2["host"] = [n.host];
        p["h2-opts"] = h2;
        break;
      }
    }
  };

  switch (n.protocol) {
    case Proto.VLESS: {
      addCommon("vless");
      p["uuid"] = n.uuid;
      p["udp"] = true;
      addTLS("servername");
      if (n.flow !== "") p["flow"] = n.flow;
      addNetwork();
      break;
    }
    case Proto.VMESS: {
      addCommon("vmess");
      p["uuid"] = n.uuid;
      p["alterId"] = n.alterId;
      p["cipher"] = clashCipher(n.cipher);
      p["udp"] = true;
      addTLS("servername");
      addNetwork();
      break;
    }
    case Proto.TROJAN: {
      addCommon("trojan");
      p["password"] = n.password;
      p["udp"] = true;
      // mihomo spells the trojan SNI key "sni".
      addTLS("sni");
      addNetwork();
      break;
    }
    case Proto.SS: {
      addCommon("ss");
      p["cipher"] = n.cipher;
      p["password"] = n.password;
      p["udp"] = true;
      if (n.plugin !== "") {
        p["plugin"] = n.plugin;
        p["plugin-opts"] = clashPluginOptsNode(n.pluginOpts);
      }
      break;
    }
    case Proto.HY2: {
      addCommon("hysteria2");
      p["password"] = n.password;
      if (n.sni !== "") p["sni"] = n.sni;
      if (n.insecure) p["skip-cert-verify"] = true;
      if (n.alpn.length > 0) p["alpn"] = [...n.alpn];
      if (n.obfs !== "") {
        p["obfs"] = n.obfs;
        p["obfs-password"] = n.obfsPassword;
      }
      break;
    }
    case Proto.TUIC: {
      addCommon("tuic");
      p["uuid"] = n.uuid;
      p["password"] = n.password;
      p["congestion-controller"] = firstNonEmpty(n.congestionControl, "cubic");
      if (n.udpRelayMode !== "") p["udp-relay-mode"] = n.udpRelayMode;
      if (n.sni !== "") p["sni"] = n.sni;
      if (n.insecure) p["skip-cert-verify"] = true;
      if (n.alpn.length > 0) p["alpn"] = [...n.alpn];
      if (n.disableSNI) p["disable-sni"] = true;
      break;
    }
    case Proto.ANYTLS: {
      addCommon("anytls");
      p["password"] = n.password;
      p["udp"] = true;
      if (n.sni !== "") p["sni"] = n.sni;
      if (n.insecure) p["skip-cert-verify"] = true;
      if (n.fingerprint !== "") p["client-fingerprint"] = n.fingerprint;
      break;
    }
    default:
      throw new Error(`未知协议 "${n.protocol}"`);
  }
  return p;
}

/** Rejects transports mihomo has no mapping for. */
function clashTransportOK(n: Node): void {
  switch (n.protocol) {
    case Proto.VLESS:
    case Proto.VMESS:
    case Proto.TROJAN: {
      switch (n.network) {
        case "":
        case "tcp":
        case "ws":
        case "grpc":
          return;
        case "http":
        case "h2":
          if (n.protocol === Proto.VMESS) return;
          throw new Error("传输层 h2 仅 VMess 受 Clash 支持");
        default:
          throw new Error(`传输层 ${n.network} 不受 Clash 支持`);
      }
    }
  }
}

/**
 * Normalizes the vmess security spelling; share links use "auto" while
 * mihomo's default cipher key is "auto" too, so this mostly guards empty
 * values.
 */
function clashCipher(cipher: string): string {
  if (cipher === "") return "auto";
  return cipher;
}

/** Splits "k=v;k=v" back into a plugin-opts map. */
function clashPluginOptsNode(opts: string): Record<string, unknown> {
  const p: Record<string, unknown> = {};
  for (const kv of opts.split(";")) {
    const eq = kv.indexOf("=");
    if (eq <= 0) continue;
    p[kv.slice(0, eq)] = kv.slice(eq + 1);
  }
  return p;
}
