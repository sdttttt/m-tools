// Archive orchestration tests with the network stubbed: proxy two-step
// (page then media), ZIP contents, progress semantics and URL gating.
// Packed entries are unpacked with fflate's unzipSync for verification.

import { afterEach, describe, expect, it, vi } from "vitest";
import { unzipSync } from "fflate";
import { downloadTelegraphArchive, validateTelegraphURL } from "./index";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const PAGE = "https://telegra.ph/test-post-12-13";
const PAGE_HTML =
  `<html><head><title>测试文章 – Telegraph</title>` +
  `<meta property="og:title" content="测试文章"></head>` +
  `<body><article><img src="/file/aaa.jpg"><img src="/file/bbb.png"></article></body></html>`;

interface ResOpts {
  status?: number;
  contentType?: string;
  body?: string;
  bytes?: Uint8Array;
  contentLength?: string;
}

function mockResponse(opts: ResOpts): unknown {
  const bytes = opts.bytes ?? new TextEncoder().encode(opts.body ?? "");
  const headers = new Headers();
  if (opts.contentType) headers.set("content-type", opts.contentType);
  if (opts.contentLength) headers.set("content-length", opts.contentLength);
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
  return {
    status: opts.status ?? 200,
    headers,
    body: stream,
    arrayBuffer: async () =>
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    text: async () => new TextDecoder().decode(bytes),
  };
}

function stubFetch(handler: (url: string) => unknown): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => handler(String(input))),
  );
}

describe("validateTelegraphURL", () => {
  it("accepts telegra.ph and the short domain", () => {
    expect(validateTelegraphURL(" https://telegra.ph/abc-01-02 ")).toBe(
      "https://telegra.ph/abc-01-02",
    );
    expect(validateTelegraphURL("https://te.legra.ph/abc")).toBe("https://te.legra.ph/abc");
  });

  it("rejects other hosts and non-URLs", () => {
    expect(() => validateTelegraphURL("https://example.com/x")).toThrow("仅支持 telegra.ph");
    expect(() => validateTelegraphURL("not a url")).toThrow("文章链接");
    expect(() => validateTelegraphURL("ftp://telegra.ph/x")).toThrow("文章链接");
  });
});

describe("downloadTelegraphArchive", () => {
  it("downloads media through the proxy and packs a ZIP with article.html", async () => {
    const calls: string[] = [];
    stubFetch((url) => {
      calls.push(url);
      if (url.includes(encodeURIComponent(PAGE)))
        return mockResponse({ contentType: "text/html", body: PAGE_HTML });
      if (url.includes(encodeURIComponent("https://telegra.ph/file/aaa.jpg")))
        return mockResponse({ bytes: new Uint8Array([1, 2, 3]), contentType: "image/jpeg" });
      if (url.includes(encodeURIComponent("https://telegra.ph/file/bbb.png")))
        return mockResponse({ bytes: new Uint8Array([4, 5, 6, 7]), contentType: "image/png" });
      throw new Error(`unexpected fetch: ${url}`);
    });

    const progress: Array<{
      done: number;
      total: number;
      currentLabel: string;
      currentBytes: number;
      currentTotal: number;
    }> = [];
    const result = await downloadTelegraphArchive(PAGE, (p) => {
      if (p.stage === "download")
        progress.push({
          done: p.done,
          total: p.total,
          currentLabel: p.currentLabel,
          currentBytes: p.currentBytes,
          currentTotal: p.currentTotal,
        });
    });

    // two media fetches, both routed through the worker proxy
    expect(calls).toHaveLength(3);
    expect(calls[1]).toContain("api-fetch.sdttttt.online/api/fetch?url=");
    expect(calls[1]).toContain(encodeURIComponent("https://telegra.ph/file/aaa.jpg"));

    const zipped = new Uint8Array(await result.blob.arrayBuffer());
    const entries = unzipSync(zipped);
    expect(Object.keys(entries).sort()).toEqual(["01.jpg", "02.png", "article.html"]);
    expect(entries["01.jpg"]).toEqual(new Uint8Array([1, 2, 3]));
    expect(new TextDecoder().decode(entries["article.html"])).toBe(PAGE_HTML);
    expect(result.filename).toBe("测试文章.zip");
    expect(result.mediaCount).toBe(2);
    expect(result.totalBytes).toBe(7);
    expect(progress).toEqual([
      // per file: a "started" tick, then one tick per received chunk
      { done: 0, total: 2, currentLabel: "01.jpg", currentBytes: 0, currentTotal: 0 },
      { done: 0, total: 2, currentLabel: "01.jpg", currentBytes: 3, currentTotal: 0 },
      { done: 1, total: 2, currentLabel: "02.png", currentBytes: 0, currentTotal: 0 },
      { done: 1, total: 2, currentLabel: "02.png", currentBytes: 4, currentTotal: 0 },
    ]);
  });

  it("downloads strictly sequentially: requests never overlap", async () => {
    // Third-party image hosts rate-limit or hotlink-ban bursts, so the
    // loop must be sequential by contract. Record request lifecycles and
    // fail if a second fetch ever starts while one is still in flight.
    const events: string[] = [];
    let inFlight = 0;
    let overlapped = false;
    stubFetch(async (url) => {
      if (inFlight > 0) overlapped = true;
      inFlight++;
      const label = decodeURIComponent(url.replace(/^.*\?url=/, ""));
      events.push(`start ${label}`);
      await new Promise((resolve) => setTimeout(resolve, 0));
      events.push(`end   ${label}`);
      inFlight--;
      if (url.includes(encodeURIComponent(PAGE)))
        return mockResponse({ contentType: "text/html", body: PAGE_HTML });
      return mockResponse({ bytes: new Uint8Array([1]) });
    });

    const result = await downloadTelegraphArchive(PAGE, () => {});
    expect(result.mediaCount).toBe(2);
    expect(overlapped).toBe(false);
    // strict alternation: end of one request precedes the start of the next
    expect(events).toEqual([
      `start ${PAGE}`,
      `end   ${PAGE}`,
      "start https://telegra.ph/file/aaa.jpg",
      "end   https://telegra.ph/file/aaa.jpg",
      "start https://telegra.ph/file/bbb.png",
      "end   https://telegra.ph/file/bbb.png",
    ]);
  });

  it("numbers entries by document position, not source filename order", async () => {
    // Source filenames are deliberately opposite to their page order: the
    // entry numbered 01 must still be the FIRST image on the page.
    const html =
      `<html><body><article>` +
      `<img src="/file/zz-last.webp">` +
      `<img src="/file/aa-first.png">` +
      `</article></body></html>`;
    stubFetch((url) => {
      if (url.includes(encodeURIComponent(PAGE)))
        return mockResponse({ contentType: "text/html", body: html });
      if (url.includes(encodeURIComponent("https://telegra.ph/file/zz-last.webp")))
        return mockResponse({ bytes: new Uint8Array([0x5a, 0x5a]), contentType: "image/webp" });
      return mockResponse({ bytes: new Uint8Array([0x61, 0x61]), contentType: "image/png" });
    });

    const result = await downloadTelegraphArchive(PAGE, () => {});
    const entries = unzipSync(new Uint8Array(await result.blob.arrayBuffer()));
    expect(entries["01.webp"]).toEqual(new Uint8Array([0x5a, 0x5a])); // first on page
    expect(entries["02.png"]).toEqual(new Uint8Array([0x61, 0x61])); // second on page
  });

  it("reports a friendly error when the article has no media", async () => {
    stubFetch((url) =>
      url.includes(encodeURIComponent(PAGE))
        ? mockResponse({
            contentType: "text/html",
            body: "<html><body><article><p>words only</p></article></body></html>",
          })
        : new Error("unexpected"),
    );
    await expect(downloadTelegraphArchive(PAGE, () => {})).rejects.toThrow("未在文章中找到图片");
  });

  it("passes upstream statuses through with the page's wording", async () => {
    stubFetch(() => mockResponse({ status: 404, contentType: "text/plain", body: "nope" }));
    await expect(downloadTelegraphArchive(PAGE, () => {})).rejects.toThrow("下载失败（HTTP 404）");
  });

  it("translates the proxy's own 403", async () => {
    stubFetch(() =>
      mockResponse({
        status: 403,
        contentType: "application/json",
        body: '{"error":"forbidden: only the m-tools site may call this proxy"}',
      }),
    );
    await expect(downloadTelegraphArchive(PAGE, () => {})).rejects.toThrow("代理拒绝了本次请求");
  });

  it("translates the proxy's rate limit 429", async () => {
    stubFetch(() =>
      mockResponse({
        status: 429,
        contentType: "application/json",
        body: '{"error":"rate limit exceeded, retry later"}',
      }),
    );
    await expect(downloadTelegraphArchive(PAGE, () => {})).rejects.toThrow("请求过于频繁");
  });

  it("surfaces cancellation while downloading", async () => {
    const controller = new AbortController();
    stubFetch((url) => {
      if (url.includes(encodeURIComponent(PAGE)))
        return mockResponse({ contentType: "text/html", body: PAGE_HTML });
      controller.abort();
      return mockResponse({ bytes: new Uint8Array([9]) });
    });
    await expect(downloadTelegraphArchive(PAGE, () => {}, controller.signal)).rejects.toMatchObject(
      { name: "AbortError" },
    );
  });

  it("keeps streaming a slow body past the 15s deadline", async () => {
    // The 15s deadline must span connection + response headers only. Under
    // fake timers the header timer is mocked, so if the deadline still ran
    // during the body read (the old AbortSignal.timeout behavior) the
    // abort would fire once 15s of fake time passed and kill the stream.
    vi.useFakeTimers();
    const payload = new Uint8Array([1, 2, 3, 4, 5, 6]);
    const slowStream = (): ReadableStream<Uint8Array> => {
      let i = 0;
      return new ReadableStream<Uint8Array>({
        async pull(controller) {
          await new Promise((resolve) => setTimeout(resolve, 1_000));
          if (i < payload.length) controller.enqueue(payload.slice(i, ++i));
          else controller.close();
        },
      });
    };
    stubFetch((url) => {
      if (url.includes(encodeURIComponent(PAGE)))
        return mockResponse({ contentType: "text/html", body: PAGE_HTML });
      const headers = new Headers();
      headers.set("content-type", "image/jpeg");
      return { status: 200, headers, body: slowStream() };
    });

    const pending = downloadTelegraphArchive(PAGE, () => {});
    let settled = false;
    pending.then(
      () => (settled = true),
      () => (settled = true),
    );
    // pump fake time: ~1s per byte, two files plus the page fetch
    for (let i = 0; i < 60 && !settled; i++) await vi.advanceTimersByTimeAsync(1_000);

    const result = await pending; // rejects if the deadline fired mid-body
    expect(result.mediaCount).toBe(2);
    expect(result.totalBytes).toBe(12);
  });

  it("translates the connection deadline timeout", async () => {
    stubFetch(() => Promise.reject(new DOMException("connection timed out", "TimeoutError")));
    await expect(downloadTelegraphArchive(PAGE, () => {})).rejects.toThrow("下载超时（15 秒）");
  });
});
