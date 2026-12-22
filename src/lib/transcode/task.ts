// Single-task guard for the transcode tool (mirrors lib/media/task.ts):
// one conversion at a time; cancelTranscodeTask aborts the running one.

let active: { controller: AbortController } | null = null;

/** Registers a new conversion. Throws while another one is running. */
export function beginTranscodeTask(): AbortController {
  if (active) throw new Error("已有转码任务在运行，请先取消");
  const controller = new AbortController();
  active = { controller };
  return controller;
}

/** Clears the running job once it finished (or threw). */
export function endTranscodeTask(): void {
  active = null;
}

/** Aborts the running job with a Chinese AbortError the page can show. */
export function cancelTranscodeTask(): void {
  active?.controller.abort(new DOMException("转码已取消", "AbortError"));
}

/** True for the cancellation errors this module (and the picker) throw. */
export function isCancelError(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

export interface LinkedSignal {
  signal: AbortSignal;
  /** Removes the external listener; call in a finally block. */
  dispose(): void;
}

/** Links an optional caller signal into the task's controller: aborting
 * either side aborts the pipeline. */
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
