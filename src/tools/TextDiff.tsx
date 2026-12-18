import { createSignal, For, Show } from "solid-js";
import { diffText, toPatchText, type TextDiffResult } from "~/lib/textdiff";
import { MotionButton } from "~/components/motion";
import { Card, CardContent } from "~/components/ui/card";
import { Label } from "~/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";

type DiffView = "split" | "unified";

export default function TextDiffTool() {
  const [left, setLeft] = createSignal("");
  const [right, setRight] = createSignal("");
  const [ignoreCase, setIgnoreCase] = createSignal(false);
  const [ignoreTrailingWs, setIgnoreTrailingWs] = createSignal(false);
  const [view, setView] = createSignal<DiffView>("split");
  const [result, setResult] = createSignal<TextDiffResult | null>(null);
  const [notice, setNotice] = createSignal("");

  const run = () => {
    setNotice("");
    setResult(
      diffText(left(), right(), {
        ignoreCase: ignoreCase(),
        ignoreTrailingWhitespace: ignoreTrailingWs(),
      }),
    );
  };

  const copyPatch = async () => {
    const r = result();
    if (!r) return;
    try {
      await navigator.clipboard.writeText(toPatchText(r));
      setNotice("已复制 diff 到剪贴板");
    } catch {
      setNotice("复制失败，请手动全选复制");
    }
  };

  const identical = () => {
    const r = result();
    return r !== null && r.additions === 0 && r.deletions === 0;
  };

  return (
    <div class="mx-auto d-flex width-full flex-column gap-5" style={{ "max-width": "72rem" }}>
      <Card>
        <CardContent class="d-flex flex-column gap-3">
          <div class="d-flex flex-wrap flex-items-center gap-3">
            <ToggleGroup
              value={view()}
              onChange={(v) => setView(v as DiffView)}
              size="sm"
              aria-label="视图"
            >
              <ToggleGroupItem value="split">分屏</ToggleGroupItem>
              <ToggleGroupItem value="unified">统一</ToggleGroupItem>
            </ToggleGroup>
            <label class="d-flex cursor-pointer flex-items-center gap-1 text-small">
              <input
                type="checkbox"
                checked={ignoreCase()}
                onChange={(e) => setIgnoreCase(e.currentTarget.checked)}
              />
              忽略大小写
            </label>
            <label class="d-flex cursor-pointer flex-items-center gap-1 text-small">
              <input
                type="checkbox"
                checked={ignoreTrailingWs()}
                onChange={(e) => setIgnoreTrailingWs(e.currentTarget.checked)}
              />
              忽略行尾空白
            </label>
            <MotionButton size="sm" onClick={run} disabled={!left() && !right()}>
              对比
            </MotionButton>
          </div>
          <div class="d-flex flex-wrap gap-3">
            <div class="d-flex flex-1 minw-0 flex-column gap-1" style={{ "min-width": "16rem" }}>
              <Label for="diff-left">原文本</Label>
              <textarea
                id="diff-left"
                class="form-control width-full text-mono text-small"
                style={{ "min-height": "12rem" }}
                placeholder="粘贴原文本…"
                value={left()}
                onInput={(e) => setLeft(e.currentTarget.value)}
                spellcheck="false"
              />
            </div>
            <div class="d-flex flex-1 minw-0 flex-column gap-1" style={{ "min-width": "16rem" }}>
              <Label for="diff-right">新文本</Label>
              <textarea
                id="diff-right"
                class="form-control width-full text-mono text-small"
                style={{ "min-height": "12rem" }}
                placeholder="粘贴新文本…"
                value={right()}
                onInput={(e) => setRight(e.currentTarget.value)}
                spellcheck="false"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <Show when={result()}>
        {(r) => (
          <Card>
            <CardContent class="d-flex flex-column gap-3">
              <div class="d-flex flex-wrap flex-items-center gap-3">
                <span class="text-small text-semibold">
                  <span class="color-fg-success">+{r().additions}</span>{" "}
                  <span class="color-fg-danger">−{r().deletions}</span>
                </span>
                <Show when={identical()}>
                  <span class="text-small color-fg-muted">在当前选项下两份文本没有差异</span>
                </Show>
                <Show when={!identical()}>
                  <MotionButton size="sm" variant="outline" onClick={copyPatch}>
                    复制 diff
                  </MotionButton>
                </Show>
              </div>
              <Show when={notice()}>
                <span class="text-small color-fg-muted">{notice()}</span>
              </Show>
              <Show when={!identical()}>
                <div class="diff-table">
                  <Show
                    when={view() === "split"}
                    fallback={<For each={r().unified}>{unifiedRow}</For>}
                  >
                    <For each={r().split}>{splitRow}</For>
                  </Show>
                </div>
              </Show>
            </CardContent>
          </Card>
        )}
      </Show>
    </div>
  );
}

function splitRow(row: TextDiffResult["split"][number]) {
  return (
    <div class="diff-row diff-row-split">
      <Show
        when={row.left}
        fallback={
          <>
            <span class="diff-num diff-empty"></span>
            <span class="diff-code diff-empty"></span>
          </>
        }
      >
        {(line) => (
          <>
            <span class={{ "diff-num": true, "diff-num-del": row.type !== "equal" }}>
              {line().num}
            </span>
            <span class={{ "diff-code": true, "diff-line-del": row.type !== "equal" }}>
              <Show when={row.type !== "equal"}>
                <span class="diff-sign">-</span>
              </Show>
              <Show when={line().tokens} fallback={line().text}>
                <For each={line().tokens}>
                  {(t) => (t.changed ? <span class="diff-word-del">{t.text}</span> : t.text)}
                </For>
              </Show>
            </span>
          </>
        )}
      </Show>
      <Show
        when={row.right}
        fallback={
          <>
            <span class="diff-num diff-empty"></span>
            <span class="diff-code diff-empty"></span>
          </>
        }
      >
        {(line) => (
          <>
            <span class={{ "diff-num": true, "diff-num-add": row.type !== "equal" }}>
              {line().num}
            </span>
            <span class={{ "diff-code": true, "diff-line-add": row.type !== "equal" }}>
              <Show when={row.type !== "equal"}>
                <span class="diff-sign">+</span>
              </Show>
              <Show when={line().tokens} fallback={line().text}>
                <For each={line().tokens}>
                  {(t) => (t.changed ? <span class="diff-word-add">{t.text}</span> : t.text)}
                </For>
              </Show>
            </span>
          </>
        )}
      </Show>
    </div>
  );
}

function unifiedRow(row: TextDiffResult["unified"][number]) {
  return (
    <Show
      when={row.type !== "hunk" && row.type !== "fold"}
      fallback={
        <div class="diff-row diff-row-unified">
          <span class={row.type === "hunk" ? "diff-hunk" : "diff-fold"}>{row.label}</span>
        </div>
      }
    >
      <div class="diff-row diff-row-unified">
        <span class={{ "diff-num": true, "diff-num-del": row.type === "del" }}>
          {row.oldNum ?? ""}
        </span>
        <span class={{ "diff-num": true, "diff-num-add": row.type === "add" }}>
          {row.newNum ?? ""}
        </span>
        <span
          class={{
            "diff-code": true,
            "diff-line-add": row.type === "add",
            "diff-line-del": row.type === "del",
          }}
        >
          <Show when={row.type !== "equal"}>
            <span class="diff-sign">{row.type === "add" ? "+" : "-"}</span>
          </Show>
          <Show when={row.tokens} fallback={row.text}>
            <For each={row.tokens}>
              {(t) => (
                <Show when={t.changed} fallback={t.text}>
                  <span class={row.type === "add" ? "diff-word-add" : "diff-word-del"}>
                    {t.text}
                  </span>
                </Show>
              )}
            </For>
          </Show>
        </span>
      </div>
    </Show>
  );
}
