// Subscription fetching over plain GET, ported from Service.Fetch in the
// old Go backend: http(s) URLs only, 15s timeout, body capped at 16MB.
// Browsers may block the direct request with CORS, so this degrades in
// two steps: direct first (sites sending CORS headers work with zero
// infra), then the same-origin proxy deployed alongside the site
// (Cloudflare Worker, see worker/README.md); only when both fail does
// the error point at the paste/upload fallback.

export interface FetchSubscriptionResult {
  body: string;
  contentType: string;
}

const FETCH_TIMEOUT_MS = 15_000;
// Subscriptions are text, a few MB at most; anything larger is suspicious.
const FETCH_MAX_BYTES = 16 << 20;
// Subscription proxy: a Cloudflare Worker on the api-fetch subdomain
// (same registrable domain as the page). A missing deployment surfaces
// as TypeError and lands in the paste/upload guidance below.
const PROXY_PATH = "https://api-fetch.sdttttt.online/api/fetch?url=";

export async function fetchSubscription(rawURL: string): Promise<FetchSubscriptionResult> {
  const url = parseFetchURL(rawURL);

  let direct: Response;
  try {
    direct = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  } catch (e) {
    // CORS interception and offline both surface as TypeError; the proxy
    // attempt distinguishes them (offline fails there too, with guidance).
    if (e instanceof TypeError) return await fetchViaProxy(url);
    throw wrapFetchError(e);
  }
  // Go checks for 200 exactly; a definite status needs no proxy retry.
  if (direct.status !== 200) throw new Error(`订阅服务器返回 ${direct.status}`);
  return {
    body: await readBodyCapped(direct),
    contentType: direct.headers.get("content-type") ?? "",
  };
}

/** Second step: the subscription proxy (Cloudflare Worker on the api-fetch subdomain). */
async function fetchViaProxy(url: string): Promise<FetchSubscriptionResult> {
  let res: Response;
  try {
    res = await fetch(PROXY_PATH + encodeURIComponent(url), {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === "TimeoutError") {
      throw new Error("拉取订阅超时（15 秒），请稍后重试");
    }
    throw new Error(
      "无法直接拉取该订阅地址，且代理服务不可用（未部署或路由未配置）；请先在浏览器打开或下载订阅文件，再把内容粘贴或上传进来",
    );
  }
  if (res.status === 200) {
    return { body: await readBodyCapped(res), contentType: res.headers.get("content-type") ?? "" };
  }
  // The proxy reports its own failures as JSON; any other status is the
  // upstream's, passed through verbatim (Go checked for 200 exactly).
  if ((res.headers.get("content-type") ?? "").includes("application/json")) {
    throw await proxyError(res);
  }
  throw new Error(`订阅服务器返回 ${res.status}`);
}

/** Translates the proxy's own error statuses into the direct path's voice. */
async function proxyError(res: Response): Promise<Error> {
  let detail = "";
  try {
    const parsed = (await res.json()) as { error?: string };
    detail = parsed.error ?? "";
  } catch {
    // malformed proxy body: fall back to the status code below
  }
  if (res.status === 504 && detail === "upstream timeout") {
    return new Error("拉取订阅超时（15 秒），请稍后重试");
  }
  if (res.status === 413) return new Error(`订阅内容超过 ${FETCH_MAX_BYTES >> 20} MB，已中止`);
  if (res.status === 504) return new Error("代理无法连接订阅服务器，请确认订阅地址可公网访问");
  if (res.status === 403) return new Error("代理拒绝了本次请求（仅允许从本站页面发起）");
  if (res.status === 429) return new Error("请求过于频繁，请稍后再试");
  const label = detail || `HTTP ${res.status}`;
  return new Error(`拉取订阅失败（代理）：${label}`);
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
 * Browser fetch failures need translating: the timeout surfaces as a
 * TimeoutError abort; everything else (code bugs, exotic networks) keeps
 * its message. CORS never reaches here — it degrades to the proxy above.
 */
function wrapFetchError(e: unknown): Error {
  if (e instanceof DOMException && e.name === "TimeoutError") {
    return new Error("拉取订阅超时（15 秒），请稍后重试");
  }
  if (e instanceof DOMException && e.name === "AbortError") {
    return new Error("拉取订阅已取消");
  }
  const message = e instanceof Error ? e.message : String(e);
  return new Error(`拉取订阅失败：${message}`);
}
