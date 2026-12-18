import { useEffect, useRef, useState } from "react";
import { MotionButton } from "~/components/motion";
import { Card, CardContent } from "~/components/ui/card";
import { Label } from "~/components/ui/label";
import { InfoTip } from "~/components/InfoTip";
import { Select } from "~/components/ui/select";
import { pickFiles, saveBlob } from "~/lib/files";
import {
  convertImage,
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
  sourceFormat,
  STATE_COLORS,
  STATE_LABELS,
  type ImageInfo,
  type ImageResult,
  type ImgFormat,
  type RowState,
} from "~/lib/img";

interface Row {
  info: ImageInfo;
  state: RowState;
  result: ImageResult | null;
  preview: string;
  error: string;
}

// The Select shows display labels while the page state keeps format ids;
// this table maps a picked label back to its id.
const LABEL_BY_FORMAT: Record<string, string> = Object.fromEntries(
  Object.entries(FORMAT_LABELS).map(([id, label]) => [label, id]),
);

export default function ImageConvTool() {
  const [rows, setRows] = useState<Row[]>([]);
  const [target, setTarget] = useState<ImgFormat>("png");
  const [quality, setQuality] = useState<"high" | "balanced" | "compact">("balanced");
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

  const targetOptions = Object.values(FORMAT_LABELS);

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
      probed.map((info) => {
        const same = sourceFormat(info.file.name, info.format) === target && info.supported;
        return {
          info,
          state: same || !info.supported ? "skipped" : "pending",
          result: null,
          preview: "",
          error: "",
        };
      }),
    );
  }

  // A target change re-evaluates which rows would be same-format skips;
  // the next target is passed in explicitly (state writes are async).
  function patchRowsForTarget(next: ImgFormat) {
    setRows((prev) =>
      prev.map((r) => {
        if (r.state === "converting" || r.state === "done") return r;
        const same = sourceFormat(r.info.file.name, r.info.format) === next && r.info.supported;
        return {
          ...r,
          state: r.info.supported && !same ? "pending" : "skipped",
          error: "",
        };
      }),
    );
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
        const res = await convertImage(
          r.info.file,
          { targetFormat: target, quality },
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
    if (stopRef.current) setNotice("已取消，剩余图片保持待转换");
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
      <Card
        className="dropzone"
        onClick={() => !running && pick()}
        role="button"
      >
        <CardContent className="d-flex flex-column gap-1 px-4 py-4">
          <p className="m-0">
            {rows.length > 0
              ? `已选择 ${rows.length} 张图片，点击可重新选择`
              : "点击选择图片（PNG / JPEG / GIF / WebP / BMP / TIFF，可多选）"}
          </p>
          <p className="m-0 small text-body-secondary">
            转换保持原尺寸原画质规格，完成后逐张另存；调整尺寸请用「图片大小」工具
          </p>
        </CardContent>
      </Card>

      {/* 参数 */}
      {rows.length > 0 && (
        <Card>
          <CardContent className="d-flex flex-column gap-4 px-4 py-4">
            <div className="d-flex flex-wrap align-items-end column-gap-5 row-gap-3">
              <div className="d-flex flex-column gap-1">
                <Label className="small text-body-secondary">目标格式</Label>
                <Select
                  options={targetOptions}
                  value={FORMAT_LABELS[target]}
                  ariaLabel="目标格式"
                  onValueChange={(label) => {
                    const id = LABEL_BY_FORMAT[label];
                    if (!id) return;
                    setTarget(id as ImgFormat);
                    patchRowsForTarget(id as ImgFormat);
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
                  disabled={target !== "jpg" && target !== "webp"}
                  onValueChange={(label) => {
                    setQuality(QUALITY_BY_LABEL[label] ?? "balanced");
                  }}
                />
              </div>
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
                          {r.state === "skipped"
                            ? r.info.skipReason ||
                              `与目标格式相同（${sourceFormat(r.info.file.name, r.info.format).toUpperCase()}）`
                            : r.error}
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
                      alt="转换预览"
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
                  开始转换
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
