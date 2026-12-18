import { createSignal, For, onCleanup, Show } from "solid-js";
import { MotionButton } from "~/components/motion";
import { Card, CardContent } from "~/components/ui/card";
import { Label } from "~/components/ui/label";
import { InfoTip } from "~/components/InfoTip";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { TextField, TextFieldInput } from "~/components/ui/text-field";
import { pickFiles, saveBlob } from "~/lib/files";
import {
  errText,
  FORMAT_LABELS,
  fileName,
  fmtSize,
  IMAGE_PICK_EXTENSIONS,
  IMAGE_PICK_MIME_TYPES,
  isCancelError,
  LABEL_BY_QUALITY,
  outputName,
  probeAll,
  probeImage,
  QUALITY_BY_LABEL,
  QUALITY_LABELS,
  resizeImage,
  sourceFormat,
  STATE_COLORS,
  STATE_LABELS,
  type ImageInfo,
  type ImageResult,
  type ImgFormat,
  type ProbeRow,
  type RowState,
} from "~/lib/img";

interface Row {
  info: ImageInfo;
  state: RowState;
  result: ImageResult | null;
  preview: string;
  error: string;
}

type Mode = "percent" | "exact";

// Options/value/onChange all live in label-land: Kobalte matches the
// trigger text against the options array, so handing it ids while
// displaying labels breaks the trigger (it would show nothing).
const LABEL_BY_FORMAT: Record<string, string> = Object.fromEntries(
  Object.entries(FORMAT_LABELS).map(([id, label]) => [label, id]),
);

export default function ImageResizeTool() {
  const [rows, setRows] = createSignal<Row[]>([]);
  const [format, setFormat] = createSignal<ImgFormat>("png");
  const [quality, setQuality] = createSignal<"high" | "balanced" | "compact">("balanced");
  const [mode, setMode] = createSignal<Mode>("percent");
  const [percent, setPercent] = createSignal(100);
  const [width, setWidth] = createSignal(0);
  const [height, setHeight] = createSignal(0);
  const [lock, setLock] = createSignal(true);
  const [running, setRunning] = createSignal(false);
  const [notice, setNotice] = createSignal("");
  let stopRequested = false;
  let active: AbortController | null = null;

  // Quality only affects lossy targets (JPEG/WebP); disable the control
  // for lossless ones so the form state matches what resizeImage actually
  // does.
  const qualityDisabled = () => format() !== "jpg" && format() !== "webp";

  const firstSupported = (): ProbeRow | undefined =>
    rows().find((r) => r.info.supported && r.info.width > 0)?.info;

  // Output size the current inputs resolve to for the reference image.
  function previewSize(): string {
    const src = firstSupported();
    if (!src) return "—";
    if (mode() === "percent") {
      const p = Math.min(Math.max(percent(), 1), 400);
      return `${Math.max(1, Math.round((src.width * p) / 100))}×${Math.max(1, Math.round((src.height * p) / 100))}`;
    }
    const w = width();
    const h = height();
    if (w <= 0 && h <= 0) return `${src.width}×${src.height}`;
    if (lock() && w <= 0 !== h <= 0) {
      if (w > 0) return `${w}×${Math.max(1, Math.round((src.height * w) / src.width))}`;
      return `${Math.max(1, Math.round((src.width * h) / src.height))}×${h}`;
    }
    if (w > 0 && h > 0) return `${w}×${h}`;
    return `${w > 0 ? w : src.width}×${h > 0 ? h : src.height}`;
  }

  // Preview object URLs must be released or the blobs leak for the
  // lifetime of the page.
  function revokeAll() {
    for (const r of rows()) {
      if (r.preview) URL.revokeObjectURL(r.preview);
    }
  }
  onCleanup(revokeAll);

  function updateRow(file: File, patch: (row: Row) => Row) {
    setRows((prev) => prev.map((r) => (r.info.file === file ? patch(r) : r)));
  }

  async function pick() {
    if (running()) return;
    let files: File[];
    try {
      files = await pickFiles({
        mimeTypes: IMAGE_PICK_MIME_TYPES,
        extensions: IMAGE_PICK_EXTENSIONS,
        description: "图片",
        multiple: true,
      });
    } catch (e) {
      // The picker dialog reports cancellation as an AbortError.
      if (!isCancelError(e)) setNotice(`选择文件失败：${errText(e)}`);
      return;
    }
    if (files.length === 0) return;
    setNotice("");
    revokeAll();
    const probed = await probeAll(probeImage, files);
    setRows(
      probed.map((info) => ({
        info,
        state: info.supported ? "pending" : "skipped",
        result: null,
        preview: "",
        error: "",
      })),
    );
    const first = probed.find((i) => i.supported && i.width > 0);
    if (first) {
      // Default output format: keep each image's own format; the select
      // label pair below just tracks the reference image's format.
      setFormat(sourceFormat(first.file.name, first.format) as ImgFormat);
      setWidth(first.width);
      setHeight(first.height);
    }
  }

  async function run() {
    if (running()) return;
    setRunning(true);
    setNotice("");
    stopRequested = false;
    const controller = new AbortController();
    active = controller;
    let anyDone = false;
    for (const r of rows()) {
      if (stopRequested) break;
      if (r.state !== "pending") continue;
      updateRow(r.info.file, (row) => ({ ...row, state: "converting" }));
      try {
        const res = await resizeImage(
          r.info.file,
          {
            targetFormat: format(),
            quality: quality(),
            mode: mode(),
            percent: percent(),
            width: width(),
            height: height(),
            lock: lock(),
          },
          controller.signal,
        );
        const preview = URL.createObjectURL(res.blob);
        updateRow(r.info.file, (row) => {
          if (row.preview) URL.revokeObjectURL(row.preview);
          return { ...row, state: "done", result: res, preview };
        });
        anyDone = true;
      } catch (e) {
        if (isCancelError(e) || stopRequested) {
          // Canceled mid-image: the row goes back to pending so a rerun
          // picks it up; the loop below already stops before the rest.
          updateRow(r.info.file, (row) => ({ ...row, state: "pending" }));
          break;
        }
        updateRow(r.info.file, (row) => ({
          ...row,
          state: "failed",
          error: errText(e),
        }));
      }
    }
    active = null;
    setRunning(false);
    if (stopRequested) setNotice("已取消，剩余图片保持待处理");
    else if (anyDone) setNotice("全部完成，点击各行「保存到…」另存结果");
  }

  async function save(row: Row) {
    if (!row.result) return;
    const name = outputName(fileName(row.info.file.name), row.result.format);
    try {
      const used = await saveBlob(row.result.blob, name);
      if (used) setNotice(`已另存为 ${used}`);
    } catch (e) {
      setNotice(`保存失败：${errText(e)}`);
    }
  }

  const hasPending = () => rows().some((r) => r.state === "pending");

  return (
    <div class="mx-auto d-flex w-100 flex-column gap-5" style={{ "max-width": "42rem" }}>
      {/* 文件选择 */}
      <Card class="cursor-pointer dropzone" onClick={() => !running() && pick()}>
        <CardContent class="d-flex flex-column gap-1 px-6 py-5">
          <p class="m-0 fs-sm">
            {rows().length > 0
              ? `已选择 ${rows().length} 张图片，点击可重新选择`
              : "点击选择图片（PNG / JPEG / GIF / WebP / BMP / TIFF，可多选）"}
          </p>
          <p class="m-0 fs-xs fg-2">
            按设定尺寸输出，完成后逐张另存；只转格式不改尺寸请用「图片格式转换」工具
          </p>
        </CardContent>
      </Card>

      {/* 参数 */}
      <Show when={rows().length > 0}>
        <Card>
          <CardContent class="d-flex flex-column gap-4 px-5 py-4">
            <div class="d-flex flex-wrap align-items-end column-gap-6 row-gap-3">
              <div class="d-flex flex-column gap-1">
                <Label class="fs-xs fg-2">输出格式</Label>
                <Select
                  options={Object.values(FORMAT_LABELS)}
                  value={FORMAT_LABELS[format()]}
                  onChange={(label) => {
                    if (label && LABEL_BY_FORMAT[label])
                      setFormat(LABEL_BY_FORMAT[label] as ImgFormat);
                  }}
                  itemComponent={(props) => (
                    <SelectItem item={props.item}>{props.item.rawValue}</SelectItem>
                  )}
                >
                  <SelectTrigger style={{ width: "11rem" }} aria-label="输出格式">
                    <SelectValue<string>>{(state) => state.selectedOption()}</SelectValue>
                  </SelectTrigger>
                  <SelectContent />
                </Select>
              </div>
              <div class="d-flex flex-column gap-1">
                <div class="d-flex align-items-center gap-1">
                  <Label class="fs-xs fg-2">画质</Label>
                  <InfoTip label="画质说明">
                    画质仅影响 JPEG / WebP 这类有损格式；PNG / GIF / BMP / TIFF
                    是无损格式，画质框不可用。高画质≈92、均衡≈82、紧凑≈62（0-100）
                  </InfoTip>
                </div>
                <Select
                  options={[...QUALITY_LABELS]}
                  value={LABEL_BY_QUALITY[quality()]}
                  disabled={qualityDisabled()}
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

            {/* 尺寸 */}
            <div class="d-flex flex-column gap-3 border-top pt-3">
              <div class="d-flex flex-wrap align-items-center column-gap-4 row-gap-2">
                <Label class="fs-xs fg-2">调整方式</Label>
                <div class="d-flex align-items-center gap-3 fs-sm">
                  <label class="d-flex cursor-pointer align-items-center gap-1">
                    <input
                      type="radio"
                      name="resize-mode"
                      checked={mode() === "percent"}
                      onChange={() => setMode("percent")}
                    />
                    按比例
                  </label>
                  <label class="d-flex cursor-pointer align-items-center gap-1">
                    <input
                      type="radio"
                      name="resize-mode"
                      checked={mode() === "exact"}
                      onChange={() => setMode("exact")}
                    />
                    按尺寸
                  </label>
                </div>
                <span class="fs-xs fg-2">
                  参考第 1 张{" "}
                  {firstSupported() ? `${firstSupported()!.width}×${firstSupported()!.height}` : ""}
                  → 输出 {previewSize()}
                </span>
              </div>

              <Show
                when={mode() === "percent"}
                fallback={
                  <div class="d-flex flex-wrap align-items-end column-gap-6 row-gap-3">
                    <div class="d-flex flex-column gap-1">
                      <Label class="fs-xs fg-2">宽度（px）</Label>
                      <TextField
                        value={String(width())}
                        onChange={(v: string) => setWidth(Math.max(0, parseInt(v) || 0))}
                      >
                        <TextFieldInput style={{ width: "7rem" }} type="number" min={0} step={10} />
                      </TextField>
                    </div>
                    <div class="d-flex flex-column gap-1">
                      <Label class="fs-xs fg-2">高度（px）</Label>
                      <TextField
                        value={String(height())}
                        onChange={(v: string) => setHeight(Math.max(0, parseInt(v) || 0))}
                      >
                        <TextFieldInput style={{ width: "7rem" }} type="number" min={0} step={10} />
                      </TextField>
                    </div>
                    <label class="d-flex cursor-pointer align-items-center gap-1 pb-1 fs-sm">
                      <input
                        type="checkbox"
                        checked={lock()}
                        onChange={(e) => setLock(e.currentTarget.checked)}
                      />
                      锁定比例
                      <InfoTip label="锁定比例说明">
                        勾选时只填宽或高，另一边按原图比例自动算出（支持放大）；两边都填则完全按输入尺寸输出
                      </InfoTip>
                    </label>
                  </div>
                }
              >
                <div class="d-flex flex-wrap align-items-center gap-3">
                  <TextField
                    value={String(percent())}
                    onChange={(v: string) =>
                      setPercent(Math.min(400, Math.max(1, parseInt(v) || 1)))
                    }
                  >
                    <TextFieldInput style={{ width: "6rem" }} type="number" min={1} max={400} />
                  </TextField>
                  <span class="fs-sm fg-2">%（1–400，可放大）</span>
                </div>
              </Show>
            </div>

            {/* 任务列表 */}
            <div class="d-flex flex-column gap-2 border-top pt-3">
              <For each={rows()}>
                {(r) => (
                  <div class="d-flex flex-column gap-1 rounded-4 border px-3 py-2">
                    <div class="d-flex align-items-center justify-content-between gap-3">
                      <div class="minw-0">
                        <p class="m-0 text-truncate fs-sm">
                          {fileName(r.info.file.name)}
                          {r.info.supported && (
                            <span class="ms-2 fs-xs fg-2">
                              {r.info.width}×{r.info.height} · {fmtSize(r.info.sizeBytes)}
                              {r.info.hasAlpha ? " · 含透明通道" : ""}
                            </span>
                          )}
                        </p>
                        <Show
                          when={r.state === "failed" || r.state === "skipped"}
                          fallback={
                            <Show when={r.state === "done" && r.result}>
                              {(res) => (
                                <p class="m-0 fs-xs fg-2">
                                  → {res().format.toUpperCase()} · {res().width}×{res().height} ·{" "}
                                  {fmtSize(res().sizeBytes)} ·{" "}
                                  {(res().durationMs / 1000).toFixed(1)} 秒
                                </p>
                              )}
                            </Show>
                          }
                        >
                          <p class="m-0 fs-xs fg-danger">
                            {r.state === "skipped" ? r.info.skipReason : r.error}
                          </p>
                        </Show>
                      </div>
                      <div class="d-flex flex-shrink-0 items-center gap-2">
                        <span class={`fs-xs ${STATE_COLORS[r.state]}`}>
                          {STATE_LABELS[r.state]}
                        </span>
                        <Show when={r.state === "done" && r.result}>
                          <MotionButton variant="outline" size="sm" onClick={() => save(r)}>
                            保存到…
                          </MotionButton>
                        </Show>
                      </div>
                    </div>
                    <Show when={r.state === "done" && r.preview}>
                      <img
                        style={{ "max-height": "10rem" }}
                        class="align-self-start rounded-4"
                        src={r.preview}
                        alt="调整预览"
                      />
                    </Show>
                  </div>
                )}
              </For>
            </div>

            {/* 操作 */}
            <div class="d-flex align-items-center gap-3">
              <Show
                when={!running()}
                fallback={
                  <MotionButton
                    variant="outline"
                    onClick={() => {
                      stopRequested = true;
                      active?.abort();
                    }}
                  >
                    取消
                  </MotionButton>
                }
              >
                <MotionButton onClick={run} disabled={!hasPending()}>
                  开始调整
                </MotionButton>
              </Show>
              <Show when={notice()}>
                <span class="text-truncate fs-sm fg-2">{notice()}</span>
              </Show>
            </div>
          </CardContent>
        </Card>
      </Show>
    </div>
  );
}
