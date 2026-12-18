import { useEffect, useRef, useState } from "react";
import {
  cancelMediaTask,
  convertToGif,
  previewClip,
  probeVideo,
  videoThumbnails,
  type ClipPreview,
  type GifQuality,
  type GifResult,
  type VideoInfo,
} from "~/lib/media";
import { pickFiles, saveBlob } from "~/lib/files";
import { MotionButton } from "~/components/motion";
import { Card, CardContent } from "~/components/ui/card";
import { MIN_TRIM_SPAN, TrimTimeline } from "~/components/TrimTimeline";
import { Label } from "~/components/ui/label";
import { InfoTip } from "~/components/InfoTip";
import { Progress } from "~/components/ui/progress";
import { Select } from "~/components/ui/select";
import { TextFieldInput } from "~/components/ui/text-field";

type Phase = "idle" | "converting" | "done" | "error";

const QUALITY_LABELS = ["高画质", "均衡", "紧凑（体积小）"] as const;

const QUALITY_BY_LABEL: Record<string, GifQuality> = {
  高画质: "high",
  均衡: "balanced",
  "紧凑（体积小）": "compact",
};

const LABEL_BY_QUALITY: Record<GifQuality, string> = {
  high: "高画质",
  balanced: "均衡",
  compact: "紧凑（体积小）",
};

const STAGE_LABELS: Record<string, string> = {
  palette: "分析调色板",
  encode: "编码 GIF",
};

// mp4box reports raw codec tags like avc1.640028; map the common prefixes
// to readable names and fall back to the raw tag.
const CODEC_LABELS: Record<string, string> = {
  avc1: "H.264",
  avc3: "H.264",
  hvc1: "H.265",
  hev1: "H.265",
  av01: "AV1",
  vp09: "VP9",
};

// Web pipeline only demuxes ISO-BMFF containers (mp4box.js), so the picker
// matrix is MP4 / MOV / M4V.
const PICK_OPTIONS = {
  mimeTypes: ["video/mp4", "video/quicktime"],
  extensions: [".mp4", ".mov", ".m4v"],
  description: "选择视频",
};

function codecLabel(codec: string): string {
  return CODEC_LABELS[codec.slice(0, 4).toLowerCase()] ?? codec;
}

function fmtSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1048576).toFixed(1)} MB`;
}

function fmtSec(n: number): string {
  return n >= 60 ? `${Math.floor(n / 60)} 分 ${(n % 60).toFixed(0)} 秒` : `${n.toFixed(1)} 秒`;
}

function errMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}

function isCancel(e: unknown): boolean {
  return e instanceof DOMException && e.name === "AbortError";
}

export default function Mp4GifTool() {
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [info, setInfo] = useState<VideoInfo | null>(null);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);
  const [thumbs, setThumbs] = useState<string[]>([]);
  const [thumbLoading, setThumbLoading] = useState(false);
  const [fps, setFps] = useState(8);
  const [maxWidth, setMaxWidth] = useState(240);
  const [quality, setQuality] = useState<GifQuality>("compact");
  const [phase, setPhase] = useState<Phase>("idle");
  const [progress, setProgress] = useState({ stage: "", percent: 0 });
  const [result, setResult] = useState<GifResult | null>(null);
  const [resultUrl, setResultUrl] = useState("");
  const [error, setError] = useState("");
  const [savedName, setSavedName] = useState("");
  const [preview, setPreview] = useState<ClipPreview | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [previewing, setPreviewing] = useState(false);
  const previewSeqRef = useRef(0); // bumped whenever the preview's inputs change

  // The live object URLs are mirrored in refs so revocation always sees
  // the current URL even from stale async closures.
  const resultUrlRef = useRef("");
  const previewUrlRef = useRef("");

  // Object URLs back the <img> previews; the old one is revoked whenever
  // its blob is replaced or cleared, and both on unmount.
  function setResultBlob(r: GifResult | null) {
    if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
    const url = r ? URL.createObjectURL(r.blob) : "";
    resultUrlRef.current = url;
    setResult(r);
    setResultUrl(url);
  }

  function setPreviewClip(p: ClipPreview | null) {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    const url = p ? URL.createObjectURL(p.blob) : "";
    previewUrlRef.current = url;
    setPreview(p);
    setPreviewUrl(url);
  }

  useEffect(() => {
    return () => {
      if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, []);

  const videoFileRef = useRef<File | null>(null);
  useEffect(() => {
    videoFileRef.current = videoFile;
  }, [videoFile]);

  const suggestedName = (videoFile?.name.replace(/\.[^.]+$/, "") ?? "output") + ".gif";
  const converting = phase === "converting";
  const percent = Math.round(progress.percent);
  const clipDuration = info?.durationSec ?? 0;
  const secondsInput = (v: number) => String(Number(v.toFixed(1)));

  function setStart(value: number) {
    setTrimStart(Math.min(Math.max(0, value), Math.max(0, trimEnd - MIN_TRIM_SPAN)));
  }

  function setEnd(value: number) {
    const min = trimStart + MIN_TRIM_SPAN;
    const max = clipDuration > 0 ? clipDuration : Math.max(min, value);
    setTrimEnd(Math.min(Math.max(min, value), max));
  }

  // A preview only describes the range and settings it was rendered with:
  // any change to those inputs invalidates the current preview. The armed
  // flag skips the very first run (nothing to invalidate yet) — the old
  // defer:true behavior.
  const previewArmedRef = useRef(false);
  useEffect(() => {
    if (!previewArmedRef.current) {
      previewArmedRef.current = true;
      return;
    }
    previewSeqRef.current++;
    setPreviewClip(null);
  }, [trimStart, trimEnd, fps, maxWidth, quality]);

  async function pick() {
    const files = await pickFiles(PICK_OPTIONS);
    const file = files[0];
    if (!file) return;
    setPhase("idle");
    setResultBlob(null);
    setError("");
    setSavedName("");
    setInfo(null);
    setThumbs([]);
    setTrimStart(0);
    setTrimEnd(0);
    setVideoFile(file);
    previewSeqRef.current++;
    setPreviewClip(null);
    try {
      const v = await probeVideo(file);
      setInfo(v);
      setTrimEnd(v.durationSec);
      setFps(Math.max(8, Math.min(12, Math.floor(v.fps) || 8)));
      setMaxWidth(Math.min(240, Math.max(100, v.width)));
      setThumbLoading(true);
      videoThumbnails(file, 12, 160)
        .then((frames) => {
          // The filmstrip belongs to the currently picked video only.
          if (videoFileRef.current === file) setThumbs(frames);
        })
        .catch(() => {})
        .finally(() => {
          if (videoFileRef.current === file) setThumbLoading(false);
        });
    } catch (e) {
      setError(errMessage(e));
      setPhase("error");
    }
  }

  async function convert() {
    const file = videoFile;
    if (!file) return;
    setPhase("converting");
    setError("");
    setProgress({ stage: "", percent: 0 });
    try {
      const res = await convertToGif(
        file,
        {
          startSec: trimStart,
          durationSec: Math.max(0, trimEnd - trimStart),
          fps,
          maxWidth,
          quality,
        },
        (p) => setProgress({ stage: p.stage, percent: p.percent }),
      );
      setResultBlob(res);
      setPhase("done");
    } catch (e) {
      setError(errMessage(e));
      setPhase("error");
    }
  }

  async function renderPreview() {
    const file = videoFile;
    if (!file || !info) return;
    const seq = ++previewSeqRef.current;
    setPreviewing(true);
    setError("");
    try {
      const res = await previewClip(file, {
        startSec: trimStart,
        durationSec: Math.max(0, trimEnd - trimStart),
        fps,
        maxWidth,
        quality,
      });
      // A newer request (or an input change) supersedes this render.
      if (seq === previewSeqRef.current) setPreviewClip(res);
    } catch (e) {
      if (!isCancel(e)) setError(errMessage(e));
    } finally {
      setPreviewing(false);
    }
  }

  async function save() {
    const r = result;
    if (!r) return;
    try {
      const name = await saveBlob(r.blob, suggestedName);
      // null 表示用户取消了保存对话框，不算失败，保持结果行原状
      if (name) setSavedName(name);
    } catch (e) {
      setError(errMessage(e));
    }
  }

  return (
    <div className="mx-auto d-flex w-100 flex-column gap-4" style={{ maxWidth: "36rem" }}>
      {/* 文件选择 */}
      <Card className="dropzone" onClick={() => !converting && pick()} role="button">
        <CardContent className="d-flex flex-column gap-1 px-4 py-4">
          <p className="m-0">{videoFile?.name || "点击选择视频文件（MP4 / MOV / M4V）"}</p>
          {info && (
            <p className="m-0 small text-body-secondary">
              {info.width}×{info.height} · {info.fps.toFixed(1)} fps · {codecLabel(info.videoCodec)} ·{" "}
              {fmtSec(info.durationSec)} · {fmtSize(videoFile?.size ?? 0)}
            </p>
          )}
        </CardContent>
      </Card>

      {/* 参数 */}
      {info && (
        <Card>
          <CardContent className="d-flex flex-column gap-4 px-4 py-4">
            <TrimTimeline
              frames={thumbs}
              duration={clipDuration}
              start={trimStart}
              end={trimEnd}
              loading={thumbLoading}
              disabled={converting}
              onChange={(start, end) => {
                setTrimStart(start);
                setTrimEnd(end);
              }}
            />
            <div className="d-flex flex-wrap align-items-end column-gap-5 row-gap-3">
              <div className="d-flex flex-column gap-1">
                <Label className="small text-body-secondary">起点秒</Label>
                <TextFieldInput
                  className="w-auto"
                  style={{ width: "6rem" }}
                  type="number"
                  min={0}
                  step={0.1}
                  value={secondsInput(trimStart)}
                  onChange={(e) => setStart(parseFloat(e.currentTarget.value) || 0)}
                />
              </div>
              <div className="d-flex flex-column gap-1">
                <Label className="small text-body-secondary">终点秒</Label>
                <TextFieldInput
                  className="w-auto"
                  style={{ width: "6rem" }}
                  type="number"
                  min={0}
                  step={0.1}
                  value={secondsInput(trimEnd)}
                  onChange={(e) => setEnd(parseFloat(e.currentTarget.value) || 0)}
                />
              </div>
              <div className="d-flex flex-column gap-1">
                <Label className="small text-body-secondary">帧率</Label>
                <TextFieldInput
                  className="w-auto"
                  style={{ width: "6rem" }}
                  type="number"
                  min={5}
                  max={30}
                  value={String(fps)}
                  onChange={(e) => setFps(parseInt(e.currentTarget.value) || 15)}
                />
              </div>
              <div className="d-flex flex-column gap-1">
                <div className="d-flex align-items-center gap-1">
                  <Label className="small text-body-secondary">最大宽度</Label>
                  <InfoTip label="最大宽度说明">
                    GIF 画面宽度上限，等比缩放、只缩小不放大。例：源视频 1920 宽，填 480 → 输出 480
                    宽
                  </InfoTip>
                </div>
                <TextFieldInput
                  className="w-auto"
                  style={{ width: "6rem" }}
                  type="number"
                  min={100}
                  max={1920}
                  value={String(maxWidth)}
                  onChange={(e) => setMaxWidth(parseInt(e.currentTarget.value) || 480)}
                />
              </div>
              <div className="d-flex flex-column gap-1">
                <Label className="small text-body-secondary">画质</Label>
                <Select
                  options={QUALITY_LABELS}
                  value={LABEL_BY_QUALITY[quality]}
                  ariaLabel="画质"
                  onValueChange={(label) => {
                    setQuality(QUALITY_BY_LABEL[label] ?? "balanced");
                  }}
                />
              </div>
            </div>

            {/* 片段预览 */}
            {preview && (
              <div className="d-flex flex-column gap-2 border-top pt-3">
                <img
                  className="mx-auto d-block rounded"
                  style={{ maxHeight: "14rem" }}
                  src={previewUrl}
                  alt="片段预览"
                />
                <p className="m-0 text-center small text-body-secondary">
                  预览 {preview.durationSec.toFixed(1)} 秒 · {preview.width}×{preview.height} ·{" "}
                  {preview.frames} 帧 · {fmtSize(preview.sizeBytes)}
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* 操作 */}
      <div className="d-flex align-items-center gap-3">
        {converting ? (
          <>
            <MotionButton variant="outline-secondary" onClick={() => cancelMediaTask()}>
              取消
            </MotionButton>
            <span className="text-body-secondary">
              {STAGE_LABELS[progress.stage] ?? "准备中"} · {percent}%
            </span>
          </>
        ) : (
          <>
            <MotionButton onClick={convert} disabled={!info || previewing}>
              开始转换
            </MotionButton>
            {previewing ? (
              <>
                <MotionButton variant="outline-secondary" onClick={() => cancelMediaTask()}>
                  取消预览
                </MotionButton>
                <span className="text-body-secondary">生成预览…</span>
              </>
            ) : (
              <MotionButton variant="outline-secondary" onClick={renderPreview} disabled={!info}>
                预览片段
              </MotionButton>
            )}
          </>
        )}
      </div>

      {/* 进度条 */}
      {converting && <Progress value={percent} ariaLabel="转换进度" />}

      {/* 结果 */}
      {result && (
        <Card>
          <CardContent className="d-flex flex-column gap-3 px-4 py-4">
            {resultUrl && (
              <img
                className="mx-auto d-block rounded"
                style={{ maxHeight: "16rem" }}
                src={resultUrl}
                alt="GIF 预览"
              />
            )}
            <p className="m-0">
              {result.width}×{result.height} · {result.frames} 帧 · {fmtSize(result.blob.size)} · 耗时{" "}
              {(result.durationMs / 1000).toFixed(1)} 秒
            </p>
            <div className="d-flex align-items-center gap-3">
              <MotionButton onClick={save}>保存 GIF</MotionButton>
              {savedName && (
                <span className="text-truncate small text-body-secondary">已保存：{savedName}</span>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* 错误 */}
      {error && (
        <p className="m-0 rounded border border-danger-subtle bg-danger-subtle bg-opacity-25 px-4 py-3 text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
