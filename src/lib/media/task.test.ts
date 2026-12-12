import { describe, expect, it } from "vitest";
import { beginMediaTask, cancelMediaTask, endMediaTask, mergeSignals } from "./task";

describe("media task guard", () => {
  it("rejects a second job while one runs (desktop service semantics)", () => {
    const controller = beginMediaTask("转换");
    expect(() => beginMediaTask("预览")).toThrow("已有任务在运行，请先取消");
    endMediaTask();
    expect(controller.signal.aborted).toBe(false);
  });

  it("cancelMediaTask aborts the running job with a Chinese AbortError", () => {
    const controller = beginMediaTask("转换");
    cancelMediaTask();
    expect(controller.signal.aborted).toBe(true);
    expect((controller.signal.reason as Error).name).toBe("AbortError");
    expect((controller.signal.reason as Error).message).toBe("转换已取消");
    endMediaTask();
  });

  it("ends cleanly and accepts new jobs", () => {
    beginMediaTask("预览");
    endMediaTask();
    const controller = beginMediaTask("缩略图");
    expect(controller.signal.aborted).toBe(false);
    endMediaTask();
  });

  it("cancel without a running job is a no-op", () => {
    expect(() => cancelMediaTask()).not.toThrow();
  });
});

describe("mergeSignals", () => {
  it("propagates external aborts to the task controller", () => {
    const controller = new AbortController();
    const external = new AbortController();
    const linked = mergeSignals(controller, external.signal);
    expect(controller.signal.aborted).toBe(false);
    external.abort();
    expect(controller.signal.aborted).toBe(true);
    linked.dispose();
  });

  it("aborts immediately when the external signal already fired", () => {
    const controller = new AbortController();
    const external = new AbortController();
    external.abort();
    mergeSignals(controller, external.signal);
    expect(controller.signal.aborted).toBe(true);
  });

  it("stops listening after dispose", () => {
    const controller = new AbortController();
    const external = new AbortController();
    const linked = mergeSignals(controller, external.signal);
    linked.dispose();
    external.abort();
    expect(controller.signal.aborted).toBe(false);
  });
});
