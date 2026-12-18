import { lazy, Suspense, type ComponentType } from "react";
import {
  createHashRouter,
  Navigate,
  Outlet,
  RouterProvider,
  useLocation,
  useNavigate,
} from "react-router";
import { Card, CardContent, CardDescription, CardTitle } from "~/components/ui/card";
import { ThemeToggle } from "~/components/ThemeToggle";
import { ENTER, ENTER_VIEW, FadeSwap, MotionButton } from "~/components/motion";

// Tool pages are code-split: each lazy() call becomes its own chunk that
// loads on first visit, keeping the entry bundle to the grid + shell.
const Mp4GifTool = lazy(() => import("~/tools/Mp4Gif"));
const ImageConvTool = lazy(() => import("~/tools/ImageConv"));
const ImageResizeTool = lazy(() => import("~/tools/ImageResize"));
const ImageOptimizeTool = lazy(() => import("~/tools/ImageOptimize"));
const SubConvTool = lazy(() => import("~/tools/SubConv"));
const TelegraphTool = lazy(() => import("~/tools/Telegraph"));
const GhRawTool = lazy(() => import("~/tools/GhRaw"));

type ToolId =
  | "mp4gif"
  | "imgconv"
  | "imgresize"
  | "imgoptimize"
  | "subconv"
  | "telegraph"
  | "ghraw";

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
];

/** Tool id → page component. Registering a tool touches exactly three
 * places: the ToolId union, the TOOLS card list and this view map. */
const TOOL_VIEWS: Record<ToolId, ComponentType> = {
  mp4gif: Mp4GifTool,
  imgconv: ImageConvTool,
  imgresize: ImageResizeTool,
  imgoptimize: ImageOptimizeTool,
  subconv: SubConvTool,
  telegraph: TelegraphTool,
  ghraw: GhRawTool,
};

function HomeGrid() {
  const navigate = useNavigate();
  return (
    <div className={`tool-grid ${ENTER_VIEW}`}>
      {TOOLS.map((t, i) => (
        <Card
          key={t.id}
          className={`tool-card ${ENTER}`}
          // Stagger the entrance per card (reduced-motion kills the delay).
          style={{ animationDelay: `${i * 40}ms` }}
          onClick={() => navigate(`/${t.id}`)}
          role="button"
        >
          <CardContent className="p-4">
            <CardTitle className="fw-medium">{t.name}</CardTitle>
            <CardDescription className="mt-1">{t.desc}</CardDescription>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function ToolPage(props: { id: ToolId }) {
  const Comp = TOOL_VIEWS[props.id];
  // Route components remount on navigation; the keyed div inside FadeSwap
  // replays the enter animation on insertion, and Suspense covers the lazy
  // chunk fetch on first visit.
  return (
    <FadeSwap when={props.id}>
      <Suspense
        fallback={
          <div className="d-flex justify-content-center p-5">
            <span className="text-body-secondary small">加载中…</span>
          </div>
        }
      >
        <Comp />
      </Suspense>
    </FadeSwap>
  );
}

const AppShell = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const tool = TOOLS.find((t) => `/${t.id}` === location.pathname) ?? null;

  return (
    <div className="d-flex flex-column min-vh-100">
      <header className="d-flex align-items-center justify-content-between gap-3 px-4 pb-2 pt-4">
        <div className="d-flex align-items-center gap-3">
          {tool ? (
            <>
              <MotionButton variant="outline-secondary" size="sm" onClick={() => navigate("/")}>
                ← 返回
              </MotionButton>
              <h1 className="m-0 fs-4 fw-semibold">{tool.name}</h1>
            </>
          ) : (
            <h1 className="m-0 fs-4 fw-semibold">M-Tools</h1>
          )}
          <p className="m-0 mt-1 text-body-secondary small">个人工具箱</p>
        </div>
        <ThemeToggle />
      </header>
      <main className="flex-grow-1 px-4 py-4">
        <Outlet />
      </main>
      <footer className="px-4 py-3 small">
        <span className="text-body-secondary">构建于 {__BUILD_DATE__}</span>
      </footer>
    </div>
  );
};

const routes = [
  {
    path: "/",
    element: <AppShell />,
    children: [
      { index: true, element: <HomeGrid /> },
      ...TOOLS.map((t) => ({ path: t.id, element: <ToolPage id={t.id} /> })),
      { path: "*", element: <Navigate to="/" replace /> },
    ],
  },
];

const router = createHashRouter(routes);

export default function App() {
  return <RouterProvider router={router} />;
}
