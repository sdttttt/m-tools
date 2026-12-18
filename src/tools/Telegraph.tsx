import { createSignal, For, onCleanup, Show } from "solid-js";
import { createTelegraphQueue, type QueueEntry, type QueueSnapshot } from "~/lib/telegraph/queue";
import { downloadTelegraphArchive, validateTelegraphURL } from "~/lib/telegraph";
import { downloadBlob, saveBlob } from "~/lib/files";
import { fmtSize } from "~/lib/img";
import { MotionButton } from "~/components/motion";
import { Card, CardContent } from "~/components/ui/card";
import { Label } from "~/components/ui/label";
import { Progress } from "~/components/ui/progress";
import { TextField, TextFieldInput } from "~/components/ui/text-field";

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

const STATUS_LABELS: Record<QueueEntry["status"], string> = {
  queued: "排队中",
  downloading: "下载中",
  done: "完成",
  failed: "失败",
  skipped: "已跳过",
  saved: "已保存",
};

export default function TelegraphTool() {
  const [snap, setSnap] = createSignal<QueueSnapshot>({
    entries: [],
    current: null,
    progress: null,
  });
  const [url, setUrl] = createSignal("");
  const [error, setError] = createSignal("");

  // Entries whose archive was already auto-saved, by entry id (the same
  // URL can be queued again and must auto-save again).
  const autoSaved = new Set<number>();

  const queue = createTelegraphQueue({
    download: downloadTelegraphArchive,
    validate: validateTelegraphURL,
    onChange: (s) => {
      setSnap(s);
      // Auto-save each freshly finished entry straight into the browser's
      // download folder. The File System Access dialog needs a fresh user
      // activation (long gone by the time a download finishes), so the
      // dialog path stays manual via the row's save button.
      for (const entry of s.entries) {
        if (entry.status !== "done" || !entry.result || autoSaved.has(entry.id)) continue;
        autoSaved.add(entry.id);
        downloadBlob(entry.result.blob, entry.result.filename);
        queue.markSaved(entry.url);
      }
    },
  });
  onCleanup(() => queue.cancelAll());

  const submit = () => {
    const target = url().trim();
    if (!target) return;
    try {
      queue.enqueue(target);
      setUrl("");
      setError("");
    } catch (e) {
      setError(errMsg(e));
    }
  };

  const save = async (entry: QueueEntry) => {
    if (!entry.result) return;
    const saved = await saveBlob(entry.result.blob, entry.result.filename);
    if (saved !== null) queue.markSaved(entry.url);
  };

  const entries = () => snap().entries;
  const active = () => snap().current !== null || entries().some((e) => e.status === "queued");
  const current = () => snap().current;
  const progress = () => snap().progress;

  const pct = () => {
    const cur = current();
    const p = progress();
    if (!cur || !p || p.total === 0) return 0;
    const fileFrac = p.currentTotal > 0 ? Math.min(1, p.currentBytes / p.currentTotal) : 0.5;
    return Math.min(100, ((p.done + fileFrac) / p.total) * 100);
  };

  const rowTone = (status: QueueEntry["status"]): string => {
    if (status === "failed") return "color-fg-danger";
    if (status === "done") return "color-fg-accent";
    return "color-fg-muted";
  };

  return (
    <div class="mx-auto d-flex width-full flex-column gap-5" style={{ "max-width": "36rem" }}>
      <Card>
        <CardContent class="d-flex flex-column gap-3">
          <Label for="tg-url">文章链接</Label>
          <div class="d-flex gap-2">
            <TextField value={url()} onChange={setUrl} class="flex-1">
              <TextFieldInput
                id="tg-url"
                type="text"
                placeholder="https://telegra.ph/…"
                onKeyDown={(e: KeyboardEvent) => e.key === "Enter" && submit()}
              />
            </TextField>
            <MotionButton onClick={submit}>加入队列</MotionButton>
          </div>
          <p class="m-0 text-small color-fg-muted">
            队列中的文章严格按顺序逐篇下载（绝不并行），每篇下载完成后自动保存到浏览器的下载
            目录，随后自动接续下一篇；需要选择保存位置时用行内的「另存 ZIP」。通过本站代理
            拉取，全部在本地打包为 ZIP，文件不经任何第三方。
          </p>
        </CardContent>
      </Card>

      <Show when={entries().length > 0}>
        <Card>
          <CardContent class="d-flex flex-column gap-2">
            <For each={entries()}>
              {(entry, i) => (
                <div
                  class={
                    i() < entries().length - 1
                      ? "d-flex flex-column gap-1 border-bottom pb-2"
                      : "d-flex flex-column gap-1"
                  }
                >
                  <div class="d-flex flex-items-center flex-justify-between gap-3">
                    <span class={`text-truncate f5 ${rowTone(entry.status)}`}>{entry.slug}</span>
                    <Show
                      when={entry.status !== "downloading"}
                      fallback={
                        <MotionButton
                          size="sm"
                          variant="outline"
                          onClick={() => queue.skipCurrent()}
                        >
                          跳过
                        </MotionButton>
                      }
                    >
                      <span class="flex-shrink-0 text-small color-fg-muted">
                        {STATUS_LABELS[entry.status]}
                      </span>
                    </Show>
                  </div>
                  <Show when={entry.status === "downloading"}>
                    <Progress value={pct()} aria-label="打包进度" />
                    <p class="m-0 text-small color-fg-muted">
                      <Show
                        when={progress() && progress()!.total > 0}
                        fallback={
                          <span>
                            正在获取文章页面<span class="AnimatedEllipsis"></span>
                          </span>
                        }
                      >
                        正在下载 {progress()!.done + 1}/{progress()!.total}
                        {progress()!.currentTotal > 0
                          ? `：${progress()!.currentLabel}（${fmtSize(progress()!.currentBytes)} / ${fmtSize(progress()!.currentTotal)}）`
                          : `：${progress()!.currentLabel}（已下载 ${fmtSize(progress()!.currentBytes)}）`}
                      </Show>
                    </p>
                  </Show>
                  <Show when={entry.status === "failed"}>
                    <p class="m-0 text-small color-fg-danger">{entry.error}</p>
                  </Show>
                  <Show when={entry.status === "done" && entry.result}>
                    <div class="d-flex flex-items-center flex-justify-between gap-3">
                      <span class="text-small color-fg-muted">
                        已自动保存到下载目录 ·{entry.result!.mediaCount} 张 · ZIP{" "}
                        {fmtSize(entry.result!.blob.size)}
                      </span>
                      <MotionButton size="sm" variant="outline" onClick={() => save(entry)}>
                        另存 ZIP
                      </MotionButton>
                    </div>
                  </Show>
                </div>
              )}
            </For>
            <Show when={active()}>
              <MotionButton variant="outline" onClick={() => queue.cancelAll()}>
                取消全部（清空队列并停止当前下载）
              </MotionButton>
            </Show>
          </CardContent>
        </Card>
      </Show>

      <Show when={error()}>
        {(msg) => (
          <p class="m-0 f5 color-fg-danger" role="alert">
            {msg()}
          </p>
        )}
      </Show>
    </div>
  );
}
