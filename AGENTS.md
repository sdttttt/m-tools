# AGENTS.md — M-Tools

## 项目定位

个人工具箱，**纯 Web 应用**：全部工具逻辑在浏览器本地运行（不上传任何数据），网页版部署在
GitHub Pages（master push 自动部署）。同一份前端产物由 **MyGo 壳**（webview 模式）打包成
macOS / Windows 桌面应用——**Go 侧只有窗口装配，没有任何业务逻辑**，不做 IPC 服务。
功能以"日常高频小工具"为单位逐步增加（功能清单由用户安排，不要擅自增加业务功能）。

## 技术栈（不要替换）

| 层            | 选型                                                                                    | 说明                                                                                                         |
| ------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| 桌面壳        | [MyGO](https://github.com/egoist/mygo)（`github.com/egoist/mygo`）**只用 webview 模式** | 仅窗口装配（`desktop/main.go`），无 `BindAs`、无 IPC                                                         |
| 前端框架      | SolidJS 2 + TypeScript（`@solidjs/web` 2 承载 DOM JSX/渲染）                            | 网页与桌面 webview 共用同一份 `dist`                                                                         |
| 包管理        | bun                                                                                     | 前端依赖一律 `bun add`，不用 npm/pnpm/yarn                                                                   |
| 构建器        | vite（+ `@solidjs/vite-plugin`）                                                        | `base: "./"`（Pages 子路径与内嵌 dist 双兼容）                                                               |
| 路由          | `@solidjs/router` 2（`createRouter` + `hashHistory`）                                   | hash 路由：`#/`=网格、`#/<toolId>`=工具页；无 `<A>`/`<Navigate>` 组件，导航走 `useNavigate`                  |
| 组件库        | [solid-ui](https://www.solid-ui.com)（Kobalte 2 headless 行为）+ **Primer CSS 样式层**  | Kobalte 只管行为/a11y，视觉全部走 Primer 类（`@primer/css@22.3.4`，锁精确版本，只取编译产物 CSS）            |
| Lint / 格式化 | oxlint / oxfmt                                                                          | 不引入 eslint / prettier / biome                                                                             |
| 单元测试      | vitest（`bun run test`，environment node）                                              | 只测纯逻辑（解析器/编码器/字节操作）；浏览器 API 靠 dev 人工验证                                             |
| 视频 demux    | `mp4box`（BSD-3-Clause）                                                                | MP4/MOV/M4V 容器；**选库红线：进产物的依赖无 copyleft（禁 GPL/AGPL/MPL/EPL），mediabunny 因 MPL-2.0 被排除** |
| 视频解码      | 浏览器 WebCodecs（`VideoDecoder` 硬解）                                                 | 不用 ffmpeg.wasm（体积与 GPL 问题；Pages 也无 COOP/COEP）                                                    |
| GIF 编码      | `gifenc` + `image-q`（量化 + sierra2_4a 抖动）                                          | image-q 的 sierra2_4a 与原 ffmpeg 桌面版抖动同款                                                             |
| 图像缩放      | `pica`（Lanczos3）                                                                      | 质量 ≥ 原桌面版的 CatmullRom                                                                                 |
| 无损 WebP/PNG | `@jsquash/webp`、`@jsquash/png`（现成 WASM：libwebp / Rust png crate）                  | 只在纯 JS 无解处用 WASM（见决策规则）；不自研 Rust 工具链                                                    |

## 架构与数据流

```
┌─ 浏览器（GitHub Pages）或 webview（桌面壳）────────────────┐
│ SolidJS (src/)                                             │
│  tools/*.tsx ──▶ lib/<工具域名>/ 纯 TS 实现                 │
│  lib/files.ts ── browser-fs-access（选文件/保存/下载降级）   │
│  解码：浏览器原生 + mp4box + utif + fast-png                │
│  编码：canvas.toBlob + gifenc + @jsquash WASM + 自写编码器   │
└────────────────────────────────────────────────────────────┘
   无后端、无 IPC、无上传；文件选择用 <input>/File System Access，
   保存用 saveBlob（Chromium 对话框 / 其他浏览器下载）
```

- 前端不 import `mygo-runtime`（桌面壳只在 mygo build 时内嵌 dist；`mygo-runtime` 仍在依赖里
  仅因历史遗留，新代码禁止引入）。
- 版本号唯一来源 `mygo.config.ts` 的 `version`；`app.go` 的 `Version` 常量与之同步（CI 检查
  一致性）。网页页脚显示构建日期：vite 构建时注入 `__BUILD_DATE__`（UTC，`YYYY-MM-DD`）。

## 目录结构

前端直接住在仓库根（无 webview/ 包装）；Go 壳在 desktop/。

```
m-tools/
├── desktop/main.go       # MyGo 桌面壳：窗口装配（title/尺寸/背景色/StateKey），保持薄
├── app.go                # 根包 mtools：AppName/Version 元数据（版本与 mygo.config.ts 同步）
├── go.mod                # 仅 mygo + 间接依赖；业务 Go 模块已全部移除
├── mygo.config.ts        # MyGo 唯一配置（main=desktop/devUrl/devCommand/buildCommand/frontendDist=dist）
├── package.json          # 前端 manifest：mygo 编排脚本 + 前端依赖（worker/ 部署工具链单独一份）
├── bun.lock              # 前端单一 lock（worker/ 部署工具链有自己的 package.json + lock）
├── index.html            # 前端入口 HTML
├── vite.config.ts        # base "./" + __BUILD_DATE__ define + solid 插件 + ~ 别名
├── vitest.config.ts      # node 环境、~ 别名；只收 src/**/*.test.ts
├── tsconfig.json         # strict；jsx preserve；paths ~/* → src
├── ui.config.json        # solidui-cli 配置（别名 ~/components/ui、~/lib/utils）
├── .oxfmtrc.json         # oxfmt 配置（忽略 dist/build）
├── public/icon.png       # 网页 favicon；resources/icon.png 是桌面包图标的 mygo 约定
├── resources/icon.png    # 桌面 app bundle 图标（mygo build 约定路径）
├── src/                  # ⭐ 前端源码
│   ├── index.tsx         # render(App)；import index.css
│   ├── App.tsx           # 路由外壳：TOOL_VIEWS 注册表 + hash 路由（#/ 网格、#/<id> 工具页）+ 页头页脚
│   ├── env.d.ts          # __BUILD_DATE__ 声明
│   ├── tools/            # 各工具页面（Mp4Gif.tsx / ImageConv.tsx / ImageResize.tsx /
│   │                     #   ImageOptimize.tsx / SubConv.tsx / Telegraph.tsx / GhRaw.tsx /
│   │                     #   TextDiff.tsx / Dependencies.tsx 元页面）
│   ├── components/       # ThemeToggle / TrimTimeline / InfoTip / motion；ui/ 是 registry 复制件
│   ├── lib/
│   │   ├── files.ts      # 共享：pickFiles（选文件）/ saveBlob（保存；返回实际文件名，取消返回 null）
│   │   ├── theme.ts      # 主题唯一来源（light|dark|system，localStorage + matchMedia）
│   │   ├── img.ts        # 图片工具页共享表（格式/画质标签、probeAll、行状态）
│   │   ├── utils.ts      # cn()
│   │   ├── subconv/      # ⭐ 订阅转换（自研 TS 移植）：node 中间表示 + parse-uri/clash/singbox
│   │   │                 #   + emit 同三向 + detect + convert + fetch（CORS 引导）+ base64/url 工具
│   │   ├── telegraph/    # ⭐ Telegraph 存图：parse（正则提取 article 内 img/video，接受 /file/ 与
│   │   │                 #   外链图床任意 http(s) 源）+ archive（串行走代理下载 + fflate level-0 ZIP
│   │   │                 #   + article.html 存档，宽位编号命名）
│   │   ├── ghraw/        # ⭐ GitHub Raw 拉取：url（域名门禁：raw/gist 全路径 + github.com
│   │   │                 #   仅 releases/download 路径）+ fetch（直连→代理两级降级，15s 只管
│   │   │                 #   建连/响应头、512MB 上限，字节进度；直连超时也降级——黑洞连接靠代理救）
│   │   ├── img/          # ⭐ 图片管线：probe（魔数+头解析）/decode/pipeline（convert/resize）/
│   │   │                 #   optimize（各格式无损策略）/resize（pica）/pixel/encoders/
│   │   │                 #   （png-palette/bmp/tiff/gif/jpeg）+ jpegmeta（JPEG 剥段）
│   │   └── media/        # ⭐ 视频→GIF：demux（mp4box 抽样本）/probe（WebCodecs 能力探测）/
│   │                     #   thumbnails（胶片帧）/gif（convert/preview 主管线）/palette（全局调色板
│   │                     #   + image-q sierra2_4a 抖动）/task（单任务互斥 + AbortController）/types
│   ├── types/            # 无类型 npm 包的最小声明（gifenc.d.ts / utif.d.ts 等）
│   └── index.css         # 唯一 CSS：primer 引入 + 字体/selection/动效 + Kobalte 桥接 + 补缺工具类 + trim 时间轴
├── .github/workflows/
│   ├── ci.yml            # test（版本一致性/gofmt/go vet+build+test/mygo vet/worker tsc/前端
│   │                     #   format/lint/typecheck/test）→ build（darwin universal / windows amd64
│   │                     #   安装包）→ release（tag 触发）
│   └── pages.yml         # master push → build:web → deploy GitHub Pages
├── worker/               # ⭐ 订阅 / Telegraph / GitHub Raw 拉取代理（Cloudflare Worker，自选部署）：
│                         #   worker.ts（TS 入口，workers-types 类型）+ cloudflare.config.ts（仅路由
│                         #   api-fetch.sdttttt.online/api/fetch*；2026-12 自 wrangler 迁移，
│                         #   `cf deploy` 部署）+ package.json（cf/wrangler/typescript 部署工具链，
│                         #   自带 lock）+ README（部署/防护）；部署在子域 api-fetch.sdttttt.online；
│                         #   浏览器头 + Origin 白名单 + 每 IP 限流 + 512MB 流式转发
└── THIRD-PARTY-NOTICES.md
```

布局规则：前端源码只进 `src/`（配置文件在根）；Go 只剩 `desktop/main.go` + 根 `app.go`；
新增工具的实现放 `src/lib/<工具域名>/`，页面放 `src/tools/`。历史包袱：`webview/src/mygo.ts`
生成物已删除，禁止再生成或引入。

## 常用命令

| 命令                                                | 作用                                                     |
| --------------------------------------------------- | -------------------------------------------------------- |
| `bun run dev`                                       | 桌面开发：vite dev server + MyGo 应用窗口（热更新）      |
| `bun run dev:web`                                   | 纯前端 dev server（浏览器调试，`http://localhost:5173`） |
| `bun run test`                                      | vitest 单元测试（纯逻辑）                                |
| `bun run build:web`                                 | 前端产物 `dist/`（Pages 与桌面共用）                     |
| `bun run typecheck` / `lint` / `format`             | 前端检查（tsc / oxlint / oxfmt，作用于 src/ 与配置）     |
| `go vet ./...` / `go build ./...` / `go test ./...` | Go 壳检查（只剩 desktop/ 与根包）                        |
| `bunx mygo vet .`                                   | MyGo 静态检查（窗口 goroutine 捕获等）                   |
| `cd worker && bun run typecheck`                    | Worker TS 类型检查（tsc + workers-types）                |
| `cd worker && bunx cf deploy`                       | 部署拉取代理 Worker（首次先 `bunx cf auth login`）       |
| `bun run build`                                     | `mygo build` 打包桌面应用到 `build/`                     |

## 开发约定

### 前端（src/）

- 组件文件 PascalCase（`Foo.tsx`），入口/工具文件小写；纯逻辑模块按域目录拆文件。
- **路由**（`App.tsx`，hash 路由）：`#/` 工具网格、`#/<toolId>` 工具页，未知路径重定向回
  网格。新工具注册改四处：`ToolId` 联合类型、`TOOLS` 卡片列表、`TOOL_VIEWS` 视图映射、
  组件 import——路由表由 `TOOLS.map` 程序化生成，不需要单独写。导航一律 `useNavigate`；
  router 2 是 data-router 风格，没有 `<A>`/`<Navigate>` 组件。
- SolidJS 响应式红线：不要解构 props、不要用对象展开丢失响应性、粒度用 signal/memo。
  **Solid 2 staged writes**：信号写入在下一个微任务才提交，写后立刻读同一信号拿到旧值——
  需要立即观察新值的地方（如 `theme.ts` 的 applyTheme）把值作参数显式传递，或用 `flush()`。
- **样式一律 Primer CSS 类**（`@primer/css@22.3.4`，只取编译产物 `dist/primer.css`，无 JS）。
  视觉基准是 GitHub 官方风格：正文 14px、控件 32px。语义色 `color-fg-muted`/`color-fg-accent`/
  `color-fg-danger`、弱表面 `color-bg-subtle`、浮层走 `--overlay-bgColor` token（暗色自动分层）；
  按钮 = `.btn` + 变体（`btn-primary`/`btn-danger`/`btn-invisible`/`btn-link`，裸 `.btn` 即中性
  灰描边）；标题 `f3`/`f4` + `text-semibold`，小字 `text-small`。布局 flex 工具是 Primer 命名：
  `flex-items-*`/`flex-justify-*`（不是 align-items-_/justify-content-_）。间距刻度 4/8/16/24/32
  （p-3=16px）；页面里保留的 `gap-*` 是 index.css 按旧节奏（4/6/8/12/16/20）补的 shim。
  Primer 没有的少数场景落在 `index.css` 小清单里：`gap-*/gap-x-*/gap-y-*`、`.opacity-50`、
  `.text-truncate`、`.select-none`、`.hover-lift`、`.btn-icon`、`.menu`（select 浮层）、
  `.tool-grid`（auto-fill 网格）、`.dropzone`（虚线选文件卡）、`.cursor-help/.cursor-pointer`、
  `.minw-0`/`.tnum`、入场动画 `enter-card/enter-view`、`.btn-press`、Kobalte 桥接规则、原生
  控件 `color-scheme` 映射（Primer 只为 auto 模式映射，显式模式要自己挂）、`.trim-*` 裁剪时间轴。
  单选/复选框用原生控件（v22 删了 `.form-radio`，`.form-checkbox` 是挂 label 的类），靠
  `color-scheme` 跟主题。
- Kobalte 表单注意：`TextField` 的 `value`/`onChange` 挂在 **Root** 上（onChange 收字符串）；
  `Select` 要传 `itemComponent` 且 `<SelectContent />` 必须渲染；`ToggleGroup` 单选 value 是
  字符串；`Select` 的 options/value/onChange 必须同域且选项字符串与 value **逐字相等**（任何
  展示性修饰都会让 Kobalte 匹配失败）——需要额外信息用 InfoTip 或页面文案。
- **Tooltip 是 CSS-only**：Primer `.tooltipped`（方向类 + 内容写在 `aria-label` 里），气泡是
  触发元素自己的 ::after，没有浮层可偏移；边角用 `tooltipped-align-*` 防裁切。`InfoTip` 收
  `text` prop（同一串给 aria-label 与气泡），长文案加 `tooltipped-multiline`。
- 组件来自 solid-ui registry：`bunx solidui-cli add <name>`（Windows/bun 下 CLI 有 bug，绕过
  方式：抓 `https://www.solid-ui.com/registry/ui/<name>.json`，把 `files[].content` 落盘到
  `src/components/ui/` 并把 `~/registry/ui` 改写为 `~/components/ui`）。
- **主题机制**：`lib/theme.ts` 唯一来源，`light|dark|system` 持久化 localStorage(`mtools-theme`)，
  默认跟随系统，解析结果写成 `<html data-color-mode>` + `data-light-theme="light"` /
  `data-dark-theme="dark"`（Primer 的调色板挂这套属性）。
  桌面窗口背景色是 `desktop/main.go` 里的 CSS `light-dark()` 常量（自动跟系统），不再有 IPC
  同步。
- **文件交互统一走 `lib/files.ts`**：选文件 `pickFiles({ mimeTypes, extensions, multiple })`
  （取消抛 AbortError，页面静默）；保存 `saveBlob(blob, defaultName)`（Chromium 真对话框返回
  用户实际输入的文件名，其他浏览器落下载目录；取消返回 null——页面不要把 null 当失败）。
  打开文件夹没有 Web 等价物，不做。
- **预览图用 objectURL**（`URL.createObjectURL`），替换/清理时必须 `revokeObjectURL`；dataURL
  只用于小体积固定产物（如胶片缩略图 dataURL 喂 TrimTimeline）。
- 批量处理 = 页面逐行串行循环（失败不阻塞、取消即停止发起下一张），行状态六态见
  `lib/img.ts` 的 `RowState`。
- 必须同时适配浅色/深色。

### Go 壳（desktop/）

- 只做窗口装配（`mygo.App.WhenReady` + `mygo.NewWindow`）；**不新增任何 `BindAs`/业务逻辑**——
  业务一律写前端。
- 窗口 `BackgroundColor` 用 CSS `light-dark(#ffffff, #0d1117)`（与 Primer 的画布色对齐），由
  系统外观自动选择，防启动闪白/闪黑。
- 服务方法/doc comment/json tag 等旧约定随 IPC 层一起移除。

### 代码风格

- 提交前：`bun run format` + `bun run lint` + `bun run typecheck` + `bun run test`；
  Go 用 gofmt（`gofmt -w`）。
- 生成物：根 `bun.lock` 正常提交；`dist/`、`build/` 进 .gitignore。
- 依赖纪律：新增进 bundle 的依赖必须无 copyleft（GPL / AGPL / MPL / EPL 一律排除），确认后把
  版权行补进 `THIRD-PARTY-NOTICES.md`（构建期依赖单独小节）。缺类型的包在 `src/types/*.d.ts`
  写最小声明。

## 功能实现边界（前端能力决策）

1. **浏览器原生优先**：解码 PNG/JPEG/GIF/WebP/BMP 用 `createImageBitmap`，编码 jpg/png/webp
   （有损）用 `canvas.toBlob`，缩放 pica——零新依赖。
2. **纯 TS 字节操作**：格式嗅探、JPEG 剥段、PNG chunk 组装、BMP/TIFF 编码器、订阅解析——
   全部自研 TS（对照历史 Go 实现移植，测试做 oracle）。
3. **WASM 只补纯 JS 无解的缺口**（现成 npm 包优先，不自建 Rust 工具链）：无损 WebP 编码
   （`@jsquash/webp`）、高压缩 PNG 重编码（`@jsquash/png`）。新需求先找现成包并过许可红线，
   再谈自研。
4. **OS 能力不做**：打开文件夹、原生窗口主题同步、主机信息、任意路径写盘——浏览器安全模型
   没有等价物，UI 上隐藏相应控件。
5. **浏览器能力探测优于 UA 嗅探**：视频编码支持用 `VideoDecoder.isConfigSupported`，保存能力
   用 browser-fs-access 的特性检测。

## MP4 → GIF 工具要点（lib/media + tools/Mp4Gif.tsx）

- **管线**（对照原 ffmpeg 两遍 palettegen/paletteuse 的浏览器等价）：
  1. `mp4box.js` demux（File → appendBuffer 分块；onReady 取轨道 duration/timescale/codec/尺寸）
  2. `VideoDecoder.isConfigSupported` 运行时探测（codec string + description）；HEVC/AV1 按平台
  3. 第一遍按 trim 范围 + 目标 fps 抽帧（onSamples 按 cts 时间戳选最近帧）→ OffscreenCanvas
     缩放（不放大）→ 采样帧构建全局调色板
  4. 第二遍逐帧 `image-q` applyPalette + sierra2_4a 抖动 → `gifenc` writeFrame（delay 按目标 fps）
- **容器支持矩阵：MP4 / MOV / M4V**（mp4box.js 的 ISO-BMFF 系；WebM/MKV/AVI 不支持，probe 抛
  中文错误；WebM/MKV 需要引入 BSD/MIT 许可的 EBML demuxer 才能恢复）。
- **进度语义**：`stage: "palette"` 0..30 / `stage: "encode"` 30..100（沿用原事件权重）；页面经
  `convertToGif` 的 `onProgress` 参数接收（无全局事件）。
- **单任务互斥**（`lib/media/task.ts`）：同一时刻只允许一个 convert/preview/thumbnails 任务，
  `cancelMediaTask()` 中止当前任务（AbortController → 关 decoder → 释放帧）；取消异常是
  `DOMException name === "AbortError"`，页面据此静默。
- **片段预览**：`previewClip`（前 3 秒、宽 ≤320、fps ≤15、质量沿用所选）出 blob，页面转
  objectURL 展示；裁剪或参数变化后旧预览失效。
- **胶片时间轴**：`components/TrimTimeline.tsx` 不变（props 仍吃 string[] 图像 URL）；
  `videoThumbnails(file, 12, 160)` 出 JPEG dataURL，失败帧给空串占位。
- **已知边界**：AVI/WebM/MKV 不支持；HEVC/AV1 逐浏览器（探测后明确中文报错）；node 测试只
  覆盖纯逻辑（钳制/进度映射/采样选择），浏览器集成靠 `bun run dev` 人工验证。

## 图片工具要点（lib/img + tools/Image*.tsx）

- 共享管线（`lib/img/pipeline.ts`）：probe → decode →（resize）→（alpha 合白）→ encode →
  Blob。**全部内存进行，无临时文件**；保存动作归页面（`saveBlob`），不再有"输出写原图旁"。
- **probe**（`probe.ts`）：魔数嗅探 + 只解头的尺寸/hasAlpha（PNG IHDR、JPEG SOF 扫描、GIF 头、
  WebP VP8/VP8L/VP8X、BMP、TIFF IFD）；**永不 reject**——不可识别/读不了的源返回
  `supported=false` + 中文 `skipReason`（页面标"跳过"）。
- **convert/resize**：`createImageBitmap` 解码（BMP/GIF/WebP 原生，动 GIF 取首帧 = 语义不变；
  EXIF 方向按浏览器默认摆正——与旧桌面版"不处理 EXIF"不同，属有意改进）+ `pica`（Lanczos3）
  - canvas 8bit 管线；16bit 源在此路径降为 8bit（已知限制）。`resolveSize` 的比例/锁比例推导
    语义与旧版一致（有测试）。画质 high=92 / balanced=82 / compact=62 只影响 jpg/webp。
- **optimize**（`optimize.ts`，像素级无损，产物 ≥ 源 → `notNeeded`，绝不修改源）：
  - JPEG：字节级剥 APPn/COM 段（`jpegmeta.ts`，零解码零编码，DQT/SOS 熵编码原样保留）；
    无段可剥 → notNeeded
  - PNG：`fast-png` 解码保 16bit → 唯一色 ≤256 且 alpha 只取全透/不透 → 自写索引色 PNG
    （`encoders/png-palette.ts`：IHDR bit-depth 8 + PLTE + tRNS + IDAT，fflate deflate，
    CRC32 自写）+ 逐像素 16bit 等值校验，失败回退 `@jsquash/png` 全色重编码；APNG（字节扫
    `acTL`）跳过
  - TIFF：8bit 走 utif 解码 + 自写 Deflate TIFF（`encoders/tiff.ts`，zlibSync——TIFF
    Compression=8 规范即 zlib 流）；16bit 源 skip（"暂不支持 16 位 TIFF"）
  - GIF：gifuct-js 判帧数（多帧跳过），单帧用原 palette + gifenc 重编码（透明保留）
  - WebP：动画位按 payload 首字节 `data[20]&0x02` 判（修正了旧 Go 实现误判静态 VP8X 的 bug）；
    静态走 `@jsquash/webp` decode + lossless encode
  - BMP：整格式跳过（无压缩空间）
- **WebP 恒可用**：浏览器原生解码 + toBlob 有损编码全支持；无损分支走 WASM。没有构建变体。
- 编码器自写部分（`encoders/`）是纯字节逻辑，vitest 全覆盖；canvas 管线靠人工验证。
- 超大图注意浏览器 canvas 尺寸上限（约 16384px/边），超限抛中文可读错误。

## 订阅转换要点（lib/subconv + tools/SubConv.tsx）

- **全自研 TS 实现**（对照 Go 版逐语义移植，65 个 vitest 用例做过与原 Go 源的交叉验证；
  Go 源已删除，测试就是 oracle）。7 协议：vless（含 Reality）/ vmess / trojan / ss（SIP002）/
  hysteria2 / tuic / anytls；三格式（v2ray base64 链接 / Clash YAML / sing-box JSON）各自
  parse 成 `Node` 中间表示、各自 emit，无直连路径。
- **产品形态：裸节点表**——Clash 输出只有 `proxies:`，sing-box 输出只有 `outbounds` 数组，
  v2ray 输出 base64 包裹的逐行链接；不支持项逐节点进 `skipped`（含原因），不静默丢弃。
- `convertSubscription(text, from, to)`（from 支持 `auto` → detect）；`sniffSubscription`
  空/纯空白返回 `null`（旧 Go 版回退 v2ray，此处收窄——页面自行提示）。
- **拉取**（`fetch.ts`，两级降级）：15s `AbortSignal.timeout`、流式读取 16MB 封顶、仅
  http/https、非 200 抛中文状态错误。① 先直连（带 CORS 头的订阅站零依赖直用）；② CORS
  拦截（TypeError）→ 走**代理** `api-fetch.sdttttt.online/api/fetch`（Cloudflare Worker，
  `worker/`，自选部署；与站点同一可注册域，凭据只经用户自己的账号，绝不使用公共代理）；
  ③ 两者皆失败 → 引导粘贴/上传。Worker 只接受浏览器请求头（`Sec-Fetch-Site` /
  `Sec-Fetch-Mode` / `Sec-Fetch-Dest` + `Origin` 白名单）校验通过的 `GET /api/fetch`，
  目标限公网域名 + 80/443，按 `CF-Connecting-IP` 每 60 秒 600 次限流；路由只挂
  `/api/fetch*`，未知路径不进 Worker——防开放代理与扫描滥用。
- 输出 nodeNames 供快速复制；结果卡统计（总数 = 节点 + 跳过）在页面本地推导。
- YAML 用 js-yaml@5；base64 自写 TextEncoder 版（非 latin1 安全，标准 + URL-safe 字母表）；
  JSON 用原生（对象插入序保序）。

## Telegraph 存图要点（lib/telegraph + tools/Telegraph.tsx）

- **流程**：Worker 代理拉文章页 → 正则提取 `<article>` 内媒体（`<img src>`、`<video src>`、
  `<video><source src>`；相对 `/file/` 路径按页面 URL 绝对化，**外链图床的绝对 URL 原样
  接受**——bot 生成的文章普遍如此）→ 串行逐张经代理下载 → fflate `zipSync(level: 0)`
  （图片已压缩，store 不重复压缩）+ `article.html` 原文存档 → `saveBlob(slug.zip)`。
- **队列**（`lib/telegraph/queue.ts`，页面接线渲染行列表）：输入的 URL **入队**而非直接
  下载；pump 循环严格串行（任何时刻只有一个请求在途，测试锁定），一篇结束自动接下一篇。
  `skipCurrent` 跳过当前篇继续队列；`cancelAll` 清空队列并中止当前（done/failed 行保留为
  历史）；失败不阻塞队列；活动条目（queued/downloading）按 URL 去重；条目带自增 `id`
  （快照浅拷贝间稳定，自动保存记账与同 URL 重入队都靠它）。
- **自动保存**：条目转 `done` 后页面自动 `downloadBlob`（`lib/files.ts`，`a[download]`
  直落下载目录）再 `markSaved`（转 `saved` 并释放 blob）。不走 File System Access 另存
  对话框——`showSaveFilePicker` 需要即时 user activation，下载完成时早已过期，必然
  NotAllowedError；行内保留「另存 ZIP」按钮走 `saveBlob` 对话框路径（可换位置改名）。
- **命名**：条目按文章顺序宽位编号（`01.jpg`…，总数 ≥100 时自动升为 3 位）；**ZIP 名取
  页面文章标题**（og:title 优先——Telegraph 保留的是干净标题，其次 `<title>` 剥
  " – Telegraph" 后缀；HTML 实体解码；Windows 非法字符消毒 + 200 字节截断），页面无
  可用标题时回退 URL slug（decode + 消毒），两者皆空 → `telegraph.zip`。
- **URL 门禁**：仅接受 `telegra.ph` 与短域 `te.legra.ph`（重定向跟随由 Worker 处理）。
- 解析是纯字符串逻辑，node 可测（fixture 是合成 Telegraph 结构，不携带第三方文章内容）；
  ZIP 条目用 fflate `unzipSync` 解包验证。
- 已知边界：单文件 16MB / 15s 由页面执行（Worker 已放宽为 512MB 流式转发，Telegraph 图远
  低于上限）；Telegraph 平台已冻结但服务在线，工具定位是"趁服务还在把图搬回家"。

## GitHub Raw 拉取要点（lib/ghraw + tools/GhRaw.tsx）

- **形态**：单个 URL 拉回并保存（无队列）。**域名门禁**（`ghraw/url.ts`）：raw.
  githubusercontent.com 与 gist.githubusercontent.com 全路径放行；github.com **仅放行
  `releases/download` 直链路径**（其余都是网页，拒绝——防止把代理变成全 github.com 转发）；
  其余域名一律中文报错。filename 取路径末段 decode（解码失败保留原文）。
- **两级降级**（`ghraw/index.ts`，复用 `/api/fetch` 端点）：直连优先
  （raw/gist 响应带 `ACAO: *`，直连成功省代理配额）；`TypeError`（CORS/DNS 污染）**与直连
  超时**（黑洞连接只会挂到 15s 超时，不会立刻失败——代理正是这种场景的出路）都转代理；
  用户取消（AbortError）不重试；确定的非 200 状态码不重试（代理看到的也是同一个文件）。
  代理 JSON 错误映射 504/413/403/429 与 Telegraph 同款文案；非 JSON 状态是上游透传。
- **release 直链**会 302 到 `objects.githubusercontent.com` 签名地址：Worker 的 fetchUpstream
  逐跳只校验"公网域名 + 80/443"，天然放行，前端无需特判。
- **完成自动保存**：`downloadBlob` 直落下载目录（15s 拉取后 user activation 必然过期，
  `showSaveFilePicker` 必然 NotAllowedError——同 Telegraph 决策）；结果卡行内保留
  「另存…」（`saveBlob`）与「复制内容」（文本类 ≤1MB：content-type 判定 + 扩展名兜底，
  `navigator.clipboard` 写入）。
- **上限 512MB、Worker 流式转发**：Worker 由缓冲改为 `pipeThrough` 计数转发（缓冲会撞
  Workers isolate 128MB 内存墙），流中超限截断；15s 只覆盖建连+响应头，下载体不设总时限
  （进度 + 手动取消收尾）；页面流式读取时执行同样的 512MB 上限。workerd 会剥上游
  `Content-Length`，代理路径进度只有字节数（与旧版一致）。整包进浏览器内存，更大文件受
  设备内存约束。GitHub 对代理出口 IP 限速时报错文案引导稍后再试。

## 版本与构建

- 版本号同步三处同一值：`mygo.config.ts` 的 `version`（唯一来源）、根包 `app.go` 的 `Version`
  常量、网页页脚（vite define 注入）。格式 `YYYY.MM.DD`（CalVer），发版时一并改。
- `mygo build` 内嵌 `frontendDist`（`dist/`）进壳二进制；`build/` 下按平台输出
  （macOS app bundle / Windows exe）。
- 网页部署走 `.github/workflows/pages.yml`：master push → `bun run build:web` →
  `actions/deploy-pages`；产物 base 是相对路径，Pages 项目子路径直接可用。

## CI 与发布（.github/workflows/ci.yml）

- 路径过滤：PR 级 `paths-ignore`（.md/LICENSE/THIRD-PARTY-NOTICES.md/.gitignore）
  直接跳过；master push 由 `changes` job（`dorny/paths-filter@v3`，白名单在 ci.yml 的
  `changes` job 里维护）判定，纯文档改动跳过 `test`/`build`；tag push 无条件全跑（不要给
  push 加触发级 `paths`/`paths-ignore`，会误杀 release）。
- `test`：版本一致性、gofmt、`go vet/build/test ./...`（壳）、`bunx mygo vet .`、前端
  `format:check`/`lint`/`typecheck`/**`test`**——普通 push/PR 只跑这个 job。
- `build` **仅 tag push（vX.Y.Z）运行**：test 通过后在 macos-15 构建 `darwin/universal`、
  windows-latest 构建 `windows/amd64` 安装包（桌面安装包是发布产物，日常 push 不构建；
  网页部署走独立的 pages.yml）。
- 打 tag `vX.Y.Z`：`release` 用 `gh release` 发布 dmg/exe（tag 必须与版本一致，否则 `test`
  失败）。
- 已移除的旧检查（不要再加回）：`bun run generate` 生成物漂移（mygo.ts 已删）、webp/ffmpeg
  构建变体测试（模块已删）。

## 验证清单（提交前 / 大改后）

1. `bun run format` → `bun run lint` → `bun run typecheck` → `bun run test`
2. `go vet ./...` && `go build ./...` && `gofmt -l .`（壳）
3. `bun run build:web`（确认 dist 可构建、相对路径产物）
4. UI 改动：`bun run dev`（桌面）或 `bun run dev:web`（浏览器）实际跑一次，确认窗口、深浅色、
   文件选择/保存正常
5. MyGo 壳改动：`bunx mygo vet .`
6. 改过 subconv/img/media 的移植逻辑：对应 vitest 必须全绿；动过编码器要补/改字节级用例
7. Worker 改动：`cd worker && bun run typecheck`；本地冒烟 `bunx cf dev`；部署 `bunx cf deploy`

## 许可

- 原创代码以 **0BSD** 发布（`LICENSE`，版权行 `Copyright (C) 2026 sdttttt`）。
- 前端 bundle 与 WASM 模块里的第三方组件**不是** 0BSD：完整清单、版权行与许可全文在
  `THIRD-PARTY-NOTICES.md`（Go 壳侧 mygo/purego/x/net/x/text + 标准库；前端含 @jsquash 内嵌的
  libwebp（BSD-3 + PATENTS）与 image-rs png crate（MIT OR Apache-2.0））。
- `src/components/ui/` 与 `src/lib/utils.ts` 是复制的 solid-ui / shadcn 代码，
  保留 MIT 与原作者版权；新增 registry 组件时同样处理。
- 进产物的新依赖：先过无 copyleft 红线，再把版权行补进 `THIRD-PARTY-NOTICES.md`；
  `lightningcss`（MPL-2.0）仅构建期、不进产物，沿用既有声明方式。
- 桌面壳的 `THIRD-PARTY-NOTICES.md` 经 `mygo.config.ts` 的 `resources` 复制到可执行文件旁
  （macOS 为 `Contents/Resources`），网页版随 dist 发布（页面未内嵌该文档，仓库链接即可）。

## Git

- 远程：`origin` = `git@github.com:sdttttt/m-tools.git`，主分支 `master`。
- Commit message 必须符合 Conventional Commits 规范，四部分齐全：action（type）、scope、
  subject、body，格式为 `<type>(<scope>): <subject>` + 空行 + `<body>`：
  - **type**：`feat` / `fix` / `docs` / `refactor` / `test` / `chore` 等标准类型；
  - **scope**：改动所在模块或工具域名，如 `media`、`img`、`subconv`、`web`（前端公共层）、
    `shell`（Go 壳）；跨多模块时可省略括号部分；
  - **subject**：英文祈使句、小写开头、结尾不加句号；
  - **body**：必填，空行后写，说明动机与关键实现点，英文、每行不超过 ~72 字符。
- 一次提交聚焦一件事；scope 即该件事的边界，不要在 body 里夹带无关改动。
- 示例：

  ```
  fix(media): stop gif frame loop when the decoder is cancelled

  The convert pipeline kept pulling samples after cancelMediaTask aborted
  the controller, so the decoder kept decoding frames that were about to
  be dropped. Check the signal between sample batches and close the
  decoder before draining; the guard now rejects new tasks immediately.
  ```
