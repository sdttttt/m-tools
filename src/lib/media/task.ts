// Single-task guard, mirroring internal/mp4gif/service.go: one media job
// (convert, preview or thumbnails) runs at a time. A new job is rejected
// while one is active, and cancelMediaTask aborts the running one.

let active: { controller: AbortController; label: string } | null = null;

// Registers a new media job. Throws when another job is running — the same
// rejection the desktop service produced ("已有任务在运行，请先取消").
export function beginMediaTask(label: string): AbortController {
  if (active) throw new Error("已有任务在运行，请先取消");
  const controller = new AbortController();
  active = { controller, label };
  return controller;
}

// Clears the running job once it finished (or threw).
export function endMediaTask(): void {
  active = null;
}

// Aborts the running job, if any. The abort reason is a Chinese AbortError
// so the page can show it directly, matching the desktop messages.
export function cancelMediaTask(): void {
  if (active) active.controller.abort(abortError(active.label));
}

export function abortError(label: string): DOMException {
  return new DOMException(`${label}已取消`, "AbortError");
}

export interface LinkedSignal {
  signal: AbortSignal;
  /** Removes the external listener; call in a finally block. */
  dispose(): void;
}

// Links an optional caller signal into the task's controller: aborting
// either side aborts the pipeline.
export function mergeSignals(controller: AbortController, external?: AbortSignal): LinkedSignal {
  if (!external) return { signal: controller.signal, dispose: () => {} };
  if (external.aborted) {
    controller.abort(external.reason);
    return { signal: controller.signal, dispose: () => {} };
  }
  const onAbort = () => controller.abort(external.reason);
  external.addEventListener("abort", onAbort, { once: true });
  return {
    signal: controller.signal,
    dispose: () => external.removeEventListener("abort", onAbort),
  };
}
