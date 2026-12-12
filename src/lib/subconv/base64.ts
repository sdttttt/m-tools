// base64 codec ported from Go's encoding/base64 usage in internal/subconv:
// Go tries Std/URL/RawStd/RawURL encodings in turn, which amounts to
// "either alphabet, padding optional". Unlike Go we do not reject non-zero
// trailing padding bits — such inputs never survive the "://" check anyway.

import { utf8Bytes, utf8Text } from "./utf8";

const ALPHABET_STD = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const ALPHABET_URL = ALPHABET_STD.replace("+", "-").replace("/", "_");

// base64 value per ASCII code, -1 when not a base64 character.
const CHAR_VALUE = new Int8Array(128).fill(-1);
for (let i = 0; i < ALPHABET_STD.length; i++) {
  CHAR_VALUE[ALPHABET_STD.charCodeAt(i)] = i;
  CHAR_VALUE[ALPHABET_URL.charCodeAt(i)] = i;
}

/** Encode bytes as base64, choosing the alphabet and padding. */
export function encodeBase64(data: Uint8Array, urlSafe = false, pad = true): string {
  const alphabet = urlSafe ? ALPHABET_URL : ALPHABET_STD;
  let out = "";
  let i = 0;
  for (; i + 2 < data.length; i += 3) {
    const b0 = data[i] ?? 0;
    const b1 = data[i + 1] ?? 0;
    const b2 = data[i + 2] ?? 0;
    const n = (b0 << 16) | (b1 << 8) | b2;
    out +=
      alphabet.charAt((n >>> 18) & 63) +
      alphabet.charAt((n >>> 12) & 63) +
      alphabet.charAt((n >>> 6) & 63) +
      alphabet.charAt(n & 63);
  }
  const remaining = data.length - i;
  if (remaining === 1) {
    const n = (data[i] ?? 0) << 16;
    out += alphabet.charAt((n >>> 18) & 63) + alphabet.charAt((n >>> 12) & 63);
    if (pad) out += "==";
  } else if (remaining === 2) {
    const n = ((data[i] ?? 0) << 16) | ((data[i + 1] ?? 0) << 8);
    out +=
      alphabet.charAt((n >>> 18) & 63) +
      alphabet.charAt((n >>> 12) & 63) +
      alphabet.charAt((n >>> 6) & 63);
    if (pad) out += "=";
  }
  return out;
}

/** Strict-ish decoder: both alphabets, padding optional, whitespace-free input. */
export function decodeBase64Raw(s: string): Uint8Array {
  const normalized = s.replace(/-/g, "+").replace(/_/g, "/");
  let end = normalized.length;
  while (end > 0 && normalized[end - 1] === "=") end--;
  const body = normalized.slice(0, end);
  if (body.includes("=")) throw new Error("base64 解码失败");
  if (body.length % 4 === 1) throw new Error("base64 解码失败");
  const bytes: number[] = [];
  let acc = 0;
  let bits = 0;
  for (let i = 0; i < body.length; i++) {
    const code = body.charCodeAt(i);
    const value = (code < 128 ? CHAR_VALUE[code] : undefined) ?? -1;
    if (value < 0) throw new Error("base64 解码失败");
    acc = (acc << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((acc >>> bits) & 0xff);
    }
  }
  return Uint8Array.from(bytes);
}

/** Go's decodeBase64: trims the outer whitespace, then decodes. */
export function decodeBase64(s: string): Uint8Array {
  return decodeBase64Raw(s.trim());
}

/** Go's decodeBase64Lines: whole-blob decode that must yield share links. */
export function decodeBase64Lines(s: string): string {
  const compact = s.replace(/[\n\r \t]/g, "");
  let text: string;
  try {
    text = utf8Text(decodeBase64Raw(compact));
  } catch {
    throw new Error("解码结果不含节点链接");
  }
  if (!text.includes("://")) throw new Error("解码结果不含节点链接");
  return text;
}

/** Encode a string's UTF-8 bytes as the v2rayN subscription wrapper (std, padded). */
export function encodeSubscriptionBlob(text: string): string {
  return encodeBase64(utf8Bytes(text), false, true);
}
