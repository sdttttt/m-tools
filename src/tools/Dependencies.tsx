// 第三方依赖 page: two halves, one data flow each. The dependency list
// renders straight from package.json (imported at build time, so the list
// can never drift from the manifest); the license inventory parses
// THIRD-PARTY-NOTICES.md, which vite inlines at build time via ?raw — the
// markdown file stays the single source of truth. Read-only meta page —
// not in the tools grid.

import { For, Show, createMemo, createSignal } from "solid-js";
import { useNavigate } from "@solidjs/router";
import pkg from "../../package.json";
import noticesRaw from "../../THIRD-PARTY-NOTICES.md?raw";
import { MotionButton } from "~/components/motion";
import { Card, CardContent } from "~/components/ui/card";
import { parseNotices, type LicenseText, type OssEntry, type OssGroup } from "~/lib/oss/parse";

const notices = parseNotices(noticesRaw);

const cleanVersion = (spec: string) => spec.replace(/^[\^~>=<\s]+/, "");

// MIT/Apache/BSD get their own hues; weaker copyleft and attribution
// licenses (MPL, CC-BY, anything unrecognized) share the attention color.
function licenseBadgeClass(license: string): string {
  if (license.startsWith("Apache")) return "license-label license-label-success";
  if (license.startsWith("MIT")) return "license-label license-label-accent";
  if (license.startsWith("BSD")) return "license-label";
  return "license-label license-label-attention";
}

function DepGroup(props: { title: string; hint: string; deps: Record<string, string> }) {
  return (
    <div class="d-flex flex-column gap-2">
      <div class="d-flex flex-items-baseline gap-2">
        <h2 class="m-0 f5 text-semibold">{props.title}</h2>
        <span class="Counter">{Object.keys(props.deps).length}</span>
      </div>
      <div class="dep-list d-flex flex-column">
        <For each={Object.entries(props.deps)}>
          {([name, spec]) => (
            <div class="dep-row d-flex flex-items-center flex-justify-between gap-3 py-1">
              <a
                class="text-link text-mono text-small"
                href={`https://www.npmjs.com/package/${name}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                {name}
              </a>
              <span class="text-mono text-small color-fg-muted">{cleanVersion(spec)}</span>
            </div>
          )}
        </For>
      </div>
      <p class="m-0 text-small color-fg-muted">{props.hint}</p>
    </div>
  );
}

function LicenseEntryRow(props: { entry: OssEntry }) {
  return (
    <div class="d-flex flex-column gap-1 py-1">
      <div class="d-flex flex-wrap flex-items-center flex-justify-between gap-x-2">
        <span class="text-mono text-small minw-0" style={{ "word-break": "break-word" }}>
          {props.entry.name}
        </span>
        <span class="d-flex flex-items-center gap-2 minw-0">
          <Show when={props.entry.version}>
            <span
              class="text-mono text-small color-fg-muted"
              style={{ "word-break": "break-word" }}
            >
              {props.entry.version}
            </span>
          </Show>
          <Show when={props.entry.license.length > 0}>
            <span class={licenseBadgeClass(props.entry.license)}>{props.entry.license}</span>
          </Show>
        </span>
      </div>
      <Show when={props.entry.extra}>
        <span class="text-small color-fg-muted" style={{ "word-break": "break-word" }}>
          {props.entry.extra}
        </span>
      </Show>
    </div>
  );
}

function LicenseGroup(props: { group: OssGroup }) {
  return (
    <Card>
      <CardContent class="d-flex flex-column gap-2">
        <div class="d-flex flex-items-baseline gap-2">
          <h3 class="m-0 f5 text-semibold">{props.group.title}</h3>
          <span class="Counter">{props.group.entries.length}</span>
        </div>
        <div class="dep-list d-flex flex-column">
          <For each={props.group.entries}>{(entry) => <LicenseEntryRow entry={entry} />}</For>
        </div>
        <For each={props.group.notes}>
          {(note) => <p class="m-0 text-small color-fg-muted">{note}</p>}
        </For>
      </CardContent>
    </Card>
  );
}

function LicenseTextBlock(props: { text: LicenseText }) {
  return (
    <details class="py-2">
      <summary class="cursor-pointer text-small text-semibold">{props.text.name}</summary>
      <pre
        class="m-0 mt-2 p-3 text-small text-mono color-bg-subtle rounded-1"
        style={{
          "white-space": "pre-wrap",
          "word-break": "break-word",
          "max-height": "24rem",
          overflow: "auto",
        }}
      >
        {props.text.body}
      </pre>
    </details>
  );
}

export default function DependenciesPage() {
  const navigate = useNavigate();
  const [query, setQuery] = createSignal("");

  const filteredGroups = createMemo(() => {
    const q = query().trim().toLowerCase();
    if (q.length === 0) return notices.groups;
    return notices.groups
      .map((group) => ({
        ...group,
        entries: group.entries.filter((entry) =>
          `${entry.name} ${entry.version} ${entry.license} ${entry.extra}`
            .toLowerCase()
            .includes(q),
        ),
        notes: group.notes.filter((note) => note.toLowerCase().includes(q)),
      }))
      .filter((group) => group.entries.length > 0 || group.notes.length > 0);
  });

  const shownCount = createMemo(() =>
    filteredGroups().reduce((sum, group) => sum + group.entries.length, 0),
  );
  const totalCount = createMemo(() =>
    notices.groups.reduce((sum, group) => sum + group.entries.length, 0),
  );

  return (
    <div class="mx-auto d-flex width-full flex-column gap-5" style={{ "max-width": "48rem" }}>
      <div class="d-flex flex-items-center gap-3">
        <MotionButton variant="outline" size="sm" onClick={() => navigate("/")}>
          ← 返回
        </MotionButton>
        <h1 class="m-0 f3 text-semibold">第三方依赖</h1>
      </div>

      <Card>
        <CardContent class="d-flex flex-column gap-4">
          <p class="m-0 text-small color-fg-muted">
            全部工具都在浏览器本地运行，不向任何服务器上传数据。下列为项目直接依赖 （取自
            package.json，自动保持同步）；完整许可清单（含传递依赖与许可全文）见下方。
          </p>
          <DepGroup
            title="运行时依赖"
            hint="打进 dist 产物、随网页分发的依赖。"
            deps={pkg.dependencies}
          />
          <DepGroup
            title="开发与构建依赖"
            hint="类型检查、打包与测试工具链，不进产物。"
            deps={pkg.devDependencies}
          />
        </CardContent>
      </Card>

      <div class="d-flex flex-items-center gap-3">
        <h2 class="m-0 f4 text-semibold">开源许可</h2>
        <span class="Counter">
          {shownCount()}/{totalCount()}
        </span>
        <input
          class="form-control flex-1"
          type="search"
          placeholder="搜索包名 / 版本 / 许可 / 版权…"
          value={query()}
          onInput={(e) => setQuery(e.currentTarget.value)}
          aria-label="搜索许可清单"
        />
      </div>

      <Show
        when={filteredGroups().length > 0}
        fallback={<p class="m-0 text-small color-fg-muted">没有匹配「{query()}」的条目。</p>}
      >
        <For each={filteredGroups()}>{(group) => <LicenseGroup group={group} />}</For>
      </Show>

      <Card>
        <CardContent class="d-flex flex-column gap-2">
          <h3 class="m-0 f5 text-semibold">许可全文</h3>
          <For each={notices.texts}>{(text) => <LicenseTextBlock text={text} />}</For>
          <p class="m-0 text-small color-fg-muted">
            以上内容构建期内嵌自 THIRD-PARTY-NOTICES.md，与仓库文件同源；新增依赖时更新该文件
            即可，本页自动跟随。
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
