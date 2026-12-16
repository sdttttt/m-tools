// GitHub raw file fetching with the site's two-step degradation: direct
// first (raw/gist hosts answer with CORS headers, saving proxy quota),
// then the worker proxy on the api-fetch subdomain (Cloudflare Worker,
// see worker/README.md). A direct timeout falls back to the proxy too —
// a DNS-blackholed connection hangs instead of failing fast, and the
// proxy is the way out for exactly that case. Semantics mirror the
// worker: http(s) only, 15s covering connection + response headers, and
// the body capped at 512MB while it streams.

import { parseGitHubURL, type GitHubFileKind, type GitHubTarget } from "./url";

export interface GitHubRawResult {
  blob: Blob;
  filename: string;
  contentType: string;
  size: number;
  kind: GitHubFileKind;
  /** How the bytes actually arrived. */
  via: "direct" | "proxy";
}

// Covers connection + response headers only; large bodies stream past
// it (progress ticks + the caller's cancel cover the rest).
const FETCH_TIMEOUT_MS = 15_000;
// Must match the worker-side cap: the proxy answers 413 beyond it, and
// this same cap stops the local stream.
const FILE_MAX_BYTES = 512 << 20;
/** Exposed for tests asserting the fallback hop. */
export const PROXY_PATH = "https://api-fetch.sdttttt.online/api/fetch?url=";

export async function fetchGitHubRaw(
  rawURL: string,
  onProgress?: (currentBytes: number, currentTotal: number) => void,
  signal?: AbortSignal,
  // Stream cap; tests shrink it so the cap case stays a few MB.
  maxBytes: number = FILE_MAX_BYTES,
): Promise<GitHubRawResult> {
  const target = parseGitHubURL(rawURL);
  signal?.throwIfAborted();

  let direct: Response;
  let detach: () => void;
  try {
    ({ res: direct, detach } = await fetchHeadersTimeout(target.url, signal));
  } catch (e) {
    // CORS interception and DNS pollution both surface as TypeError;
    // a blackholed connection surfaces as TimeoutError. The proxy
    // attempt distinguishes them (offline fails there too, with
    // guidance); a user cancellation is never retried.
    if (e instanceof TypeError) return await fetchViaProxy(target, onProgress, signal, maxBytes);
    if (isTimeout(e)) return await fetchViaProxy(target, onProgress, signal, maxBytes);
    throw e;
  }
  // A definite status means GitHub answered; the proxy would see the
  // same file, so there is nothing to retry.
  if (direct.status !== 200) {
    detach();
    throw new Error(upstreamStatusMessage(direct.status));
  }
  return await consume(direct, target, "direct", onProgress, signal, maxBytes, detach);
}

/** Second step: the fetch proxy (Cloudflare Worker on the api-fetch
 * subdomain). Release links redirect to signed asset hosts inside the
 * worker; the browser only ever talks to the worker itself. */
async function fetchViaProxy(
  target: GitHubTarget,
  onProgress: ((currentBytes: number, currentTotal: number) => void) | undefined,
  signal: AbortSignal | undefined,
  maxBytes: number,
): Promise<GitHubRawResult> {
  let res: Response;
  let detach: () => void;
  try {
    ({ res, detach } = await fetchHeadersTimeout(
      PROXY_PATH + encodeURIComponent(target.url),
      signal,
    ));
  } catch (e) {
    if (e instanceof DOMException && e.name === "TimeoutError") {
      throw new Error("连接超时（15 秒），请稍后重试");
    }
    throw new Error("代理服务不可用（未部署或路由未配置），无法下载");
  }
  if (res.status === 200) {
    return await consume(res, target, "proxy", onProgress, signal, maxBytes, detach);
  }
  detach();
  // The proxy reports its own failures as JSON; any other status is the
  // upstream's, passed through verbatim.
  if ((res.headers.get("content-type") ?? "").includes("application/json")) {
    throw await proxyError(res);
  }
  throw new Error(upstreamStatusMessage(res.status));
}

/** Translates the proxy's own error statuses into the page's voice. */
async function proxyError(res: Response): Promise<Error> {
  let detail = "";
  try {
    const parsed = (await res.json()) as { error?: string };
    detail = parsed.error ?? "";
  } catch {
    // malformed proxy body: fall back to the status code below
  }
  if (res.status === 504 && detail === "upstream timeout") {
    return new Error("连接超时（15 秒），请稍后重试");
  }
  if (res.status === 413) return new Error(`文件超过 ${FILE_MAX_BYTES >> 20} MB，已中止`);
  if (res.status === 504) return new Error("代理无法连接 GitHub，请稍后重试");
  if (res.status === 403) return new Error("代理拒绝了本次请求（仅允许从本站页面发起）");
  if (res.status === 429) return new Error("请求过于频繁，请稍后再试");
  const label = detail || `HTTP ${res.status}`;
  return new Error(`下载失败（代理）：${label}`);
}

/** Direct-path status translation; the same text serves the proxy's
 * verbatim upstream passthrough. */
function upstreamStatusMessage(status: number): string {
  if (status === 404) return "文件不存在（404），请确认分支、标签与路径正确";
  if (status === 451) return "该文件因地区或法律限制不可用（451）";
  return `GitHub 返回 HTTP ${status}`;
}

/** Stream the body with byte progress and the size cap; both the direct
 * and the proxy response go through here. detach unwires the caller's
 * signal once the body is fully consumed (or given up). */
async function consume(
  res: Response,
  target: GitHubTarget,
  via: "direct" | "proxy",
  onProgress: ((currentBytes: number, currentTotal: number) => void) | undefined,
  signal: AbortSignal | undefined,
  maxBytes: number,
  detach: () => void,
): Promise<GitHubRawResult> {
  try {
    const contentType = res.headers.get("content-type") ?? "";
    const total = Number(res.headers.get("content-length") ?? 0);
    const reader = res.body?.getReader();
    if (!reader) {
      const bytes = await res.arrayBuffer(); // stream-less response: no progress
      return {
        blob: new Blob([bytes], { type: contentType }),
        filename: target.filename,
        contentType,
        size: bytes.byteLength,
        kind: target.kind,
        via,
      };
    }

    const chunks: Uint8Array[] = [];
    let received = 0;
    try {
      for (;;) {
        signal?.throwIfAborted();
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        received += value.byteLength;
        if (received > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new Error(`文件超过 ${maxBytes >> 20} MB，已中止`);
        }
        chunks.push(value);
        onProgress?.(received, total);
      }
    } catch (e) {
      await reader.cancel().catch(() => {});
      if (e instanceof DOMException && e.name === "AbortError") throw e;
      if (isTimeout(e)) throw new Error("连接超时（15 秒），请稍后重试");
      throw new Error(`下载中断：${e instanceof Error ? e.message : String(e)}`);
    }

    // Concat into a fresh buffer (telegraph's proxyBytes does the same):
    // the copy buys a plain ArrayBuffer backing, which Blob's types want.
    const all = new Uint8Array(received);
    let offset = 0;
    for (const chunk of chunks) {
      all.set(chunk, offset);
      offset += chunk.byteLength;
    }

    return {
      blob: new Blob([all], { type: contentType }),
      filename: target.filename,
      contentType,
      size: received,
      kind: target.kind,
      via,
    };
  } finally {
    detach();
  }
}

/** fetch whose 15s deadline spans connection + response headers only;
 * once headers arrive the timer is disarmed so a large body can stream
 * past it, while the caller's signal keeps aborting the stream. The
 * returned detach() unwires the caller's signal from the request once
 * the body is fully consumed (or given up). */
async function fetchHeadersTimeout(
  url: string,
  signal: AbortSignal | undefined,
): Promise<{ res: Response; detach: () => void }> {
  const ctrl = new AbortController();
  let detach = () => {};
  if (signal) {
    if (signal.aborted) {
      ctrl.abort(signal.reason);
    } else {
      const onAbort = () => ctrl.abort(signal.reason);
      signal.addEventListener("abort", onAbort, { once: true });
      detach = () => signal.removeEventListener("abort", onAbort);
    }
  }
  const timer = setTimeout(
    () => ctrl.abort(new DOMException("connection timed out", "TimeoutError")),
    FETCH_TIMEOUT_MS,
  );
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    clearTimeout(timer);
    return { res, detach };
  } catch (e) {
    clearTimeout(timer);
    detach();
    throw e;
  }
}

function isTimeout(e: unknown): boolean {
  return e instanceof DOMException && e.name === "TimeoutError";
}
