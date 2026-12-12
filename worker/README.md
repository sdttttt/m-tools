# 订阅拉取代理（Cloudflare Worker）

网页端"拉取订阅"默认直连订阅地址；被浏览器 CORS 拦截时自动降级到本代理。
代理部署在**独立子域** `https://api-fetch.sdttttt.online`（与站点同一可注册域）：
凭据只经过你自己的 Cloudflare 账号，不经过任何第三方；Worker 对所有响应带
CORS 头（仅允许页面所在站点的同站调用）。

行为约定（与页面 `src/lib/subconv/fetch.ts` 对齐）：

- 仅 `GET`；目标 URL 仅允许 http(s)
- 15 秒超时；响应体 16 MB 上限（超限返回 413）
- 上游非 200 状态码**原样透传**（页面显示「订阅服务器返回 N」）
- Worker 自身错误返回 JSON（`{"error": "..."}` + 对应状态码）：
  400 参数缺失 / 403 非本站调用 / 413 超限 / 504 上游超时或不可达
- 只接受 `Sec-Fetch-Site: same-origin / same-site` 的请求（页面 → 子域是
  同站跨源，浏览器发 same-site；陌生第三方站点与爬虫是 cross-site），
  防止被当作公开代理滥用；`curl` 直连会得到 403

## 部署

```bash
cd worker
bunx wrangler login     # 首次：浏览器授权 Cloudflare 账号
bunx wrangler deploy    # 按 wrangler.jsonc 绑定 api-fetch.sdttttt.online/* 路由
```

若 deploy 提示 route 需要橙云：到 Cloudflare Dashboard → DNS，把
`sdttttt.online` 指向 GitHub Pages 的 CNAME 记录切成 **Proxied（橙云）**，
再重跑 `bunx wrangler deploy`。

验证（第一条应返回订阅内容，第二条应返回 403）：

```bash
curl -s -i "https://api-fetch.sdttttt.online/api/fetch?url=https%3A%2F%2Fexample.com%2Fsub" \
  -H "sec-fetch-site: same-site" | head -8
curl -s -o /dev/null -w "%{http_code}\n" \
  "https://api-fetch.sdttttt.online/api/fetch?url=https%3A%2F%2Fexample.com%2Fsub"
```

## 下线 / 停用

```bash
cd worker && bunx wrangler delete
```

页面无需任何改动：代理不可达时自动落回「粘贴 / 上传订阅文件」的引导文案。
