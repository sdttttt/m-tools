// Tests for the fetch port: URL gating, status handling, the 16MB cap,
// the browser failure translations and the direct → same-origin proxy
// degradation. Network access is stubbed out.

import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchSubscription, parseFetchURL } from "./fetch";

afterEach(() => {
  vi.unstubAllGlobals();
});

interface MockOpts {
  status?: number;
  contentType?: string | null;
  chunks?: string[];
  /** Raw JSON body (the proxy's own error shape). */
  json?: { error: string };
}

function mockResponse(opts: MockOpts): unknown {
  const encoder = new TextEncoder();
  const chunks = opts.chunks ?? [];
  const bodyText = opts.json !== undefined ? JSON.stringify(opts.json) : chunks.join("");
  let index = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const chunk = chunks[index];
      if (chunk !== undefined) {
        controller.enqueue(encoder.encode(chunk));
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
        ? "application/json; charset=utf-8"
        : null;
  return {
    status: opts.status ?? 200,
    headers: {
      get: (name: string) => (name.toLowerCase() === "content-type" ? contentType : null),
    },
    body,
    json: async () => JSON.parse(bodyText) as unknown,
    text: async () => bodyText,
  };
}

const CORS_ERROR = () => {
  throw new TypeError("Failed to fetch");
};

describe("url gating", () => {
  it("accepts http(s) URLs only", () => {
    expect(parseFetchURL("https://example.com/sub")).toBe("https://example.com/sub");
    expect(parseFetchURL("  http://example.com/sub \n")).toBe("http://example.com/sub");
    expect(() => parseFetchURL("ftp://example.com/sub")).toThrow("订阅地址必须是 http(s) URL");
    expect(() => parseFetchURL("file:///etc/hosts")).toThrow("订阅地址必须是 http(s) URL");
    expect(() => parseFetchURL("not a url")).toThrow("订阅地址必须是 http(s) URL");
    expect(() => parseFetchURL("")).toThrow("订阅地址必须是 http(s) URL");
  });
});

describe("fetchSubscription", () => {
  it("decodes the streamed body and content type", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        mockResponse({ chunks: ["hello ", "世界"], contentType: "text/plain; charset=utf-8" }),
      ),
    );
    const res = await fetchSubscription("https://example.com/sub");
    expect(res.body).toBe("hello 世界");
    expect(res.contentType).toBe("text/plain; charset=utf-8");
  });

  it("rejects non-200 statuses with the code", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => mockResponse({ status: 404 })),
    );
    await expect(fetchSubscription("https://example.com/sub")).rejects.toThrow(
      "订阅服务器返回 404",
    );
  });

  it("aborts bodies larger than 16MB", async () => {
    const megabyte = "x".repeat(1024 * 1024);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => mockResponse({ chunks: [megabyte.repeat(10), megabyte.repeat(10)] })),
    );
    await expect(fetchSubscription("https://example.com/sub")).rejects.toThrow(
      "订阅内容超过 16 MB，已中止",
    );
  });

  it("falls back to the same-origin proxy when CORS blocks the direct fetch", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(CORS_ERROR)
      .mockImplementationOnce(async () =>
        mockResponse({ chunks: ["proxied"], contentType: "text/plain" }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const res = await fetchSubscription("https://example.com/sub");
    expect(res.body).toBe("proxied");
    // second call must be the same-origin proxy with the encoded target
    const proxyURL = fetchMock.mock.calls[1]?.[0] as string;
    expect(proxyURL).toBe(
      "https://api-fetch.sdttttt.online/api/fetch?url=https%3A%2F%2Fexample.com%2Fsub",
    );
  });

  it("keeps direct fetches as call one (no proxy roundtrip on success)", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(async () =>
        mockResponse({ chunks: ["direct"], contentType: "text/plain" }),
      );
    vi.stubGlobal("fetch", fetchMock);
    await fetchSubscription("https://example.com/sub");
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://example.com/sub");
  });

  it("passes upstream statuses through the proxy verbatim", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockImplementationOnce(CORS_ERROR)
        .mockImplementationOnce(async () => mockResponse({ status: 404 })),
    );
    await expect(fetchSubscription("https://example.com/sub")).rejects.toThrow(
      "订阅服务器返回 404",
    );
  });

  it("translates the proxy's own 403 into the same-origin notice", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockImplementationOnce(CORS_ERROR)
        .mockImplementationOnce(async () =>
          mockResponse({
            status: 403,
            json: { error: "forbidden: only same-origin page calls are served" },
          }),
        ),
    );
    await expect(fetchSubscription("https://example.com/sub")).rejects.toThrow(
      "代理拒绝了本次请求",
    );
  });

  it("translates the proxy's rate limit 429", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockImplementationOnce(CORS_ERROR)
        .mockImplementationOnce(async () =>
          mockResponse({ status: 429, json: { error: "rate limit exceeded, retry later" } }),
        ),
    );
    await expect(fetchSubscription("https://example.com/sub")).rejects.toThrow("请求过于频繁");
  });

  it("translates the proxy's upstream-timeout 504", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockImplementationOnce(CORS_ERROR)
        .mockImplementationOnce(async () =>
          mockResponse({ status: 504, json: { error: "upstream timeout" } }),
        ),
    );
    await expect(fetchSubscription("https://example.com/sub")).rejects.toThrow(
      "拉取订阅超时（15 秒）",
    );
  });

  it("guides to paste/upload when both the direct fetch and the proxy fail", async () => {
    const fetchMock = vi.fn().mockImplementation(CORS_ERROR);
    vi.stubGlobal("fetch", fetchMock);
    await expect(fetchSubscription("https://example.com/sub")).rejects.toThrow("代理服务不可用");
    expect(fetchMock.mock.calls.length).toBe(2);
  });

  it("reports the 15s timeout", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
      }),
    );
    await expect(fetchSubscription("https://example.com/sub")).rejects.toThrow(
      "拉取订阅超时（15 秒）",
    );
  });

  it("wraps other failures with the Go-style prefix", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("connection refused");
      }),
    );
    await expect(fetchSubscription("https://example.com/sub")).rejects.toThrow(
      "拉取订阅失败：connection refused",
    );
  });
});
