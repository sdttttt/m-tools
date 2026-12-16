// Fetch orchestration tests with the network stubbed: direct success,
// the direct → proxy degradation (TypeError and TimeoutError both fall
// back), status translation on both paths, proxy JSON error mapping,
// the size cap, progress ticks and cancellation.

import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchGitHubRaw, PROXY_PATH } from "./index";

afterEach(() => {
  vi.unstubAllGlobals();
});

const RAW_URL = "https://raw.githubusercontent.com/user/repo/main/app.ts";

interface MockOpts {
  status?: number;
  contentType?: string | null;
  /** Streamed out one per pull, in order. */
  chunks?: Uint8Array[];
  contentLength?: string;
  /** Raw JSON body (the proxy's own error shape). */
  json?: { error: string };
}

function mockResponse(opts: MockOpts): unknown {
  const chunks = opts.chunks ?? [];
  let index = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const chunk = chunks[index];
      if (chunk !== undefined) {
        controller.enqueue(chunk);
        index++;
      } else {
        controller.close();
      }
    },
  });
  const contentType =
    opts.contentType !== undefined
      ? opts.contentType
      : opts.json !== undefined
        ? "application/json"
        : null;
  const headers = new Headers();
  if (contentType) headers.set("content-type", contentType);
  if (opts.contentLength) headers.set("content-length", opts.contentLength);
  const bytes = chunks.reduce((n, c) => n + c.byteLength, 0);
  return {
    status: opts.status ?? 200,
    headers,
    body,
    text: async () => "",
    json: async () => JSON.parse(JSON.stringify(opts.json ?? {})) as unknown,
    arrayBuffer: async () => new Uint8Array(bytes).buffer,
  };
}

const CORS_ERROR = () => {
  throw new TypeError("Failed to fetch");
};
const TIMEOUT_ERROR = () => {
  throw new DOMException("The operation timed out.", "TimeoutError");
};

/** Stub fetch with per-call handlers; every call is recorded in order. */
function stubFetch(handlers: Array<(url: string) => unknown>): {
  calls: string[];
} {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const handler = handlers[calls.length];
      calls.push(url);
      if (!handler) throw new Error(`unexpected fetch: ${url}`);
      return await handler(url);
    }),
  );
  return { calls };
}

describe("fetchGitHubRaw", () => {
  it("fetches directly and reports the result", async () => {
    const bytes = new TextEncoder().encode("export const one = 1;");
    const { calls } = stubFetch([
      () => mockResponse({ chunks: [bytes], contentType: "text/plain", contentLength: "21" }),
    ]);
    const progress: Array<[number, number]> = [];
    const r = await fetchGitHubRaw(RAW_URL, (a, b) => progress.push([a, b]));
    expect(calls).toEqual([RAW_URL]);
    expect(r.via).toBe("direct");
    expect(r.kind).toBe("raw");
    expect(r.filename).toBe("app.ts");
    expect(r.contentType).toBe("text/plain");
    expect(r.size).toBe(21);
    expect(await r.blob.text()).toBe("export const one = 1;");
    expect(progress).toEqual([[21, 21]]);
  });

  it("falls back to the proxy on CORS TypeError", async () => {
    const bytes = new TextEncoder().encode("hello");
    const { calls } = stubFetch([
      CORS_ERROR,
      (url) => {
        expect(url).toBe(PROXY_PATH + encodeURIComponent(RAW_URL));
        return mockResponse({ chunks: [bytes], contentType: "text/plain" });
      },
    ]);
    const r = await fetchGitHubRaw(RAW_URL);
    expect(r.via).toBe("proxy");
    expect(await r.blob.text()).toBe("hello");
    expect(calls).toHaveLength(2);
  });

  it("falls back to the proxy on a direct timeout", async () => {
    const { calls } = stubFetch([
      TIMEOUT_ERROR,
      () => mockResponse({ chunks: [new TextEncoder().encode("x")], contentType: "text/plain" }),
    ]);
    const r = await fetchGitHubRaw(RAW_URL);
    expect(r.via).toBe("proxy");
    expect(calls).toHaveLength(2);
  });

  it("translates direct GitHub statuses without retrying", async () => {
    const { calls } = stubFetch([() => mockResponse({ status: 404, contentType: "text/plain" })]);
    await expect(fetchGitHubRaw(RAW_URL)).rejects.toThrow("文件不存在（404）");
    expect(calls).toHaveLength(1);

    stubFetch([() => mockResponse({ status: 451, contentType: "text/plain" })]);
    await expect(fetchGitHubRaw(RAW_URL)).rejects.toThrow("该文件因地区或法律限制不可用（451）");

    stubFetch([() => mockResponse({ status: 500, contentType: "text/plain" })]);
    await expect(fetchGitHubRaw(RAW_URL)).rejects.toThrow("GitHub 返回 HTTP 500");
  });

  it("translates the proxy's own JSON errors", async () => {
    stubFetch([
      CORS_ERROR,
      () => mockResponse({ status: 504, json: { error: "upstream timeout" } }),
    ]);
    await expect(fetchGitHubRaw(RAW_URL)).rejects.toThrow("连接超时（15 秒）");

    stubFetch([
      CORS_ERROR,
      () => mockResponse({ status: 413, json: { error: "response too large" } }),
    ]);
    await expect(fetchGitHubRaw(RAW_URL)).rejects.toThrow("文件超过 512 MB，已中止");

    stubFetch([CORS_ERROR, () => mockResponse({ status: 403, json: { error: "forbidden" } })]);
    await expect(fetchGitHubRaw(RAW_URL)).rejects.toThrow("代理拒绝了本次请求");

    stubFetch([
      CORS_ERROR,
      () => mockResponse({ status: 429, json: { error: "rate limit exceeded, retry later" } }),
    ]);
    await expect(fetchGitHubRaw(RAW_URL)).rejects.toThrow("请求过于频繁");

    stubFetch([
      CORS_ERROR,
      () => mockResponse({ status: 502, json: { error: "upstream read failed" } }),
    ]);
    await expect(fetchGitHubRaw(RAW_URL)).rejects.toThrow("下载失败（代理）：upstream read failed");
  });

  it("treats a proxy passthrough status as GitHub's own answer", async () => {
    stubFetch([CORS_ERROR, () => mockResponse({ status: 404, contentType: "text/html" })]);
    await expect(fetchGitHubRaw(RAW_URL)).rejects.toThrow("文件不存在（404）");
  });

  it("guides to the proxy being unavailable when both hops fail", async () => {
    stubFetch([
      CORS_ERROR,
      () => {
        throw new TypeError("Failed to fetch");
      },
    ]);
    await expect(fetchGitHubRaw(RAW_URL)).rejects.toThrow("代理服务不可用");
  });

  it("aborts past the size cap", async () => {
    const chunk = new Uint8Array(1 << 20); // 1MB; 5 of them cross the 4MB test cap
    stubFetch([() => mockResponse({ chunks: Array.from({ length: 5 }, () => chunk) })]);
    await expect(fetchGitHubRaw(RAW_URL, undefined, undefined, 4 << 20)).rejects.toThrow(
      "文件超过 4 MB，已中止",
    );
  });

  it("reports progress across multiple chunks with the declared total", async () => {
    const a = new Uint8Array(10).fill(1);
    const b = new Uint8Array(15).fill(2);
    stubFetch([
      () =>
        mockResponse({
          chunks: [a, b],
          contentType: "application/octet-stream",
          contentLength: "25",
        }),
    ]);
    const progress: Array<[number, number]> = [];
    const r = await fetchGitHubRaw(RAW_URL, (received, total) => progress.push([received, total]));
    expect(progress).toEqual([
      [10, 25],
      [25, 25],
    ]);
    expect(r.size).toBe(25);
    expect(r.blob.type).toBe("application/octet-stream");
  });

  it("surfaces cancellation while fetching", async () => {
    const controller = new AbortController();
    controller.abort();
    stubFetch([() => mockResponse({ chunks: [new Uint8Array(4)] })]);
    await expect(fetchGitHubRaw(RAW_URL, undefined, controller.signal)).rejects.toMatchObject({
      name: "AbortError",
    });
  });

  it("rejects an invalid URL before any request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(fetchGitHubRaw("https://github.com/user/repo")).rejects.toThrow(
      "github.com 仅支持 releases/download 直链",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
