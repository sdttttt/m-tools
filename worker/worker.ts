// m-tools fetch proxy (Cloudflare Worker, TypeScript — the wrangler
// bundler compiles this entry; types come from @cloudflare/workers-types
// via worker/tsconfig.json).
//
// One endpoint, GET /api/fetch?url=..., serves both the subscription
// fetch and the Telegraph archive (article page + each media file). It
// is deliberately hostile to everything else: this is not a public
// proxy. Cheap gates run before any upstream work:
//
//   1. route + path: cloudflare.config.ts only routes /api/fetch* here, and
//      the worker itself 404s any other path (backstop against route
//      drift). Random-path scans never reach the worker at all.
//   2. browser signature: the page calls this cross-origin from
//      gh.sdttttt.online as a CORS fetch, so Sec-Fetch-Site/Mode/Dest
//      and Origin must match exactly. curl and scanners are rejected
//      before the network is touched. Scripts can forge these headers,
//      so this is a scanner filter, not an auth boundary; the rate
//      limiter below is the actual abuse control.
//   3. per-IP rate limit (Rate Limiting binding): 600 requests/minute,
//      generous enough for serial Telegraph archives (hundreds of
//      images in one article), tight enough to stop brute-force scans.
//
// Targets are limited to public-looking hostnames on ports 80/443.
// Cloudflare's egress already refuses private/loopback/Cloudflare
// addresses; these checks fail fast with a 400 and keep the worker from
// being used as a port scanner. Redirects are followed manually so every
// hop is re-validated against the same rules (a public redirector must
// not widen the target surface).
//
// Passthrough semantics: 15s covers connection + response headers only
// (bodies stream without a deadline), bodies are streamed through under
// a 512MB cap, non-200 statuses pass through verbatim. The worker's own
// failures are JSON (application/json with an "error" field).

interface Env {
  /** Per-IP token bucket, wired in cloudflare.config.ts. */
  readonly FETCH_RATE_LIMITER: RateLimit;
}

const ENDPOINT = "/api/fetch";
// The only page allowed to call this proxy. If the site moves, update
// this list and redeploy.
const PAGE_ORIGINS = new Set(["https://gh.sdttttt.online"]);
const SELF_HOST = "api-fetch.sdttttt.online";
// Only spans connection + response headers; bodies stream past it.
const TIMEOUT_MS = 15_000;
// Subscription links commonly use one or two redirects.
const MAX_REDIRECTS = 5;
// Streaming backstop cap: the page caps itself at 512MB and reports it
// in its own voice, so this sits 8MB above and only fires for callers
// that do not cap themselves. Buffering was never viable past ~100MB —
// the isolate's 128MB memory limit is why the endpoint streams.
const MAX_BYTES = 520 << 20;
// Subscription URLs are short; long URLs are scanner noise.
const MAX_TARGET_LENGTH = 8_192;
// Only web ports: anything else turns the proxy into a port scanner.
const ALLOWED_PORTS = new Set(["", "80", "443"]);
// Internal-only name spaces: never a legitimate subscription host.
const BLOCKED_HOST_SUFFIXES = [".localhost", ".local", ".internal", ".home.arpa", ".lan"];
const USER_AGENT = "m-tools/1.0";

function baseHeaders(origin?: string | null): Headers {
  const headers = new Headers({
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  // Echo the validated origin only; third-party sites get no CORS grant.
  if (origin) {
    headers.set("access-control-allow-origin", origin);
    headers.set("vary", "origin");
  }
  return headers;
}

function json(body: { error: string }, status: number, origin?: string | null): Response {
  const headers = baseHeaders(origin);
  headers.set("content-type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(body), { status, headers });
}

function notFound(): Response {
  return new Response(null, { status: 404, headers: { "cache-control": "no-store" } });
}

function normalizeHost(hostname: string): string {
  const lower = hostname.toLowerCase();
  return lower.endsWith(".") ? lower.slice(0, -1) : lower;
}

/** True only for public-looking DNS names; literals and internal names are rejected. */
function isPublicHost(host: string): boolean {
  if (host === "" || host === SELF_HOST) return false;
  // WHATWG URL keeps IPv6 literals bracketed and normalizes every IPv4
  // spelling (dotted, hex, decimal) to dotted quad, so both checks are
  // exhaustive for literals.
  if (host.startsWith("[")) return false;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return false;
  // Single-label hosts are localhost/intranet names; subscriptions need a dot.
  if (!host.includes(".")) return false;
  return !BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

type Target = { url: string } | { error: string };

/** Validates the target URL; returns a URL string or a JSON-able error reason. */
function parseTarget(raw: string | null): Target {
  if (!raw) return { error: "missing url" };
  if (raw.length > MAX_TARGET_LENGTH) return { error: "url too long" };
  let target: URL;
  try {
    target = new URL(raw);
  } catch {
    return { error: "invalid url" };
  }
  if (target.protocol !== "http:" && target.protocol !== "https:") {
    return { error: "only http(s) urls are allowed" };
  }
  if (target.username || target.password) {
    return { error: "credentials in url are not allowed" };
  }
  if (!ALLOWED_PORTS.has(target.port)) {
    return { error: "only ports 80 and 443 are allowed" };
  }
  if (!isPublicHost(normalizeHost(target.hostname))) {
    return { error: "target host is not allowed" };
  }
  return { url: target.toString() };
}

/** The page's cross-origin CORS fetch; anything else is a scanner. */
function isBrowserFetch(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  return (
    (site === "same-origin" || site === "same-site") &&
    request.headers.get("sec-fetch-mode") === "cors" &&
    request.headers.get("sec-fetch-dest") === "empty"
  );
}

type UpstreamOutcome = { response: Response } | { error: string };

/**
 * Fetches the target, following redirects by hand so each Location is
 * re-validated. Returns the final response on success or an error when
 * a hop violates the target policy.
 */
async function fetchUpstream(startURL: string, signal: AbortSignal): Promise<UpstreamOutcome> {
  let current = startURL;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const response = await fetch(current, {
      redirect: "manual",
      signal,
      headers: { "user-agent": USER_AGENT },
    });
    if (response.status < 300 || response.status >= 400) return { response };
    const location = response.headers.get("location");
    if (!location) return { response };
    if (response.body) await response.body.cancel().catch(() => {});
    if (hop === MAX_REDIRECTS) return { error: "too many redirects" };
    let next: URL;
    try {
      next = new URL(location, current);
    } catch {
      return { error: "invalid redirect" };
    }
    const checked = parseTarget(next.toString());
    if ("error" in checked) return { error: "redirect target is not allowed" };
    current = checked.url;
  }
  return { error: "too many redirects" };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== ENDPOINT) return notFound();

    const origin = request.headers.get("origin");
    const allowedOrigin = origin && PAGE_ORIGINS.has(origin) ? origin : null;

    if (request.method !== "GET") {
      return json({ error: "method not allowed" }, 405, allowedOrigin);
    }
    if (!allowedOrigin || !isBrowserFetch(request)) {
      return json({ error: "forbidden" }, 403);
    }

    const target = parseTarget(url.searchParams.get("url"));
    if ("error" in target) {
      return json({ error: target.error }, 400, allowedOrigin);
    }

    // Per-IP token bucket. Keyed on the Cloudflare client IP; missing or
    // unavailable bindings fail open (local dev) rather than 500.
    const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
    let allowed = true;
    try {
      const limiter = env?.FETCH_RATE_LIMITER;
      if (limiter) {
        ({ success: allowed } = await limiter.limit({ key: ip }));
      }
    } catch {
      allowed = true;
    }
    if (!allowed) {
      const res = json({ error: "rate limit exceeded, retry later" }, 429, allowedOrigin);
      res.headers.set("retry-after", "60");
      return res;
    }

    let upstream: Response;
    // Manual timer instead of AbortSignal.timeout: the deadline must
    // disarm once headers arrive, or it would kill the body mid-stream
    // at 15s and no large file could ever finish.
    const ctrl = new AbortController();
    const timer = setTimeout(
      () => ctrl.abort(new DOMException("upstream timeout", "TimeoutError")),
      TIMEOUT_MS,
    );
    try {
      const outcome = await fetchUpstream(target.url, ctrl.signal);
      if ("error" in outcome) {
        return json({ error: outcome.error }, 502, allowedOrigin);
      }
      upstream = outcome.response;
    } catch (err) {
      const timedOut =
        err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
      return json(
        { error: timedOut ? "upstream timeout" : "upstream unreachable" },
        504,
        allowedOrigin,
      );
    } finally {
      clearTimeout(timer);
    }

    const headers = baseHeaders(allowedOrigin);
    const contentType = upstream.headers.get("content-type");
    if (contentType) headers.set("content-type", contentType);

    const upstreamBody = upstream.body;
    if (!upstreamBody) {
      return new Response(null, { status: upstream.status, headers });
    }

    // Stream through: the body is never held, so memory stays flat no
    // matter the size. workerd strips the upstream content-length, so
    // sizes only surface as the page's own byte count. Cancelling
    // downstream (client disconnect) cancels the upstream fetch with it.
    let streamed = 0;
    const backstop = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        streamed += chunk.byteLength;
        if (streamed > MAX_BYTES) throw new Error("response too large");
        controller.enqueue(chunk);
      },
    });

    return new Response(upstreamBody.pipeThrough(backstop), {
      status: upstream.status,
      headers,
    });
  },
};
