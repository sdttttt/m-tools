// Telegraph article archive: pull the page through the worker proxy,
// extract media, download each file serially (batch = one-at-a-time loop,
// per-file progress, cancel stops the next file), and pack everything
// into a ZIP with fflate. Images are already compressed, so entries are
// stored (level 0) — packing stays fast and lossless.

import { zipSync } from "fflate";
import { archiveTitleName, extFor, parseTelegraphMedia, type TelegraphMedia } from "./parse";

export interface TelegraphProgress {
  /** "parse" once, then repeated "download" ticks per file progress. */
  stage: "parse" | "download";
  /** Completed media count (download stage). */
  done: number;
  total: number;
  currentLabel: string;
  currentBytes: number;
  /** 0 when the upstream sends no content-length. */
  currentTotal: number;
}

export interface TelegraphArchiveResult {
  blob: Blob;
  filename: string;
  mediaCount: number;
  /** Sum of media bytes, before packing. */
  totalBytes: number;
}

const PROXY_PATH = "https://api-fetch.sdttttt.online/api/fetch?url=";
const FETCH_TIMEOUT_MS = 15_000;
// Single-file cap held at the page (16MB) even though the worker now
// streams up to 512MB: a Telegraph post's individual images stay far
// below this, and the whole ZIP is built in memory.
const FILE_MAX_BYTES = 16 << 20;

export async function downloadTelegraphArchive(
  rawURL: string,
  onProgress: (p: TelegraphProgress) => void,
  signal?: AbortSignal,
): Promise<TelegraphArchiveResult> {
  const pageURL = validateTelegraphURL(rawURL);

  signal?.throwIfAborted();
  onProgress({
    stage: "parse",
    done: 0,
    total: 0,
    currentLabel: "",
    currentBytes: 0,
    currentTotal: 0,
  });
  const html = await proxyText(pageURL, signal);
  const media = parseTelegraphMedia(html, pageURL);
  if (media.length === 0) {
    throw new Error("未在文章中找到图片或视频，请确认链接是 telegra.ph 文章页");
  }

  const encoder = new TextEncoder();
  const files: Record<string, Uint8Array> = { "article.html": encoder.encode(html) };
  // Zero-pad to at least two digits so entries sort correctly; a 199-file
  // post widens to 001…199 automatically.
  const pad = Math.max(2, String(media.length).length);
  let totalBytes = 0;

  // MUST stay sequential: one file fully downloaded (and its bytes
  // buffered) before the next request is even started. Parallel fan-out
  // would hammer third-party image hosts (rate limits / hotlink bans)
  // and the worker's per-day request budget alike.
  for (const [index, item] of media.entries()) {
    signal?.throwIfAborted();
    const name = `${String(index + 1).padStart(pad, "0")}${extFor(item)}`;
    onProgress({
      stage: "download",
      done: index,
      total: media.length,
      currentLabel: name,
      currentBytes: 0,
      currentTotal: 0,
    });
    const bytes = await proxyBytes(
      item,
      (currentBytes, currentTotal) => {
        onProgress({
          stage: "download",
          done: index,
          total: media.length,
          currentLabel: name,
          currentBytes,
          currentTotal,
        });
      },
      signal,
    );
    files[name] = bytes;
    totalBytes += bytes.byteLength;
  }

  const packed = zipSync(files, { level: 0 });
  return {
    blob: new Blob([packed], { type: "application/zip" }),
    // Named after the article title shown on the page (og:title/<title>);
    // the URL slug is the fallback for pages without a usable title.
    filename: archiveTitleName(html, pageURL),
    mediaCount: media.length,
    totalBytes,
  };
}

/** Telegraph pages live on telegra.ph; accept the short-domain variant
 * too (it redirects). Anything else is likely a mistake. */
export function validateTelegraphURL(rawURL: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawURL.trim());
  } catch {
    throw new Error("请输入 telegra.ph 文章链接（http/https）");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("请输入 telegra.ph 文章链接（http/https）");
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== "telegra.ph" && host !== "te.legra.ph" && !host.endsWith(".telegra.ph")) {
    throw new Error("目前仅支持 telegra.ph 文章链接");
  }
  return parsed.toString();
}

/** GET a URL through the worker proxy; non-200 with a non-JSON body means
 * the upstream failed and the status is passed through verbatim. The 15s
 * deadline only spans connection + response headers (matching ghraw): once
 * headers arrive the timer disarms, so a slow body can stream past it.
 * Callers must detach() once the body is consumed or given up. */
async function proxyFetch(
  url: string,
  signal?: AbortSignal,
): Promise<{ res: Response; detach: () => void }> {
  let res: Response;
  let detach: () => void;
  try {
    ({ res, detach } = await fetchHeadersTimeout(PROXY_PATH + encodeURIComponent(url), signal));
  } catch (e) {
    if (e instanceof DOMException && e.name === "TimeoutError") {
      throw new Error("下载超时（15 秒），请稍后重试");
    }
    throw new Error("代理服务不可用（未部署或路由未配置），无法下载");
  }
  if (res.status !== 200) {
    detach();
    if ((res.headers.get("content-type") ?? "").includes("application/json")) {
      let detail = "";
      try {
        detail = ((await res.json()) as { error?: string }).error ?? "";
      } catch {
        // malformed proxy body
      }
      if (res.status === 504) throw new Error("下载超时（15 秒），请稍后重试");
      if (res.status === 413) throw new Error("文件超过 16 MB，已中止");
      if (res.status === 403) throw new Error("代理拒绝了本次请求（仅允许从本站页面发起）");
      if (res.status === 429) throw new Error("请求过于频繁，请稍后重试");
      throw new Error(`下载失败（代理）：${detail || `HTTP ${res.status}`}`);
    }
    throw new Error(`下载失败（HTTP ${res.status}）`);
  }
  return { res, detach };
}

async function proxyText(url: string, signal?: AbortSignal): Promise<string> {
  const { res, detach } = await proxyFetch(url, signal);
  try {
    return await res.text();
  } finally {
    detach();
  }
}

/** Stream a media file with byte-level progress and the 16MB cap. The
 * header deadline is already disarmed here, so a slow body just keeps
 * streaming — cancellation is the page's signal (AbortError). */
async function proxyBytes(
  media: TelegraphMedia,
  onFileProgress: (currentBytes: number, currentTotal: number) => void,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const { res, detach } = await proxyFetch(media.url, signal);
  try {
    const reader = res.body?.getReader();
    if (!reader) return new Uint8Array(await res.arrayBuffer());

    const total = Number(res.headers.get("content-length") ?? 0);
    const chunks: Uint8Array[] = [];
    let received = 0;
    for (;;) {
      signal?.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      received += value.byteLength;
      if (received > FILE_MAX_BYTES) {
        await reader.cancel().catch(() => {});
        throw new Error(`文件超过 16 MB，已中止`);
      }
      chunks.push(value);
      onFileProgress(received, total);
    }
    const all = new Uint8Array(received);
    let offset = 0;
    for (const chunk of chunks) {
      all.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return all;
  } finally {
    detach();
  }
}

/** fetch whose 15s deadline spans connection + response headers only;
 * once headers arrive the timer is disarmed so a slow body can stream
 * past it, while the page's cancel signal keeps aborting the stream.
 * detach() unwires the cancel signal once the body is fully consumed
 * (or given up). */
async function fetchHeadersTimeout(
  url: string,
  signal?: AbortSignal,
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
