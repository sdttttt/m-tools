// m-tools subscription fetch proxy (Cloudflare Worker).
//
// Deployed on a same-origin route (sdttttt.online/api/fetch, see
// wrangler.jsonc) so the page can pull subscriptions without tripping
// CORS: the browser request never leaves sdttttt.online, and the
// subscription credentials only pass through the site owner's own
// Cloudflare account. Semantics mirror the page side: http(s) URLs
// only, 15s timeout, body capped at 16MB, non-200 statuses passed
// through verbatim (the page reports them as "订阅服务器返回 N").
//
// The worker answers its own failures as JSON (application/json body
// with an "error" field); anything else is upstream passthrough.

const TIMEOUT_MS = 15_000;
// Must match the page side cap in src/lib/subconv/fetch.ts.
const MAX_BYTES = 16 << 20;
const USER_AGENT = "m-tools/1.0";

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

function passthroughHeaders(upstream) {
  const headers = new Headers({ "cache-control": "no-store" });
  const contentType = upstream.headers.get("content-type");
  if (contentType) headers.set("content-type", contentType);
  // Same-origin routes need no CORS header; this only helps hitting the
  // workers.dev preview URL during development.
  headers.set("access-control-allow-origin", "*");
  return headers;
}

export default {
  async fetch(request) {
    if (request.method !== "GET") {
      return json({ error: "method not allowed" }, 405);
    }
    // Same-origin browser fetches always send Sec-Fetch-Site: same-origin.
    // Requiring it keeps random crawlers from using this as an open proxy.
    if (request.headers.get("sec-fetch-site") !== "same-origin") {
      return json({ error: "forbidden: only same-origin page calls are served" }, 403);
    }

    const target = new URL(request.url).searchParams.get("url");
    if (!target || !/^https?:\/\//i.test(target)) {
      return json({ error: "missing or unsupported url" }, 400);
    }

    let upstream;
    try {
      upstream = await fetch(target, {
        redirect: "follow",
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { "user-agent": USER_AGENT },
      });
    } catch (err) {
      const timedOut = err instanceof Error && err.name === "TimeoutError";
      return json({ error: timedOut ? "upstream timeout" : "upstream unreachable" }, 504);
    }

    // Buffer with the same 16MB cap as the page; the reader is cancelled
    // so the upstream connection is torn down once the cap is exceeded.
    const reader = upstream.body?.getReader();
    if (!reader) {
      return new Response(null, { status: upstream.status, headers: passthroughHeaders(upstream) });
    }
    const chunks = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > MAX_BYTES) {
        await reader.cancel().catch(() => {});
        return json({ error: "subscription too large" }, 413);
      }
      chunks.push(value);
    }
    const body = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      body.set(chunk, offset);
      offset += chunk.byteLength;
    }

    return new Response(body, { status: upstream.status, headers: passthroughHeaders(upstream) });
  },
};
