import { useEffect, useRef, useState } from "react";
import { createTelegraphQueue, type QueueEntry, type QueueSnapshot } from "~/lib/telegraph/queue";
import { downloadTelegraphArchive, validateTelegraphURL } from "~/lib/telegraph";
import { downloadBlob, saveBlob } from "~/lib/files";
import { fmtSize } from "~/lib/img";
import { MotionButton } from "~/components/motion";
import { Card, CardContent } from "~/components/ui/card";
import { Label } from "~/components/ui/label";
import { Progress } from "~/components/ui/progress";
import { TextFieldInput } from "~/components/ui/text-field";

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
  const [snap, setSnap] = useState<QueueSnapshot>({
    entries: [],
    current: null,
    progress: null,
  });
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");

  // The queue is created once per mount; its onChange closure captures the
  // auto-save bookkeeping for the component's whole lifetime.
  const queueRef = useRef<ReturnType<typeof createTelegraphQueue> | null>(null);
  if (!queueRef.current) {
    // Entries whose archive was already auto-saved, by entry id (the same
    // URL can be queued again and must auto-save again).
    const autoSaved = new Set<number>();
    queueRef.current = createTelegraphQueue({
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
          queueRef.current?.markSaved(entry.url);
        }
      },
    });
  }
  const queue = queueRef.current;
  // Leaving the page clears the queue and aborts the active download.
  useEffect(() => {
    return () => queue.cancelAll();
  }, [queue]);

  const submit = () => {
    const target = url.trim();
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

  const entries = snap.entries;
  const active = snap.current !== null || entries.some((e) => e.status === "queued");
  const current = snap.current;
  const progress = snap.progress;

  const pct = () => {
    if (!current || !progress || progress.total === 0) return 0;
    const fileFrac =
      progress.currentTotal > 0 ? Math.min(1, progress.currentBytes / progress.currentTotal) : 0.5;
    return Math.min(100, ((progress.done + fileFrac) / progress.total) * 100);
  };

  const rowTone = (status: QueueEntry["status"]): string => {
    if (status === "failed") return "text-danger";
    if (status === "done") return "text-primary";
    return "text-body-secondary";
  };

  return (
    <div className="mx-auto d-flex w-100 flex-column gap-3" style={{ maxWidth: "36rem" }}>
      <Card>
        <CardContent className="d-flex flex-column gap-3 p-4">
          <Label htmlFor="tg-url">文章链接</Label>
          <div className="d-flex gap-2">
            <TextFieldInput
              id="tg-url"
              type="text"
              className="flex-grow-1"
              placeholder="https://telegra.ph/…"
              value={url}
              onChange={(e) => setUrl(e.currentTarget.value)}
              onKeyDown={(e) => e.key === "Enter" && submit()}
            />
            <MotionButton onClick={submit}>加入队列</MotionButton>
          </div>
          <p className="m-0 small text-body-secondary">
            队列中的文章严格按顺序逐篇下载（绝不并行），每篇下载完成后自动保存到浏览器的下载
            目录，随后自动接续下一篇；需要选择保存位置时用行内的「另存 ZIP」。通过本站代理
            拉取，全部在本地打包为 ZIP，文件不经任何第三方。
          </p>
        </CardContent>
      </Card>

      {entries.length > 0 && (
        <Card>
          <CardContent className="d-flex flex-column gap-2 p-4">
            {entries.map((entry, i) => (
              <div
                key={entry.id}
                className={`d-flex flex-column gap-1${i < entries.length - 1 ? " border-bottom pb-2" : ""}`}
              >
                <div className="d-flex align-items-center justify-content-between gap-3">
                  <span className={`text-truncate ${rowTone(entry.status)}`}>{entry.slug}</span>
                  {entry.status === "downloading" ? (
                    <MotionButton
                      size="sm"
                      variant="outline-secondary"
                      onClick={() => queue.skipCurrent()}
                    >
                      跳过
                    </MotionButton>
                  ) : (
                    <span className="flex-shrink-0 small text-body-secondary">
                      {STATUS_LABELS[entry.status]}
                    </span>
                  )}
                </div>
                {entry.status === "downloading" && (
                  <>
                    <Progress value={pct()} ariaLabel="下载进度" />
                    <p className="m-0 small text-body-secondary">
                      {progress && progress.total > 0
                        ? `正在下载 ${progress.done + 1}/${progress.total}${
                            progress.currentTotal > 0
                              ? `：${progress.currentLabel}（${fmtSize(progress.currentBytes)} / ${fmtSize(progress.currentTotal)}）`
                              : `：${progress.currentLabel}（已下载 ${fmtSize(progress.currentBytes)}）`
                          }`
                        : "正在获取文章页面…"}
                    </p>
                  </>
                )}
                {entry.status === "failed" && (
                  <p className="m-0 small text-danger">{entry.error}</p>
                )}
                {entry.status === "done" && entry.result && (
                  <div className="d-flex align-items-center justify-content-between gap-3">
                    <span className="small text-body-secondary">
                      已自动保存到下载目录 ·{entry.result.mediaCount} 张 · ZIP{" "}
                      {fmtSize(entry.result.blob.size)}
                    </span>
                    <MotionButton size="sm" variant="outline-secondary" onClick={() => save(entry)}>
                      另存 ZIP
                    </MotionButton>
                  </div>
                )}
              </div>
            ))}
            {active && (
              <MotionButton variant="outline-secondary" onClick={() => queue.cancelAll()}>
                取消全部（清空队列并停止当前下载）
              </MotionButton>
            )}
          </CardContent>
        </Card>
      )}

      {error && (
        <p className="m-0 text-danger small" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
