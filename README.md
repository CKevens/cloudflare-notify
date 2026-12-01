# Cloudflare Notify 通知中心

> 我把它定为个人 / 非营利用途免费（PolyForm Noncommercial 1.0.0）；商用授权见 [COMMERCIAL_LICENSE.md](COMMERCIAL_LICENSE.md)。

这是我自己搭的一套通知中心：一个 `worker.js` 丢进 Cloudflare Worker、绑一个 KV 就跑起来了。我最看重的一点是——**消息全存在我自己的账号里，不经过任何第三方平台，不用实名，不限条数，免费额度内我一分钱不花**。

![通知中心](docs/screenshot-notifications.png)

只要还没有出现能完全替代它的更好产品，或者它本身还没彻底落伍，我就会一直维护更新下去。

---

## 为什么自己做一套

先讲清楚差别：方糖和 pushplus 是托管平台，消息放在他们的服务器上；我这套是我自己部署，消息放在我自己的 KV 里。

| 我在意的 | 我这套 | 方糖 Server酱 | pushplus |
|---|---|---|---|
| 数据放哪 | **我自己的 KV，不经第三方** | 平台服务器 | 平台服务器 |
| 实名 / 注册 | **不用，部署即用** | 微信扫码登录 | **强制实名，否则 0 额度** |
| 每天发多少 | **不限**（CF 免费额度约 10 万次/天） | 免费 5 条 / 会员 1000 条 | 实名 200 / 会员 2000 |
| 依不依赖微信 | **不依赖**，走我自己的网页 + 企微/钉钉/飞书群 | 主通道是微信服务号 | 主通道是微信服务号 |
| 微信政策变动 | **影响不到我** | 主通道受影响 | 主通道受影响 |
| 成本 | **0 元**（免费额度内） | 8 元/月起 | 10 元/月 |
| 服务器 / 运维 | 没有，一个文件丢上去 | 受平台规则约束 | 受平台规则约束 |

我还加了几样托管服务给不了我的东西：

- **RouterHook 全兼容**——路由器事件、虚拟传感器、Durable Object 按设备聚合防刷屏，都是我自己接的。
- **富文本白名单消毒 + 变量模板 + 投递失败告警**——发得漂亮、发得聪明，发挂了还会告诉我。
- **密钥分层轮换 + 服务端鉴权 + HttpOnly Cookie + 可选 Turnstile**——安全是我内建的，不是加钱项。
- **多租户 + 审计日志 + HMAC 签名 + 限流**——我也能直接拿给小团队用。

> 我从方糖迁过来时：方糖兼容 `/<key>.send?text=&desp=` 端点，我只要改一行 URL。这套是我完全自研的，不是它的分支或二次开发。

---

## 我能拿它做什么

- **发**：URL 直发 / JSON / 表单，任意语言一条 HTTP 请求就能发。
- **收**：自带网页收件箱，自动刷新、折叠摘要、展开全文、深浅色、移动端适配。
- **转**：企微 / 钉钉 / 飞书群机器人并行推送，各自独立记账。
- **直达手机**：Bark / PushDeer / Telegram / 企业微信应用 / 自定义 Webhook，把通知推到手上，而不是只留在网页。
- **团队版**：一个开关切换个人版 / 团队版；团队版能加成员、分密钥、设每日配额，和个人数据隔离。
- **管**：搜索、来源过滤、按天分组、单条删除、重新推送、导出。
- **玩规则**：命名模板、变量占位符、静默时段、24 小时幂等。
- **看得见**：投递记录、连续失败告警、统计看板、内嵌 API 文档。
- **保安全**：双密钥、一键轮换、限流、签名、审计、富文本消毒。

---

## 我是怎么快速开始的

**部署（我花了约 3 分钟）**

1. 注册 Cloudflare → 建一个 KV 命名空间；
2. 把 `wrangler.toml` 里的 KV id 换成我自己的；
3. 跑 `npx wrangler secret put SEND_TOKEN`（设管理密钥）；
4. 执行 `npm run deploy`。

> 图文细节我写在 [GITHUB_DEPLOY.md](GITHUB_DEPLOY.md)。

**我发一条**

```bash
curl "https://你的域名/send?token=<密钥>&title=测试&content=你好"
```

密钥我在网页「密钥与轮换」里点一下生成，打开我的域名就能看到消息。

---

## 我常用的接口

| 用途 | 接口 |
| --- | --- |
| 发消息 | `GET /send?token=&title=&content=` 或 `POST /api/send` |
| 看消息 | `GET /api/messages`（我带 `version` 做增量检查） |
| 换密钥 | `POST /api/key/rotate`（需主密钥） |
| 测渠道 | `POST /api/test-channel` |
| 手机直达 | `GET/PUT /api/reach`、`POST /api/reach/test` |
| 团队成员 | `GET/POST /api/tenants`、`PUT/DELETE /api/tenants/{id}` |
| 导出 | `GET /api/export?format=json\|csv\|md` |
| 统计 / 状态 | `GET /api/stats`、`GET /api/status` |
| API 文档 | `GET /docs`、`GET /openapi.json` |

---

## 我的设计思路（一句话）

- **单文件**：路由 + KV + 内嵌网页 + 鉴权全在一个 `worker.js`，没有服务器、没有数据库、没有构建。
- **省额度**：我做了增量检查——没新消息时只读一个版本号 key，不拉全量列表；空闲时轮询从 5 秒降到 15/30 秒。
- **不泄露**：消息字段做 HTML 转义，富文本走白名单消毒；Webhook 错误一律脱敏，不回显密钥。

---

## 更多

- 部署：[GITHUB_DEPLOY.md](GITHUB_DEPLOY.md) · 排错：[TROUBLESHOOTING.md](TROUBLESHOOTING.md)
- RouterHook：[docs/ROUTERHOOK.md](docs/ROUTERHOOK.md) · Webhook：[docs/WEBHOOK.md](docs/WEBHOOK.md)
- **我每个版本改了什么 → [GitHub Releases](https://github.com/P4x1s/cloudflare-notify/releases)**
