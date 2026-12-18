import { useEffect, useRef, useState } from "react";
import { fetchGitHubRaw, type GitHubRawResult } from "~/lib/ghraw";
import { downloadBlob, saveBlob } from "~/lib/files";
import { fmtSize } from "~/lib/img";
import { MotionButton } from "~/components/motion";
import { Card, CardContent } from "~/components/ui/card";
import { Label } from "~/components/ui/label";
import { Progress } from "~/components/ui/progress";
import { TextFieldInput } from "~/components/ui/text-field";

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
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [fetching, setFetching] = useState(false);
  const [progress, setProgress] = useState({ currentBytes: 0, currentTotal: 0 });
  const [result, setResult] = useState<GitHubRawResult | null>(null);
  const [copied, setCopied] = useState(false);

  const controllerRef = useRef<AbortController | null>(null);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Leaving the page aborts an in-flight fetch (Solid's onCleanup
  // equivalent).
  useEffect(() => {
    return () => {
      controllerRef.current?.abort();
      clearTimeout(copiedTimerRef.current);
    };
  }, []);

  const submit = async () => {
    const target = url.trim();
    if (!target) return;
    setError("");
    setResult(null);
    setFetching(true);
    setProgress({ currentBytes: 0, currentTotal: 0 });
    const controller = new AbortController();
    controllerRef.current = controller;
    try {
      const r = await fetchGitHubRaw(
        target,
        (currentBytes, currentTotal) => setProgress({ currentBytes, currentTotal }),
        controller.signal,
      );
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
      controllerRef.current = null;
    }
  };

  const cancel = () => controllerRef.current?.abort();

  const save = async () => {
    const r = result;
    if (!r) return;
    await saveBlob(r.blob, r.filename);
  };

  const copy = async () => {
    const r = result;
    if (!r) return;
    try {
      await navigator.clipboard.writeText(await r.blob.text());
      setCopied(true);
      clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      setError(`复制失败：${errMsg(e)}`);
    }
  };

  // Unknown size: sit at half so the bar still shows motion.
  const pct =
    progress.currentTotal > 0
      ? Math.min(100, (progress.currentBytes / progress.currentTotal) * 100)
      : 50;

  return (
    <div className="mx-auto d-flex w-100 flex-column gap-3" style={{ maxWidth: "36rem" }}>
      <Card>
        <CardContent className="d-flex flex-column gap-3 p-4">
          <Label htmlFor="gh-url">GitHub 文件直链</Label>
          <div className="d-flex gap-2">
            <TextFieldInput
              id="gh-url"
              type="text"
              className="flex-grow-1"
              placeholder="https://raw.githubusercontent.com/…"
              value={url}
              onChange={(e) => setUrl(e.currentTarget.value)}
              onKeyDown={(e) => e.key === "Enter" && !fetching && submit()}
            />
            {fetching ? (
              <MotionButton variant="outline-secondary" onClick={cancel}>
                取消
              </MotionButton>
            ) : (
              <MotionButton onClick={submit}>拉取</MotionButton>
            )}
          </div>
          {fetching && (
            <>
              <Progress value={pct} ariaLabel="下载进度" />
              <p className="m-0 small text-body-secondary">
                {progress.currentTotal > 0
                  ? `正在下载：${fmtSize(progress.currentBytes)} / ${fmtSize(progress.currentTotal)}`
                  : `正在下载…（已接收 ${fmtSize(progress.currentBytes)}）`}
              </p>
            </>
          )}
          <p className="m-0 small text-body-secondary">
            支持 raw.githubusercontent.com、gist 与 releases/download 直链，单文件不超过 16
            MB。直连失败时自动经本站代理拉取，内容不经任何第三方；完成后自动保存到浏览器的
            下载目录，需要选择位置时用结果卡上的「另存」。文本文件（≤1 MB）可一键复制内容。
          </p>
        </CardContent>
      </Card>

      {result && (
        <Card>
          <CardContent className="d-flex flex-column gap-2 p-4">
            <span className="text-primary text-truncate">{result.filename}</span>
            <div className="d-flex align-items-center justify-content-between gap-3">
              <span className="small text-body-secondary">
                {KIND_LABELS[result.kind]} · {VIA_LABELS[result.via]} · {fmtSize(result.size)} ·
                已自动保存到下载目录
              </span>
              <div className="d-flex flex-shrink-0 gap-2">
                {isTextual(result) && (
                  <MotionButton size="sm" variant="outline-secondary" onClick={copy}>
                    {copied ? "已复制" : "复制内容"}
                  </MotionButton>
                )}
                <MotionButton size="sm" variant="outline-secondary" onClick={save}>
                  另存…
                </MotionButton>
              </div>
            </div>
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
