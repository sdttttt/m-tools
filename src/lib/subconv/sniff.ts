// Input format detection, ported from internal/subconv/parse.go's Detect:
// YAML takes priority, then JSON, then a known URI scheme, then a base64
// blob — with a v2ray fallback that mirrors Go's last resort.

import { decodeBase64Lines } from "./base64";
import type { SubFormat } from "./convert";

const URI_SCHEMES = [
  "vless://",
  "vmess://",
  "trojan://",
  "ss://",
  "hysteria2://",
  "hy2://",
  "tuic://",
  "anytls://",
];

/** Picks an input format from a raw body (Go's Detect, total function). */
export function detect(body: string): SubFormat {
  const trimmed = body.trim();
  if (trimmed === "") return "v2ray";
  // Clash configs almost always expose a top-level proxies: key.
  if (trimmed.startsWith("proxies:") || trimmed.includes("\nproxies:")) return "clash";
  if (trimmed.startsWith("{")) return "singbox";
  for (const scheme of URI_SCHEMES) {
    if (trimmed.startsWith(scheme)) return "v2ray";
  }
  try {
    decodeBase64Lines(trimmed);
    return "v2ray";
  } catch {
    return "v2ray";
  }
}

/**
 * Sniffed format for the page's format dropdown feedback. Unlike Go's
 * Detect, empty/whitespace-only input yields null — there is nothing to
 * sniff, and convert reports "订阅内容为空" before this matters.
 */
export function sniffSubscription(text: string): SubFormat | null {
  if (text.trim() === "") return null;
  return detect(text);
}
