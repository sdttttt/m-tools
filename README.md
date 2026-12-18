# M-Tools

一个跑在浏览器里的个人工具箱（macOS / Windows 也有桌面版），为了方便网上冲浪做的。
所有工具逻辑都在本地浏览器中运行，不上传任何文件。

<img width="908" height="320" alt="图片" src="https://github.com/user-attachments/assets/7e648bc9-aaf1-4768-a4f8-0f0a7efd417d" />

## 功能

- **MP4 → GIF**：选文件、胶片时间轴裁剪片段、调节质量 / FPS / 宽度、片段预览、实时进度、保存。浏览器 WebCodecs 解码，支持 MP4 / MOV / M4V（编码支持随浏览器：H.264 全支持，HEVC / AV1 按平台）
- **图片格式转换**：PNG / JPEG / GIF / WebP / BMP / TIFF 互转，批量多选、可选画质，保持原尺寸
- **图片大小**：按比例（1–400%，支持放大）或自定义宽高（可锁定比例）调整尺寸，可顺带转换格式
- **图片质量优化**：像素级无损压缩（PNG 索引色 / 最高压缩、JPEG 剥离元数据、TIFF Deflate、静态 GIF / WebP 无损重编码），不降精度不改尺寸，产物保证不比原图大
- **订阅转换**：v2ray / Clash / sing-box 订阅互转，本地解析不上传，支持 7 种协议
- **Telegraph 存图**：telegra.ph 文章图片批量下载打包为 ZIP（经本站代理绕过跨域，支持外链图床），附原文 HTML 存档
- 浅色 / 深色 / 跟随系统主题

## 使用

**网页版**：<https://gh.sdttttt.online/m-tools/>（master 分支自动部署），数据全在本地处理。

**桌面版**：从 [Releases](https://github.com/sdttttt/m-tools/releases) 下载安装包
（macOS universal / Windows x64）。桌面版与网页版共用同一套前端实现，MyGo 仅作
窗口壳打包，无后端逻辑。

各工具的浏览器边界：保存文件在 Chromium 系浏览器有完整的"另存为"对话框，其他浏览器
落到下载目录；订阅 URL 直接拉取可能被目标站的跨域策略拦截（此时先下载再粘贴/上传即可）；
超大图片受浏览器 canvas 尺寸上限约束。

## 开发

需要 [Go](https://go.dev)（仅桌面壳）与 [Bun](https://bun.sh)。

```bash
bun install

bun run dev:web  # 纯前端开发（浏览器打开 http://localhost:5173）
bun run dev      # 桌面开发窗口（MyGo 壳 + 前端热更新）
bun run build    # 打包桌面应用到 build/
bun run test     # 前端单元测试（vitest）
```

技术栈：SolidJS + TypeScript + Tailwind CSS；视频解码 WebCodecs + mp4box.js，GIF 编码
gifenc + image-q，图像缩放 pica，无损 WebP / PNG 走 WASM（@jsquash，libwebp / png crate）。
架构与约定见 [`AGENTS.md`](AGENTS.md)。

## 许可

原创代码以 [0BSD](LICENSE) 发布；随产物分发的第三方组件及其许可见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。
