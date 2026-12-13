import { createSignal, onCleanup, Show } from "solid-js";
import {
  downloadTelegraphArchive,
  type TelegraphArchiveResult,
  type TelegraphProgress,
} from "~/lib/telegraph";
import { saveBlob } from "~/lib/files";
import { fmtSize } from "~/lib/img";
import { MotionButton } from "~/components/motion";
import { Card, CardContent } from "~/components/ui/card";
import { Label } from "~/components/ui/label";
import { Progress } from "~/components/ui/progress";
import { TextField, TextFieldInput } from "~/components/ui/text-field";

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function TelegraphTool() {
  const [url, setUrl] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [progress, setProgress] = createSignal<TelegraphProgress | null>(null);
  const [result, setResult] = createSignal<TelegraphArchiveResult | null>(null);
  const [error, setError] = createSignal("");
  let controller: AbortController | null = null;

  onCleanup(() => controller?.abort());

  const cancel = () => {
    controller?.abort();
    setBusy(false);
    setProgress(null);
  };

  const start = async () => {
    const target = url().trim();
    if (!target || busy()) return;
    controller = new AbortController();
    setBusy(true);
    setProgress(null);
    setResult(null);
    setError("");
    try {
      const res = await downloadTelegraphArchive(
        target,
        (p) => setProgress({ ...p }),
        controller.signal,
      );
      setResult(res);
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") {
        setError("已取消");
      } else {
        setError(errMsg(e));
      }
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const save = async () => {
    const r = result();
    if (!r) return;
    const saved = await saveBlob(r.blob, r.filename);
    if (saved === null) return; // user cancelled the save dialog
    setError("");
  };

  const p = () => progress();
  const pct = () => {
    const cur = p();
    if (!cur || cur.total === 0) return 0;
    if (cur.stage === "parse") return 2;
    const fileFrac = cur.currentTotal > 0 ? Math.min(1, cur.currentBytes / cur.currentTotal) : 0.5;
    return Math.min(100, ((cur.done + fileFrac) / cur.total) * 100);
  };

  return (
    <div class="mx-auto flex w-full max-w-xl flex-col gap-4">
      <Card>
        <CardContent class="flex flex-col gap-3 p-4">
          <Label for="tg-url">文章链接</Label>
          <TextField value={url()} onChange={setUrl}>
            <TextFieldInput
              id="tg-url"
              type="text"
              placeholder="https://telegra.ph/…"
              disabled={busy()}
              onKeyDown={(e) => e.key === "Enter" && start()}
            />
          </TextField>
          <Show
            when={!busy()}
            fallback={
              <MotionButton variant="outline" onClick={cancel}>
                取消
              </MotionButton>
            }
          >
            <MotionButton onClick={start} disabled={!url().trim()}>
              开始下载
            </MotionButton>
          </Show>
          <p class="m-0 text-xs text-muted-foreground">
            通过本站代理拉取 telegra.ph 文章页与图片（绕过浏览器跨域限制），全部在本地打包为
            ZIP，文件不经任何第三方。
          </p>
        </CardContent>
      </Card>

      <Show when={busy() && p()}>
        <Card>
          <CardContent class="flex flex-col gap-2 p-4">
            <Progress value={pct()} />
            <p class="m-0 text-xs text-muted-foreground">
              <Show when={p()!.stage === "download"} fallback={<span>正在获取文章页面…</span>}>
                正在下载 {p()!.done + 1}/{p()!.total}
                {p()!.currentTotal > 0
                  ? `：${p()!.currentLabel}（${fmtSize(p()!.currentBytes)} / ${fmtSize(p()!.currentTotal)}）`
                  : `：${p()!.currentLabel}（已下载 ${fmtSize(p()!.currentBytes)}）`}
              </Show>
            </p>
          </CardContent>
        </Card>
      </Show>

      <Show when={result()}>
        {(r) => (
          <Card>
            <CardContent class="flex items-center justify-between gap-3 p-4">
              <div class="flex flex-col">
                <span class="text-sm font-medium">{r().filename}</span>
                <span class="text-xs text-muted-foreground">
                  {r().mediaCount} 张 · 原图 {fmtSize(r().totalBytes)} · 压缩包{" "}
                  {fmtSize(r().blob.size)}
                </span>
              </div>
              <MotionButton onClick={save}>保存 ZIP</MotionButton>
            </CardContent>
          </Card>
        )}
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
