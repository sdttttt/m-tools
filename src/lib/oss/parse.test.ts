// Locks the THIRD-PARTY-NOTICES.md structure the dependencies page relies
// on. The fixture mirrors the real file's shape (numbered ## sections,
// ### license sub-headings with tables, prose bullets with continuation
// lines, full-text section) with synthetic content.

import { describe, expect, it } from "vitest";
import { parseNotices } from "./parse";

const FIXTURE = `# Third-party notices

本仓库的原创代码以 Zero-Clause BSD（0BSD）发布。
（这段导语在首个 ## 之前，应被忽略。）

## 1. 前端 bundle（\`dist\`）

### MIT

| 包 | 版本 | 版权声明 |
| --- | --- | --- |
| \`solid-js\`、\`@solidjs/web\` | 2.0.6 / 2.0.5 | Copyright (c) 2016-2025 Ryan Carniato |
| \`gifenc\`（GIF 编码） | 1.0.3 | Copyright (c) 2021 Matt DesLauriers |

### Apache-2.0

| 包 | 版本 | 上游 |
| --- | --- | --- |
| \`browser-fs-access\` | 0.40.0 | https://github.com/GoogleChromeLabs/browser-fs-access |

\`@jsquash/*\` 的 WASM 产物内编译自下列上游库（均随产物分发，声明一并保留）：

- **libwebp**（\`@jsquash/webp\` 内嵌）：BSD 3-Clause，Copyright (c) Google Inc.；另附 Google
  专利授权（\`PATENTS\`）。源码：<https://developers.google.com/speed/webp>。
- **image-rs \`png\` crate**（\`@jsquash/png\` 内嵌）：MIT OR Apache-2.0 双许可，版权
  image-rs contributors。

### BSD 3-Clause

| 包 | 版本 | 版权声明 |
| --- | --- | --- |
| \`mp4box\`（MP4 demuxer） | 2.6.0 | Copyright (c) GPAC contributors |

libwebp 的 BSD 3-Clause 全文见下节许可全文。

## 2. 仓库内复制的第三方源码（保留 MIT 许可）

- \`src/components/ui/*.tsx\` —— 从 [solid-ui](https://www.solid-ui.com) registry 复制的组件，
  MIT License，版权归 solid-ui / shadcn 各自作者。

## 3. 仅构建期使用（不随产物分发）

| 包 | 许可 |
| --- | --- |
| \`typescript\` | Apache-2.0 |
| \`lightningcss\` | MPL-2.0 |

\`lightningcss\`（MPL-2.0）仅作为 vite 的构建期 CSS 工具使用，未修改其源码。

## 4. 运行时外部依赖（未捆绑分发）

- 无外部进程依赖：工具逻辑全部在浏览器内运行。

## 许可全文

### MIT License

\`\`\`text
Permission is hereby granted, free of charge, to any person obtaining
a copy of this software...
\`\`\`

### Apache License 2.0

\`\`\`text
Apache License
Version 2.0, January 2004
\`\`\`

### BSD 3-Clause License

\`\`\`text
Redistribution and use in source and binary forms, with or without
modification, are permitted...
\`\`\`

### Zlib License

\`\`\`text
This software is provided as-is, without any express or implied
warranty...
\`\`\`
`;

describe("parseNotices", () => {
  const parsed = parseNotices(FIXTURE);

  it("finds the four groups in order with numbering stripped", () => {
    expect(parsed.groups.map((g) => g.id)).toEqual(["bundle", "copied", "buildtime", "external"]);
    expect(parsed.groups[0]!.title).toBe("前端 bundle（dist）");
    expect(parsed.groups[2]!.title).toBe("仅构建期使用（不随产物分发）");
  });

  it("parses bundle tables with the license from the ### heading", () => {
    const bundle = parsed.groups[0]!;
    const solid = bundle.entries.find((e) => e.name.includes("solid-js"))!;
    expect(solid.version).toBe("2.0.6 / 2.0.5");
    expect(solid.license).toBe("MIT");
    expect(solid.extra).toBe("Copyright (c) 2016-2025 Ryan Carniato");

    const mp4box = bundle.entries.find((e) => e.name.includes("mp4box"))!;
    expect(mp4box.license).toBe("BSD 3-Clause");
  });

  it("maps the 上游 column of the Apache table to extra", () => {
    const bundle = parsed.groups[0]!;
    const fsa = bundle.entries.find((e) => e.name.includes("browser-fs-access"))!;
    expect(fsa.license).toBe("Apache-2.0");
    expect(fsa.extra).toContain("GoogleChromeLabs");
  });

  it("turns prose bullets into entries with detected licenses", () => {
    const bundle = parsed.groups[0]!;
    const libwebp = bundle.entries.find((e) => e.name === "libwebp")!;
    expect(libwebp.license).toBe("BSD 3-Clause");
    expect(libwebp.extra).toContain("PATENTS");

    const pngCrate = bundle.entries.find((e) => e.name.includes("png crate"))!;
    expect(pngCrate.license).toBe("MIT OR Apache-2.0");
  });

  it("keeps free-text notes out of the entry list", () => {
    const bundle = parsed.groups[0]!;
    expect(bundle.notes.some((n) => n.includes("WASM 产物内编译自"))).toBe(true);
    expect(bundle.notes.some((n) => n.includes("全文见下节"))).toBe(true);
    expect(bundle.entries.every((e) => !e.extra.includes("全文见下节"))).toBe(true);
  });

  it("parses copied-source bullets (backticked name, MIT)", () => {
    const copied = parsed.groups[1]!;
    expect(copied.entries).toHaveLength(1);
    expect(copied.entries[0]!.name).toBe("src/components/ui/*.tsx");
    expect(copied.entries[0]!.license).toBe("MIT");
  });

  it("reads per-row licenses in the build-time table and keeps notes", () => {
    const buildtime = parsed.groups[2]!;
    expect(buildtime.entries.map((e) => [e.name, e.license])).toEqual([
      ["typescript", "Apache-2.0"],
      ["lightningcss", "MPL-2.0"],
    ]);
    expect(buildtime.notes.some((n) => n.includes("构建期 CSS 工具"))).toBe(true);
  });

  it("falls back to a name prefix and an empty license for keyword-less bullets", () => {
    const external = parsed.groups[3]!;
    expect(external.entries[0]!.name).toBe("无外部进程依赖");
    expect(external.entries[0]!.license).toBe("");
  });

  it("strips markdown markers from prose extras and notes", () => {
    const bundle = parsed.groups[0]!;
    const libwebp = bundle.entries.find((e) => e.name === "libwebp")!;
    expect(libwebp.extra).not.toContain("**");
    expect(libwebp.extra).not.toContain("`");
    const copied = parsed.groups[1]!;
    expect(copied.entries[0]!.extra).toContain("solid-ui (https://www.solid-ui.com)");
    const mp4box = bundle.entries.find((e) => e.name.includes("mp4box"))!;
    expect(mp4box.extra).not.toContain("<https://");
    expect(parsed.groups[0]!.title).toBe("前端 bundle（dist）");
  });

  it("extracts the full license texts", () => {
    expect(parsed.texts.map((t) => t.name)).toEqual([
      "MIT License",
      "Apache License 2.0",
      "BSD 3-Clause License",
      "Zlib License",
    ]);
    expect(parsed.texts[0]!.body).toContain("Permission is hereby granted");
    expect(parsed.texts[1]!.body).toContain("Version 2.0, January 2004");
    // Fence markers never leak into the rendered body.
    for (const text of parsed.texts) {
      expect(text.body).not.toContain("```");
    }
  });
});
