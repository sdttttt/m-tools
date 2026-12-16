import { createSignal, For, Show } from "solid-js";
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
import { TextField, TextFieldInput } from "~/components/ui/text-field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";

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
  const [url, setUrl] = createSignal("");
  const [input, setInput] = createSignal("");
  const [from, setFrom] = createSignal("auto");
  const [to, setTo] = createSignal("clash");
  const [busy, setBusy] = createSignal(false);
  const [result, setResult] = createSignal<ConvertView | null>(null);
  const [error, setError] = createSignal("");
  const [notice, setNotice] = createSignal("");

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
    const u = url().trim();
    if (!u || busy()) return;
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
    if (busy()) return;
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
    if (busy()) return;
    if (!input().trim()) {
      setError("请先粘贴订阅内容、上传订阅文件或拉取订阅");
      return;
    }
    setError("");
    setNotice("");
    setResult(null);
    try {
      setResult(buildView(convertSubscription(input(), from(), to()), input(), from(), to()));
    } catch (e) {
      setError(errMsg(e));
    }
  }

  async function copyOutput() {
    const r = result();
    if (!r) return;
    try {
      await navigator.clipboard.writeText(r.output);
      setNotice("已复制到剪贴板");
    } catch {
      setError("复制失败，请手动全选复制");
    }
  }

  async function save() {
    const r = result();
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
    const r = result();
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
    <div class="mx-auto flex w-full max-w-3xl flex-col gap-5">
      {/* 输入 */}
      <Card>
        <CardContent class="flex flex-col gap-4 px-5 py-4">
          <div class="flex items-end gap-3">
            <TextField class="flex-1" value={url()} onChange={(v: string) => setUrl(v)}>
              <Label class="text-xs text-muted-foreground">订阅地址</Label>
              <TextFieldInput
                type="text"
                placeholder="https://example.com/subscribe?token=…"
                autocomplete="off"
                spellcheck="false"
              />
            </TextField>
            <MotionButton variant="outline" onClick={fetchSub} disabled={busy() || !url().trim()}>
              拉取
            </MotionButton>
          </div>
          <div class="flex items-center justify-between gap-3">
            <Label class="text-xs text-muted-foreground">
              订阅内容（粘贴分享链接、base64 订阅包、Clash YAML 或 sing-box JSON）
            </Label>
            <MotionButton
              variant="outline"
              size="sm"
              class="shrink-0"
              onClick={uploadSub}
              disabled={busy()}
            >
              上传订阅文件
            </MotionButton>
          </div>
          <textarea
            class="min-h-36 w-full resize-y rounded-md border border-input bg-transparent px-3 py-2 font-mono text-xs focus:outline-none focus:ring-1 focus:ring-ring"
            value={input()}
            onInput={(e) => setInput(e.currentTarget.value)}
            spellcheck="false"
          />
          <div class="flex flex-wrap items-end gap-x-6 gap-y-3">
            <div class="flex flex-col gap-1">
              <Label class="text-xs text-muted-foreground">源格式</Label>
              <Select
                options={Object.values(FROM_LABELS)}
                value={labelOf(FROM_LABELS, from())}
                onChange={(label) => {
                  if (label) setFrom(idOf(FROM_LABELS, label));
                }}
                itemComponent={(props) => (
                  <SelectItem item={props.item}>{props.item.rawValue}</SelectItem>
                )}
              >
                <SelectTrigger class="w-40" aria-label="源格式">
                  <SelectValue<string>>{(state) => state.selectedOption()}</SelectValue>
                </SelectTrigger>
                <SelectContent />
              </Select>
            </div>
            <div class="flex flex-col gap-1">
              <Label class="text-xs text-muted-foreground">目标格式</Label>
              <Select
                options={Object.values(TO_LABELS)}
                value={labelOf(TO_LABELS, to())}
                onChange={(label) => {
                  if (label) setTo(idOf(TO_LABELS, label));
                }}
                itemComponent={(props) => (
                  <SelectItem item={props.item}>{props.item.rawValue}</SelectItem>
                )}
              >
                <SelectTrigger class="w-48" aria-label="目标格式">
                  <SelectValue<string>>{(state) => state.selectedOption()}</SelectValue>
                </SelectTrigger>
                <SelectContent />
              </Select>
            </div>
            <MotionButton onClick={convert} disabled={busy()}>
              转换
            </MotionButton>
          </div>
          <Show when={error()}>
            <p class="m-0 text-xs text-destructive">{error()}</p>
          </Show>
        </CardContent>
      </Card>

      {/* 输出 */}
      <Show when={result()}>
        {(r) => (
          <Card>
            <CardContent class="flex flex-col gap-3 px-5 py-4">
              <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <span>
                  识别为 {labelOf(FROM_LABELS, r().fromId)} · 共 {r().total} 个节点，转出{" "}
                  {r().converted} 个
                </span>
                <Show when={r().skipped.length > 0}>
                  <span class="text-destructive">跳过 {r().skipped.length} 个</span>
                </Show>
                <Show when={r().stats}>
                  <span>{r().stats}</span>
                </Show>
              </div>
              <textarea
                class="min-h-52 w-full resize-y rounded-md border border-input bg-transparent px-3 py-2 font-mono text-xs focus:outline-none focus:ring-1 focus:ring-ring"
                readonly
                value={r().output}
                spellcheck="false"
              />
              <div class="flex flex-col gap-1">
                <Label class="text-xs text-muted-foreground">节点名称（{namesLabel(r())}）</Label>
                <div class="flex items-start gap-2">
                  <textarea
                    class="h-16 min-h-16 w-full resize-y rounded-md border border-input bg-transparent px-3 py-2 font-mono text-xs focus:outline-none focus:ring-1 focus:ring-ring"
                    readonly
                    value={namesText(r())}
                    spellcheck="false"
                  />
                  <MotionButton variant="outline" size="sm" class="shrink-0" onClick={copyNames}>
                    复制
                  </MotionButton>
                </div>
              </div>
              <div class="flex items-center gap-3">
                <MotionButton variant="outline" size="sm" onClick={copyOutput}>
                  复制
                </MotionButton>
                <MotionButton variant="outline" size="sm" onClick={save}>
                  保存到…
                </MotionButton>
                <Show when={notice()}>
                  <span class="truncate text-xs text-muted-foreground">{notice()}</span>
                </Show>
              </div>
              <Show when={r().skipped.length > 0}>
                <div class="flex flex-col gap-1 border-t pt-3">
                  <For each={r().skipped}>
                    {(s) => (
                      <p class="m-0 text-xs">
                        <span class="text-destructive">{s.name}</span>
                        <span class="text-muted-foreground"> — {s.reason}</span>
                      </p>
                    )}
                  </For>
                </div>
              </Show>
            </CardContent>
          </Card>
        )}
      </Show>
    </div>
  );
}
