import { useRef, useState } from "react";
import { MotionButton } from "~/components/motion";
import { Card, CardContent } from "~/components/ui/card";
import { InfoTip } from "~/components/InfoTip";
import { pickFiles, saveBlob } from "~/lib/files";
import {
  errText,
  fileName,
  fmtSize,
  IMAGE_PICK_EXTENSIONS,
  IMAGE_PICK_MIME_TYPES,
  isCancelError,
  minName,
  optimizeImage,
  probeAll,
  probeImage,
  STATE_COLORS,
  STATE_LABELS,
  type ImageInfo,
  type OptimizeOutcome,
  type RowState,
} from "~/lib/img";

interface Row {
  info: ImageInfo;
  state: RowState;
  result: OptimizeOutcome | null;
  error: string;
}

export default function ImageOptimizeTool() {
  const [rows, setRows] = useState<Row[]>([]);
  const [running, setRunning] = useState(false);
  const [notice, setNotice] = useState("");
  const stopRef = useRef(false);
  const activeRef = useRef<AbortController | null>(null);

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
    const probed = await probeAll(probeImage, files);
    setRows(
      probed.map((info) => ({
        info,
        state: info.supported ? "pending" : "skipped",
        result: null,
        error: "",
      })),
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
      updateRow(r.info.file, (row) => ({ ...row, state: "optimizing" }));
      try {
        const res = await optimizeImage(r.info.file, controller.signal);
        if (res.skipReason) {
          updateRow(r.info.file, (row) => ({
            ...row,
            state: "skipped",
            error: res.skipReason,
          }));
        } else {
          updateRow(r.info.file, (row) => ({ ...row, state: "done", result: res }));
          if (!res.notNeeded) anyDone = true;
        }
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
    else if (anyDone) setNotice("全部完成，点击各行「保存到…」另存 -min 副本");
  }

  async function save(row: Row) {
    if (!row.result?.blob) return;
    try {
      const used = await saveBlob(row.result.blob, minName(fileName(row.info.file.name)));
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
              : "点击选择图片（PNG / JPEG / TIFF / GIF / WebP，可多选）"}
          </p>
          <p className="m-0 small text-body-secondary">
            像素级无损压缩：精度和尺寸不变，结果另存为 -min 副本，不会更大
            <span className="ms-2 d-inline-flex align-items-center gap-1">
              动图与 BMP 自动跳过
              <InfoTip label="优化说明">
                PNG 走最高压缩并尝试索引色；JPEG 只剥离 EXIF 等元数据，绝不重新编码；TIFF 转 Deflate
                压缩；静态 GIF 重编码；静态 WebP
                转无损格式。压缩后若没有变小，不会产出文件（标「已是最优」）。
              </InfoTip>
            </span>
          </p>
        </CardContent>
      </Card>

      {/* 任务列表 */}
      {rows.length > 0 && (
        <Card>
          <CardContent className="d-flex flex-column gap-2 px-4 py-4">
            {rows.map((r, i) => (
              <div key={i} className="d-flex align-items-center justify-content-between gap-3 rounded border px-3 py-2">
                <div className="minw-0">
                  <p className="m-0 text-truncate">
                    {fileName(r.info.file.name)}
                    {r.info.supported && (
                      <span className="ms-2 small text-body-secondary">
                        {r.info.format.toUpperCase()} · {r.info.width}×{r.info.height} ·{" "}
                        {fmtSize(r.info.sizeBytes)}
                      </span>
                    )}
                  </p>
                  {r.state !== "done" || !r.result ? (
                    (r.state === "failed" || r.state === "skipped") && (
                      <p className="m-0 small text-danger">
                        {r.state === "skipped" ? r.info.skipReason || r.error : r.error}
                      </p>
                    )
                  ) : r.result.notNeeded ? (
                    <p className="m-0 small text-body-secondary">已是最优，无需优化</p>
                  ) : (
                    <p className="m-0 small text-primary">
                      → {fmtSize(r.result.originalBytes)} →{" "}
                      {fmtSize(r.result.optimizedBytes)}（省
                      {Math.max(
                        1,
                        Math.round(
                          (1 - r.result.optimizedBytes / r.result.originalBytes) * 100,
                        ),
                      )}
                      %）
                    </p>
                  )}
                </div>
                <div className="d-flex flex-shrink-0 align-items-center gap-2">
                  <span className={`small ${STATE_COLORS[r.state]}`}>{STATE_LABELS[r.state]}</span>
                  {r.state === "done" && r.result?.blob && (
                    <MotionButton variant="outline-secondary" size="sm" onClick={() => save(r)}>
                      保存到…
                    </MotionButton>
                  )}
                </div>
              </div>
            ))}

            {/* 操作 */}
            <div className="d-flex align-items-center gap-3 border-top pt-3">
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
                  开始优化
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
