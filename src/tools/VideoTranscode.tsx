// 视频转码：偏门视频 → 通用 MP4（H.264 / H.265 / AV1）。页面只负责
// 探测展示、参数选择和批量行驱动；管线逻辑在 ~/lib/transcode。

import { createSignal, For, onCleanup, Show } from "solid-js";
import { MotionButton } from "~/components/motion";
import { Card, CardContent } from "~/components/ui/card";
import { InfoTip } from "~/components/InfoTip";
import { Progress } from "~/components/ui/progress";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { downloadBlob, pickFiles, saveBlob } from "~/lib/files";
import {
  describeCodecString,
  isCancelError,
  probeTranscodeCaps,
  probeVideoFile,
  startTranscode,
  TARGET_LABELS,
  TARGET_UNAVAILABLE_HINTS,
  type TranscodeCaps,
  type VideoProbeRow,
} from "~/lib/transcode";
import {
  AUDIO_CODEC_LABELS,
  CONTAINER_LABELS,
  QUALITY_LABELS,
  VIDEO_CODEC_LABELS,
  type EncodeTarget,
  type QualityTier,
} from "~/lib/transcode/types";

interface Row {
  probe: VideoProbeRow;
  state: RowStateLike;
  error: string;
  progress: number | null;
  blob: Blob | null;
  saved: boolean;
}

const PICK_EXTENSIONS = [
  ".mp4",
  ".m4v",
  ".mov",
  ".3gp",
  ".3g2",
  ".avi",
  ".flv",
  ".mkv",
  ".webm",
  ".mpg",
  ".mpeg",
  ".ts",
];

function fmtDuration(us: number): string {
  const s = Math.round(us / 1e6);
  const m = Math.floor(s / 60);
  return m > 0 ? `${m}分${s % 60}秒` : `${s}秒`;
}

function fmtSize(n: number): string {
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1073741824) return `${(n / 1048576).toFixed(1)} MB`;
  return `${(n / 1073741824).toFixed(2)} GB`;
}

function rowSummary(probe: VideoProbeRow): string {
  const v = probe.video;
  if (!v)
    return probe.container
      ? (CONTAINER_LABELS[probe.container as keyof typeof CONTAINER_LABELS] ?? probe.container)
      : "";
  const parts = [
    VIDEO_CODEC_LABELS[v.codec],
    describeCodecString(v.codecString ?? "").trim(),
    `${v.width}×${v.height}`,
  ];
  if (probe.audio) parts.push(AUDIO_CODEC_LABELS[probe.audio.codec]);
  return parts.filter((p) => p.length > 0).join(" · ");
}

export default function VideoTranscodeTool() {
  const [caps, setCaps] = createSignal<TranscodeCaps | null>(null);
  const [rows, setRows] = createSignal<Row[]>([]);
  const [target, setTarget] = createSignal<EncodeTarget>("h264");
  const [quality, setQuality] = createSignal<QualityTier>("balanced");
  const [maxHeight, setMaxHeight] = createSignal<number | undefined>(undefined);
  const [keepAudio, setKeepAudio] = createSignal(true);
  const [running, setRunning] = createSignal(false);
  const [notice, setNotice] = createSignal("");
  let run: { cancel(): void } | null = null;

  void probeTranscodeCaps().then((c) => {
    setCaps(c);
    if (!c.encodeTargets.includes("h264") && c.encodeTargets.length > 0) {
      setTarget(c.encodeTargets[0]!);
    }
  });

  onCleanup(() => run?.cancel());

  const targetAvailable = (t: EncodeTarget): boolean =>
    caps() == null || caps()!.encodeTargets.includes(t);

  function updateRow(probe: VideoProbeRow, patch: (row: Row) => Row) {
    setRows((prev) => prev.map((r) => (r.probe.file === probe.file ? patch(r) : r)));
  }

  function reevaluateRows(list: VideoProbeRow[]): Row[] {
    return list.map((probe) => {
      if (!probe.supported)
        return {
          probe,
          state: "skipped",
          error: probe.skipReason,
          progress: null,
          blob: null,
          saved: false,
        };
      return { probe, state: "pending", error: "", progress: null, blob: null, saved: false };
    });
  }

  async function pick() {
    if (running()) return;
    let files: File[];
    try {
      files = await pickFiles({
        extensions: PICK_EXTENSIONS,
        description: "视频",
        multiple: true,
      });
    } catch (e) {
      if (!isCancelError(e))
        setNotice(`选择文件失败：${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    if (files.length === 0) return;
    setNotice("");
    const probed: VideoProbeRow[] = [];
    for (const file of files) {
      probed.push(await probeVideoFile(file));
    }
    setRows(reevaluateRows(probed));
  }

  function runAll() {
    if (running()) return;
    if (!target()) {
      setNotice("请先选择目标编码格式");
      return;
    }
    const pending = rows().filter((r) => r.state === "pending");
    if (pending.length === 0) return;
    setRunning(true);
    setNotice("");

    void (async () => {
      try {
        for (const row of pending) {
          const probe = row.probe;
          updateRow(probe, (r) => ({ ...r, state: "converting", progress: 0, error: "" }));
          const task = startTranscode(probe.file, options(), (p) => {
            updateRow(probe, (r) => ({ ...r, progress: p.value }));
          });
          run = task;
          try {
            const { blob } = await task.run();
            // 直落下载目录（转码完成时用户激活早已过期，不弹对话框），
            // 行内保留「另存…」走对话框路径。
            downloadBlob(blob, outputName(probe.file.name));
            updateRow(probe, (r) => ({ ...r, state: "done", progress: 100, blob, saved: true }));
          } catch (err) {
            if (isCancelError(err)) {
              updateRow(probe, (r) => ({ ...r, state: "pending", progress: null }));
              break; // 取消即停止后续
            }
            updateRow(probe, (r) => ({
              ...r,
              state: "failed",
              progress: null,
              error: err instanceof Error ? err.message : String(err),
            }));
          } finally {
            run = null;
          }
        }
      } finally {
        setRunning(false);
      }
    })();
  }

  function options() {
    return {
      target: target(),
      quality: quality(),
      maxHeight: maxHeight(),
      keepAudio: keepAudio(),
    };
  }

  function outputName(name: string): string {
    const base = name.split(/[\\/]/).pop() ?? name;
    const dot = base.lastIndexOf(".");
    return `${dot > 0 ? base.slice(0, dot) : base}.mp4`;
  }

  return (
    <div class="mx-auto d-flex width-full flex-column gap-5" style={{ "max-width": "72rem" }}>
      <Card>
        <CardContent class="d-flex flex-column gap-3">
          <div class="d-flex flex-wrap flex-items-center gap-3">
            <ToggleGroup
              value={target()}
              variant="outline"
              onChange={(v) => {
                // Kobalte 在点击已选中项时会取消选择并发 null —— 保持原选项。
                if (v != null) setTarget(v as EncodeTarget);
              }}
              size="sm"
              aria-label="目标编码"
            >
              <For each={(["h264", "h265", "av1"] as EncodeTarget[]).filter(targetAvailable)}>
                {(t) => <ToggleGroupItem value={t}>{TARGET_LABELS[t]}</ToggleGroupItem>}
              </For>
            </ToggleGroup>
            <Show when={caps()}>
              {(c) => (
                <span class="text-small color-fg-muted">
                  <For
                    each={(["h264", "h265", "av1"] as EncodeTarget[]).filter(
                      (t) => !c().encodeTargets.includes(t),
                    )}
                  >
                    {(t) => (
                      <span class="mr-2">
                        {TARGET_LABELS[t]}（不可用：{TARGET_UNAVAILABLE_HINTS[t]}）
                      </span>
                    )}
                  </For>
                </span>
              )}
            </Show>
          </div>
          <div class="d-flex flex-wrap flex-items-center gap-3">
            <label class="d-flex flex-items-center gap-1 text-small">
              画质
              <select
                class="form-select"
                value={quality()}
                onChange={(e) => setQuality(e.currentTarget.value as QualityTier)}
              >
                <For each={Object.entries(QUALITY_LABELS)}>
                  {([value, label]) => <option value={value}>{label}</option>}
                </For>
              </select>
              <InfoTip text="码率按分辨率与帧率自动计算：高画质 0.10 bpp，均衡 0.06，紧凑 0.032（H.264 基准，H.265/AV1 自动下调）" />
            </label>
            <label class="d-flex flex-items-center gap-1 text-small">
              分辨率上限
              <select
                class="form-select"
                value={maxHeight() == null ? "" : String(maxHeight())}
                onChange={(e) =>
                  setMaxHeight(
                    e.currentTarget.value === "" ? undefined : Number(e.currentTarget.value),
                  )
                }
              >
                <option value="">跟随源（只缩不放）</option>
                <option value="2160">4K（2160p）</option>
                <option value="1440">1440p</option>
                <option value="1080">1080p</option>
                <option value="720">720p</option>
              </select>
            </label>
            <label class="d-flex cursor-pointer flex-items-center gap-1 text-small">
              <input
                type="checkbox"
                checked={keepAudio()}
                onChange={(e) => setKeepAudio(e.currentTarget.checked)}
              />
              保留音轨
            </label>
            <MotionButton size="sm" onClick={pick} disabled={running()}>
              选择视频
            </MotionButton>
            <MotionButton
              size="sm"
              onClick={runAll}
              disabled={running() || !rows().some((r) => r.state === "pending")}
            >
              {running() ? "转码中…" : "开始转码"}
            </MotionButton>
            <Show when={running()}>
              <MotionButton
                size="sm"
                variant="danger"
                onClick={() => {
                  run?.cancel();
                }}
              >
                取消
              </MotionButton>
            </Show>
          </div>
          <Show when={notice()}>
            <span class="text-small color-fg-danger">{notice()}</span>
          </Show>
        </CardContent>
      </Card>

      <Show when={rows().length > 0}>
        <Card>
          <CardContent class="d-flex flex-column gap-3">
            <For each={rows()}>
              {(row) => (
                <div class="d-flex flex-column gap-1 border-bottom pb-3">
                  <div class="d-flex flex-wrap flex-items-center gap-2 minw-0">
                    <span class="text-semibold text-truncate">{row.probe.file.name}</span>
                    <span class="text-small color-fg-muted">{fmtSize(row.probe.file.size)}</span>
                    <span class="text-small color-fg-muted flex-1">{rowSummary(row.probe)}</span>
                    <span class={`text-small ${stateClass(row.state)}`}>
                      {stateLabel(row.state)}
                    </span>
                  </div>
                  <Show when={row.probe.supported && row.probe.video}>
                    <span class="text-small color-fg-muted">
                      时长 {fmtDuration(row.probe.durationUs)} · {row.probe.video!.frameCount} 帧
                    </span>
                  </Show>
                  <Show when={row.state === "converting"}>
                    <Progress value={row.progress} aria-label="转码进度" />
                  </Show>
                  <Show when={row.error}>
                    <span class="text-small color-fg-danger">{row.error}</span>
                  </Show>
                  <Show when={row.state === "done" && row.blob}>
                    <div class="d-flex flex-items-center gap-3">
                      <MotionButton
                        size="sm"
                        onClick={async () => {
                          if (!row.blob) return;
                          try {
                            await saveBlob(row.blob, outputName(row.probe.file.name));
                          } catch {
                            // 取消另存不算失败
                          }
                        }}
                      >
                        另存…
                      </MotionButton>
                      <span class="text-small color-fg-muted">已自动保存到下载目录</span>
                    </div>
                  </Show>
                </div>
              )}
            </For>
          </CardContent>
        </Card>
      </Show>
    </div>
  );
}

// 行状态用本地简化四态（探测跳过 / 待处理 / 转码中 / 完成 / 失败），样式
// 复用 Primer 语义色。
type RowStateLike = "pending" | "converting" | "done" | "failed" | "skipped";

function stateLabel(state: RowStateLike): string {
  switch (state) {
    case "pending":
      return "待处理";
    case "converting":
      return "转码中…";
    case "done":
      return "完成";
    case "failed":
      return "失败";
    case "skipped":
      return "跳过";
  }
}

function stateClass(state: RowStateLike): string {
  switch (state) {
    case "done":
      return "color-fg-accent";
    case "failed":
    case "skipped":
      return "color-fg-danger";
    default:
      return "color-fg-muted";
  }
}
