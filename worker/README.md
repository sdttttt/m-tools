# 订阅 / Telegraph / GitHub Raw 拉取代理（Cloudflare Worker）

网页端「拉取订阅」「Telegraph 存图」「GitHub Raw 代理」三个功能都经本代理绕开 CORS。
代理部署在**独立子域**
`https://api-fetch.sdttttt.online/api/fetch`（与站点同一可注册域）：凭据只经过你自己的
Cloudflare 账号，不经过任何第三方。

## 防护（面向扫描器）

Worker 不是公开代理，入口处有多层廉价拦截：

1. **路由收窄**：`wrangler.jsonc` 只把 `/api/fetch*` 路由到 Worker。`/.env`、`/wp-admin`
   这类路径扫描根本不会唤起 Worker（不消耗 Worker 调用）。
2. **路径白名单**：Worker 内仍只认 `GET /api/fetch`，其余路径返回空的 404。
3. **浏览器请求校验**：页面从 `https://gh.sdttttt.online` 发起跨源 CORS 请求，因此要求
   `Sec-Fetch-Site: same-origin|same-site`、`Sec-Fetch-Mode: cors`、
   `Sec-Fetch-Dest: empty`，且 `Origin` 必须在白名单内；`curl`、爬虫、第三方站点一律
   403。脚本可以伪造这些头，所以它是**扫描器过滤器，不是鉴权**——真正的滥用控制是限流。
4. **按 IP 限流**：`CF-Connecting-IP` 每 60 秒 600 次，超限 429。600 次是给 Telegraph
   批量存图留的余量（一篇文章会串行下载上百张图），对扫描器仍是一个硬上限。
5. **目标白名单**：仅 http(s)；主机必须是公网域名（拒绝 IP 字面量、单标签主机、
   `localhost`、`.local` / `.internal` / `.home.arpa` / `.lan`、代理自身）；端口仅
   80/443；URL 长度 ≤ 8192；重定向最多 5 跳且**每一跳都重新校验**（防止公网跳板把
   Worker 引向私网或奇怪端口）。Cloudflare 出网本身也封私网地址，这里只是快速失败并
   防止 Worker 被当成端口扫描器。
6. **关闭旁路入口**：`workers_dev: false` + `preview_urls: false`，只保留正式路由。

行为约定（与页面 `src/lib/ghraw/index.ts`、`src/lib/telegraph/index.ts`、
`src/lib/subconv/fetch.ts` 对齐）：

- 仅 `GET`；目标 URL 仅允许 http(s)，端口 80/443
- 15 秒超时只覆盖建连与响应头（重定向各跳共享预算）；响应体**流式转发**、不设总时限
- 响应体总量 512 MB 上限，由页面流式读取时执行；Worker 只做兜底（页面阈值 +8MB，流中
  超限直接截断）。不做缓冲——大响应会撞 Workers isolate 的 128MB 内存墙，旧 16MB 上限
  正是缓冲式实现的产物
- `Content-Type` 透传给页面；workerd 会剥掉上游的 `Content-Length`（解压与流式化），
  所以代理路径的进度只有字节数、无百分比（与旧版一致），直连 identity 响应才有百分比
- 上游非 200 状态码**原样透传**（页面显示「订阅服务器返回 N」）
- Worker 自身错误返回 JSON（`{"error": "..."}` + 对应状态码）：
  400 参数/目标不合法 / 403 非本站浏览器请求 / 404 路径不存在 / 405 非 GET /
  429 限流 / 502 重定向不合规 / 504 上游超时或不可达

## 部署

需要 cf CLI（`worker/package.json` 固定了 `cf` + `wrangler` 版本，`bunx cf` 会优先用
本地副本；换机器先在 `worker/` 跑一次 `bun install`）：

```bash
cd worker
bunx cf auth login      # 首次：浏览器授权 Cloudflare 账号（与旧 wrangler 登录不互通）
bunx cf deploy          # 按 cloudflare.config.ts 绑定 api-fetch.sdttttt.online/api/fetch*
```

配置在 `cloudflare.config.ts`——2026-12 由 `cf migrate` 从 `wrangler.jsonc` 迁出
（cf 不读 wrangler.jsonc；后者留到首次 `cf deploy` 成功后即可删除）。本地调试用
`bunx cf dev`（等价旧 `wrangler dev`，冒烟 curl 见下）。

若 deploy 提示 route 需要橙云：到 Cloudflare Dashboard → DNS，把
`sdttttt.online` 指向 GitHub Pages 的 CNAME 记录切成 **Proxied（橙云）**，
再重跑 `bunx cf deploy`。

验证（第一条应返回上游内容；第二条缺浏览器头应 403；第三条缺 `Origin` 应 403）：

```bash
curl -s -i "https://api-fetch.sdttttt.online/api/fetch?url=https%3A%2F%2Fexample.com%2F" \
  -H "origin: https://gh.sdttttt.online" \
  -H "sec-fetch-site: same-site" \
  -H "sec-fetch-mode: cors" \
  -H "sec-fetch-dest: empty" | head -8
curl -s -o /dev/null -w "%{http_code}\n" \
  "https://api-fetch.sdttttt.online/api/fetch?url=https%3A%2F%2Fexample.com%2F"
curl -s -o /dev/null -w "%{http_code}\n" \
  "https://api-fetch.sdttttt.online/api/fetch?url=https%3A%2F%2Fexample.com%2F" \
  -H "sec-fetch-site: same-site" -H "sec-fetch-mode: cors" -H "sec-fetch-dest: empty"
```

若扫描量仍然很大，可在 Cloudflare Dashboard 给 `api-fetch.sdttttt.online` 再加一条
WAF Rate Limiting 规则（比 Worker 内限流更早拦截，连 Worker 调用都不产生）。

站点换域名时需要同步修改 `worker.js` 里的 `PAGE_ORIGINS` 并重新部署。

## 下线 / 停用

```bash
cd worker && bunx cf workers delete
```

页面无需任何改动：代理不可达时自动落回「粘贴 / 上传订阅文件」的引导文案。
