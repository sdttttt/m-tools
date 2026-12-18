import { createEffect, createSignal, onCleanup, Show } from "solid-js";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { TextField, TextFieldInput } from "~/components/ui/text-field";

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
  const [videoFile, setVideoFile] = createSignal<File | null>(null);
  const [info, setInfo] = createSignal<VideoInfo | null>(null);
  const [trimStart, setTrimStart] = createSignal(0);
  const [trimEnd, setTrimEnd] = createSignal(0);
  const [thumbs, setThumbs] = createSignal<string[]>([]);
  const [thumbLoading, setThumbLoading] = createSignal(false);
  const [fps, setFps] = createSignal(8);
  const [maxWidth, setMaxWidth] = createSignal(240);
  const [quality, setQuality] = createSignal<GifQuality>("compact");
  const [phase, setPhase] = createSignal<Phase>("idle");
  const [progress, setProgress] = createSignal({ stage: "", percent: 0 });
  const [result, setResult] = createSignal<GifResult | null>(null);
  const [resultUrl, setResultUrl] = createSignal("");
  const [error, setError] = createSignal("");
  const [savedName, setSavedName] = createSignal("");
  const [preview, setPreview] = createSignal<ClipPreview | null>(null);
  const [previewUrl, setPreviewUrl] = createSignal("");
  const [previewing, setPreviewing] = createSignal(false);
  let previewSeq = 0; // bumped whenever the preview's inputs change

  // Object URLs back the <img> previews; the old one is revoked whenever
  // its blob is replaced or cleared, and both on unmount.
  function setResultBlob(r: GifResult | null) {
    if (resultUrl()) URL.revokeObjectURL(resultUrl());
    setResult(r);
    setResultUrl(r ? URL.createObjectURL(r.blob) : "");
  }

  function setPreviewClip(p: ClipPreview | null) {
    if (previewUrl()) URL.revokeObjectURL(previewUrl());
    setPreview(p);
    setPreviewUrl(p ? URL.createObjectURL(p.blob) : "");
  }

  onCleanup(() => {
    if (resultUrl()) URL.revokeObjectURL(resultUrl());
    if (previewUrl()) URL.revokeObjectURL(previewUrl());
  });

  const suggestedName = () => (videoFile()?.name.replace(/\.[^.]+$/, "") ?? "output") + ".gif";
  const converting = () => phase() === "converting";
  const percent = () => Math.round(progress().percent);
  const clipDuration = () => info()?.durationSec ?? 0;
  const secondsInput = (v: number) => String(Number(v.toFixed(1)));

  function setStart(value: number) {
    setTrimStart(Math.min(Math.max(0, value), Math.max(0, trimEnd() - MIN_TRIM_SPAN)));
  }

  function setEnd(value: number) {
    const min = trimStart() + MIN_TRIM_SPAN;
    const max = clipDuration() > 0 ? clipDuration() : Math.max(min, value);
    setTrimEnd(Math.min(Math.max(min, value), max));
  }

  // A preview only describes the range and settings it was rendered with.
  // Solid 2's two-phase effect: the compute function tracks, the effect
  // function does the work. The armed flag restores the old
  // `on(..., { defer: true })` skip-the-initial-run behavior.
  let previewGuardArmed = false;
  createEffect(
    () => [trimStart(), trimEnd(), fps(), maxWidth(), quality()],
    () => {
      if (!previewGuardArmed) {
        previewGuardArmed = true;
        return;
      }
      previewSeq++;
      setPreviewClip(null);
    },
  );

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
    previewSeq++;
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
          if (videoFile() === file) setThumbs(frames);
        })
        .catch(() => {})
        .finally(() => {
          if (videoFile() === file) setThumbLoading(false);
        });
    } catch (e) {
      setError(errMessage(e));
      setPhase("error");
    }
  }

  async function convert() {
    const file = videoFile();
    if (!file) return;
    setPhase("converting");
    setError("");
    setProgress({ stage: "", percent: 0 });
    try {
      const res = await convertToGif(
        file,
        {
          startSec: trimStart(),
          durationSec: Math.max(0, trimEnd() - trimStart()),
          fps: fps(),
          maxWidth: maxWidth(),
          quality: quality(),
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
    const file = videoFile();
    if (!file || !info()) return;
    const seq = ++previewSeq;
    setPreviewing(true);
    setError("");
    try {
      const res = await previewClip(file, {
        startSec: trimStart(),
        durationSec: Math.max(0, trimEnd() - trimStart()),
        fps: fps(),
        maxWidth: maxWidth(),
        quality: quality(),
      });
      if (seq === previewSeq) setPreviewClip(res);
    } catch (e) {
      if (!isCancel(e)) setError(errMessage(e));
    } finally {
      setPreviewing(false);
    }
  }

  async function save() {
    const r = result();
    if (!r) return;
    try {
      const name = await saveBlob(r.blob, suggestedName());
      // null 表示用户取消了保存对话框，不算失败，保持结果行原状
      if (name) setSavedName(name);
    } catch (e) {
      setError(errMessage(e));
    }
  }

  return (
    <div class="mx-auto d-flex w-100 flex-column gap-5" style={{ "max-width": "36rem" }}>
      {/* 文件选择 */}
      <Card class="cursor-pointer dropzone" onClick={() => !converting() && pick()}>
        <CardContent class="d-flex flex-column gap-1 px-6 py-5">
          <p class="m-0 fs-sm">{videoFile()?.name || "点击选择视频文件（MP4 / MOV / M4V）"}</p>
          <Show when={info()}>
            {(v) => (
              <p class="m-0 fs-xs fg-2">
                {v().width}×{v().height} · {v().fps.toFixed(1)} fps · {codecLabel(v().videoCodec)} ·{" "}
                {fmtSec(v().durationSec)} · {fmtSize(videoFile()?.size ?? 0)}
              </p>
            )}
          </Show>
        </CardContent>
      </Card>

      {/* 参数 */}
      <Show when={info()}>
        <Card>
          <CardContent class="d-flex flex-column gap-4 px-5 py-4">
            <TrimTimeline
              frames={thumbs()}
              duration={clipDuration()}
              start={trimStart()}
              end={trimEnd()}
              loading={thumbLoading()}
              disabled={converting()}
              onChange={(start, end) => {
                setTrimStart(start);
                setTrimEnd(end);
              }}
            />
            <div class="d-flex flex-wrap align-items-end column-gap-6 row-gap-3">
              <div class="d-flex flex-column gap-1">
                <Label class="fs-xs fg-2">起点秒</Label>
                <TextField
                  value={secondsInput(trimStart())}
                  onChange={(value: string) => setStart(parseFloat(value) || 0)}
                >
                  <TextFieldInput style={{ width: "6rem" }} type="number" min={0} step={0.1} />
                </TextField>
              </div>
              <div class="d-flex flex-column gap-1">
                <Label class="fs-xs fg-2">终点秒</Label>
                <TextField
                  value={secondsInput(trimEnd())}
                  onChange={(value: string) => setEnd(parseFloat(value) || 0)}
                >
                  <TextFieldInput style={{ width: "6rem" }} type="number" min={0} step={0.1} />
                </TextField>
              </div>
              <div class="d-flex flex-column gap-1">
                <Label class="fs-xs fg-2">帧率</Label>
                <TextField
                  value={String(fps())}
                  onChange={(value: string) => setFps(parseInt(value) || 15)}
                >
                  <TextFieldInput style={{ width: "6rem" }} type="number" min={5} max={30} />
                </TextField>
              </div>
              <div class="d-flex flex-column gap-1">
                <div class="d-flex align-items-center gap-1">
                  <Label class="fs-xs fg-2">最大宽度</Label>
                  <InfoTip label="最大宽度说明">
                    GIF 画面宽度上限，等比缩放、只缩小不放大。例：源视频 1920 宽，填 480 → 输出 480
                    宽
                  </InfoTip>
                </div>
                <TextField
                  value={String(maxWidth())}
                  onChange={(value: string) => setMaxWidth(parseInt(value) || 480)}
                >
                  <TextFieldInput style={{ width: "6rem" }} type="number" min={100} max={1920} />
                </TextField>
              </div>
              <div class="d-flex flex-column gap-1">
                <Label class="fs-xs fg-2">画质</Label>
                <Select
                  options={[...QUALITY_LABELS]}
                  value={LABEL_BY_QUALITY[quality()]}
                  onChange={(label) => {
                    if (label) setQuality(QUALITY_BY_LABEL[label] ?? "balanced");
                  }}
                  itemComponent={(props) => (
                    <SelectItem item={props.item}>{props.item.rawValue}</SelectItem>
                  )}
                >
                  <SelectTrigger style={{ width: "10rem" }} aria-label="画质">
                    <SelectValue<string>>{(state) => state.selectedOption()}</SelectValue>
                  </SelectTrigger>
                  <SelectContent />
                </Select>
              </div>
            </div>

            {/* 片段预览 */}
            <Show when={preview()}>
              {(p) => (
                <div class="d-flex flex-column gap-2 border-top pt-3">
                  <img
                    style={{ "max-height": "14rem" }}
                    class="mx-auto rounded-4"
                    src={previewUrl()}
                    alt="片段预览"
                  />
                  <p class="m-0 text-center fs-xs fg-2">
                    预览 {p().durationSec.toFixed(1)} 秒 · {p().width}×{p().height} · {p().frames}{" "}
                    帧 · {fmtSize(p().sizeBytes)}
                  </p>
                </div>
              )}
            </Show>
          </CardContent>
        </Card>
      </Show>

      {/* 操作 */}
      <div class="d-flex align-items-center gap-3">
        <Show
          when={converting()}
          fallback={
            <>
              <MotionButton onClick={convert} disabled={!info() || previewing()}>
                开始转换
              </MotionButton>
              <Show
                when={previewing()}
                fallback={
                  <MotionButton variant="outline" onClick={renderPreview} disabled={!info()}>
                    预览片段
                  </MotionButton>
                }
              >
                <MotionButton variant="outline" onClick={() => cancelMediaTask()}>
                  取消预览
                </MotionButton>
                <span class="fs-sm fg-2">生成预览…</span>
              </Show>
            </>
          }
        >
          <MotionButton variant="outline" onClick={() => cancelMediaTask()}>
            取消
          </MotionButton>
          <span class="fs-sm fg-2">
            {STAGE_LABELS[progress().stage] ?? "准备中"} · {percent()}%
          </span>
        </Show>
      </div>

      {/* 进度条 */}
      <Show when={converting()}>
        <Progress value={percent()} class="w-100" />
      </Show>

      {/* 结果 */}
      <Show when={result()}>
        {(r) => (
          <Card>
            <CardContent class="d-flex flex-column gap-3 px-5 py-4">
              <Show when={resultUrl()}>
                <img
                  style={{ "max-height": "16rem" }}
                  class="mx-auto rounded-4"
                  src={resultUrl()}
                  alt="GIF 预览"
                />
              </Show>
              <p class="m-0 fs-sm">
                {r().width}×{r().height} · {r().frames} 帧 · {fmtSize(r().blob.size)} · 耗时{" "}
                {(r().durationMs / 1000).toFixed(1)} 秒
              </p>
              <div class="d-flex align-items-center gap-3">
                <MotionButton onClick={save}>保存 GIF</MotionButton>
                <Show when={savedName()}>
                  <span class="text-truncate fs-xs fg-2">已保存：{savedName()}</span>
                </Show>
              </div>
            </CardContent>
          </Card>
        )}
      </Show>

      {/* 错误 */}
      <Show when={error()}>
        <div class="alert fg-danger fs-sm" role="alert">
          {error()}
        </div>
      </Show>
    </div>
  );
}
