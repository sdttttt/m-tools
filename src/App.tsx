import { createMemo, For, lazy, Loading, Show, type Component } from "solid-js";
import {
  createRouter,
  hashHistory,
  useLocation,
  useNavigate,
  type RouteSectionProps,
} from "@solidjs/router";
import { Card, CardContent, CardDescription, CardTitle } from "~/components/ui/card";
import { ThemeToggle } from "~/components/ThemeToggle";
import { GitHubIcon } from "~/components/GitHubIcon";
import { ThreeBarsIcon } from "~/components/ThreeBarsIcon";
import { ENTER, ENTER_VIEW, FadeSwap, MotionButton } from "~/components/motion";
import { layoutMode, setLayoutMode } from "~/lib/layout";

// Tool pages are code-split: each lazy() call becomes its own chunk that
// loads on first visit, keeping the entry bundle to the grid + shell.
const Mp4GifTool = lazy(() => import("~/tools/Mp4Gif"));
const ImageConvTool = lazy(() => import("~/tools/ImageConv"));
const ImageResizeTool = lazy(() => import("~/tools/ImageResize"));
const ImageOptimizeTool = lazy(() => import("~/tools/ImageOptimize"));
const SubConvTool = lazy(() => import("~/tools/SubConv"));
const TelegraphTool = lazy(() => import("~/tools/Telegraph"));
const GhRawTool = lazy(() => import("~/tools/GhRaw"));
const TextDiffTool = lazy(() => import("~/tools/TextDiff"));
const DependenciesPage = lazy(() => import("~/tools/Dependencies"));
const VideoTranscodeTool = lazy(() => import("~/tools/VideoTranscode"));

type ToolId =
  | "mp4gif"
  | "imgconv"
  | "imgresize"
  | "imgoptimize"
  | "subconv"
  | "telegraph"
  | "ghraw"
  | "textdiff"
  | "transcode";

const TOOLS: { id: ToolId; name: string; desc: string }[] = [
  { id: "mp4gif", name: "MP4 → GIF", desc: "视频转 GIF 动图，可裁剪、调帧率与画质" },
  {
    id: "imgconv",
    name: "图片格式转换",
    desc: "PNG / JPEG / GIF / WebP / BMP / TIFF 互转，支持批量",
  },
  {
    id: "imgresize",
    name: "图片大小",
    desc: "按比例或自定义尺寸调整图片大小，可顺带转格式",
  },
  {
    id: "imgoptimize",
    name: "图片质量优化",
    desc: "像素级无损压缩 PNG / JPEG / TIFF / GIF，输出 -min 副本",
  },
  {
    id: "subconv",
    name: "订阅转换",
    desc: "v2ray / Clash / sing-box 订阅互转，本地解析不上传，支持 7 种协议",
  },
  {
    id: "telegraph",
    name: "Telegraph 存图",
    desc: "telegra.ph 文章图片批量下载，经本站代理打包为 ZIP",
  },
  {
    id: "ghraw",
    name: "GitHub Raw 代理",
    desc: "raw / gist / release 直链文件拉取，直连失败自动走本站代理",
  },
  {
    id: "textdiff",
    name: "文本对比",
    desc: "对比两份文本，GitHub 风格 diff，分屏/统一视图与中文按字高亮",
  },
  {
    id: "transcode",
    name: "视频转码",
    desc: "偏门视频转通用 MP4（H.264 / H.265 / AV1），本地处理不上传",
  },
];

/** Tool id → page component. Registering a tool touches exactly three
 * places: the ToolId union, the TOOLS card list and this view map. */
const TOOL_VIEWS: Record<ToolId, Component> = {
  mp4gif: Mp4GifTool,
  imgconv: ImageConvTool,
  imgresize: ImageResizeTool,
  imgoptimize: ImageOptimizeTool,
  subconv: SubConvTool,
  telegraph: TelegraphTool,
  ghraw: GhRawTool,
  textdiff: TextDiffTool,
  transcode: VideoTranscodeTool,
};

function HomeGrid() {
  const navigate = useNavigate();
  return (
    <div class={`tool-grid gap-4 ${ENTER_VIEW}`}>
      <For each={TOOLS}>
        {(t, i) => (
          <Card
            class={`cursor-pointer hover-lift ${ENTER}`}
            style={{ "animation-delay": `${i() * 40}ms` }}
            onClick={() => navigate(`/${t.id}`)}
          >
            <CardContent>
              <CardTitle>{t.name}</CardTitle>
              <CardDescription class="mt-1">{t.desc}</CardDescription>
            </CardContent>
          </Card>
        )}
      </For>
    </div>
  );
}

function ToolPage(props: { id: ToolId }) {
  const Comp = TOOL_VIEWS[props.id];
  // Route components remount on navigation; the keyed <Show> inside
  // FadeSwap replays the enter animation on insertion, and <Loading>
  // covers the lazy chunk fetch on first visit.
  return (
    <FadeSwap when={props.id}>
      <Loading
        fallback={
          <div class="d-flex flex-column flex-items-center gap-3 p-6">
            <GitHubIcon size={32} class="anim-pulse color-fg-muted" />
            <span class="f5 color-fg-muted">
              加载中<span class="AnimatedEllipsis"></span>
            </span>
          </div>
        }
      >
        <Comp />
      </Loading>
    </FadeSwap>
  );
}

/** Unknown hash path: fall back to the grid without polluting history. */
function RedirectToHome() {
  const navigate = useNavigate();
  navigate("/", { replace: true });
  return null;
}

/** Sidebar-mode nav column (lib/layout.ts): flat GitHub-style list over
 * the tools, with the deps meta page as a second group. Highlighting is
 * plain Primer: aria-current="page" on the active entry. */
function AppSidebar(props: { active: string | null }) {
  const navigate = useNavigate();
  const go = (path: string) => (e: MouseEvent) => {
    e.preventDefault();
    navigate(path);
  };
  const item = (id: string, label: string) => (
    <a
      class="app-sidebar-item"
      href={`#/${id}`}
      aria-current={props.active === id ? "page" : undefined}
      onClick={go(`/${id}`)}
    >
      {label}
    </a>
  );
  return (
    <aside class="app-sidebar">
      <nav aria-label="工具导航">
        <div class="app-sidebar-heading">工具</div>
        <For each={TOOLS}>{(t) => item(t.id, t.name)}</For>
        <div class="app-sidebar-heading">其他</div>
        {item("deps", "第三方依赖")}
      </nav>
    </aside>
  );
}

const AppShell: Component<RouteSectionProps> = (props) => {
  const location = useLocation();
  const navigate = useNavigate();
  const tool = createMemo(() => TOOLS.find((t) => `/${t.id}` === location.pathname) ?? null);
  const sidebar = createMemo(() => layoutMode() === "sidebar");
  const active = createMemo(() => {
    if (location.pathname === "/deps") return "deps";
    return tool()?.id ?? null;
  });

  return (
    <div class="d-flex flex-column" style={{ "min-height": "100vh" }}>
      <header class="app-header d-flex flex-items-center flex-justify-between gap-3 px-4 pb-2 pt-3">
        <div class="d-flex flex-items-center gap-3">
          <a
            class="text-link"
            href="https://github.com/sdttttt/m-tools"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="GitHub 仓库"
          >
            <GitHubIcon size={20} />
          </a>
          <Show when={tool()}>
            {(t) => (
              <>
                {/* In sidebar mode the nav column is the navigator. */}
                <Show when={!sidebar()}>
                  <MotionButton variant="outline" size="sm" onClick={() => navigate("/")}>
                    ← 返回
                  </MotionButton>
                </Show>
                <h1 class="m-0 f3 text-semibold">{t().name}</h1>
              </>
            )}
          </Show>
        </div>
        <div class="d-flex flex-items-center gap-2">
          <button
            type="button"
            class="btn btn-icon tooltipped tooltipped-sw"
            aria-pressed={sidebar() ? "true" : "false"}
            aria-label={sidebar() ? "切换为网格布局" : "切换为侧栏布局"}
            onClick={() => setLayoutMode(sidebar() ? "grid" : "sidebar")}
          >
            <ThreeBarsIcon />
          </button>
          <ThemeToggle />
        </div>
      </header>
      <Show when={sidebar()} fallback={<main class="flex-1 px-4 py-3">{props.children}</main>}>
        <div class="app-shell flex-1">
          <AppSidebar active={active()} />
          <main class="app-main px-4 py-3">{props.children}</main>
        </div>
      </Show>
      <footer class="app-footer d-flex flex-items-center flex-justify-between px-4 py-2 text-small">
        <span class="color-fg-muted">Built {__BUILD_DATE__} UTC</span>
        <button type="button" class="text-link" onClick={() => navigate("/deps")}>
          第三方依赖
        </button>
      </footer>
    </div>
  );
};

const routes = [
  {
    path: "/",
    component: AppShell,
    children: [
      { path: "/", component: HomeGrid },
      ...TOOLS.map((t) => ({ path: t.id, component: () => <ToolPage id={t.id} /> })),
      // Meta page (not a tool card): the 第三方依赖 list behind the footer.
      { path: "deps", component: () => <DependenciesPage /> },
      { path: "*rest", component: RedirectToHome },
    ],
  },
];

// explicitLinks: hash links all resolve to pathname "/", so the
// router's automatic aria-current/data-active link claims would mark
// every anchor active; opt into claiming only [link] anchors and keep
// nav state fully authored (aria-current on the sidebar).
const Router = createRouter({ routes, history: hashHistory(), explicitLinks: true });

export default function App() {
  return <Router />;
}
