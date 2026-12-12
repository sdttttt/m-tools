// UTF-8 byte helpers shared by the base64 codec and the URL escape layer.

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8");

export function utf8Bytes(s: string): Uint8Array {
  return encoder.encode(s);
}

// Non-fatal: invalid byte sequences become U+FFFD, mirroring how invalid
// UTF-8 would flow through Go strings before failing a link parse.
export function utf8Text(bytes: Uint8Array): string {
  return decoder.decode(bytes);
}
