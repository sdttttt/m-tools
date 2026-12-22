# Third-party notices

本仓库的原创代码以 Zero-Clause BSD（0BSD）发布，全文见 [`LICENSE`](LICENSE)。

分发的桌面应用是一个 MyGo 壳二进制，内嵌打包后的前端 bundle（第 2 节）与从 registry 复制的
源码（第 3 节）；网页部署（GitHub Pages）分发同一个前端 bundle。所有工具逻辑都在前端运行，
其中的第三方组件各自保留原有许可，0BSD 不适用于它们；本文件即为 MIT / Apache-2.0 /
BSD-3-Clause 要求的声明保留。

新增任何会进入产物 bundle 的依赖时，请先确认无 copyleft（GPL / AGPL / MPL / EPL），再同步
更新本文件。

## 1. 桌面壳二进制中静态链接的模块

| 模块                                                               | 版本     | 许可         | 版权声明                             |
| ------------------------------------------------------------------ | -------- | ------------ | ------------------------------------ |
| `github.com/egoist/mygo`                                           | v0.10.0  | MIT          | Copyright (c) 2026 MyGo contributors |
| `github.com/ebitengine/purego`                                     | v0.11.3  | Apache-2.0   | 见下文 Apache License 2.0            |
| `golang.org/x/net`                                                 | v0.59.0  | BSD-3-Clause | Copyright 2009 The Go Authors        |
| `golang.org/x/text`                                                | v0.43.0  | BSD-3-Clause | Copyright 2009 The Go Authors        |
| Go 标准库（含 vendored `golang.org/x/crypto`、`golang.org/x/sys`） | go1.27.3 | BSD-3-Clause | Copyright 2009 The Go Authors        |

（`x/net` 与 `x/text` 是 mygo 的间接依赖，随模块图进入壳二进制。模块图中存在但未被链接进
本应用的依赖，例如 MyGo 原生 GoUI 渲染器与音频解码库，不在此列。）

## 2. 前端 bundle（`dist`，网页部署与桌面壳共用）

### MIT

| 包                                                                                                                                                                                                                                      | 版本                                                                                                                                                                          | 版权声明                                                                         |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `solid-js`、`@solidjs/web`、`@solidjs/router`                                                                                                                                                                                           | 2.0.6 / 2.0.5 / 2.0.1                                                                                                                                                         | Copyright (c) 2016-2025 Ryan Carniato                                            |
| `@kobalte/core`、`@kobalte/utils`                                                                                                                                                                                                       | 2.1.1 / 2.0.0                                                                                                                                                                 | Copyright (c) 2024 jer3m01 / Copyright (c) 2022 Fabien Marie-Louise              |
| `@floating-ui/core`、`@floating-ui/dom`、`@floating-ui/utils`                                                                                                                                                                           | 1.8.1 / 1.8.1 / 0.2.13                                                                                                                                                        | Copyright (c) 2021-present Floating UI contributors                              |
| `@solid-primitives/*`（a11y、controlled-signal、event-listener、focus、form、i18n、interaction、keyboard、keyed、map、media、platform、presence、props、refs、resize-observer、rootless、scroll、static-store、trigger、upload、utils） | 1.0.1 / 1.0.0 / 3.0.0 / 1.1.1 / 1.0.2 / 3.0.1 / 1.2.2 / 2.1.0 / 3.0.0 / 1.0.0 / 4.0.0 / 1.0.0 / 1.1.1 / 4.0.0 / 3.0.0 / 4.1.2 / 2.0.1 / 3.1.1 / 1.0.1 / 3.0.0 / 1.0.0 / 7.1.1 | Copyright (c) 2021 Solid Primitives Working Group                                |
| `@primer/css`（CSS 框架，仅编译样式表进产物）                                                                                                                                                                                           | 22.3.5                                                                                                                                                                        | Copyright (c) 2021 GitHub Inc.                                                   |
| `mygo-runtime`                                                                                                                                                                                                                          | 0.10.0                                                                                                                                                                        | Copyright (c) 2026 MyGo contributors                                             |
| `gifenc`（GIF 编码）                                                                                                                                                                                                                    | 1.0.3                                                                                                                                                                         | Copyright (c) 2021 Matt DesLauriers                                              |
| `image-q`（调色板量化与抖动）                                                                                                                                                                                                           | 4.0.0                                                                                                                                                                         | Copyright (c) 2015 Igor Bezkrovny                                                |
| `gifuct-js`（GIF 解码）                                                                                                                                                                                                                 | 2.1.2                                                                                                                                                                         | Copyright (c) 2015 Matt Way                                                      |
| `js-yaml`（Clash 订阅解析）                                                                                                                                                                                                             | 5.6.1                                                                                                                                                                         | Copyright (C) 2011-2015 Vitaly Puzrin                                            |
| `utif`（TIFF 解码）                                                                                                                                                                                                                     | 3.1.0                                                                                                                                                                         | Copyright (c) 2017 Photopea                                                      |
| `fflate`（deflate 压缩）                                                                                                                                                                                                                | 0.8.4                                                                                                                                                                         | Copyright (c) 2026 Arjun Barrett                                                 |
| `fast-png`（16-bit PNG 解码）                                                                                                                                                                                                           | 8.0.0                                                                                                                                                                         | Copyright (c) 2015 Michaël Zasso                                                 |
| `pica`（图像高质量缩放，Lanczos3）                                                                                                                                                                                                      | 10.0.3                                                                                                                                                                        | Copyright (C) 2014-2017 Vitaly Puzrin                                            |
| `@codemirror/state` / `view` / `commands`（CodeMirror 6 编辑器）                                                                                                                                                                        | 6.7.6 / 6.44.3 / 6.11.2                                                                                                                                                       | Copyright (C) 2018-2021 by Marijn Haverbeke <marijn@haverbeke.berlin> and others |
| `mp4-muxer`（MP4 封装，视频转码）                                                                                                                                                                                                       | 5.2.2                                                                                                                                                                         | Copyright (c) 2023 Vanilagy                                                      |

### Apache-2.0

| 包                                                            | 版本   | 上游                                                                          |
| ------------------------------------------------------------- | ------ | ----------------------------------------------------------------------------- |
| `@internationalized/number`                                   | 3.6.10 | Adobe react-spectrum（https://github.com/adobe/react-spectrum）               |
| `browser-fs-access`（文件选择/保存统一封装）                  | 0.40.0 | https://github.com/GoogleChromeLabs/browser-fs-access （作者 Thomas Steiner） |
| `@jsquash/webp`（libwebp 的 WASM 封装，WebP 无损编码）        | 1.5.0  | https://github.com/jamsinclair/jSquash （作者 Jamie Sinclair）                |
| `@jsquash/png`（Rust png crate 的 WASM 封装，PNG 全色重编码） | 3.1.1  | https://github.com/jamsinclair/jSquash （作者 Jamie Sinclair）                |

`@jsquash/*` 的 WASM 产物内编译自下列上游库（均随产物分发，声明一并保留）：

- **libwebp**（@jsquash/webp 内嵌）：BSD 3-Clause，Copyright (c) Google Inc.；另附 Google
  专利授权（`PATENTS`）。源码：<https://developers.google.com/speed/webp>。
- **image-rs `png` crate**（@jsquash/png 内嵌）：MIT OR Apache-2.0 双许可，版权
  image-rs contributors。源码：<https://github.com/image-rs/image>。

### BSD 3-Clause

| 包                               | 版本  | 版权声明                                                                                   |
| -------------------------------- | ----- | ------------------------------------------------------------------------------------------ |
| `mp4box`（MP4/MOV/M4V demuxer）  | 2.6.0 | Copyright (c) GPAC contributors（Cyril Concolato 等），<https://gpac.github.io/mp4box.js/> |
| `diff`（文本 diff 引擎，jsdiff） | 9.0.0 | Copyright (c) 2009-2015, Kevin Decker <kpdecker@gmail.com>                                 |

libwebp 的 BSD 3-Clause 全文见下节许可全文（其 "Neither the name..." 条款指 Google）。

## 3. 仓库内复制的第三方源码（保留 MIT 许可）

- `src/components/ui/*.tsx` —— 从 [solid-ui](https://www.solid-ui.com) registry 复制的组件，
  MIT License，版权归 solid-ui / shadcn 各自作者。

这些文件的版权与许可归原作者，不因本仓库采用 0BSD 而变更。

## 4. 仅构建期使用（不随产物分发）

| 包                                                                                                                                             | 许可       |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| `typescript`                                                                                                                                   | Apache-2.0 |
| `mygo-cli`（含各平台二进制）                                                                                                                   | MIT        |
| `vite`、`rolldown`、`@solidjs/vite-plugin`、`oxlint`、`oxfmt`、`postcss`、`@babel/*`、`babel-preset-solid`、`babel-plugin-jsx-dom-expressions` | MIT        |
| `vitest`                                                                                                                                       | MIT        |
| `lightningcss`                                                                                                                                 | MPL-2.0    |
| `caniuse-lite`                                                                                                                                 | CC-BY-4.0  |
| `baseline-browser-mapping`                                                                                                                     | Apache-2.0 |
| `@types/node`、`@types/js-yaml`、`@types/pica`                                                                                                 | MIT        |

`lightningcss`（MPL-2.0）仅作为 vite 的构建期 CSS 工具使用，未修改其源码；MPL 的文件级
互惠义务不及于本项目自身代码与其构建产出（`dist`）。`caniuse-lite`（CC-BY-4.0）
是 browserslist 的构建期数据，不进入产物。

## 5. 运行时外部依赖（未捆绑分发）

- **Windows WebView2 Runtime / macOS WKWebView**：操作系统或 OEM 组件，由
  Microsoft / Apple 分发，本项目不再分发它们。

（工具逻辑全部在浏览器内运行，无外部进程依赖：视频解码走浏览器 WebCodecs，
图像编解码走浏览器能力 + 随 bundle 分发的 WASM 模块，见第 2 节。）

## 许可全文

### MIT License

```text
MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

各包的版权行见上文第 1、2、3 节的表格，逐条对应各自的 MIT 声明。

### Apache License 2.0

```text
                                 Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or Object
      form, made available under the terms of this License, whether
      explicitly or by operation of law.

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works that are intentionally submitted
      to Licensor for inclusion in the Work by the copyright owner or by an
      individual or Legal Entity authorized to submit on behalf of the
      copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code and documentation,
      and source code and documentation modifications to any part of the
      Work.

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) is submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, provided that You meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of any NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, the warranties of
      MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
      NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT
      HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
      WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
      OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
      DEALINGS IN THE WORK.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or the Work (including but not limited to
      damages for loss of goodwill, work stoppage, computer failure or
      malfunction, or any and all commercial damages or losses), even if
      such Contributor has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf of
      any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS
```

许可证原文亦可从 <http://www.apache.org/licenses/LICENSE-2.0> 获取。

### BSD 3-Clause License

```text
Copyright <YEAR> <COPYRIGHT HOLDER>

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

   * Redistributions of source code must retain the above copyright
notice, this list of conditions and the following disclaimer.
   * Redistributions in binary form must reproduce the above
copyright notice, this list of conditions and the following disclaimer
in the documentation and/or other materials provided with the
distribution.
   * Neither the name of the copyright holder nor the names of its
contributors may be used to endorse or promote products derived from
this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

各组件的版权行见上文对应表格（Go 侧组件版权行 `Copyright 2009 The Go Authors`，Go 项目另附
专利授权声明 `PATENTS`；libwebp 的版权行为 `Copyright (c) Google Inc.`）。
