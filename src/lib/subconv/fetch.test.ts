// Tests for the fetch port: URL gating, status handling, the 16MB cap and
// the browser failure translations. Network access is stubbed out.

import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchSubscription, parseFetchURL } from "./fetch";

afterEach(() => {
  vi.unstubAllGlobals();
});

interface MockOpts {
  status?: number;
  contentType?: string | null;
  chunks?: string[];
}

function mockResponse(opts: MockOpts): unknown {
  const encoder = new TextEncoder();
  const chunks = opts.chunks ?? [];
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
  return {
    status: opts.status ?? 200,
    headers: {
      get: (name: string) =>
        name.toLowerCase() === "content-type" ? (opts.contentType ?? null) : null,
    },
    body,
  };
}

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

  it("translates CORS failures into paste/upload guidance", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    await expect(fetchSubscription("https://example.com/sub")).rejects.toThrow(
      "浏览器跨域限制无法直接拉取该订阅地址",
    );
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
