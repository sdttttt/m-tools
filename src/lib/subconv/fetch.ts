// Subscription fetching over plain GET, ported from Service.Fetch in
// internal/subconv/service.go: http(s) URLs only, 15s timeout, body capped
// at 16MB. Runs in the browser instead of Go, so no custom User-Agent and
// CORS may block the request — the page offers paste/upload as the way out.

export interface FetchSubscriptionResult {
  body: string;
  contentType: string;
}

const FETCH_TIMEOUT_MS = 15_000;
// Subscriptions are text, a few MB at most; anything larger is suspicious.
const FETCH_MAX_BYTES = 16 << 20;

export async function fetchSubscription(rawURL: string): Promise<FetchSubscriptionResult> {
  const url = parseFetchURL(rawURL);

  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  } catch (e) {
    throw wrapFetchError(e);
  }
  // Go checks for 200 exactly.
  if (res.status !== 200) throw new Error(`订阅服务器返回 ${res.status}`);

  return { body: await readBodyCapped(res), contentType: res.headers.get("content-type") ?? "" };
}

/** Go's URL gate: trim, http/https scheme, non-empty host. */
export function parseFetchURL(rawURL: string): string {
  const trimmed = rawURL.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("订阅地址必须是 http(s) URL");
  }
  if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || parsed.host === "") {
    throw new Error("订阅地址必须是 http(s) URL");
  }
  return parsed.toString();
}

/** Streams the body, aborting once it grows past the 16MB cap. */
async function readBodyCapped(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return await res.text(); // opaque/stream-less response: no cap

  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > FETCH_MAX_BYTES) {
      await reader.cancel().catch(() => {});
      throw new Error(`订阅内容超过 ${FETCH_MAX_BYTES >> 20} MB，已中止`);
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    all.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8").decode(all);
}

/**
 * Browser fetch failures need translating: CORS and offline both surface as
 * TypeError, the timeout as a TimeoutError abort. The CORS message points
 * at the paste/upload fallback instead of raw browser jargon.
 */
function wrapFetchError(e: unknown): Error {
  if (e instanceof DOMException && e.name === "TimeoutError") {
    return new Error("拉取订阅超时（15 秒），请稍后重试");
  }
  if (e instanceof DOMException && e.name === "AbortError") {
    return new Error("拉取订阅已取消");
  }
  if (e instanceof TypeError) {
    return new Error(
      "浏览器跨域限制无法直接拉取该订阅地址，请先在浏览器打开或下载订阅文件，再把内容粘贴或上传进来",
    );
  }
  const message = e instanceof Error ? e.message : String(e);
  return new Error(`拉取订阅失败：${message}`);
}
