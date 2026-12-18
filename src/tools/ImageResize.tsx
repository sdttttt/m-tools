import { useEffect, useRef, useState } from "react";
import { MotionButton } from "~/components/motion";
import { Card, CardContent } from "~/components/ui/card";
import { Label } from "~/components/ui/label";
import { InfoTip } from "~/components/InfoTip";
import { Select } from "~/components/ui/select";
import { TextFieldInput } from "~/components/ui/text-field";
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

// The Select shows display labels while the page state keeps format ids.
const LABEL_BY_FORMAT: Record<string, string> = Object.fromEntries(
  Object.entries(FORMAT_LABELS).map(([id, label]) => [label, id]),
);

export default function ImageResizeTool() {
  const [rows, setRows] = useState<Row[]>([]);
  const [format, setFormat] = useState<ImgFormat>("png");
  const [quality, setQuality] = useState<"high" | "balanced" | "compact">("balanced");
  const [mode, setMode] = useState<Mode>("percent");
  const [percent, setPercent] = useState(100);
  const [width, setWidth] = useState(0);
  const [height, setHeight] = useState(0);
  const [lock, setLock] = useState(true);
  const [running, setRunning] = useState(false);
  const [notice, setNotice] = useState("");
  const stopRef = useRef(false);
  const activeRef = useRef<AbortController | null>(null);
  // Mirror for the unmount cleanup (the [] effect would otherwise capture
  // the initial empty list and leak the previews).
  const rowsRef = useRef<Row[]>([]);
  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);

  // Quality only affects lossy targets (JPEG/WebP); disable the control
  // for lossless ones so the form state matches what resizeImage actually
  // does.
  const qualityDisabled = format !== "jpg" && format !== "webp";

  const firstSupported = (): ProbeRow | undefined =>
    rows.find((r) => r.info.supported && r.info.width > 0)?.info;

  // Output size the current inputs resolve to for the reference image.
  function previewSize(): string {
    const src = firstSupported();
    if (!src) return "—";
    if (mode === "percent") {
      const p = Math.min(Math.max(percent, 1), 400);
      return `${Math.max(1, Math.round((src.width * p) / 100))}×${Math.max(1, Math.round((src.height * p) / 100))}`;
    }
    const w = width;
    const h = height;
    if (w <= 0 && h <= 0) return `${src.width}×${src.height}`;
    if (lock && w <= 0 !== h <= 0) {
      if (w > 0) return `${w}×${Math.max(1, Math.round((src.height * w) / src.width))}`;
      return `${Math.max(1, Math.round((src.width * h) / src.height))}×${h}`;
    }
    if (w > 0 && h > 0) return `${w}×${h}`;
    return `${w > 0 ? w : src.width}×${h > 0 ? h : src.height}`;
  }

  // Preview object URLs must be released or the blobs leak for the
  // lifetime of the page.
  function revokeAll() {
    for (const r of rowsRef.current) {
      if (r.preview) URL.revokeObjectURL(r.preview);
    }
  }
  useEffect(() => {
    return () => revokeAll();
  }, []);

  function updateRow(file: File, patch: (row: Row) => Row) {
    setRows((prev) => prev.map((r) => (r.info.file === file ? patch(r) : r)));
  }

  async function pick() {
    if (running) return;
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
    if (running) return;
    setRunning(true);
    setNotice("");
    stopRef.current = false;
    const controller = new AbortController();
    activeRef.current = controller;
    let anyDone = false;
    for (const r of rows) {
      if (stopRef.current) break;
      if (r.state !== "pending") continue;
      updateRow(r.info.file, (row) => ({ ...row, state: "converting" }));
      try {
        const res = await resizeImage(
          r.info.file,
          {
            targetFormat: format,
            quality,
            mode,
            percent,
            width,
            height,
            lock,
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
        if (isCancelError(e) || stopRef.current) {
          // Canceled mid-image: the row goes back to pending so a rerun
          // picks it up; the loop already stops before the rest.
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
    activeRef.current = null;
    setRunning(false);
    if (stopRef.current) setNotice("已取消，剩余图片保持待处理");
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

  const hasPending = rows.some((r) => r.state === "pending");

  return (
    <div className="mx-auto d-flex w-100 flex-column gap-4" style={{ maxWidth: "42rem" }}>
      {/* 文件选择 */}
      <Card className="dropzone" onClick={() => !running && pick()} role="button">
        <CardContent className="d-flex flex-column gap-1 px-4 py-4">
          <p className="m-0">
            {rows.length > 0
              ? `已选择 ${rows.length} 张图片，点击可重新选择`
              : "点击选择图片（PNG / JPEG / GIF / WebP / BMP / TIFF，可多选）"}
          </p>
          <p className="m-0 small text-body-secondary">
            按设定尺寸输出，完成后逐张另存；只转格式不改尺寸请用「图片格式转换」工具
          </p>
        </CardContent>
      </Card>

      {/* 参数 */}
      {rows.length > 0 && (
        <Card>
          <CardContent className="d-flex flex-column gap-4 px-4 py-4">
            <div className="d-flex flex-wrap align-items-end column-gap-5 row-gap-3">
              <div className="d-flex flex-column gap-1">
                <Label className="small text-body-secondary">输出格式</Label>
                <Select
                  options={Object.values(FORMAT_LABELS)}
                  value={FORMAT_LABELS[format]}
                  ariaLabel="输出格式"
                  onValueChange={(label) => {
                    if (LABEL_BY_FORMAT[label]) setFormat(LABEL_BY_FORMAT[label] as ImgFormat);
                  }}
                />
              </div>
              <div className="d-flex flex-column gap-1">
                <div className="d-flex align-items-center gap-1">
                  <Label className="small text-body-secondary">画质</Label>
                  <InfoTip label="画质说明">
                    画质仅影响 JPEG / WebP 这类有损格式；PNG / GIF / BMP / TIFF
                    是无损格式，画质框不可用。高画质≈92、均衡≈82、紧凑≈62（0-100）
                  </InfoTip>
                </div>
                <Select
                  options={QUALITY_LABELS}
                  value={LABEL_BY_QUALITY[quality]}
                  ariaLabel="画质"
                  disabled={qualityDisabled}
                  onValueChange={(label) => {
                    setQuality(QUALITY_BY_LABEL[label] ?? "balanced");
                  }}
                />
              </div>
            </div>

            {/* 尺寸 */}
            <div className="d-flex flex-column gap-3 border-top pt-3">
              <div className="d-flex flex-wrap align-items-center column-gap-4 row-gap-2">
                <Label className="small text-body-secondary">调整方式</Label>
                <div className="d-flex align-items-center gap-3">
                  <div className="form-check mb-0">
                    <input
                      className="form-check-input"
                      type="radio"
                      name="resize-mode"
                      id="resize-mode-percent"
                      checked={mode === "percent"}
                      onChange={() => setMode("percent")}
                    />
                    <label className="form-check-label" htmlFor="resize-mode-percent">
                      按比例
                    </label>
                  </div>
                  <div className="form-check mb-0">
                    <input
                      className="form-check-input"
                      type="radio"
                      name="resize-mode"
                      id="resize-mode-exact"
                      checked={mode === "exact"}
                      onChange={() => setMode("exact")}
                    />
                    <label className="form-check-label" htmlFor="resize-mode-exact">
                      按尺寸
                    </label>
                  </div>
                </div>
                <span className="small text-body-secondary">
                  参考第 1 张{" "}
                  {firstSupported() ? `${firstSupported()!.width}×${firstSupported()!.height}` : ""}
                  → 输出 {previewSize()}
                </span>
              </div>

              {mode === "percent" ? (
                <div className="d-flex flex-wrap align-items-center gap-3">
                  <TextFieldInput
                    className="w-auto"
                    style={{ width: "6rem" }}
                    type="number"
                    min={1}
                    max={400}
                    value={String(percent)}
                    onChange={(e) =>
                      setPercent(Math.min(400, Math.max(1, parseInt(e.currentTarget.value) || 1)))
                    }
                  />
                  <span className="text-body-secondary">%（1–400，可放大）</span>
                </div>
              ) : (
                <div className="d-flex flex-wrap align-items-end column-gap-5 row-gap-3">
                  <div className="d-flex flex-column gap-1">
                    <Label className="small text-body-secondary">宽度（px）</Label>
                    <TextFieldInput
                      className="w-auto"
                      style={{ width: "7rem" }}
                      type="number"
                      min={0}
                      step={10}
                      value={String(width)}
                      onChange={(e) =>
                        setWidth(Math.max(0, parseInt(e.currentTarget.value) || 0))
                      }
                    />
                  </div>
                  <div className="d-flex flex-column gap-1">
                    <Label className="small text-body-secondary">高度（px）</Label>
                    <TextFieldInput
                      className="w-auto"
                      style={{ width: "7rem" }}
                      type="number"
                      min={0}
                      step={10}
                      value={String(height)}
                      onChange={(e) =>
                        setHeight(Math.max(0, parseInt(e.currentTarget.value) || 0))
                      }
                    />
                  </div>
                  <div className="form-check mb-1">
                    <input
                      className="form-check-input"
                      type="checkbox"
                      id="resize-lock"
                      checked={lock}
                      onChange={(e) => setLock(e.currentTarget.checked)}
                    />
                    <label className="form-check-label" htmlFor="resize-lock">
                      锁定比例
                      <InfoTip label="锁定比例说明">
                        勾选时只填宽或高，另一边按原图比例自动算出（支持放大）；两边都填则完全按输入尺寸输出
                      </InfoTip>
                    </label>
                  </div>
                </div>
              )}
            </div>

            {/* 任务列表 */}
            <div className="d-flex flex-column gap-2 border-top pt-3">
              {rows.map((r, i) => (
                <div key={i} className="d-flex flex-column gap-1 rounded border px-3 py-2">
                  <div className="d-flex align-items-center justify-content-between gap-3">
                    <div className="minw-0">
                      <p className="m-0 text-truncate">
                        {fileName(r.info.file.name)}
                        {r.info.supported && (
                          <span className="ms-2 small text-body-secondary">
                            {r.info.width}×{r.info.height} · {fmtSize(r.info.sizeBytes)}
                            {r.info.hasAlpha ? " · 含透明通道" : ""}
                          </span>
                        )}
                      </p>
                      {r.state === "failed" || r.state === "skipped" ? (
                        <p className="m-0 small text-danger">
                          {r.state === "skipped" ? r.info.skipReason : r.error}
                        </p>
                      ) : (
                        r.state === "done" &&
                        r.result && (
                          <p className="m-0 small text-body-secondary">
                            → {r.result.format.toUpperCase()} · {r.result.width}×{r.result.height} ·{" "}
                            {fmtSize(r.result.sizeBytes)} ·{" "}
                            {(r.result.durationMs / 1000).toFixed(1)} 秒
                          </p>
                        )
                      )}
                    </div>
                    <div className="d-flex flex-shrink-0 align-items-center gap-2">
                      <span className={`small ${STATE_COLORS[r.state]}`}>
                        {STATE_LABELS[r.state]}
                      </span>
                      {r.state === "done" && r.result && (
                        <MotionButton variant="outline-secondary" size="sm" onClick={() => save(r)}>
                          保存到…
                        </MotionButton>
                      )}
                    </div>
                  </div>
                  {r.state === "done" && r.preview && (
                    <img
                      className="align-self-start rounded"
                      style={{ maxHeight: "10rem" }}
                      src={r.preview}
                      alt="调整预览"
                    />
                  )}
                </div>
              ))}
            </div>

            {/* 操作 */}
            <div className="d-flex align-items-center gap-3">
              {running ? (
                <MotionButton
                  variant="outline-secondary"
                  onClick={() => {
                    stopRef.current = true;
                    activeRef.current?.abort();
                  }}
                >
                  取消
                </MotionButton>
              ) : (
                <MotionButton onClick={run} disabled={!hasPending}>
                  开始调整
                </MotionButton>
              )}
              {notice && <span className="text-truncate small text-body-secondary">{notice}</span>}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
