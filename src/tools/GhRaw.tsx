import { createSignal, onCleanup, Show } from "solid-js";
import { fetchGitHubRaw, type GitHubRawResult } from "~/lib/ghraw";
import { downloadBlob, saveBlob } from "~/lib/files";
import { fmtSize } from "~/lib/img";
import { MotionButton } from "~/components/motion";
import { Card, CardContent } from "~/components/ui/card";
import { Label } from "~/components/ui/label";
import { Progress } from "~/components/ui/progress";
import { TextField, TextFieldInput } from "~/components/ui/text-field";

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

const KIND_LABELS: Record<GitHubRawResult["kind"], string> = {
  raw: "Raw 文件",
  gist: "Gist 文件",
  release: "Release 附件",
};

const VIA_LABELS: Record<GitHubRawResult["via"], string> = {
  direct: "直连",
  proxy: "本站代理",
};

// Files worth a one-click copy: GitHub answers text/plain for code, but
// some endpoints send octet-stream for the same files, so fall back to
// the extension.
const TEXT_EXTS = new Set([
  "txt",
  "md",
  "json",
  "yaml",
  "yml",
  "toml",
  "xml",
  "csv",
  "tsv",
  "ini",
  "conf",
  "cfg",
  "html",
  "css",
  "js",
  "mjs",
  "cjs",
  "ts",
  "tsx",
  "jsx",
  "py",
  "rb",
  "go",
  "rs",
  "java",
  "kt",
  "swift",
  "c",
  "h",
  "cpp",
  "hpp",
  "cs",
  "php",
  "sh",
  "bash",
  "zsh",
  "ps1",
  "bat",
  "sql",
  "log",
  "diff",
  "patch",
  "properties",
  "gradle",
  "lock",
  "mod",
  "sum",
  "env",
  "vim",
]);
const COPY_MAX_BYTES = 1 << 20;

const ext = (filename: string) => {
  const dot = filename.lastIndexOf(".");
  return dot >= 0 ? filename.slice(dot + 1).toLowerCase() : "";
};

const isTextual = (r: GitHubRawResult) => {
  const type = r.contentType.toLowerCase();
  if (type.startsWith("text/")) return true;
  if (/json|javascript|xml|yaml|toml|markdown|csv/.test(type)) return true;
  return r.size <= COPY_MAX_BYTES && TEXT_EXTS.has(ext(r.filename));
};

export default function GhRawTool() {
  const [url, setUrl] = createSignal("");
  const [error, setError] = createSignal("");
  const [fetching, setFetching] = createSignal(false);
  const [progress, setProgress] = createSignal({ currentBytes: 0, currentTotal: 0 });
  const [result, setResult] = createSignal<GitHubRawResult | null>(null);
  const [copied, setCopied] = createSignal(false);

  let controller: AbortController | null = null;
  let copiedTimer: ReturnType<typeof setTimeout> | undefined;
  // Chunk ticks arrive per ~64KB read; the bar and byte text don't need
  // 60Hz repaints, so gate them to ~10/s. The progress row unmounts when
  // the fetch settles, so a swallowed final tick doesn't matter.
  let lastProgressAt = 0;
  const reportProgress = (currentBytes: number, currentTotal: number) => {
    const now = Date.now();
    if (now - lastProgressAt < 100) return;
    lastProgressAt = now;
    setProgress({ currentBytes, currentTotal });
  };
  onCleanup(() => {
    controller?.abort();
    clearTimeout(copiedTimer);
  });

  const submit = async () => {
    const target = url().trim();
    if (!target) return;
    setError("");
    setResult(null);
    setFetching(true);
    setProgress({ currentBytes: 0, currentTotal: 0 });
    controller = new AbortController();
    try {
      const r = await fetchGitHubRaw(target, reportProgress, controller.signal);
      setResult(r);
      setUrl("");
      // The fetch long outlived the click's user activation, so the save
      // dialog would be rejected; drop the file into the download folder
      // instead (same decision as the Telegraph tool).
      downloadBlob(r.blob, r.filename);
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") {
        // user cancelled — stay quiet
      } else {
        setError(errMsg(e));
      }
    } finally {
      setFetching(false);
      controller = null;
    }
  };

  const cancel = () => controller?.abort();

  const save = async () => {
    const r = result();
    if (!r) return;
    await saveBlob(r.blob, r.filename);
  };

  const copy = async () => {
    const r = result();
    if (!r) return;
    try {
      await navigator.clipboard.writeText(await r.blob.text());
      setCopied(true);
      clearTimeout(copiedTimer);
      copiedTimer = setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      setError(`复制失败：${errMsg(e)}`);
    }
  };

  const pct = () => {
    const p = progress();
    // The proxy strips content-length: with no total there is no honest
    // percentage — hand the bar an indeterminate null instead of the old
    // frozen 50%.
    return p.currentTotal > 0 ? Math.min(100, (p.currentBytes / p.currentTotal) * 100) : null;
  };

  return (
    <div class="mx-auto d-flex width-full flex-column gap-5" style={{ "max-width": "36rem" }}>
      <Card>
        <CardContent class="d-flex flex-column gap-3">
          <Label for="gh-url">GitHub 文件直链</Label>
          <div class="d-flex gap-2">
            <TextField value={url()} onChange={setUrl} class="flex-1">
              <TextFieldInput
                id="gh-url"
                type="text"
                placeholder="https://raw.githubusercontent.com/…"
                onKeyDown={(e: KeyboardEvent) => e.key === "Enter" && !fetching() && submit()}
              />
            </TextField>
            <Show when={fetching()} fallback={<MotionButton onClick={submit}>拉取</MotionButton>}>
              <MotionButton variant="outline" onClick={cancel}>
                取消
              </MotionButton>
            </Show>
          </div>
          <Show when={fetching()}>
            <Progress value={pct()} aria-label="下载进度" />
            <p class="m-0 text-small color-fg-muted">
              <Show
                when={progress().currentTotal > 0}
                fallback={<span>正在下载…（已接收 {fmtSize(progress().currentBytes)}）</span>}
              >
                正在下载：{fmtSize(progress().currentBytes)} / {fmtSize(progress().currentTotal)}
              </Show>
            </p>
          </Show>
          <p class="m-0 text-small color-fg-muted">
            支持 raw.githubusercontent.com、gist 与 releases/download 直链，单文件不超过 16
            MB。直连失败时自动经本站代理拉取，内容不经任何第三方；完成后自动保存到浏览器的
            下载目录，需要选择位置时用结果卡上的「另存」。文本文件（≤1 MB）可一键复制内容。
          </p>
        </CardContent>
      </Card>

      <Show when={result()}>
        {(r) => (
          <Card>
            <CardContent class="d-flex flex-column gap-2">
              <span class="text-truncate f5 color-fg-accent">{r().filename}</span>
              <div class="d-flex flex-items-center flex-justify-between gap-3">
                <span class="text-small color-fg-muted">
                  {KIND_LABELS[r().kind]} · {VIA_LABELS[r().via]} · {fmtSize(r().size)} ·
                  已自动保存到下载目录
                </span>
                <div class="d-flex flex-shrink-0 gap-2">
                  <Show when={isTextual(r())}>
                    <MotionButton size="sm" variant="outline" onClick={copy}>
                      {copied() ? "已复制" : "复制内容"}
                    </MotionButton>
                  </Show>
                  <MotionButton size="sm" variant="outline" onClick={save}>
                    另存…
                  </MotionButton>
                </div>
              </div>
            </CardContent>
          </Card>
        )}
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
