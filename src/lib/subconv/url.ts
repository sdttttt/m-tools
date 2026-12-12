// Minimal net/url port covering exactly what the share-link parsers and
// emitters use: percent escaping with Go's per-component rules, query
// values with Go's ParseQuery/Encode semantics, and the URL shape Go's
// url.Parse produces for scheme://user@host:port/path?query#fragment.

import { utf8Bytes, utf8Text } from "./utf8";

export type EscapeMode = "userinfo" | "query" | "fragment";

const HEX = "0123456789ABCDEF";

// Go's shouldEscape, byte-wise. Kept sets per mode:
// - userinfo: alnum, -_.~, $&+,;=  (escapes : @ / ?)
// - query:    alnum, -_.~          (escapes everything reserved; space → +)
// - fragment: alnum, -_.~, $&+,/:;=?@  (escapes space % # !'()* etc.)
function byteShouldEscape(c: number, mode: EscapeMode): boolean {
  if ((c >= 0x61 && c <= 0x7a) || (c >= 0x41 && c <= 0x5a) || (c >= 0x30 && c <= 0x39))
    return false;
  switch (c) {
    case 0x2d: // -
    case 0x5f: // _
    case 0x2e: // .
    case 0x7e: // ~
      return false;
    case 0x24: // $
    case 0x26: // &
    case 0x2b: // +
    case 0x2c: // ,
    case 0x2f: // /
    case 0x3a: // :
    case 0x3b: // ;
    case 0x3d: // =
    case 0x3f: // ?
    case 0x40: // @
      if (mode === "userinfo") return c === 0x3a || c === 0x40 || c === 0x2f || c === 0x3f;
      if (mode === "query") return true;
      return false; // fragment keeps all reserved characters raw
  }
  return true;
}

/** Percent-encode a component with Go's escaping rules for that component. */
export function escapeComponent(s: string, mode: EscapeMode): string {
  const bytes = utf8Bytes(s);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    const c = bytes[i] ?? 0;
    if (c === 0x20 && mode === "query") {
      out += "+";
      continue;
    }
    if (!byteShouldEscape(c, mode)) {
      // Kept bytes are always ASCII.
      out += String.fromCharCode(c);
      continue;
    }
    out += "%" + HEX[(c >> 4) & 15] + HEX[c & 15];
  }
  return out;
}

function hexValue(s: string, i: number): number {
  const c = s.charCodeAt(i);
  if (c >= 0x30 && c <= 0x39) return c - 0x30;
  if (c >= 0x61 && c <= 0x66) return c - 0x61 + 10;
  if (c >= 0x41 && c <= 0x46) return c - 0x41 + 10;
  return -1;
}

/** Go's unescape: '+' → space only in query mode; bad escapes throw. */
export function unescapeComponent(s: string, plusToSpace: boolean): string {
  const bytes: number[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s.charCodeAt(i);
    if (c === 0x25) {
      // Need two hex digits after '%'.
      if (i + 2 >= s.length) throw new Error(`invalid URL escape "${s.slice(i)}"`);
      const h1 = hexValue(s, i + 1);
      const h2 = hexValue(s, i + 2);
      if (h1 < 0 || h2 < 0) throw new Error(`invalid URL escape "${s.slice(i, i + 3)}"`);
      bytes.push((h1 << 4) | h2);
      i += 3;
    } else if (c === 0x2b && plusToSpace) {
      bytes.push(0x20);
      i += 1;
    } else if (c < 0x80) {
      bytes.push(c);
      i += 1;
    } else {
      // Non-ASCII run: re-encode the code points as UTF-8 bytes.
      let j = i;
      while (j < s.length && s.charCodeAt(j) >= 0x80) j++;
      for (const b of utf8Bytes(s.slice(i, j))) bytes.push(b);
      i = j;
    }
  }
  return utf8Text(Uint8Array.from(bytes));
}

/** Query values with Go's url.Values semantics (first-value Get, append on parse). */
export class Query {
  private map = new Map<string, string[]>();

  static parse(raw: string): Query {
    const q = new Query();
    if (raw === "") return q;
    for (const segment of raw.split("&")) {
      // Go flags segments starting with ';' and skips them.
      if (segment === "" || segment.startsWith(";")) continue;
      const eq = segment.indexOf("=");
      const rawKey = eq >= 0 ? segment.slice(0, eq) : segment;
      const rawValue = eq >= 0 ? segment.slice(eq + 1) : "";
      if (rawKey === "") continue;
      let key: string;
      let value: string;
      try {
        key = unescapeComponent(rawKey, true);
        value = unescapeComponent(rawValue, true);
      } catch {
        continue; // Go records the error and skips the pair; Query() drops it.
      }
      const existing = q.map.get(key);
      if (existing) existing.push(value);
      else q.map.set(key, [value]);
    }
    return q;
  }

  /** url.Values.Get: first value or "". */
  get(key: string): string {
    const values = this.map.get(key);
    return values && values.length > 0 ? (values[0] ?? "") : "";
  }

  /** Direct map access for Go's `u.Query()[key]` presence checks. */
  values(key: string): string[] | undefined {
    return this.map.get(key);
  }

  /** url.Values.Encode: keys sorted bytewise, both sides query-escaped. */
  static encode(entries: [string, string][]): string {
    const sorted = [...entries].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    return sorted
      .map(([k, v]) => `${escapeComponent(k, "query")}=${escapeComponent(v, "query")}`)
      .join("&");
  }
}

function isValidOptionalPort(s: string): boolean {
  if (s === "") return true;
  if (s[0] !== ":") return false;
  for (let i = 1; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x30 || c > 0x39) return false;
  }
  return true;
}

export interface ShareURL {
  /** Go's u.User: null when the authority has no '@'. */
  userinfo: { username: string; password: string; hasPassword: boolean } | null;
  /** Go's u.Host: host[:port] as written (brackets kept). */
  host: string;
  /** Go's u.Hostname(): host without port, IPv6 brackets stripped. */
  hostname: string;
  /** Go's u.Port(): digit string or "". */
  port: string;
  query: Query;
  fragment: string;
}

function parseHostPort(hostPort: string): { hostname: string; port: string } {
  let host = hostPort;
  let port = "";
  const colon = hostPort.lastIndexOf(":");
  if (colon >= 0 && isValidOptionalPort(hostPort.slice(colon))) {
    host = hostPort.slice(0, colon);
    port = hostPort.slice(colon + 1);
  }
  if (host.startsWith("[") && host.endsWith("]")) host = host.slice(1, -1);
  return { hostname: host, port };
}

/**
 * Parse the part of a share link after "scheme://". Mirrors Go's url.Parse
 * order: cut the fragment at the first '#', then the query at the first
 * '?', then the authority up to the first '/', with userinfo at the last '@'.
 */
export function parseShareURL(rest: string): ShareURL {
  let s = rest;
  let fragment = "";
  const hash = s.indexOf("#");
  if (hash >= 0) {
    fragment = unescapeComponent(s.slice(hash + 1), false);
    s = s.slice(0, hash);
  }
  let rawQuery = "";
  const question = s.indexOf("?");
  if (question >= 0) {
    rawQuery = s.slice(question + 1);
    s = s.slice(0, question);
  }
  let authority = s;
  const slash = s.indexOf("/");
  if (slash >= 0) authority = s.slice(0, slash);

  let userinfoRaw: string | null = null;
  let hostRaw = authority;
  const at = authority.lastIndexOf("@");
  if (at >= 0) {
    userinfoRaw = authority.slice(0, at);
    hostRaw = authority.slice(at + 1);
  }

  // Host validation close to Go's parseHost: bracket pairing, port shape,
  // and the characters Go rejects outright.
  if (hostRaw.startsWith("[")) {
    const close = hostRaw.lastIndexOf("]");
    if (close < 0) throw new Error("missing ']' in host");
    if (!isValidOptionalPort(hostRaw.slice(close + 1))) {
      throw new Error(`invalid port "${hostRaw.slice(close + 1)}" after host`);
    }
  } else {
    const colon = hostRaw.lastIndexOf(":");
    if (colon >= 0 && !isValidOptionalPort(hostRaw.slice(colon))) {
      throw new Error(`invalid port "${hostRaw.slice(colon)}" after host`);
    }
  }
  for (let i = 0; i < hostRaw.length; i++) {
    const c = hostRaw.charCodeAt(i);
    if (c <= 0x20 || c === 0x7f || c === 0x22 || c === 0x3c || c === 0x3e) {
      throw new Error(`invalid character "${hostRaw[i]}" in host name`);
    }
  }

  let userinfo: ShareURL["userinfo"] = null;
  if (userinfoRaw !== null) {
    const colon = userinfoRaw.indexOf(":");
    if (colon >= 0) {
      userinfo = {
        username: unescapeComponent(userinfoRaw.slice(0, colon), false),
        password: unescapeComponent(userinfoRaw.slice(colon + 1), false),
        hasPassword: true,
      };
    } else {
      userinfo = {
        username: unescapeComponent(userinfoRaw, false),
        password: "",
        hasPassword: false,
      };
    }
  }

  const { hostname, port } = parseHostPort(unescapeComponent(hostRaw, false));
  return {
    userinfo,
    host: unescapeComponent(hostRaw, false),
    hostname,
    port,
    query: Query.parse(rawQuery),
    fragment,
  };
}

/** Go's hostport helper: bracket IPv6 literals so the port stays readable. */
export function joinHostPort(server: string, port: number): string {
  if (server.includes(":") && !server.startsWith("[")) return `[${server}]:${port}`;
  return `${server}:${port}`;
}
