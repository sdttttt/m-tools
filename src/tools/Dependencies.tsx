// 第三方依赖 page: renders the project's direct dependencies straight
// from package.json (imported at build time, so the list can never
// drift from the manifest). Read-only meta page — not in the tools grid.

import { For } from "solid-js";
import { useNavigate } from "@solidjs/router";
import pkg from "../../package.json";
import { MotionButton } from "~/components/motion";
import { Card, CardContent } from "~/components/ui/card";

const cleanVersion = (spec: string) => spec.replace(/^[\^~>=<\s]+/, "");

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

export default function DependenciesPage() {
  const navigate = useNavigate();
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
            package.json，自动保持同步）；许可与版权全文见仓库根的 THIRD-PARTY-NOTICES.md。
          </p>
          <DepGroup
            title="运行时依赖"
            hint="打进 dist 产物、随网页与桌面应用分发的依赖。"
            deps={pkg.dependencies}
          />
          <DepGroup
            title="开发与构建依赖"
            hint="类型检查、打包与测试工具链，不进产物。"
            deps={pkg.devDependencies}
          />
        </CardContent>
      </Card>
    </div>
  );
}
