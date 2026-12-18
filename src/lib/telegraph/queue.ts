// Sequential download queue for Telegraph archives. The contract is the
// same as the single-download path: strictly one file/request in flight,
// never parallel. The queue only decides what runs next — a finished (or
// skipped/failed) article automatically hands off to the next queued one.
//
// Semantics:
// - enqueue: validates via the injected gate, dedups against active
//   entries (queued/downloading), appends, and starts the pump.
// - skipCurrent: aborts the in-flight article, marks it skipped, the
//   next queued article starts automatically.
// - cancelAll: removes everything queued, aborts the in-flight article
//   (marked skipped) and settles idle. Done/failed rows stay as history.
// - A failed article never blocks the queue; only an abort does.

import { archiveName } from "./parse";
import type { TelegraphArchiveResult, TelegraphProgress } from "./index";

export type QueueStatus = "queued" | "downloading" | "done" | "failed" | "skipped" | "saved";

export interface QueueEntry {
  /** Monotonic id, stable across snapshot copies (auto-save bookkeeping
   * keys on it; the same URL may be queued more than once). */
  id: number;
  url: string;
  /** Display name: the URL slug without the .zip suffix. */
  slug: string;
  status: QueueStatus;
  error?: string;
  result?: TelegraphArchiveResult;
}

export interface QueueSnapshot {
  entries: QueueEntry[];
  /** Entry currently downloading, or null. */
  current: QueueEntry | null;
  progress: TelegraphProgress | null;
}

export interface TelegraphQueueOptions {
  download: (
    url: string,
    onProgress: (p: TelegraphProgress) => void,
    signal: AbortSignal,
  ) => Promise<TelegraphArchiveResult>;
  /** URL gate (throws with a user-facing message to reject the entry). */
  validate: (raw: string) => string;
  /** Called on every observable state change; receives a snapshot copy. */
  onChange: (snapshot: QueueSnapshot) => void;
}

// Progress ticks arrive per ~64KB chunk, and each notify() shallow-copies
// every entry for the page — gate progress repaints to ~10/s. Status
// transitions keep notifying immediately (they carry the settled state),
// and snapshot() reads the latest progress, so a gated tick is never
// lost: the next notify carries it.
const PROGRESS_NOTIFY_INTERVAL_MS = 100;

export function createTelegraphQueue(options: TelegraphQueueOptions) {
  let entries: QueueEntry[] = [];
  let nextId = 0;
  let running = false;
  let abort: AbortController | null = null;
  let progress: TelegraphProgress | null = null;
  let lastProgressNotifyAt = 0;

  const snapshot = (): QueueSnapshot => ({
    entries: entries.map((e) => ({ ...e })),
    current: entries.find((e) => e.status === "downloading") ?? null,
    progress,
  });

  const notify = () => options.onChange(snapshot());

  async function pump(): Promise<void> {
    if (running) return;
    running = true;
    notify();
    try {
      for (;;) {
        const next = entries.find((e) => e.status === "queued");
        if (!next) break;
        next.status = "downloading";
        notify();
        abort = new AbortController();
        try {
          next.result = await options.download(
            next.url,
            (p) => {
              progress = p;
              const now = Date.now();
              if (now - lastProgressNotifyAt >= PROGRESS_NOTIFY_INTERVAL_MS) {
                lastProgressNotifyAt = now;
                notify();
              }
            },
            abort.signal,
          );
          next.status = "done";
        } catch (e) {
          if (e instanceof DOMException && e.name === "AbortError") {
            next.status = "skipped";
          } else {
            // A failed article never blocks the rest of the queue.
            next.status = "failed";
            next.error = e instanceof Error ? e.message : String(e);
          }
        } finally {
          abort = null;
          progress = null;
          notify();
        }
      }
    } finally {
      running = false;
      notify();
    }
  }

  return {
    /** Validate, dedup against active entries, append and start the pump.
     * Throws with a user-facing message when the URL is invalid or the
     * article is already queued/running. */
    enqueue(raw: string): void {
      const url = options.validate(raw);
      if (
        entries.some((e) => e.url === url && (e.status === "queued" || e.status === "downloading"))
      ) {
        throw new Error("该文章已在队列中");
      }
      entries.push({
        id: ++nextId,
        url,
        slug: archiveName(url).replace(/\.zip$/, ""),
        status: "queued",
      });
      notify();
      void pump();
    },

    /** Abort the in-flight article; the next queued one starts on its own. */
    skipCurrent(): void {
      if (!entries.some((e) => e.status === "downloading")) return;
      abort?.abort();
    },

    /** Remove everything queued and abort the in-flight article. Done and
     * failed rows stay as history. */
    cancelAll(): void {
      entries = entries.filter((e) => e.status !== "queued");
      if (entries.some((e) => e.status === "downloading")) abort?.abort();
      else notify();
    },

    /** Mark a finished entry saved (its blob was handed to the user; the
     * in-memory result can go). */
    markSaved(url: string): void {
      const entry = entries.find((e) => e.url === url && e.status === "done");
      if (!entry) return;
      entry.status = "saved";
      entry.result = undefined;
      notify();
    },

    snapshot,
  };
}
