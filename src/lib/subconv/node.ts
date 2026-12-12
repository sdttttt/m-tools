// Unified intermediate representation of a proxy endpoint, ported 1:1 from
// internal/subconv/node.go. All three subscription formats parse into Node
// and all three emit from it, so format pairs never convert directly.

export interface Node {
  name: string;
  protocol: string;
  server: string;
  port: number;

  // Credentials: which fields matter depends on the protocol —
  // VLESS/VMess/TUIC use uuid, Trojan/Hysteria2/AnyTLS use password,
  // Shadowsocks uses cipher+password.
  uuid: string;
  password: string;
  cipher: string;
  alterId: number;

  // Transport + security, shared by the TLS-family protocols
  // (VLESS/VMess/Trojan) and reused where the client supports it.
  network: string; // tcp|ws|grpc|http|httpupgrade
  security: string; // none|tls|reality
  sni: string;
  alpn: string[];
  fingerprint: string; // uTLS client fingerprint
  insecure: boolean;

  // VLESS Reality.
  publicKey: string;
  shortID: string;
  spiderX: string;
  flow: string; // xtls-rprx-vision

  // WebSocket / HTTP transport.
  path: string;
  host: string; // Host header for ws/http

  // gRPC transport.
  serviceName: string;

  // Shadowsocks plugin (obfs-local / v2ray-plugin), "name;opt=val;...".
  plugin: string;
  pluginOpts: string;

  // Hysteria2 obfs.
  obfs: string; // salamander
  obfsPassword: string;

  // TUIC.
  congestionControl: string; // cubic|new_reno|bbr
  udpRelayMode: string; // native|quic
  zeroRTT: boolean;
  disableSNI: boolean;
}

// One node that did not survive parsing or emitting, with the user-facing
// reason.
export interface SubSkipped {
  name: string;
  reason: string;
}

export const Proto = {
  VLESS: "vless",
  VMESS: "vmess",
  TROJAN: "trojan",
  SS: "shadowsocks",
  HY2: "hysteria2",
  TUIC: "tuic",
  ANYTLS: "anytls",
} as const;

/** Zero-valued Node, standing in for Go's composite literal defaults. */
export function createNode(): Node {
  return {
    name: "",
    protocol: "",
    server: "",
    port: 0,
    uuid: "",
    password: "",
    cipher: "",
    alterId: 0,
    network: "",
    security: "",
    sni: "",
    alpn: [],
    fingerprint: "",
    insecure: false,
    publicKey: "",
    shortID: "",
    spiderX: "",
    flow: "",
    path: "",
    host: "",
    serviceName: "",
    plugin: "",
    pluginOpts: "",
    obfs: "",
    obfsPassword: "",
    congestionControl: "",
    udpRelayMode: "",
    zeroRTT: false,
    disableSNI: false,
  };
}

/** Whether the node carries the minimum fields its protocol needs. */
export function valid(n: Node): boolean {
  if (n.server === "" || n.port <= 0 || n.port > 65535) return false;
  switch (n.protocol) {
    case Proto.VLESS:
    case Proto.VMESS:
      return n.uuid !== "";
    case Proto.TROJAN:
    case Proto.HY2:
    case Proto.ANYTLS:
      return n.password !== "";
    case Proto.TUIC:
      return n.uuid !== "" && n.password !== "";
    case Proto.SS:
      return n.cipher !== "" && n.password !== "";
  }
  return false;
}

/** Falls back to a protocol+endpoint label when the entry carries no name. */
export function displayName(n: Node): string {
  if (n.name !== "") return n.name;
  return n.protocol + "-" + n.server;
}

/**
 * Effective TLS mode for the sing-box emitter: Trojan/Hysteria2/TUIC/AnyTLS
 * are TLS-only protocols, so an empty security means tls there.
 */
export function tlsSecurity(n: Node): string {
  if (n.security !== "") return n.security;
  switch (n.protocol) {
    case Proto.TROJAN:
    case Proto.HY2:
    case Proto.TUIC:
    case Proto.ANYTLS:
      return "tls";
  }
  return "none";
}
