# Cloudflare Notify 全面功能测试与安全审查报告

- 审查日期：2026-12-02
- 审查对象：`worker.js` v3.7.1（单文件 Cloudflare Worker，7163 行）
- 审查方式：全文逐段通读 + 关键函数逐行核对 + Node 复现验证 + 全量自动化测试 + Playwright 多分辨率实测
- 性质：自建通知中心，Cloudflare Workers + KV，无订单/支付/购物车等电商流程

---

## 零、结论摘要

| 维度 | 结论 |
|---|---|
| 功能测试 | 全量 32 个测试/审计脚本 0 失败；端到端线上验证通过 |
| XSS / 注入 | 消息、来源、模板、导出、API 文档的转义与富文本白名单消毒实现扎实，未发现可利用点 |
| 认证与会话 | HMAC 签名、常量时间比较、管理密钥禁走 URL 等基础正确；存在 2 项设计权衡需决策 |
| SSRF | **发现高危绕过，已修复**（IPv6 字面量 / DNS 尾点 / 重定向跟随） |
| Turnstile | **发现中危 token 可复用，已修复**（幂等键由 token 派生 → 改随机） |
| 错误处理 | **发现低危非法路径 500、版本碰撞，已修复** |
| 业务逻辑 | 配额绕过、限流维度、计数一致性等若干中低危问题，需架构级改动，列入待决策 |

本次实际修复 5 类问题（详见第二节），其余以"待决策"列出并给出建议，不擅自改动用户现有功能行为。

---

## 一、审查范围

### 已覆盖
1. **认证与授权**：`hasReadPermission` / `hasSendPermission` / `hasAdminPermission` / `hasWritePermission` / `extractToken` / `extractAdminToken`、会话 Cookie 签发与校验、Turnstile 服务端校验。
2. **会话管理**：Cookie 属性（HttpOnly / Secure / SameSite / Path / Max-Age）、HMAC 签名、过期、注销。
3. **输入校验**：分页 `limit/offset`、`source` 分类清空、message id、租户 id、模板 JSON、静默时段、TTL、Webhook URL、请求体大小上限。
4. **权限边界**：SEND_TOKEN / READ_TOKEN 分离、管理端点鉴权、多租户 KV 前缀隔离、公开部署模式。
5. **配置与依赖**：CSP、外部资源、内联脚本、Turnstile 脚本注入、无 eval。
6. **错误处理与日志**：异常泛化、错误堆栈、Webhook 脱敏 `sanitizePushError` / `maskWebhook`、审计日志。
7. **业务逻辑**：幂等、限流、配额、TTL 过期、总数缓存、清空、密钥轮换、分类清空竞态。
8. **前端渲染**：消息列表 `innerHTML` 转义、富文本消毒、CSV 公式注入、i18n、代码高亮。

### 限制与未覆盖
- **未做真实渗透攻击**：所有验证在本地 Mock KV / Worker 运行时中进行，未对线上 `ntfy.588816.xyz` 发起攻击性请求。
- **Cloudflare 平台层未审查**：WAF 规则、DDoS 防护、Workers 出口 IP 策略、KV 最终一致性属于平台责任，本报告假设其按 Cloudflare 默认行为工作。
- **无电商流程**：本项目没有表单订单、支付、退款、库存等业务，故该类检查项为"不适用"。
- **租户/团队模式**为可选高级功能，实际是否启用取决于部署者；相关问题的可利用性随配置而变。
- **isolate 内存限流**在分布式多 isolate 下的绕过是架构固有限制，Cloudflare Workers 无共享内存，需借助 KV/DO/WAF 才能根治。

---

## 二、已修复的问题（本次 v3.7.1）

### F-1【高】Webhook SSRF 防护可绕过（IPv6 字面量 / DNS 尾点）+ 重定向无限制跟随

- **位置**：`normalizeWebhook()`、出站 `fetch()`（群机器人 + 直达渠道共 6 处）、`/api/channels`、`/api/reach`。
- **触发条件**：持有管理密钥者把 Webhook 配成 `https://[::1]/...`、`https://[::ffff:169.254.169.254]/...`、`https://localhost./...` 等；或配一个公网地址由它 302 跳转到内网。
- **根因**：原校验用字符串匹配 `h === '::1'`，但 WHATWG `URL.hostname` 对 IPv6 返回带方括号的 `[::1]`，不匹配；DNS 根点 `localhost.` 同理。所有出站 `fetch` 默认跟随重定向。
- **潜在影响**：Worker 向内网/环回/云元数据地址发请求，可能探测内网服务或触发内部接口。Cloudflare Workers 对私网出口本身有限制，实际影响取决于部署环境，但代码层防护确属失效。
- **修复**：
  1. 新增 `isPrivateHost()`：去 IPv6 方括号、去 DNS 尾点、展开 IPv4-mapped IPv6、用 32 位整数段匹配覆盖 10/8、127/8、169.254/16、192.168/16、172.16/12、100.64/10、云元数据与保留段，所有 IPv6 字面量一律拒绝。
  2. 6 处出站推送 `fetch` 全部加 `redirect: 'manual'`，杜绝跳转绕过。
- **验证**：`_test_security_v371.mjs` 覆盖 12 个恶意 URL + 4 个直达渠道 URL，全部被拒（400）；公网 Webhook 正常放行。24/24 通过。

### F-2【中】Turnstile 挑战 token 可被无限复用

- **位置**：`verifyTurnstileToken()` 的 `payload.idempotency_key`。
- **触发条件**：攻击者完成一次 Turnstile 拿到 token，在有效期内反复提交 `/api/login` 猜测 READ_TOKEN。
- **根因**：幂等键由 token 内容派生（`uuidFromText(response)`），同一 token 每次都得到相同幂等键。Cloudflare Siteverify 对"相同幂等键的故意重试"豁免 `timeout-or-duplicate` 检测，导致一次性 token 失去一次性语义。
- **潜在影响**：人机验证可被绕过，登录限速成为唯一屏障。
- **修复**：幂等键改为每次校验随机生成 `crypto.randomUUID()`，仅在本次网络重试循环内复用；删除不再使用的 `uuidFromText()`。
- **验证**：专项测试静态断言幂等键来源与函数移除，24/24 通过。

### F-3【低】非法百分号编码路径导致 500

- **位置**：`/<key>.send` 路由的 `decodeURIComponent(sendMatch[1])`。
- **触发条件**：请求 `/%E0%A4%A.send` 等非法编码路径。
- **影响**：`URIError` 冒泡到顶层返回 500，可制造无意义错误日志。
- **修复**：加 try/catch，非法编码返回 400。
- **验证**：专项测试请求非法编码路径，返回 400。

### F-4【低】版本号同毫秒碰撞导致前端漏刷新

- **位置**：`bumpVersion()`。
- **根因**：版本号用 `String(Date.now())`，同一毫秒内两次变更得到相同版本，前端 `version` 短路会漏掉更新。
- **修复**：版本改为 `Date.now() + '-' + 随机后缀`。
- **验证**：专项测试断言新格式。

### F-5【低】页脚布局（功能性，非安全）

- **位置**：`SITE_FOOTER_HTML` / `UI_CSS`。
- **问题**：v3.7.0 页脚是多行文字 + border-top，登录页场景占满 100vh 导致页脚需下拉才可见。
- **修复**：改为与顶部导航同款圆角卡片，横向胶囊排布；登录页 body 纵向 flex，页脚贴底首屏可见；移动端自适应居中。
- **验证**：Playwright 在 1440×900 / 390×844 实测，登录页页脚 `bottom` 恰等于视口高度（首屏可见），横向溢出 0。

---

## 三、待决策的问题（未擅自改动）

以下问题基于源码证据成立，但修复会改变现有行为、权限模型或需要架构级改造。列出供你决定是否处理。

### D-1【高】READ_TOKEN 持有者可执行破坏性写操作

- **位置**：`hasWritePermission()`（4258-4262）。
- **证据**：`if (env.READ_TOKEN && await hasReadPermission(...)) return true;`，即 READ_TOKEN / 会话 Cookie 可执行 `/api/clear`、单条删除。
- **触发**：任何持有 READ_TOKEN 者清空/删除消息。
- **影响**：名为"查看密钥"的凭据实际拥有删除权。若分发给只读观察者，可抹除通知历史。
- **为何未改**：这是**有意设计**——网页面板的按分类清空、整体清空、单条删除都依赖此权限（v3.7.0 刚按你的要求加了分类清空）。直接去掉会让面板功能失效。
- **建议**：若需要只读角色，新增独立的 `READ_ONLY_TOKEN`（只能读不能写）用于分发；面板操作仍走 READ_TOKEN/会话。
- **验证**：用 READ_TOKEN 调 `POST /api/clear`，当前返回 `deleted>0`。

### D-2【高】未配置 READ_TOKEN 时读接口默认公开

- **位置**：`hasReadPermission()`（4204-4206，`if (!expected) return true;`）。
- **影响**：只设 SEND_TOKEN、不设 READ_TOKEN 的常见部署，任何人可读全部消息、导出、状态、渠道配置。若 SEND_TOKEN 也未设（完全公开模式），清空接口也公开。
- **为何未改**：这是项目"个人自建、免登录"的核心设计之一，改成默认拒绝会破坏现有公开部署。
- **建议**：增加一个可选开关（如 `PUBLIC_READ=false` 默认收紧），或在部署脚本里对"未设 READ_TOKEN"给出醒目风险提示。

### D-3【中】会话无服务端吊销，注销不彻底

- **位置**：`createSessionToken` / `verifySessionToken` / `/api/logout`。
- **影响**：无状态令牌只含过期时间与随机数，不含租户/密钥版本；`/api/logout` 仅清除 Cookie，服务端无状态变更，窃取的 Cookie 在过期前（7 天）仍可用。
- **建议**：payload 增加租户、密钥版本、会话 ID；KV/DO 维护吊销列表或 epoch；缩短 TTL。属架构改造。

### D-4【中】租户未配独立密钥时继承全局密钥

- **位置**：`scopeEnv()`（5153-5180，`Object.assign({}, env)`）。
- **影响**：租户缺 readToken 时全局 READ_TOKEN 可读其数据；缺 sendKey 时全局 SEND_TOKEN 可发。结合 D-3 会话可跨租户。
- **建议**：租户密钥强制必填；`scopeEnv` 无条件用租户值覆盖（空则置空而非继承）。

### D-5【中】租户日配额可经 `/<key>.send` 与 RouterHook 端点绕过

- **位置**：`serverchanSend()`、`/api/routerhook/*` 分支未调用 `checkTenantQuota`。
- **影响**：租户配额形同虚设，可无限发送。
- **建议**：配额检查下沉到统一发送入口（`saveMessage`），覆盖所有发送路径。

### D-6【中】限流的"密钥维度"可被 body 传参绕过

- **位置**：`checkSendRateLimit()` 只从 Header/query 取 token；`extractToken()` 支持 body token。
- **影响**：把 token 放 JSON body 时密钥指纹为 `anon`，单密钥限流维度失效。
- **建议**：解析 body 后再做限流，让 body token 参与指纹。

### D-7【中】KV 读失败时发送鉴权 fail-open

- **位置**：`hasSendPermission()` + `getCurrentSendKey()`（catch 返回空串）。
- **影响**：仅配轮换密钥（无 SEND_TOKEN）的部署，KV 抖动期间发送接口变为公开。攻击者难以主动触发，但生产中 KV 短暂故障可见。
- **建议**：区分"未配置"与"读取失败"，KV 读失败且无 SEND_TOKEN 时 fail-closed（503）。

### D-8【中】无效 JSON 导致模板被静默清空

- **位置**：`parseBody()`（JSON 解析失败返回 `{}`）+ `PUT /api/templates`。
- **影响**：管理员误提交畸形 JSON 会静默清空所有模板且返回 200。
- **建议**：`parseBody` 解析失败抛 400；或模板端点拒绝空对象。

### D-9【低】`/api/tenant` 无鉴权

- **位置**：路由 6968-6971。
- **影响**：匿名可查租户名称/计划/配额（无密钥明文），可作侦察。
- **建议**：要求租户或全局 READ_TOKEN。

### D-10【低】Cookie Secure 依赖请求协议

- **位置**：`sessionCookieHeader()`。
- **影响**：Flexible SSL 等边缘终结 TLS 回源 HTTP 场景，Cookie 可能缺 Secure。Workers 对外通常 HTTPS，影响有限。
- **建议**：无条件加 Secure，或依据 `CF-Visitor` 头判断。

### D-11【低】登录限速为 isolate 内存

- **位置**：`loginAttempts` Map。
- **影响**：分布式多 isolate 下 8 次/5 分钟限速可跨 isolate 绕过（源码注释已自认）。
- **建议**：用 KV/DO 共享计数，或配置 Cloudflare WAF Rate Limiting。

### D-12【低】总数缓存与 TTL 过期 / 清空边界不一致

- **位置**：`bumpVersion` / `countMessages` / `clearMessages` / `/api/messages` version 短路。
- **影响**：TTL 自然过期不触发版本更新，前端 version 短路导致过期消息驻留 UI；`clearMessages` 单批上限 1000 条，超过时只删前 1000 却把缓存置 0。
- **建议**：清空改分批循环；前端对 total 定期强制刷新；分页边界统一。

### D-13【低】其他低危项

- 幂等键 TOCTOU（`readIdempotency`/`writeIdempotency` 非原子，并发重试可重复落库）。
- 并发删除导致计数缓存丢失更新（`bumpCountCache` 非原子）。
- 密钥轮换非原子（3 次串行 put，中途失败留不一致状态）。
- `maskWebhook()` 对自定义 Webhook 路径末段长随机串脱敏不完整。
- CSV 首字符防护未覆盖前导空格（取决于客户端表格软件）。
- `/api/export` 文档称 limit 1~1000，实际受 `clampLimit` 上限 200 收敛。

---

## 四、已检查且确认安全的方面

- **XSS**：消息 title/content/source、来源 chip、导出、API 文档均转义；富文本 `sanitizeRichHtml()` 采用 escape-then-allowlist，丢弃所有属性，链接协议白名单，实测 `<script>`、`onerror`、`javascript:`、实体编码绕过均被拦截。
- **CSV 公式注入**：服务端与前端均对 `= + - @ \t \r` 首字符加 `'`。
- **管理密钥不入 URL**：`extractAdminToken()` 只读 Header/Body，管理端点均用 `hasAdminPermission`。
- **SEND_TOKEN / READ_TOKEN 发送路径分离**：发送只认 SEND_TOKEN/轮换密钥，不认 READ_TOKEN。
- **错误不泄露**：异常统一返回泛化 `internal server error`，堆栈仅进 console；Webhook 错误脱敏。
- **CORS**：不设置 `Allow-Origin`，跨站读取被阻止。
- **CSP**：`img-src 'self' data:` 不放行外部图片；Turnstile 脚本注入对 `<` 做 unicode 转义防 `</script>` 截断。
- **无 eval / new Function / setTimeout(string)**。
- **输入边界**：`clampInt/clampLimit/clampOffset` 正确处理 NaN/Infinity/负数/小数；请求体 256KB 上限。
- **响应头**：`Cache-Control: no-store` 应用于 JSON/HTML/导出。
- **时序安全**：`timingSafeEqual` 常量时间比较，长度差异纳入比较。

---

## 五、修复优先级建议

1. 若 READ_TOKEN 会分发给只读人员 → 优先做 D-1（独立只读令牌）。
2. 若不希望通知内容公开 → 优先做 D-2（部署时强制 READ_TOKEN 或显式公开开关）。
3. 多租户/团队模式若在生产使用 → D-4、D-5。
4. 其余按需排期；D-11 建议直接用 Cloudflare WAF 补限速。

---

## 六、验证方法汇总

- 本地全量：`for f in _test_*.mjs _audit_responsive.mjs; do node "$f"; done` —— 32/32 通过。
- 安全专项：`node _test_security_v371.mjs` —— 24/24 通过。
- 渲染语法/DOM：`_test_render_syntax.mjs`（ALL SCRIPTS VALID）、`_test_render_dom.mjs`（pass=6 fail=0）。
- 响应式实测：Playwright + Edge，1440×900 / 390×844 登录页与内页，页脚首屏可见、横向溢出 0。
- 线上端到端：版本号、渠道顺序、页脚、按分类清空（实测删除成功）、鉴权状态接口均通过。
