import { createSignal, For, onCleanup, Show } from "solid-js";
import { createTelegraphQueue, type QueueEntry, type QueueSnapshot } from "~/lib/telegraph/queue";
import { downloadTelegraphArchive, validateTelegraphURL } from "~/lib/telegraph";
import { saveBlob } from "~/lib/files";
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

  const queue = createTelegraphQueue({
    download: downloadTelegraphArchive,
    validate: validateTelegraphURL,
    onChange: (s) => setSnap(s),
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
    if (status === "failed") return "text-destructive";
    if (status === "done") return "text-primary";
    return "text-muted-foreground";
  };

  return (
    <div class="mx-auto flex w-full max-w-xl flex-col gap-4">
      <Card>
        <CardContent class="flex flex-col gap-3 p-4">
          <Label for="tg-url">文章链接</Label>
          <div class="flex gap-2">
            <TextField value={url()} onChange={setUrl} class="flex-1">
              <TextFieldInput
                id="tg-url"
                type="text"
                placeholder="https://telegra.ph/…"
                onKeyDown={(e) => e.key === "Enter" && submit()}
              />
            </TextField>
            <MotionButton onClick={submit}>加入队列</MotionButton>
          </div>
          <p class="m-0 text-xs text-muted-foreground">
            队列中的文章严格按顺序逐篇下载（绝不并行），每篇完成后自动接续下一篇。通过本站代理
            拉取，全部在本地打包为 ZIP，文件不经任何第三方。
          </p>
        </CardContent>
      </Card>

      <Show when={entries().length > 0}>
        <Card>
          <CardContent class="flex flex-col gap-2 p-4">
            <For each={entries()}>
              {(entry) => (
                <div class="flex flex-col gap-1 border-b pb-2 last:border-b-0 last:pb-0">
                  <div class="flex items-center justify-between gap-3">
                    <span class={`truncate text-sm ${rowTone(entry.status)}`}>{entry.slug}</span>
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
                      <span class="shrink-0 text-xs text-muted-foreground">
                        {STATUS_LABELS[entry.status]}
                      </span>
                    </Show>
                  </div>
                  <Show when={entry.status === "downloading"}>
                    <Progress value={pct()} />
                    <p class="m-0 text-xs text-muted-foreground">
                      <Show
                        when={progress() && progress()!.total > 0}
                        fallback={<span>正在获取文章页面…</span>}
                      >
                        正在下载 {progress()!.done + 1}/{progress()!.total}
                        {progress()!.currentTotal > 0
                          ? `：${progress()!.currentLabel}（${fmtSize(progress()!.currentBytes)} / ${fmtSize(progress()!.currentTotal)}）`
                          : `：${progress()!.currentLabel}（已下载 ${fmtSize(progress()!.currentBytes)}）`}
                      </Show>
                    </p>
                  </Show>
                  <Show when={entry.status === "failed"}>
                    <p class="m-0 text-xs text-destructive">{entry.error}</p>
                  </Show>
                  <Show when={entry.status === "done" && entry.result}>
                    <div class="flex items-center justify-between gap-3">
                      <span class="text-xs text-muted-foreground">
                        {entry.result!.mediaCount} 张 · ZIP {fmtSize(entry.result!.blob.size)}
                      </span>
                      <MotionButton size="sm" variant="outline" onClick={() => save(entry)}>
                        保存 ZIP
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
          <p class="m-0 text-sm text-destructive" role="alert">
            {msg()}
          </p>
        )}
      </Show>
    </div>
  );
}
