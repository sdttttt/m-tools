// Queue semantics tests: strict sequencing (never two downloads in
// flight), failure isolation, skip-current, cancel-all, dedup and the
// URL gate. The download function is injected, so no network is involved.

import { describe, expect, it, vi } from "vitest";
import { createTelegraphQueue, type QueueSnapshot } from "./queue";
import type { TelegraphArchiveResult, TelegraphProgress } from "./index";

const ok = (bytes: number): TelegraphArchiveResult => ({
  blob: new Blob([new Uint8Array(bytes)]),
  filename: "x.zip",
  mediaCount: 1,
  totalBytes: bytes,
});

interface Recorder {
  events: string[];
  overlapped: () => boolean;
  download: (
    url: string,
    onProgress: (p: TelegraphProgress) => void,
    signal: AbortSignal,
  ) => Promise<TelegraphArchiveResult>;
}

/** Download recorder: logs request lifecycles, flags any overlap, lets the
 * test hook mid-download (e.g. to call queue.skipCurrent()). */
function makeRecorder(opts: {
  fail?: string[];
  during?: (url: string, signal: AbortSignal) => void | Promise<void>;
}): Recorder {
  const events: string[] = [];
  let inFlight = 0;
  let overlapped = false;
  const download = vi.fn(
    async (url: string, _p: (p: TelegraphProgress) => void, signal: AbortSignal) => {
      if (inFlight > 0) overlapped = true;
      inFlight++;
      events.push(`start ${url}`);
      await new Promise((resolve) => setTimeout(resolve, 0));
      signal.throwIfAborted();
      await opts.during?.(url, signal);
      signal.throwIfAborted();
      events.push(`end ${url}`);
      inFlight--;
      if (opts.fail?.includes(url)) throw new Error("boom");
      return ok(10);
    },
  );
  return { events, overlapped: () => overlapped, download };
}

/** Wait for the pump to actually go idle: no current download and no
 * queued entry left. A fixed sleep raced under load (vitest spawns one
 * worker per file), so poll the onChange snapshots instead; the trailing
 * macrotask lets the final notification land before assertions run. */
const settle = async (snapshot: () => QueueSnapshot) => {
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    const s = snapshot();
    if (s.current === null && !s.entries.some((e) => e.status === "queued")) {
      await new Promise((r) => setTimeout(r, 0));
      return;
    }
    await new Promise((r) => setTimeout(r, 1));
  }
};

describe("createTelegraphQueue", () => {
  it("runs queued articles strictly sequentially", async () => {
    const h = makeRecorder({});
    let last!: QueueSnapshot;
    const queue = createTelegraphQueue({
      download: h.download,
      validate: (raw) => raw,
      onChange: (s) => (last = s),
    });
    queue.enqueue("https://telegra.ph/a-01-01");
    queue.enqueue("https://telegra.ph/b-01-02");
    await settle(() => last);
    expect(h.overlapped()).toBe(false);
    expect(h.events).toEqual([
      "start https://telegra.ph/a-01-01",
      "end https://telegra.ph/a-01-01",
      "start https://telegra.ph/b-01-02",
      "end https://telegra.ph/b-01-02",
    ]);
    expect(last.entries.map((e) => [e.slug, e.status])).toEqual([
      ["a-01-01", "done"],
      ["b-01-02", "done"],
    ]);
    // Ids are monotonic and stable across snapshot copies.
    expect(last.entries[0]!.id).toBeLessThan(last.entries[1]!.id);
  });

  it("a failed article is marked failed and never blocks the queue", async () => {
    const h = makeRecorder({ fail: ["https://telegra.ph/bad-01-01"] });
    let last!: QueueSnapshot;
    const queue = createTelegraphQueue({
      download: h.download,
      validate: (raw) => raw,
      onChange: (s) => (last = s),
    });
    queue.enqueue("https://telegra.ph/bad-01-01");
    queue.enqueue("https://telegra.ph/next-01-02");
    await settle(() => last);
    expect(last.entries.map((e) => [e.slug, e.status])).toEqual([
      ["bad-01-01", "failed"],
      ["next-01-02", "done"],
    ]);
    expect(last.entries[0]?.error).toBe("boom");
  });

  it("skipCurrent aborts only the running article and starts the next", async () => {
    let queue!: ReturnType<typeof createTelegraphQueue>;
    let last!: QueueSnapshot;
    const h = makeRecorder({
      during: async (url) => {
        if (url.includes("slow")) queue.skipCurrent();
      },
    });
    queue = createTelegraphQueue({
      download: h.download,
      validate: (raw) => raw,
      onChange: (s) => (last = s),
    });
    queue.enqueue("https://telegra.ph/slow-01-01");
    queue.enqueue("https://telegra.ph/after-01-02");
    await settle(() => last);
    expect(last.entries.map((e) => [e.slug, e.status])).toEqual([
      ["slow-01-01", "skipped"],
      ["after-01-02", "done"],
    ]);
  });

  it("cancelAll removes queued entries, skips the running one, settles idle", async () => {
    let queue!: ReturnType<typeof createTelegraphQueue>;
    let last!: QueueSnapshot;
    const h = makeRecorder({
      during: async (url) => {
        if (url.includes("run")) queue.cancelAll();
      },
    });
    queue = createTelegraphQueue({
      download: h.download,
      validate: (raw) => raw,
      onChange: (s) => (last = s),
    });
    queue.enqueue("https://telegra.ph/run-01-01");
    queue.enqueue("https://telegra.ph/queued-01-02");
    await settle(() => last);
    expect(last.entries.map((e) => [e.slug, e.status])).toEqual([["run-01-01", "skipped"]]);
    expect(last.current).toBeNull();
  });

  it("dedups active entries and rejects invalid URLs", async () => {
    const h = makeRecorder({});
    let last!: QueueSnapshot;
    const queue = createTelegraphQueue({
      download: h.download,
      validate: (raw) => {
        if (!raw.startsWith("https://telegra.ph/")) throw new Error("仅支持 telegra.ph");
        return raw;
      },
      onChange: (s) => (last = s),
    });
    queue.enqueue("https://telegra.ph/dup-01-01");
    expect(() => queue.enqueue("https://telegra.ph/dup-01-01")).toThrow("已在队列中");
    expect(() => queue.enqueue("https://example.com/x")).toThrow("仅支持 telegra.ph");
    await settle(() => last);
    expect(last.entries).toHaveLength(1);
  });

  it("markSaved clears the blob and flips the row to saved", async () => {
    const h = makeRecorder({});
    let last!: QueueSnapshot;
    const queue = createTelegraphQueue({
      download: h.download,
      validate: (raw) => raw,
      onChange: (s) => (last = s),
    });
    queue.enqueue("https://telegra.ph/saved-01-01");
    await settle(() => last);
    queue.markSaved("https://telegra.ph/saved-01-01");
    expect(last.entries[0]?.status).toBe("saved");
    expect(last.entries[0]?.result).toBeUndefined();
  });
});
