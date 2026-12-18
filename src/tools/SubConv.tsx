import { useState } from "react";
import {
  convertSubscription,
  fetchSubscription,
  parseSubscription,
  sniffSubscription,
  type SubConvertResult,
  type SubFormat,
  type SubSkipped,
} from "~/lib/subconv";
import { pickFiles, saveBlob } from "~/lib/files";
import { MotionButton } from "~/components/motion";
import { Card, CardContent } from "~/components/ui/card";
import { Label } from "~/components/ui/label";
import { TextFieldInput } from "~/components/ui/text-field";
import { Select } from "~/components/ui/select";

const FROM_LABELS: Record<string, string> = {
  auto: "自动识别",
  v2ray: "v2ray 订阅",
  clash: "Clash 订阅",
  singbox: "sing-box 订阅",
};
const TO_LABELS: Record<string, string> = {
  v2ray: "v2ray 订阅",
  clash: "Clash 订阅 (YAML)",
  singbox: "sing-box 订阅 (JSON)",
};
const DEFAULT_NAMES: Record<string, string> = {
  v2ray: "subscription.txt",
  clash: "subscription.yaml",
  singbox: "subscription.json",
};

const PROTOCOL_LABELS: Record<string, string> = {
  vless: "VLESS",
  vmess: "VMess",
  trojan: "Trojan",
  shadowsocks: "Shadowsocks",
  hysteria2: "Hysteria2",
  tuic: "TUIC",
  anytls: "AnyTLS",
};

/** One conversion as shown on the page: the impl result plus the summary
 * fields the old IPC result used to carry, derived locally. */
interface ConvertView {
  output: string;
  nodeNames: string[];
  skipped: SubSkipped[];
  /** Effective source format: the sniffed one when the user chose auto. */
  fromId: string;
  toId: string;
  /** Input entries accounted for: converted nodes plus skipped ones. */
  total: number;
  converted: number;
  /** Per-protocol summary line, empty when the tally is unavailable. */
  stats: string;
}

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

const isSubFormat = (s: string): s is SubFormat =>
  s === "v2ray" || s === "clash" || s === "singbox";

export default function SubConvTool() {
  const [url, setUrl] = useState("");
  const [input, setInput] = useState("");
  const [from, setFrom] = useState("auto");
  const [to, setTo] = useState("clash");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ConvertView | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const labelOf = (labels: Record<string, string>, id: string) => labels[id] ?? id;
  const idOf = (labels: Record<string, string>, label: string) =>
    Object.entries(labels).find(([, l]) => l === label)?.[0] ?? "";

  /** Enriches a fresh conversion result with the page's summary view:
   * source format sniffed when "auto", totals read off the result's own
   * accounting, and a best-effort per-protocol tally (one extra parse of
   * the same text convert just parsed — never fatal). */
  function buildView(
    res: SubConvertResult,
    text: string,
    fromRaw: string,
    toRaw: string,
  ): ConvertView {
    // "auto" (or anything unexpected) resolves through the sniffer, the
    // same way convertSubscription resolves it internally.
    const fromId: SubFormat =
      fromRaw !== "auto" && isSubFormat(fromRaw) ? fromRaw : (sniffSubscription(text) ?? "v2ray");
    const converted = res.nodeNames.length;
    const counts: Record<string, number> = {};
    try {
      for (const n of parseSubscription(text, fromId).nodes) {
        counts[n.protocol] = (counts[n.protocol] ?? 0) + 1;
      }
    } catch {
      // The stats line is decorative; the conversion itself already succeeded.
    }
    const stats = Object.entries(counts)
      .filter(([, n]) => n > 0)
      .map(([p, n]) => `${PROTOCOL_LABELS[p] ?? p} ×${n}`)
      .join("、");
    return {
      ...res,
      fromId,
      toId: toRaw,
      total: converted + res.skipped.length,
      converted,
      stats,
    };
  }

  async function fetchSub() {
    const u = url.trim();
    if (!u || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      // CORS / timeout failures already arrive as ready-to-show guidance.
      const res = await fetchSubscription(u);
      setInput(res.body);
      setResult(null);
      setNotice("已拉取订阅内容，可直接转换");
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  /** Upload entry: one subscription file, its text lands in the input box
   * exactly like a successful pull. Cancelling the picker is silent. */
  async function uploadSub() {
    if (busy) return;
    setError("");
    setNotice("");
    try {
      const picked = await pickFiles({ description: "订阅文件" });
      const file = picked[0];
      if (!file) return;
      const text = await file.text();
      setInput(text);
      setResult(null);
      setNotice(`已读取 ${file.name}，可直接转换`);
    } catch (e) {
      // Both picker backends report cancel as an AbortError.
      if (e instanceof DOMException && e.name === "AbortError") return;
      setError(errMsg(e));
    }
  }

  /** The web convert runs synchronously on this tick — no await needed. */
  function convert() {
    if (busy) return;
    if (!input.trim()) {
      setError("请先粘贴订阅内容、上传订阅文件或拉取订阅");
      return;
    }
    setError("");
    setNotice("");
    setResult(null);
    try {
      setResult(buildView(convertSubscription(input, from, to), input, from, to));
    } catch (e) {
      setError(errMsg(e));
    }
  }

  async function copyOutput() {
    const r = result;
    if (!r) return;
    try {
      await navigator.clipboard.writeText(r.output);
      setNotice("已复制到剪贴板");
    } catch {
      setError("复制失败，请手动全选复制");
    }
  }

  async function save() {
    const r = result;
    if (!r) return;
    try {
      const blob = new Blob([r.output], { type: "text/plain;charset=utf-8" });
      const name = await saveBlob(blob, DEFAULT_NAMES[r.toId] ?? "subscription.txt");
      // null means the user closed the save dialog — not a failure.
      if (name) setNotice(`已保存为 ${name}`);
    } catch (e) {
      setError(errMsg(e));
    }
  }

  async function copyNames() {
    const r = result;
    if (!r) return;
    try {
      await navigator.clipboard.writeText(namesText(r));
      setNotice("节点名称已复制");
    } catch {
      setError("复制失败，请手动全选复制");
    }
  }

  // Names ride along in the output's own data language: a YAML array for
  // clash targets, JSON otherwise. Double-quoted scalars keep YAML honest
  // about names full of special characters.
  const namesText = (r: ConvertView) =>
    r.toId === "clash"
      ? r.nodeNames.map((n) => `- ${JSON.stringify(n)}`).join("\n")
      : JSON.stringify(r.nodeNames);
  const namesLabel = (r: ConvertView) => (r.toId === "clash" ? "YAML 数组" : "JSON 数组");

  return (
    <div className="mx-auto d-flex w-100 flex-column gap-4" style={{ maxWidth: "48rem" }}>
      {/* 输入 */}
      <Card>
        <CardContent className="d-flex flex-column gap-4 px-4 py-4">
          <div className="d-flex align-items-end gap-3">
            <div className="d-flex flex-column gap-1 flex-grow-1">
              <Label className="small text-body-secondary">订阅地址</Label>
              <TextFieldInput
                type="text"
                placeholder="https://example.com/subscribe?token=…"
                autoComplete="off"
                spellCheck={false}
                value={url}
                onChange={(e) => setUrl(e.currentTarget.value)}
              />
            </div>
            <MotionButton
              variant="outline-secondary"
              onClick={fetchSub}
              disabled={busy || !url.trim()}
            >
              拉取
            </MotionButton>
          </div>
          <div className="d-flex align-items-center justify-content-between gap-3">
            <Label className="small text-body-secondary">
              订阅内容（粘贴分享链接、base64 订阅包、Clash YAML 或 sing-box JSON）
            </Label>
            <MotionButton
              variant="outline-secondary"
              size="sm"
              className="flex-shrink-0"
              onClick={uploadSub}
              disabled={busy}
            >
              上传订阅文件
            </MotionButton>
          </div>
          <textarea
            className="form-control font-monospace"
            style={{ minHeight: "9rem", fontSize: "0.8rem" }}
            value={input}
            onChange={(e) => setInput(e.currentTarget.value)}
            spellCheck={false}
          />
          <div className="d-flex flex-wrap align-items-end column-gap-5 row-gap-3">
            <div className="d-flex flex-column gap-1">
              <Label className="small text-body-secondary">源格式</Label>
              <Select
                options={Object.values(FROM_LABELS)}
                value={labelOf(FROM_LABELS, from)}
                ariaLabel="源格式"
                onValueChange={(label) => {
                  setFrom(idOf(FROM_LABELS, label));
                }}
              />
            </div>
            <div className="d-flex flex-column gap-1">
              <Label className="small text-body-secondary">目标格式</Label>
              <Select
                options={Object.values(TO_LABELS)}
                value={labelOf(TO_LABELS, to)}
                ariaLabel="目标格式"
                onValueChange={(label) => {
                  setTo(idOf(TO_LABELS, label));
                }}
              />
            </div>
            <MotionButton onClick={convert} disabled={busy}>
              转换
            </MotionButton>
          </div>
          {error && <p className="m-0 small text-danger">{error}</p>}
        </CardContent>
      </Card>

      {/* 输出 */}
      {result && (
        <Card>
          <CardContent className="d-flex flex-column gap-3 px-4 py-4">
            <div className="d-flex flex-wrap align-items-center column-gap-4 row-gap-1 small text-body-secondary">
              <span>
                识别为 {labelOf(FROM_LABELS, result.fromId)} · 共 {result.total} 个节点，转出{" "}
                {result.converted} 个
              </span>
              {result.skipped.length > 0 && (
                <span className="text-danger">跳过 {result.skipped.length} 个</span>
              )}
              {result.stats && <span>{result.stats}</span>}
            </div>
            <textarea
              className="form-control font-monospace"
              style={{ minHeight: "13rem", fontSize: "0.8rem" }}
              readOnly
              value={result.output}
              spellCheck={false}
            />
            <div className="d-flex flex-column gap-1">
              <Label className="small text-body-secondary">节点名称（{namesLabel(result)}）</Label>
              <div className="d-flex align-items-start gap-2">
                <textarea
                  className="form-control font-monospace"
                  style={{ height: "4rem", minHeight: "4rem", fontSize: "0.8rem" }}
                  readOnly
                  value={namesText(result)}
                  spellCheck={false}
                />
                <MotionButton
                  variant="outline-secondary"
                  size="sm"
                  className="flex-shrink-0"
                  onClick={copyNames}
                >
                  复制
                </MotionButton>
              </div>
            </div>
            <div className="d-flex align-items-center gap-3">
              <MotionButton variant="outline-secondary" size="sm" onClick={copyOutput}>
                复制
              </MotionButton>
              <MotionButton variant="outline-secondary" size="sm" onClick={save}>
                保存到…
              </MotionButton>
              {notice && <span className="text-truncate small text-body-secondary">{notice}</span>}
            </div>
            {result.skipped.length > 0 && (
              <div className="d-flex flex-column gap-1 border-top pt-3">
                {result.skipped.map((s, i) => (
                  <p key={i} className="m-0 small">
                    <span className="text-danger">{s.name}</span>
                    <span className="text-body-secondary"> — {s.reason}</span>
                  </p>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
