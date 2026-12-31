/**
 * Cloudflare Notify —— 单文件版 Worker
 * 功能与 src/ 多文件版完全一致：URL 发消息、JSON/表单 API、Web 查看页、双密钥、增量检查、清空。
 * 本文件自包含，可直接粘贴到 Cloudflare Workers 在线编辑器（Edit code）部署。
 *
 * ============================ 在线部署步骤 ============================
 * 1. Cloudflare Dashboard → Workers & Pages → Create worker → 起名字 → Deploy。
 * 2. 进入该 Worker → Edit code → 全选替换为该文件内容 → Save and deploy。
 * 3. Settings → Variables → KV Namespace Bindings → Add binding：
 *      Variable name 填 NOTIFICATIONS，Namespace 选择（或新建）一个 KV namespace。
 *    ⚠ 变量名必须是 NOTIFICATIONS，代码里按这个名字读取。
 * 4. Settings → Variables → Secrets → Add secret（强烈建议设置）：
 *      SEND_TOKEN = 发送密钥（调用 /send、/api/send 时必带）
 *      READ_TOKEN = 查看密钥（可选；设置后网页需登录才能看通知与接入地址）
 * 5. 保存绑定与密钥后立即生效，无需重新部署代码。
 *    访问 https://<你的worker名>.<你的子域>.workers.dev 查看通知页。
 *    若设置了 READ_TOKEN，会先看到登录页，输入它即可进入。
 *
 * ======================== 企微主动推送（可选） ========================
 * 效果：每次 /send 收到消息后，Worker 立即把同一条消息推到已配置的渠道，手机实时收到。
 * 拿 Webhook：企微 App → 进入/新建一个内部群 → 群右上角「…」→ 群机器人
 *           → 添加机器人（起名如「通知助手」）→ 复制 Webhook 地址
 *           形如 https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=xxxxxxxx
 * 配置：登录网页 →「通知渠道」→ 企微 → 粘贴 Webhook → 保存（写入 KV meta:channels）。
 *      无需在 Worker 里设置任何渠道 Secret；网页保存后立即生效。
 * 验证：POST /api/test-wecom?token=<SEND_TOKEN> 会往群里发一条测试消息；
 *      或普通发送后看响应里的 wecom 字段（{configured,ok,error}）。
 * 说明：推送失败（如 URL 失效）只影响主动推送，消息仍会正常存入网页收件箱。
 * ======================================================================
 *
 * ====================== 密钥分层与安全轮换（v1.3） ======================
 * 两级密钥，职责分离：
 *   1) SEND_TOKEN（Secret，管理主密钥）：只在后台管理用，绝不填进软件或 URL。
 *      用于轮换密钥、查看当前密钥。Secret 在 Workers 运行时只读，故不可轮换。
 *   2) 轮换推送密钥（KV，meta:sendkey）：由管理接口随机生成，填进软件/URL 的就是它。
 *      一键轮换后旧密钥立即失效，把泄露影响压到最小。
 * 发送时两种密钥都可通过（兼容旧配置），但推荐软件只用轮换密钥。
 *
 * 管理接口（均需 SEND_TOKEN 作管理凭证，轮换密钥无权调用，防拒绝服务）：
 *   POST /api/key/rotate  → 生成新轮换密钥并写入 KV，返回 { key }；旧 key 立即失效
 *   GET  /api/key/current → 查看当前轮换密钥（需管理凭证）
 *
 * 更安全的传参（避免密钥进入 URL 历史/日志/Referer/聊天记录）：
 *   ① Header：X-Token: <key> 或 Authorization: Bearer <key>
 *   ② POST body：JSON 或表单里带 token 字段
 *   ③ 方糖 path 形式 /<key>.send（软件只能填 URL 时用），配合定期轮换
 * ======================================================================
 *
 * ==================== 查看页的访问控制（v1.4，默认开启） ====================
 * 设置了 READ_TOKEN 时，查看页与只读接口都需要凭据：
 *   · 打开网页 → 服务端只返回**最小登录页**，里面没有推送地址、密钥、通知列表
 *     这些 DOM。删掉任何遮罩 div 也看不到（旧版是纯前端遮罩，属真实漏洞）。
 *   · 输入 READ_TOKEN → POST /api/login → 服务端签发 HttpOnly 会话 Cookie
 *     （HMAC-SHA256 签名，密钥就是 READ_TOKEN，7 天有效）→ 之后自动带上。
 *   · 密钥不落 localStorage，JS/XSS 都读不到；改 READ_TOKEN 会让旧会话立即失效。
 *   · 直接访问 /?token=<READ_TOKEN> 也能进：服务端换发 Cookie 并 302 到干净地址。
 *   · 同一 IP 5 分钟内登录失败 8 次会被临时锁定（429）。
 * 未设置 READ_TOKEN 时保持零配置的公开模式（页面本身不含任何密钥）。
 * ======================================================================
 *
 * ====================== 富文本消息展示（v1.7） ======================
 * 推送正文支持有限 HTML 渲染（加粗/斜体/链接/换行/列表/代码块/引用/标题等）：
 *   <b>加粗</b> <a href="https://x.com">链接</a> <br> <p> <ul><li> <pre><code> <blockquote> ...
 * 安全：服务端 escape-then-allowlist 白名单消毒——先全量转义再只还原白名单标签，
 *   script/iframe/img 及所有事件属性保持转义原样显示；a 只放行 http/https/mailto
 *   协议的 href 并强制 rel="noopener noreferrer"。纯文本消息保留原始换行。
 * API：GET /api/messages 每条消息附加 isRich / contentHtml / previewText 三个字段，
 *   原 title/content 等字段原样保留，旧客户端不受影响。
 * 企微推送：正文自动做 HTML→markdown 转换（加粗/链接/换行保留语义）。
 * ======================================================================
 *
 * ====================== RouterHook 路由器通知兼容（v1.8） ======================
 * 专用接口：POST /api/routerhook/{event}?device=<设备标识>
 *   event：manuINFO / cronINFO / ifUP / newDHCP / rh_* 传感器；未知事件通用接收不丢弃。
 *   鉴权：X-Token / Authorization: Bearer / body token / query token（复用发送密钥体系）。
 *   响应体含 "success" 字符串——RouterHook 的 sender.sh 靠 grep success 判定成功。
 * 普通事件立即生成「中文摘要 + 完整原始 JSON」通知；rh_* 传感器进入 Durable Object
 *   按设备独立聚合，固定 60 秒窗口（ROUTERHOOK_WINDOW_SECONDS 可配 30/60/120），
 *   窗口到期生成一条汇总通知，企微只推汇总后的消息，避免刷屏。
 * 绑定：Durable Object namespace = ROUTERHOOK_SENSOR（见 wrangler.toml 的 binding/migration）。
 *   未绑定时自动降级为逐条即时通知，数据不丢失。
 * ======================================================================
 *
 * ====================== 方糖 / Server酱 兼容推送 ======================
 * 把「轮换推送密钥」当作你的 key（也可用 SEND_TOKEN，但不推荐放进 URL）：
 *   https://<你的域名>/<key>.send
 * 用法（兼容方糖 text/desp 与 Server酱 title/desp 参数）：
 *   https://<你的域名>/<key>.send?text=标题&desp=正文
 *   curl -X POST "https://<你的域名>/<key>.send" -d "title=标题&desp=正文"
 * 返回同时兼容 errno（方糖）与 code（Server酱³）两种判定：{code:0,errno:0,...}
 * 注意：写死 sc.ftqq.com 域名的软件无法迁移，只有能自定义 Webhook/服务器地址的软件可用。
 * ======================================================================
 *
 * 最简单的发送消息方式（浏览器地址栏 / curl / 快捷指令）：
 *   https://<你的域名>/send?token=<SEND_TOKEN>&title=标题&content=正文
 *
 * 自定义域名：Settings → Triggers → Custom Domains → Add Custom Domain，
 * 域名需已接入该 Cloudflare 账户，平台自动配置 CNAME 与免费 SSL。
 *
 * 用 wrangler 本地跑单文件（可选）：新建 wrangler.toml，写
 *   name = "cloudflare-notify"
 *   main = "worker.js"
 *   compatibility_date = "2026-11-16"
 *   [[kv_namespaces]]
 *   binding = "NOTIFICATIONS"
 *   id = "<你的KV ID>"
 * 然后 npx wrangler dev。
 * ====================================================================
 */

// ============================== 内嵌 Web UI ==============================
// 安全模型（v1.4）：
//   1) 页面本体由服务端鉴权——配置了 READ_TOKEN 时，未通过验证的请求只会拿到
//      「最小登录页」，里面**不存在**任何推送地址 / 密钥 DOM，删遮罩也看不到。
//   2) 验证通过后签发 HttpOnly 会话 Cookie（HMAC-SHA256 签名，密钥=READ_TOKEN）。
//      Cookie 不落地 localStorage，JS 读不到，XSS 也偷不走。
//   3) READ_TOKEN 未配置时视为公开模式，保持零配置即可用的体验。

// 品牌 favicon：内联 data URI，无需额外文件/请求/KV 绑定。
// Apple 蓝 #007AFF 圆角方块 + 白色四角星，与最新版页面 logo（--primary / --lg-blue）一致；
// CSP img-src 已允许 data:。用 encodeURIComponent 构造，避免 SVG 中的 # / < > 破坏 HTML 属性或 URL 语义。
const FAVICON_LINK = '<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
    '<rect width="64" height="64" rx="16" fill="#007AFF"/>' +
    '<path fill="#fff" d="M32 9c1.5 11 9.5 19 20.5 21-11 2-19 10-20.5 21-1.5-11-9.5-19-20.5-21C22.5 28 30.5 20 32 9z"/>' +
    '</svg>'
  ) + '" />';

// v3.7.5 站点页脚：与顶部快捷导航同款圆角卡片，横向胶囊排布，登录页与内页共用。
// 包含 Power By CKevens（作者 GitHub 主页 + 内联图标）、"本项目基于 Cloudflare Notify 搭建"
// （仅 Cloudflare Notify 带项目仓库链接与内联图标）、商用授权与个人搭建合并后的单个入口
// （统一指向 COMMERCIAL_LICENSE.md），以及对 Cloudflare / GitHub 的感谢。
// 全部走 self 链接或内联 SVG，符合 CSP。
const SITE_FOOTER_HTML = `
<footer class="site-foot">
  <div class="foot-card">
    <div class="foot-group foot-main">
      <span class="foot-label">Power By</span>
      <a class="foot-brand" href="https://github.com/CKevens" target="_blank" rel="noopener noreferrer" title="CKevens 的 GitHub 主页">
        <svg class="foot-gh" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z"></path></svg>
        <span>CKevens</span>
      </a>
      <span class="foot-sep" aria-hidden="true">·</span>
      <span class="foot-project-wrap">
        <span class="foot-based">本项目基于</span>
        <a class="foot-brand foot-project" href="https://github.com/CKevens/cloudflare-notify" target="_blank" rel="noopener noreferrer" title="Cloudflare Notify 项目仓库">
          <svg class="foot-gh" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z"></path></svg>
          <span>Cloudflare Notify</span>
        </a>
        <span class="foot-based">搭建</span>
      </span>
    </div>
    <a class="foot-pill" href="https://github.com/CKevens/cloudflare-notify/blob/main/COMMERCIAL_LICENSE.md" target="_blank" rel="noopener noreferrer" title="商用授权与个人搭建说明">商用授权 / 个人搭建</a>
    <div class="foot-group foot-thanks">
      <span class="foot-dot" aria-hidden="true"></span>
      <span>感谢&nbsp;<a href="https://www.cloudflare.com/" target="_blank" rel="noopener noreferrer">Cloudflare</a>&nbsp;与&nbsp;<a href="https://github.com/" target="_blank" rel="noopener noreferrer">GitHub</a>&nbsp;提供的免费服务</span>
    </div>
  </div>
</footer>`;

const UI_CSS = `
  /* ---------- Apple UI：弹簧 / 物理感动效（优先 transform / opacity，避免重排） ---------- */
  @keyframes apple-card-in {
    from { opacity: 0; transform: translate3d(0, 14px, 0); filter: blur(6px); }
    to   { opacity: 1; transform: translate3d(0, 0, 0); filter: blur(0); }
  }
  @keyframes apple-pop-in {
    from { opacity: 0; transform: translate3d(0, -6px, 0) scale(.96); }
    to   { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
  }
  @keyframes apple-sheet-in {
    from { opacity: 0; transform: translate3d(0, 18px, 0) scale(.98); }
    to   { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
  }
  /* ---------- v3.7.5 站点页脚：圆角卡片、整行居中，小屏自适应换行，登录页与内页共用 ---------- */
  /* v3.8.7：与 .wrap 共用 --page-pad 与限宽，保证桌面/移动各断点下页脚横条与上方内容左右严格对齐 */
  .site-foot {
    margin: 0 auto 0; padding: 0 var(--page-pad) calc(14px + env(safe-area-inset-bottom));
    width: 100%; max-width: var(--max-w); box-sizing: border-box;
  }
  .site-foot .foot-card {
    display: flex; align-items: center; justify-content: center;
    flex-wrap: wrap; gap: 8px 18px;
    padding: 9px 14px; background: var(--card); border: var(--line);
    border-radius: 14px; box-shadow: var(--card-shadow);
    font-size: 11.5px; line-height: 1.7; color: var(--muted); text-align: center;
  }
  .site-foot .foot-group { display: inline-flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: 6px 10px; min-width: 0; }
  .site-foot .foot-main { flex-wrap: nowrap; white-space: nowrap; }
  .site-foot .foot-label { color: var(--muted); opacity:.85; white-space: nowrap; }
  .site-foot .foot-sep { color: var(--border); opacity:.9; }
  .site-foot .foot-project-wrap { display:inline-flex; align-items:center; gap:4px; white-space:nowrap; }
  .site-foot .foot-based { color: var(--text); opacity:.9; white-space:nowrap; }
  .site-foot .foot-brand { display:inline-flex; align-items:center; gap:5px; font-weight:600; color:var(--text); text-decoration:none; }
  .site-foot .foot-gh { width:13px; height:13px; flex:none; fill:currentColor; vertical-align:-2px; }
  .site-foot .foot-pill {
    padding: 2px 9px; border-radius: 999px; background: var(--bg);
    border: 1px solid var(--border); color: var(--primary); text-decoration: none; white-space: nowrap;
  }
  .site-foot a { color:var(--primary); text-decoration:none; border-bottom:1px solid transparent; }
  .site-foot a:hover, .site-foot a:focus-visible { border-bottom-color:var(--primary); }
  .site-foot .foot-pill:hover, .site-foot .foot-pill:focus-visible { border-color: var(--primary); border-bottom-color: var(--primary); }
  .site-foot .foot-thanks { color: var(--muted); white-space: nowrap; }
  .site-foot .foot-dot { width:7px; height:7px; flex:none; border-radius:50%; background:#16a34a; box-shadow:0 0 0 3px rgba(22,163,74,.13); }
  @media (max-width: 600px) {
    /* v3.8.17：内页底部有 fixed 悬浮操作栏（刷新/折叠全部/回到顶部），body 只留出悬浮栏高度 +
       与顶部对称的一小段间距，避免页脚被遮挡的同时消除过大底部空隙。登录页无悬浮栏，排除。 */
    body:not(.login-body) { padding-bottom: calc(63px + env(safe-area-inset-bottom)); }
    .site-foot { padding: 0 var(--page-pad) 0; }
    .site-foot .foot-card { flex-direction: row; flex-wrap: wrap; align-items: center; gap: 6px 10px; padding: 9px 8px; font-size: clamp(8.8px, 2.85vw, 10.5px); }
    .site-foot .foot-main { flex: 1 1 100%; flex-wrap: nowrap; justify-content: center; gap: 3px 5px; }
    .site-foot .foot-project-wrap { gap: 2px; }
    .site-foot .foot-brand { gap: 3px; }
    .site-foot .foot-gh { width: 11px; height: 11px; }
    .site-foot .foot-pill { padding: 2px 5px; }
    .site-foot .foot-thanks { flex: 0 0 auto; justify-content: center; }
  }
  @media (max-width: 360px) {
    .site-foot .foot-card { gap: 4px 6px; font-size: clamp(8.2px, 2.7vw, 9px); }
    .site-foot .foot-pill { padding: 2px 4px; }
  }
  /* ---------- Apple UI 设计令牌（Apple Design System：克制、留白、系统色） ---------- */
  :root {
    --page-pad: 20px;
    --max-w: 960px;
    --bg: #F5F5F7;
    --card: rgba(255,255,255,.78);
    --card-solid: #ffffff;
    --glass: rgba(255,255,255,.72);
    --fill: #F2F2F7;
    --glass-border: rgba(0,0,0,.08);
    --text: #1D1D1F;
    --muted: #6E6E73;
    --muted-strong: #424245;
    --border: rgba(0,0,0,.09);
    --line: 1px solid var(--border);
    --primary: #007AFF;
    --primary-hover: #0066D6;
    --danger: #FF3B30;
    --ok: #34C759;
    --orange: #FF9500;
    --radius-card: 20px;
    --radius-ctrl: 12px;
    --radius-input: 10px;
    --radius-modal: 24px;
    --fs-title: 32px;
    --fs-sub: 18px;
    --fs-body: 15px;
    --fs-aux: 13px;
    --font-apple: -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text",
                  "Helvetica Neue", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
    --font-mono: "SF Mono", SFMono-Regular, ui-monospace, Menlo, Monaco, Consolas, monospace;
    --ease-spring: cubic-bezier(0.22, 1, 0.36, 1);
    --ease-press: cubic-bezier(0.25, 0.1, 0.25, 1);
    --dur-press: 200ms;
    --dur-enter: 380ms;
    --blur-glass: saturate(180%) blur(20px);
    --shadow: 0 8px 30px rgba(0,0,0,.08);
    --card-shadow: 0 8px 30px rgba(0,0,0,.08);
    --card-shadow-hover: 0 12px 36px rgba(0,0,0,.11);
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #000000;
      --card: rgba(44,44,46,.82);
      --card-solid: #2C2C2E;
      --glass: rgba(44,44,46,.76);
      --fill: #1C1C1E;
      --glass-border: rgba(255,255,255,.12);
      --text: #F5F5F7;
      --muted: #98989D;
      --muted-strong: #D1D1D6;
      --border: rgba(255,255,255,.12);
      --primary: #0A84FF;
      --primary-hover: #409CFF;
      --danger: #FF453A;
      --ok: #30D158;
      --orange: #FF9F0A;
      --shadow: 0 8px 30px rgba(0,0,0,.45);
      --card-shadow: 0 8px 30px rgba(0,0,0,.45);
      --card-shadow-hover: 0 12px 36px rgba(0,0,0,.55);
    }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: var(--font-apple);
    background: var(--bg);
    color: var(--text);
    line-height: 1.6;
    font-weight: 400;
    -webkit-font-smoothing: antialiased;
  }
  .wrap { max-width: var(--max-w); margin: 0 auto; padding: 28px var(--page-pad) 18px; }

  /* ---------- 页头 ---------- */
  header.top {
    display: flex; align-items: center; justify-content: space-between;
    flex-wrap: wrap; gap: 12px; margin-bottom: 18px; padding: 0 2px;
  }
  .brand { display: flex; align-items: center; gap: 12px; }
  .brand .logo {
    width: 40px; height: 40px; border-radius: 11px; flex: none;
    background: var(--primary);
    display: flex; align-items: center; justify-content: center;
    color: #fff; box-shadow: var(--shadow);
  }
  .brand .logo svg { width: 55%; height: 55%; display: block; }
  .brand h1 { font-size: var(--fs-sub); font-weight: 600; margin: 0; letter-spacing: -.2px; }
  .brand .sub { font-size: var(--fs-aux); color: var(--muted); }
  .status { display: flex; align-items: center; justify-content: flex-end; gap: 8px; flex-wrap: wrap; font-size: 13px; color: var(--muted); }
  .status-actions { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--muted); }
  .dot.live { background: var(--ok); box-shadow: 0 0 0 3px rgba(22,163,74,.15); }
  .dot.error { background: var(--danger); }

  /* ---------- v3.4 方片卡片：每个模块独立成卡，带柔和阴影 ---------- */
  .panel { background: transparent; border: 0; box-shadow: none; border-radius: 0; overflow: visible; }
  /* v3.8.15：功能菜单、统计看板、最近通知均独占一行全宽铺开，
     页面自然滚动、无内部滚动条，视觉统一、易读易用。 */
  .panel-cols {
    display: grid; grid-template-columns: minmax(0, 1fr);
    gap: 16px; align-items: start;
  }
  .panel-side {
    display: flex; flex-direction: column; gap: 16px;
    min-width: 0;
  }
  .panel-main {
    display: grid; grid-template-columns: minmax(0, 1fr);
    gap: 16px; align-items: start;
    min-width: 0;
  }
  .panel-main > #sec-team { grid-column: 1 / -1; }
  .panel-side > .section, .panel-main > .section { flex: 0 0 auto; }
  /* 通知卡片铺满列高；消息列表从顶部开始排列，最新消息始终在卡片顶部可见 */
  #sec-list { display: flex; flex-direction: column; min-height: 0; }
  #list { flex: 1 1 auto; display: flex; flex-direction: column; justify-content: flex-start; }
  @media (max-width: 980px) {
    .panel-cols { grid-template-columns: 1fr; align-items: start; }
    .panel-main { grid-template-columns: 1fr; align-items: start; }
    .panel-side > .section:last-child, .panel-main > .section:last-child { flex: 0 0 auto; }
    #list { display: block; }
  }

  .section {
    position: relative; overflow: hidden;
    padding: 24px;
    background: var(--card); border: var(--line);
    border-radius: var(--radius-card); box-shadow: var(--card-shadow);
    -webkit-backdrop-filter: var(--blur-glass); backdrop-filter: var(--blur-glass);
    transition: box-shadow .25s var(--ease-spring), transform var(--dur-enter) var(--ease-spring), opacity var(--dur-enter) var(--ease-spring);
    animation: apple-card-in var(--dur-enter) var(--ease-spring) both;
  }
  .section:hover { box-shadow: var(--card-shadow-hover); }
  .section::before {
    content: ''; position: absolute; left: 0; right: 0; top: 0; height: 3px;
    background: linear-gradient(90deg, var(--accent, var(--primary)), transparent 78%);
  }
  .section h2 { margin: 0; font-size: var(--fs-sub); font-weight: 700; letter-spacing: -.3px; display: flex; align-items: center; gap: 9px; }
  .section h2::before {
    content: ''; width: 10px; height: 10px; flex: none; border-radius: 3px;
    background: var(--accent, var(--primary));
  }
  .sec-desc { font-size: 12px; color: var(--muted); margin: 0 0 14px; line-height: 1.65; }
  .section .tool-head { padding-bottom: 12px; margin-bottom: 14px; border-bottom: var(--line); }
  /* 每个功能卡片的强调色（Apple 系统色系，便于一眼区分） */
  #sec-integration { --accent: #007AFF; }
  #sec-channels { --accent: #AF52DE; }
  #sec-reach { --accent: #5AC8FA; }
  #sec-rules { --accent: #FF9500; }
  #sec-key { --accent: #FF3B30; }
  #sec-send { --accent: #34C759; }
  #sec-tips { --accent: #8E8E93; }
  #sec-team { --accent: #5856D6; }
  /* v3.8.36：团队版 Apple UI 图标卡风格，与功能菜单/统计看板/最近通知统一 */
  #sec-team .tool-head { padding-bottom: 14px; margin-bottom: 14px; border-bottom: var(--line); }
  #sec-team .tool-head h2 {
    position: relative; font-size: 20px; font-weight: 700; letter-spacing: -.4px; color: var(--text); gap: 11px;
  }
  #sec-team .tool-head h2::before {
    content: ''; width: 26px; height: 26px; flex: none; border-radius: 8px; order: -1;
    background: var(--accent);
    box-shadow: 0 2px 7px color-mix(in srgb, var(--accent) 30%, transparent);
  }
  #sec-team .tool-head h2::after {
    content: ''; position: absolute; left: 8.5px; top: 50%; transform: translateY(-50%);
    width: 9px; height: 9px; border-radius: 2.5px; background: rgba(255,255,255,.94);
    pointer-events: none;
  }
  #sec-team .tool-badge {
    background: var(--fill); border: 0; color: var(--muted-strong);
    font-weight: 600; font-size: 11px; padding: 4px 11px; border-radius: 999px;
  }
  #sec-team .tool-badge.on { background: rgba(52,199,89,.14); color: var(--ok); }
  #sec-team .tool-note { font-size: 12.5px; color: var(--muted); margin: 0 0 16px; line-height: 1.65; }
  #sec-team .member-form {
    border: 0; background: var(--fill); border-radius: 16px;
    padding: 16px; margin-bottom: 14px;
  }
  #sec-team .member-form .row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 0; }
  #sec-team .member-form .row + .row { margin-top: 10px; }
  #sec-team .member-form .row:last-child { display: block; }
  #sec-team .member-form input {
    font-size: 13px; padding: 10px 12px; border-radius: 10px;
    background: var(--card-solid); border: 1px solid var(--border); color: var(--text);
    transition: border-color .15s, box-shadow .15s;
  }
  #sec-team .member-form input:focus {
    background: var(--card-solid); border-color: var(--primary);
    box-shadow: 0 0 0 3px rgba(0,122,255,.14);
  }
  #sec-team .member-form input::placeholder { color: var(--muted); opacity: .8; }
  #sec-team button.primary {
    height: 38px; font-size: 13px; font-weight: 600; padding: 0 18px;
    border-radius: 10px; background: var(--primary); border: 0; color: #fff;
    box-shadow: 0 2px 8px color-mix(in srgb, var(--primary) 28%, transparent);
    transition: background .15s, transform var(--dur-press) ease-out, box-shadow .15s;
  }
  #sec-team button.primary:hover {
    background: var(--primary-hover);
    box-shadow: 0 4px 12px color-mix(in srgb, var(--primary) 34%, transparent);
  }
  #sec-team button.primary:active { transform: scale(.97); }
  #sec-team .member-row {
    position: relative; background: var(--card-solid); border: 1px solid var(--border);
    border-radius: 14px; padding: 12px 14px; margin-bottom: 9px;
    box-shadow: 0 2px 10px rgba(0,0,0,.045);
    font-size: 12.5px; gap: 12px; align-items: center;
    transition: border-color .18s, box-shadow .18s;
  }
  #sec-team .member-row:hover {
    border-color: color-mix(in srgb, var(--accent) 35%, var(--border));
    box-shadow: 0 6px 18px rgba(0,0,0,.075);
  }
  #sec-team .member-row::before {
    content: ''; width: 26px; height: 26px; flex: none; border-radius: 8px;
    background: var(--accent);
    box-shadow: 0 2px 7px color-mix(in srgb, var(--accent) 28%, transparent);
  }
  #sec-team .member-row > div:first-child { flex: 1 1 auto; min-width: 0; }
  #sec-team .member-row b { font-size: 13px; font-weight: 600; color: var(--text); }
  #sec-team .member-row .m-id { font-size: 11px; color: var(--muted); }
  #sec-team .member-row .m-quota { font-size: 11px; color: var(--muted); margin-top: 4px; }
  #sec-team .member-row .msg-actions { gap: 6px; }
  #sec-team .member-row .msg-actions button {
    font-size: 11px; padding: 5px 11px; border-radius: 8px;
    background: var(--fill); border: 1px solid transparent; color: var(--muted-strong);
  }
  #sec-team .member-row .msg-actions button:hover { background: var(--card-solid); border-color: var(--border); }
  #sec-team .member-row .msg-actions button.danger { color: var(--danger); }
  #sec-team #memberList .hint, #sec-team > .hint {
    background: var(--fill); border-radius: 12px; padding: 13px 15px;
    font-size: 12px; color: var(--muted); margin: 0 0 12px; line-height: 1.6;
  }
  #sec-team > .hint { margin-top: 12px; margin-bottom: 0; }
  #sec-team .inline-status { border-radius: 10px; font-size: 11.5px; }
  @media (max-width: 600px) {
    #sec-team .member-form { padding: 14px; }
    #sec-team .member-form .row { grid-template-columns: 1fr; }
    #sec-team .member-form input { font-size: 16px; }
    #sec-team button.primary { width: 100%; }
    #sec-team .member-row { flex-wrap: wrap; padding: 12px; }
    #sec-team .member-row > div:first-child { flex: 1 1 100%; }
  }
  #sec-stats { --accent: #32ADE6; }
  #sec-list { --accent: #30B0C7; }

  /* ---------- v3.8.9：左侧功能菜单 + DUX 风格点击弹出窗 ----------
     v3.8.39 Apple UI 专属图标卡：7 个功能各配专属 SF Symbols 风格线性图标，
     放进 44px 彩色圆角徽章（渐变 + 同色柔光阴影 + 内高光），
     竖向居中标题/描述、hover 强调色描边抬升，单行不换行。 */
  .side-menu-grid {
    display: grid; grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 11px; margin-top: 6px;
  }
  .side-item {
    position: relative;
    display: flex; flex-direction: column; align-items: center; justify-content: flex-start;
    gap: 10px; padding: 18px 8px 14px; text-align: center; cursor: pointer;
    border: 1px solid var(--border); border-radius: 18px; background: var(--card-solid);
    color: var(--text); box-shadow: 0 2px 10px rgba(0,0,0,.045);
    transition: background .18s, box-shadow .24s var(--ease-spring), transform var(--dur-press) ease-out, opacity var(--dur-press) ease-out, border-color .18s;
  }
  .side-item:hover {
    border-color: color-mix(in srgb, var(--accent, var(--primary)) 32%, transparent);
    background: var(--card-solid);
    box-shadow: 0 8px 22px color-mix(in srgb, var(--accent, var(--primary)) 16%, rgba(0,0,0,.08));
    transform: translateY(-3px);
  }
  .side-item:active { transform: scale(.97); opacity: .82; }
  .side-item .side-dot {
    width: 44px; height: 44px; flex: none; border-radius: 13px;
    background: linear-gradient(180deg, color-mix(in srgb, var(--accent, var(--primary)) 88%, #fff), var(--accent, var(--primary)));
    color: #fff; display: flex; align-items: center; justify-content: center;
    box-shadow: 0 4px 12px color-mix(in srgb, var(--accent, var(--primary)) 38%, transparent),
                inset 0 1px 0 rgba(255,255,255,.32);
    transition: transform .24s var(--ease-spring);
  }
  .side-item:hover .side-dot { transform: scale(1.06); }
  .side-item .side-dot::after { display: none; }
  .side-item .side-dot svg { display: block; }
  .side-item .side-txt {
    flex: 0 0 auto; width: 100%; min-width: 0;
    display: flex; flex-direction: column; align-items: center; gap: 4px;
  }
  .side-item .side-txt b {
    font-size: 13.5px; font-weight: 600; letter-spacing: -.25px; line-height: 1.3;
    white-space: nowrap; color: var(--text);
  }
  .side-item .side-txt small {
    font-size: 10.5px; color: var(--muted); line-height: 1.35; white-space: nowrap;
  }
  .side-item .side-arrow { display: none; }
  @media (max-width: 980px) { .side-menu-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
  @media (max-width: 600px) {
    .side-menu-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .side-item { padding: 15px 6px 12px; }
    .side-item .side-dot { width: 40px; height: 40px; border-radius: 12px; }
    .side-item .side-txt b { font-size: 12.5px; }
  }
  @media (max-width: 360px) { .side-menu-grid { grid-template-columns: 1fr; } }

  /* 弹出遮罩 + 居中圆角卡片（DUX 登录弹窗风格，Apple 设计语言） */
  .side-popup {
    position: fixed; inset: 0; z-index: 45;
    display: flex; align-items: center; justify-content: center; padding: 20px;
  }
  .side-popup[hidden] { display: none; }
  .side-popup-mask {
    position: absolute; inset: 0; background: rgba(0,0,0,.48);
    backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px);
    animation: apple-fade-in .22s ease-out both;
  }
  @keyframes apple-fade-in { from { opacity: 0; } to { opacity: 1; } }
  .side-popup-card {
    position: relative; z-index: 1; width: 100%; max-width: 560px;
    max-height: calc(100vh - 48px); display: flex; flex-direction: column;
    background: var(--card-solid); border: var(--line);
    border-radius: var(--radius-modal); box-shadow: var(--shadow);
    overflow: hidden;
    animation: apple-sheet-in .3s var(--ease-spring) both;
  }
  .side-popup-head {
    position: relative;
    display: flex; align-items: center; justify-content: space-between; gap: 12px;
    flex: none; padding: 18px 56px 18px 22px; border-bottom: var(--line);
    background: var(--card-solid);
  }
  /* v3.8.39：弹窗去重——顶部标题栏承载专属图标徽章 + 功能名 + 状态胶囊，隐藏内容区重复 .tool-head */
  .side-popup-head h3::before { display: none; }
  .side-popup-head h3 {
    margin: 0; font-size: 17px; font-weight: 700; letter-spacing: -.2px;
    display: flex; align-items: center; gap: 10px;
    flex: 1 1 auto; min-width: 0;
  }
  #popupTitleText { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .side-popup-head .popup-ico {
    width: 30px; height: 30px; flex: none; border-radius: 9px; color: #fff;
    display: inline-flex; align-items: center; justify-content: center;
    background: linear-gradient(180deg, color-mix(in srgb, var(--popup-accent, var(--primary)) 88%, #fff), var(--popup-accent, var(--primary)));
    box-shadow: 0 3px 8px color-mix(in srgb, var(--popup-accent, var(--primary)) 36%, transparent), inset 0 1px 0 rgba(255,255,255,.3);
  }
  .side-popup-head .popup-ico svg { width: 17px; height: 17px; }
  .side-popup-head .popup-right { display: flex; align-items: center; gap: 8px; flex: 0 1 auto; min-width: 0; flex-wrap: wrap; justify-content: flex-end; }
  .side-popup-head .tool-badge { margin: 0; font-size: 11px; padding: 4px 10px; white-space: nowrap; }
  .side-popup-body .section.active .tool-head { display: none !important; }
  .side-popup-body .section.active > .tool-note,
  .side-popup-body .section.active > p { margin-top: 0; }
  /* v3.8.45：关闭键脱离标题栏 flex 流，绝对锚定右上角，任何窄屏 / 多胶囊都不会被裁切 */
  .side-popup-close {
    position: absolute; right: 14px; top: 50%; transform: translateY(-50%);
    width: 30px; height: 30px; flex: none; display: inline-flex;
    align-items: center; justify-content: center; cursor: pointer;
    font-size: 19px; line-height: 1; color: var(--muted);
    border: 1px solid var(--border); border-radius: 50%; background: var(--bg);
    z-index: 2;
    transition: color .15s, border-color .15s, transform var(--dur-press) ease-out, opacity var(--dur-press) ease-out;
  }
  .side-popup-close:hover { color: var(--text); border-color: var(--primary); }
  .side-popup-close:active { transform: translateY(-50%) scale(.9); opacity: .7; }
  .side-popup-body { flex: 1 1 auto; overflow-y: auto; padding: 20px 22px 24px; overscroll-behavior: contain; }
  /* 弹窗内的 section 只提供内容，去掉自身卡片外壳，避免卡中卡 */
  .side-popup-body .section {
    display: none; border: 0; box-shadow: none; border-radius: 0;
    background: transparent; padding: 0; overflow: visible;
    animation: none; backdrop-filter: none; -webkit-backdrop-filter: none;
  }
  .side-popup-body .section:hover { box-shadow: none; }
  .side-popup-body .section::before { display: none; }
  .side-popup-body #sec-tips { display: none; }
  .side-popup-body #sec-tips.active { display: flex; flex-direction: column; }
  .side-popup-body .section.active { display: block; animation: apple-pop-in .26s var(--ease-spring) both; }
  @media (max-width: 600px) {
    .side-popup { padding: 10px; }
    .side-popup-card { max-height: calc(100vh - 20px); }
    .side-popup-head { flex-wrap: wrap; gap: 8px 10px; padding: 13px 50px 13px 16px; }
    .side-popup-head h3 { flex: 1 1 100%; font-size: 16px; padding-right: 2px; }
    .side-popup-head .popup-right { flex: 0 1 auto; justify-content: flex-start; }
    .side-popup-close { right: 11px; }
    .side-popup-body { padding: 16px; }
  }

  /* ---------- 表单 ---------- */
  label { display: block; font-size: var(--fs-aux); color: var(--muted); margin: 14px 0 5px; }
  label:first-of-type { margin-top: 0; }
  input, textarea {
    width: 100%; padding: 10px 12px; border-radius: var(--radius-input);
    border: 1px solid transparent; background: var(--fill); color: var(--text);
    font: inherit; font-size: var(--fs-body); outline: none;
    transition: box-shadow var(--dur-press) var(--ease-press), background var(--dur-press) var(--ease-press);
  }
  input:focus, textarea:focus { border-color: transparent; }
  textarea { min-height: 92px; resize: vertical; }
  .hint { font-size: 11px; color: var(--muted); margin-top: 6px; line-height: 1.6; word-break: break-word; }
  .hint.box {
    padding: 9px 11px; border: var(--line); border-radius: 9px;
    font-size: 12px; color: var(--text);
  }
  .hint.box.dashed { border-style: dashed; cursor: pointer; }
  .hint.box.dashed:hover { border-color: var(--primary); }
  .hint.box.ok { border-color: var(--ok); color: var(--ok); font-family: var(--font-mono); }
  .key-box { cursor: pointer; }
  .key-box:hover { border-color: var(--primary); }
  .key-box::after {
    content: ' · 点击复制'; font-family: var(--font-apple);
    font-size: 10px; opacity: .7;
  }

  /* ---------- 工具模块：统一头部 / 状态 / 卡片 ---------- */
  .tool-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .tool-head h2 { margin: 0; }
  .tool-badge {
    flex: none; font-size: 10.5px; color: var(--muted); line-height: 1.5;
    border: var(--line); border-radius: 999px; padding: 1px 8px;
  }
  .tool-badge.on { color: var(--ok); border-color: var(--ok); }
  .tool-note { font-size: 12px; color: var(--muted); margin: 7px 0 14px; line-height: 1.65; }
  .tool-note b { color: var(--text); font-weight: 600; }
  .inline-status {
    display: none; align-items: flex-start; gap: 7px; margin-top: 10px; padding: 8px 10px;
    border: var(--line); border-radius: 9px; font-size: 11.5px; line-height: 1.6;
    background: rgba(127,127,127,.05);
  }
  .inline-status.show { display: flex; }
  .inline-status .mark { flex: none; font-weight: 700; }
  .inline-status.ok { border-color: var(--ok); color: var(--ok); }
  .inline-status.err { border-color: var(--danger); color: var(--danger); }
  .inline-status.info { color: var(--muted); }

  /* ---------- 推送接入方式切换 ---------- */
  .intg-tabs { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; margin: 2px 0 12px; }
  .intg-tab {
    font-size: 11px; padding: 6px 4px; border-radius: 8px;
    border: var(--line); background: transparent; color: var(--muted); cursor: pointer;
    text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    transition: background var(--dur-press) ease-out, color var(--dur-press) ease-out,
                border-color var(--dur-press) ease-out, transform var(--dur-press) ease-out, opacity var(--dur-press) ease-out;
  }
  .intg-tab:hover { border-color: var(--primary); color: var(--text); }
  .intg-tab:active { transform: scale(.96); opacity: .72; }
  .intg-tab.active { background: var(--primary); border-color: var(--primary); color: #fff; }
  .intg-card { border: var(--line); border-radius: 16px; padding: 13px; background: var(--glass); }
  .intg-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .intg-copy { flex: none; padding: 4px 9px; font-size: 11px; }
  .intg-name { font-size: 12.5px; font-weight: 600; margin: 0; }
  .intg-scene { font-size: 11px; color: var(--muted); line-height: 1.6; margin: 8px 0 10px; }
  .intg-code {
    margin: 0; padding: 10px 11px; color: var(--text);
    white-space: pre-wrap; word-break: normal; overflow-wrap: anywhere;
  }
  .intg-card .hint { margin-top: 8px; }
  .intg-sep { height: 1px; background: var(--line); margin: 16px 0 14px; }
  .intg-quick-label { font-size: 11.5px; color: var(--muted); margin-bottom: 6px; }

  button {
    font: inherit; cursor: pointer; border-radius: var(--radius-ctrl); border: 1px solid transparent;
    background: var(--fill); color: var(--text); padding: 8px 13px; font-size: 14px;
    font-weight: 500;
    transition: background var(--dur-press) var(--ease-press), border-color var(--dur-press) var(--ease-press),
                opacity var(--dur-press) var(--ease-press), transform var(--dur-press) var(--ease-press);
  }
  button:hover { border-color: var(--primary); }
  button:active:not(:disabled) { transform: scale(.98); opacity: .8; }
  button:disabled { opacity: .45; cursor: not-allowed; transform: none; }
  button.primary { height: 44px; background: var(--primary); border-color: transparent; color: #fff; font-weight: 600; }
  button.primary:hover { background: var(--primary-hover); }
  button.ghost { background: transparent; border-color: var(--border); }
  button.ghost:hover { background: rgba(0,122,255,.08); }
  /* 顶部栏操作按钮：统一高度/圆角/边框/间距，文字按钮与图标按钮严格对齐 */
  .status .ghost, .status .icon-link {
    display: inline-flex; align-items: center; justify-content: center;
    height: 34px; box-sizing: border-box; padding: 0 12px;
    border: var(--line); border-radius: 9px; background: transparent;
    color: var(--muted); font-size: 12.5px; line-height: 1; text-decoration: none;
    transition: background .15s, border-color .15s, color .15s;
  }
  .status .ghost:hover, .status .icon-link:hover {
    border-color: var(--primary); color: var(--primary); background: rgba(79,140,255,.08);
  }
  .status .icon-link { width: 34px; height: 34px; padding: 0; flex: none; }
  .status .icon-link svg { width: 16px; height: 16px; display: block; fill: currentColor; }
  /* 个人版开关与顶部按钮同规格：34px 高 / 9px 圆角 / 同款边框与悬停反馈 */
  .status .edition-toggle {
    align-self: center; vertical-align: middle;
    height: 34px; box-sizing: border-box; padding: 0 10px; gap: 7px;
    border-radius: 9px; font-size: 12.5px; line-height: 1;
    transition: background .15s, border-color .15s, color .15s;
  }
  .status .edition-toggle:hover { border-color: var(--primary); background: rgba(79,140,255,.08); }
  .status .edition-toggle:hover .et-name { color: var(--primary); }
  button.danger { color: var(--danger); }
  button:disabled { opacity: .5; cursor: not-allowed; }
  .row { display: flex; gap: 8px; align-items: center; margin-top: 14px; flex-wrap: wrap; }

  /* ---------- 通知列表 ---------- */
  .list-head {
    display: flex; align-items: center; justify-content: space-between;
    gap: 10px; margin-bottom: 10px; flex-wrap: wrap;
  }
  /* v3.8.11：最近通知标题栏与统计看板 .tool-head 对齐（分隔线与内容起始齐平） */
  #sec-list > .list-head:first-child {
    padding-bottom: 12px; margin-bottom: 14px; border-bottom: var(--line);
  }
  .list-head h2 { margin: 0 0 0; }
  .list-actions { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
  .list-actions button {
    font-size: 11.5px; padding: 4px 9px; min-height: 28px; border-radius: 8px; line-height: 1.2;
  }
  .count { font-size: 11.5px; color: var(--muted); }

  .msg {
    border: var(--line); border-radius: 16px;
    margin-bottom: 8px; background: var(--glass); overflow: hidden;
    transition: border-color .2s ease-out, box-shadow .2s ease-out, transform var(--dur-press) ease-out;
  }
  .msg:hover { border-color: var(--primary); }
  .msg.open { box-shadow: 0 2px 10px rgba(0,0,0,.05); }
  .msg-head {
    display: flex; align-items: flex-start; gap: 10px; padding: 11px 14px;
    cursor: pointer; user-select: none;
  }
  .msg-head:hover { background: rgba(79,140,255,.05); }
  .msg-head:focus-visible { outline: 2px solid var(--primary); outline-offset: -2px; }
  .msg-chevron {
    flex: none; color: var(--muted); font-size: 11px; line-height: 1.7;
    transition: transform .18s ease;
  }
  .msg.open .msg-chevron { transform: rotate(90deg); color: var(--primary); }
  .msg-main { flex: 1 1 auto; min-width: 0; }
  .msg-row { display: flex; align-items: baseline; gap: 8px; }
  .msg .m-title {
    flex: 1 1 auto; min-width: 0; font-weight: 600; font-size: 14px; line-height: 1.5;
    word-break: break-word; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .msg .m-time { font-size: 11px; color: var(--muted); white-space: nowrap; flex: none; }
  .msg .m-source {
    font-size: 10px; padding: 1px 7px; border-radius: 999px; flex: none;
    background: rgba(79,140,255,.12); color: var(--primary);
    max-width: 110px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  /* 折叠态的正文摘要：两行 clamp——不展开也能读到内容 */
  .msg .m-preview {
    margin-top: 2px; font-size: 12.5px; line-height: 1.55; color: var(--muted);
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
    overflow: hidden; word-break: break-word;
  }
  .msg .m-preview:empty { display: none; }
  .msg.open .m-preview { display: none; }
  .msg .m-hint {
    flex: none; font-size: 11px; color: var(--muted); margin-top: 2px;
    opacity: 0; transition: opacity .15s;
  }
  .msg:hover .m-hint, .msg-head:focus-visible .m-hint { opacity: .8; }
  .msg.open .m-hint { display: none; }
  .msg-detail { padding: 0 14px 12px 35px; }
  .msg:not(.open) .msg-detail { display: none; }
  .msg .m-body {
    font-size: 13px; color: var(--text);
    word-break: break-word; border-top: var(--line); padding-top: 10px;
    max-height: 380px; overflow-y: auto;
  }
  /* 纯文本消息：pre-wrap 保留推送时的原始换行与空行 */
  .msg .m-body.text { white-space: pre-wrap; }
  /* 富文本消息：排版交给白名单标签，源码换行折叠为空格 */
  .msg .m-body.rich { white-space: normal; line-height: 1.7; }
  .msg .m-body.rich p, .msg .m-body.rich div, .msg .m-body.rich blockquote,
  .msg .m-body.rich pre, .msg .m-body.rich ul, .msg .m-body.rich ol { margin: 7px 0; }
  .msg .m-body.rich > :first-child { margin-top: 0; }
  .msg .m-body.rich > :last-child { margin-bottom: 0; }
  .msg .m-body.rich h1, .msg .m-body.rich h2, .msg .m-body.rich h3,
  .msg .m-body.rich h4, .msg .m-body.rich h5, .msg .m-body.rich h6 {
    margin: 12px 0 5px; font-weight: 600; line-height: 1.4;
  }
  .msg .m-body.rich h1 { font-size: 17px; }
  .msg .m-body.rich h2 { font-size: 16px; }
  .msg .m-body.rich h3 { font-size: 15px; }
  .msg .m-body.rich h4, .msg .m-body.rich h5, .msg .m-body.rich h6 { font-size: 14px; }
  .msg .m-body.rich a {
    color: var(--primary); text-decoration: none;
    border-bottom: 1px dashed rgba(79,140,255,.45); word-break: break-all;
  }
  .msg .m-body.rich a:hover { border-bottom-style: solid; }
  .msg .m-body.rich code {
    font-family: var(--font-mono);
    font-size: 12px; background: rgba(127,127,127,.14);
    padding: 1px 5px; border-radius: 4px;
  }
  .msg .m-body.rich pre {
    background: rgba(127,127,127,.10); border: var(--line); border-radius: 8px;
    padding: 9px 12px; overflow-x: auto; white-space: pre;
  }
  .msg .m-body.rich pre code { background: none; padding: 0; font-size: 12px; }
  .msg .m-body.rich blockquote {
    border-left: 3px solid var(--primary); padding: 2px 0 2px 10px; color: var(--muted);
  }
  .msg .m-body.rich ul, .msg .m-body.rich ol { padding-left: 22px; }
  .msg .m-body.rich li { margin: 3px 0; }
  .msg .m-body.rich mark { background: rgba(255,213,79,.45); color: inherit; padding: 0 2px; border-radius: 3px; }
  .msg .m-body.rich hr { border: none; border-top: var(--line); margin: 12px 0; }
  .msg .m-meta { margin-top: 8px; font-size: 11px; color: var(--muted); }
  .toggle-all { font-size: 12px; padding: 5px 10px; }
  /* v3.8.35：最近通知 Apple UI 图标卡（与功能菜单/统计看板风格统一），#sec-list 前缀压过旧响应式覆盖 */
  #sec-list > .list-head:first-child { padding-bottom: 12px; margin-bottom: 14px; border-bottom: var(--line); }
  #sec-list .list-head h2 { font-size: 20px; font-weight: 700; letter-spacing: -.4px; color: var(--text); }
  #sec-list .count {
    background: var(--fill); border: 0; color: var(--muted-strong);
    font-weight: 600; font-size: 11px; padding: 3px 10px; border-radius: 999px;
  }
  #sec-list .count.on { background: rgba(52,199,89,.14); color: var(--ok); }
  #sec-list .list-actions button {
    font-size: 11.5px; font-weight: 500; padding: 5px 11px; min-height: 30px;
    border-radius: 9px; background: var(--fill); border: 1px solid transparent; color: var(--muted-strong);
    transition: background .15s, border-color .15s;
  }
  #sec-list .list-actions button:hover { background: var(--card-solid); border-color: var(--border); }
  #sec-list .list-actions button.danger { color: var(--danger); }
  #sec-list .search-box input {
    font-size: 13px; padding: 9px 12px 9px 32px; border-radius: 11px;
    background: var(--fill); border: 1px solid transparent; color: var(--text);
  }
  #sec-list .search-box input:focus { background: var(--card-solid); border-color: var(--primary); box-shadow: 0 0 0 3px rgba(0,122,255,.14); }
  #sec-list .search-box::before { left: 11px; top: 7px; font-size: 16px; }
  #sec-list .chips { gap: 6px; margin: 0 0 12px; }
  #sec-list .chip {
    font-size: 11.5px; font-weight: 500; padding: 5px 12px; border-radius: 999px;
    background: var(--fill); border: 1px solid transparent; color: var(--muted-strong);
  }
  #sec-list .chip.active { color: #fff; background: var(--primary); border-color: var(--primary); }
  #sec-list .pager {
    background: var(--fill); border: 0; border-radius: 12px; padding: 9px 13px; margin: 0 0 12px;
  }
  #sec-list .pager select {
    border-radius: 8px; border: 1px solid var(--border); background: var(--card-solid); font-size: 11.5px;
  }
  #sec-list .pager-nav button {
    border-radius: 8px; background: var(--card-solid); border: 1px solid var(--border); font-size: 11.5px;
  }
  #sec-list .hint { font-size: 11.5px; color: var(--muted); }
  #sec-list .day-group {
    font-size: 11.5px; font-weight: 600; color: var(--muted-strong);
    margin: 14px 0 8px; padding-left: 2px; letter-spacing: .1px;
  }
  #sec-list .day-group::after { background: var(--border); }
  #sec-list .msg {
    position: relative; background: var(--card-solid); border: 1px solid var(--border);
    border-radius: 16px; box-shadow: 0 2px 10px rgba(0,0,0,.045);
    margin-bottom: 10px; overflow: hidden;
    transition: border-color .18s ease-out, box-shadow .18s ease-out, transform var(--dur-press) ease-out;
  }
  #sec-list .msg:hover {
    border-color: color-mix(in srgb, var(--primary) 38%, var(--border));
    box-shadow: 0 6px 20px rgba(0,0,0,.08); transform: translateY(-1px);
  }
  #sec-list .msg.open { box-shadow: 0 6px 20px rgba(0,0,0,.075); }
  #sec-list .msg-head { align-items: flex-start; gap: 11px; padding: 13px 15px; }
  #sec-list .msg-head:hover { background: transparent; }
  #sec-list .msg-ico {
    width: 26px; height: 26px; flex: none; border-radius: 8px; margin-top: 1px;
    background: var(--mc, var(--primary));
    display: flex; align-items: center; justify-content: center;
    box-shadow: 0 2px 7px color-mix(in srgb, var(--mc, var(--primary)) 30%, transparent);
  }
  #sec-list .msg-ico::after {
    content: ''; width: 9px; height: 9px; border-radius: 2.5px; background: rgba(255,255,255,.94);
  }
  #sec-list .msg-chevron {
    order: 3; flex: none; font-size: 16px; line-height: 1; color: var(--muted);
    margin-top: 4px; opacity: .55; transition: transform .18s ease, color .18s ease;
  }
  #sec-list .msg.open .msg-chevron { transform: rotate(90deg); color: var(--primary); opacity: 1; }
  #sec-list .msg-main { order: 2; }
  #sec-list .msg-row { align-items: center; gap: 8px; }
  #sec-list .msg .m-title { font-size: 14px; font-weight: 600; letter-spacing: -.15px; }
  #sec-list .msg .m-source {
    font-size: 10px; font-weight: 600; padding: 2px 8px;
    background: color-mix(in srgb, var(--mc, var(--primary)) 12%, transparent);
    color: var(--mc, var(--primary));
  }
  #sec-list .msg .m-time { font-size: 11px; font-variant-numeric: tabular-nums; }
  #sec-list .msg .m-preview { margin-top: 3px; font-size: 12.5px; line-height: 1.55; }
  #sec-list .msg .m-hint { display: none; }
  #sec-list .msg-detail { padding: 0 15px 13px 52px; }
  #sec-list .msg .m-body { border-top: var(--line); padding-top: 11px; }
  #sec-list .delivery-line { font-size: 11px; }
  #sec-list .msg-actions { margin-top: 10px; gap: 6px; }
  #sec-list .msg-actions button {
    font-size: 11px; padding: 5px 11px; border-radius: 8px;
    background: var(--fill); border: 1px solid transparent; color: var(--muted-strong);
  }
  #sec-list .msg-actions button:hover { background: var(--card-solid); border-color: var(--border); }
  #sec-list .msg-actions button.danger { color: var(--danger); }
  #sec-list .empty { background: var(--card-solid); border: 1px solid var(--border); border-radius: 16px; }
  @media (max-width: 600px) {
    #sec-list .msg-head { gap: 9px; padding: 12px 12px; }
    #sec-list .msg .m-title { flex: 1 1 100%; font-size: 13.5px; }
    #sec-list .msg-row { gap: 6px; }
    #sec-list .msg .m-source { order: 2; }
    #sec-list .msg .m-time { order: 3; margin-left: auto; }
    #sec-list .msg-detail { padding: 0 12px 12px 12px; }
  }

  /* ---------- v3.6：通知分页控件 ---------- */
  .pager {
    display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px;
    margin:0 0 12px; padding:9px 11px; border:var(--line); border-radius:10px; background:var(--bg);
  }
  .pager-size, .pager-info, .pager-nav { display:inline-flex; align-items:center; gap:7px; font-size:11.5px; color:var(--muted); }
  .pager select {
    font:inherit; font-size:11.5px; padding:4px 7px; border:var(--line); border-radius:7px;
    background:var(--card); color:var(--text); cursor:pointer; min-height:32px;
  }
  .pager-nav button { font-size:11.5px; padding:4px 9px; min-height:32px; }
  .pager-nav button:disabled { opacity:.4; cursor:not-allowed; }
  .pager-page { font-variant-numeric:tabular-nums; font-size:11.5px; color:var(--muted-strong); white-space:nowrap; }

  .empty { text-align: center; padding: 44px 12px; color: var(--muted); }
  .empty .icon { font-size: 34px; opacity: .5; }
  .empty p { margin: 8px 0 0; font-size: 13px; }

  .toast {
    position: fixed; left: 50%; top: 20px; transform: translateX(-50%) translateY(-12px);
    background: rgba(29,29,31,.92); color: #fff; padding: 10px 18px; border-radius: var(--radius-ctrl);
    font-size: var(--fs-aux); opacity: 0; pointer-events: none; z-index: 60;
    -webkit-backdrop-filter: var(--blur-glass); backdrop-filter: var(--blur-glass);
    box-shadow: var(--shadow);
    transition: opacity .2s var(--ease-press), transform .2s var(--ease-press);
  }
  .toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }

  .overlay {
    position: fixed; inset: 0; background: rgba(0,0,0,.45); backdrop-filter: blur(3px);
    display: flex; align-items: center; justify-content: center; padding: 20px; z-index: 40;
  }
  .overlay.hidden { display: none; }
  .login-box {
    width: 100%; max-width: 360px; background: var(--card);
    border: var(--line); border-radius: 16px; box-shadow: var(--shadow); padding: 24px;
  }
  .login-box h2 { margin: 0 0 6px; font-size: 16px; }

  /* ---------- 独立登录页 ---------- */
  .auth-wrap {
    min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 24px;
  }
  .auth-card {
    width: 100%; max-width: 380px; background: var(--card);
    border: var(--line); border-radius: 16px; box-shadow: var(--shadow); padding: 30px 28px;
  }
  .auth-card .brand { margin-bottom: 20px; }
  .auth-card h1 { font-size: 18px; margin: 0 0 6px; }
  .auth-card .sub { font-size: 12px; color: var(--muted); }
  .auth-card .lead { font-size: 13px; color: var(--muted); margin: 0 0 18px; line-height: 1.7; }
  .auth-err {
    display: none; margin-top: 12px; padding: 9px 11px; border-radius: 9px;
    background: rgba(220,38,38,.10); color: var(--danger); font-size: 12px;
  }
  .auth-err.show { display: block; }

  /* ---------- 独立登录页：Apple / macOS 风格（作用域限定 body.login-body / .login-*，不影响主界面） ---------- */
  /* v3.8.25：居中对称、去标题与说明段、占位符补全；颜色/圆角/间距/阴影集中到 --lg-* 变量，深色自动适配 */
  body.login-body { display: flex; flex-direction: column; min-height: 100vh;
    --lg-bg: #F5F5F7;
    --lg-card: rgba(255,255,255,.94);
    --lg-card-border: rgba(0,0,0,.045);
    --lg-shadow: 0 2px 24px rgba(0,0,0,.045);
    --lg-text: #1D1D1F;
    --lg-muted: #6E6E73;
    --lg-subtle: #86868B;
    --lg-placeholder: #AEAEB2;
    --lg-fill: #F5F5F7;
    --lg-fill-hover: #ECECF0;
    --lg-ts-bg: #FFFFFF;
    --lg-blue: #007AFF;
    --lg-blue-hover: #0077ED;
    --lg-focus-ring: rgba(0,122,255,.18);
    --lg-focus-border: rgba(0,122,255,.35);
    --lg-ok-bg: rgba(52,199,89,.14);
    --lg-ok-text: #248A3D;
    --lg-ok-dot: #34C759;
    --lg-err-bg: rgba(255,59,48,.10);
    --lg-err-text: #FF3B30;
    --lg-err-ring: rgba(255,59,48,.18);
    --lg-foot-bg: rgba(255,255,255,.65);
    --lg-foot-border: rgba(0,0,0,.06);
    --lg-foot-shadow: 0 4px 16px rgba(0,0,0,.04);
    --lg-radius-card: 28px;
    --lg-radius-ctrl: 12px;
    --lg-ease: cubic-bezier(.25,.1,.25,1);
    background: var(--lg-bg);
    color: var(--lg-text);
  }
  @media (prefers-color-scheme: dark) {
    body.login-body {
      --lg-bg: #000000;
      --lg-card: rgba(28,28,30,.92);
      --lg-card-border: rgba(255,255,255,.08);
      --lg-shadow: 0 4px 28px rgba(0,0,0,.5);
      --lg-text: #F5F5F7;
      --lg-muted: #98989D;
      --lg-subtle: #8E8E93;
      --lg-placeholder: #636366;
      --lg-fill: #2C2C2E;
      --lg-fill-hover: #3A3A3C;
      --lg-ts-bg: #2C2C2E;
      --lg-blue: #0A84FF;
      --lg-blue-hover: #409CFF;
      --lg-focus-ring: rgba(10,132,255,.22);
      --lg-focus-border: rgba(10,132,255,.45);
      --lg-ok-bg: rgba(48,209,88,.16);
      --lg-ok-text: #30D158;
      --lg-ok-dot: #30D158;
      --lg-err-bg: rgba(255,69,58,.14);
      --lg-err-text: #FF6961;
      --lg-err-ring: rgba(255,69,58,.22);
      --lg-foot-bg: rgba(44,44,46,.65);
      --lg-foot-border: rgba(255,255,255,.10);
      --lg-foot-shadow: 0 4px 16px rgba(0,0,0,.30);
    }
  }
  body.login-body .login-scene { flex: 1 1 auto; }
  body.login-body .site-foot { margin-top: 0; }
  .login-scene {
    min-height: 0; display: flex; align-items: center; justify-content: center;
    padding: 32px 20px; position: relative; overflow: hidden;
  }
  .login-card {
    position: relative; width: 100%; max-width: 420px; text-align: center;
    background: var(--lg-card); border: 1px solid var(--lg-card-border);
    border-radius: var(--lg-radius-card); box-shadow: var(--lg-shadow);
    -webkit-backdrop-filter: saturate(180%) blur(20px); backdrop-filter: saturate(180%) blur(20px);
    padding: 44px 40px 40px; animation: loginRise 280ms var(--lg-ease) both;
  }
  @keyframes loginRise { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
  @keyframes loginErrIn { from { opacity: 0; transform: translateY(-3px); } to { opacity: 1; transform: none; } }
  /* 品牌区：居中对称，60px 蓝色圆角 Logo + 22px 品牌名 + 绿色胶囊，留白收紧让头部饱满 */
  .login-card .brand {
    display: flex; flex-direction: column; align-items: center; gap: 12px;
    flex-wrap: nowrap; margin-bottom: 32px;
  }
  .login-card .brand .logo {
    width: 60px; height: 60px; border-radius: 16px; flex: none;
    background: var(--lg-blue); color: #fff;
    display: flex; align-items: center; justify-content: center;
    box-shadow: 0 6px 18px rgba(0,122,255,.24);
  }
  .login-card .brand .logo svg { width: 32px; height: 32px; display: block; }
  .login-card .brand .brand-text { flex: 0 0 auto; min-width: 0; text-align: center; }
  .login-card h1 {
    font-size: 22px; font-weight: 600; margin: 0; letter-spacing: -.35px;
    line-height: 1.3; color: var(--lg-text);
  }
  .login-card .sub { display: none; }
  .login-badge {
    flex: 0 0 auto; margin: 0; display: inline-flex; align-items: center; gap: 6px;
    padding: 6px 13px; border-radius: 999px; font-size: 12.5px; font-weight: 500;
    color: var(--lg-ok-text); background: var(--lg-ok-bg); border: none;
    white-space: nowrap;
  }
  .login-badge .dot { width: 6px; height: 6px; background: var(--lg-ok-dot); flex: none; border-radius: 50%; }
  /* 按确认设计隐藏「访问验证」标题与说明段（保留 DOM 结构，业务文案不动） */
  .login-title { display: none; }
  .login-lead { display: none; }
  .login-field { margin-top: 0; }
  .login-field label {
    margin: 0 0 8px; font-size: var(--fs-aux); font-weight: 600; color: var(--muted-strong);
    display: flex; align-items: center; justify-content: space-between;
  }
  .login-field label .tip { font-weight: 400; color: var(--muted); font-size: var(--fs-aux); }
  .login-input-wrap { position: relative; }
  .login-input-wrap input {
    width: 100%; height: 54px; padding: 0 76px 0 16px; font-size: 16px; text-align: left;
    font-family: var(--font-apple); color: var(--lg-text); background: var(--lg-fill);
    border: 1px solid transparent; border-radius: var(--lg-radius-ctrl);
    transition: box-shadow 200ms var(--lg-ease), background 200ms var(--lg-ease), border-color 200ms var(--lg-ease);
  }
  /* 占位符字号再收小一号（桌面 16→14px、移动端 14→13px），
     只缩小占位提示文字，键入的密钥仍保持 16/14px，避免 iOS 聚焦缩放 */
  .login-input-wrap input::placeholder { color: var(--lg-placeholder); opacity: 1; font-size: 14px; }
  .login-input-wrap input:hover { background: var(--lg-fill); }
  .login-input-wrap input:focus {
    background: var(--lg-fill); border-color: var(--lg-focus-border);
    box-shadow: 0 0 0 4px var(--lg-focus-ring); outline: none;
  }
  .login-input-wrap input[aria-invalid="true"] {
    border-color: var(--lg-err-text); box-shadow: 0 0 0 4px var(--lg-err-ring);
  }
  /* 显示/隐藏按钮：Apple 风格小胶囊按钮，固定宽高 + top/bottom:0 margin:auto 稳定垂直居中，
     不依赖 transform 位移，切换「显示/隐藏」时零位移、不错位 */
  .login-input-wrap .eye {
    position: absolute; right: 6px; top: 0; bottom: 0; margin: auto 0;
    width: 52px; height: 32px; display: flex; align-items: center; justify-content: center;
    border: 1px solid var(--lg-card-border); background: var(--lg-fill-hover);
    color: var(--lg-blue); padding: 0; border-radius: 8px;
    font-family: var(--font-apple); font-size: 12.5px; font-weight: 600; line-height: 1; cursor: pointer;
    transition: color 180ms var(--lg-ease), background 180ms var(--lg-ease), border-color 180ms var(--lg-ease);
  }
  .login-input-wrap .eye:hover { border-color: var(--lg-focus-border); background: rgba(0,122,255,.10); }
  .login-input-wrap .eye:active { background: rgba(0,122,255,.16); }
  .login-input-wrap .eye:focus-visible { outline: 2px solid var(--lg-blue); outline-offset: 1px; }
  .login-err {
    display: none; align-items: flex-start; gap: 8px; margin-top: 12px; padding: 11px 13px;
    border-radius: var(--lg-radius-ctrl); background: var(--lg-err-bg); border: none;
    color: var(--lg-err-text); font-size: 13px; line-height: 1.5;
    animation: loginErrIn 180ms var(--lg-ease) both;
  }
  .login-err.show { display: flex; }
  .login-err .ico { flex: none; width: 16px; height: 16px; margin-top: 1px; }
  .login-err .ico svg { width: 16px; height: 16px; display: block; }
  .login-submit {
    width: 100%; height: 54px; margin-top: 18px; font-size: 16px; font-weight: 600;
    font-family: var(--font-apple); border-radius: var(--lg-radius-ctrl); border: none;
    color: #fff; letter-spacing: 0; background: var(--lg-blue); position: relative; cursor: pointer;
    transition: background 200ms var(--lg-ease), transform 200ms var(--lg-ease),
                opacity 200ms var(--lg-ease), box-shadow 200ms var(--lg-ease);
  }
  .login-submit:hover { background: var(--lg-blue-hover); }
  .login-submit:active:not(:disabled) { transform: scale(.98); opacity: .85; }
  .login-submit:focus-visible { outline: none; box-shadow: 0 0 0 4px var(--lg-focus-ring); }
  .login-submit:disabled { opacity: .7; cursor: wait; transform: none; }
  .login-submit .spinner {
    display: none; width: 16px; height: 16px; margin-right: 9px; vertical-align: -3px;
    border: 2px solid rgba(255,255,255,.4); border-top-color: #fff; border-radius: 50%;
    animation: loginSpin .7s linear infinite;
  }
  .login-submit.loading .spinner { display: inline-block; }
  @keyframes loginSpin { to { transform: rotate(360deg); } }
  /* 登录页 Turnstile：全状态 Apple 淡边单层圆角框，与输入框同宽对齐、与网站主题一致。
     真实 Turnstile 的跨域 iframe 内部（如 #_5e0dca…）由 Cloudflare 画了一圈 1px #D9D9D9
     灰黑边框，父页面受同源策略限制无法穿透删除该属性（源码里并不存在这条 border）。
     故用双保险从视觉上彻底抹掉它：① iframe 四向各扩 4px + 负偏移 -4px，把 iframe 边缘
     连同其内侧那圈灰边一起推出容器可视区；② 在 iframe 之上叠加一层与容器底色同色的
     内描边遮罩（::after，9px，pointer-events:none，z-index:3），把容器边缘往内 9px 全覆盖成
     背景色（真实 widget 高 52px 在 65px 容器中垂直居中，上下灰边距边缘 6.5px，负偏移无法
     推出，故遮罩须 >6.5px），等效于把该 border 改为 0，且不遮挡 Turnstile 复选框。容器
     isolation:isolate 锁定层叠上下文，overflow:hidden + 12px 圆角统一裁出 Apple 圆弧、提供
     极淡边框；成功回调后用同款纯白淡边覆盖层（.ts-done，z-index:4）接管成功态视觉。
     待验证 / 加载 / 失败 / 过期 / 超时各态均呈现干净的单层圆角框，无黑边。 */
  .login-card .ts-widget {
    position: relative; z-index: 0; isolation: isolate;
    width: 100%; box-sizing: border-box; height: 65px; margin: 16px 0 0; padding: 0;
    display: block; overflow: hidden;
    background: var(--lg-ts-bg); border: 1px solid var(--lg-card-border);
    border-radius: var(--lg-radius-ctrl);
    transition: background 180ms var(--lg-ease), border-color 180ms var(--lg-ease);
  }
  .login-card .ts-widget:hover { border-color: var(--lg-focus-ring); }
  /* 清除 Turnstile 插入的 wrapper / iframe 自身可能携带的 border，双保险消除黑边 */
  .login-card .ts-widget > div:not(.ts-done),
  .login-card .ts-widget > div:not(.ts-done) *,
  .login-card .ts-widget iframe {
    border: 0 !important; outline: 0 !important; box-shadow: none !important;
  }
  .login-card .ts-widget iframe {
    display: block; position: relative; z-index: 1 !important;
    width: calc(100% + 8px) !important; min-width: 0 !important; max-width: none !important;
    height: calc(65px + 8px) !important; min-height: 0 !important;
    margin: -4px 0 0 -4px !important; border-radius: 0 !important;
    box-sizing: border-box;
  }
  /* 把跨域 iframe 内部的 #F8F8F8 浅灰底（248，含 244/247/249 抖动）整体提亮为纯白 255，
     与浅色容器底色 --lg-ts-bg:#FFFFFF 及成功态 .ts-done 覆盖层底色完全一致，使验证前后
     底色一模一样，等效于把灰底换成白色/透明；CSS filter 作用于 iframe 元素本身、与跨域
     无关，且深色文字(≈10)几乎不变、不影响点击命中与 token 校验。系数取 1.05 是想让最暗的
     244 抖动也 >=255（244×1.05=256.2），避免 1.04 下残留 254 灰阶。仅浅色模式启用，
     深色模式保留原生深灰底。 */
  @media (prefers-color-scheme: light) {
    .login-card .ts-widget iframe { filter: brightness(1.05); }
  }
  /* 直接抹掉跨域 iframe 内部 1px #D9D9D9 黑边：同色内描边遮罩压在 iframe 之上，
     四边各覆盖 9px（> 真实 widget 距边缘 6.5px，确保上下灰边也被盖住），
     等效于把该 border 改为 0；pointer-events:none 不影响 Turnstile 点击交互。
     z-index:3 位于 iframe(z-index:1) 之上、成功态 .ts-done(z-index:4) 之下。 */
  .login-card .ts-widget::after {
    content: ''; position: absolute; inset: 0; z-index: 3; pointer-events: none;
    border: 9px solid var(--lg-ts-bg); border-radius: inherit; box-sizing: border-box;
  }
  /* 成功态纯白淡边覆盖层：与未验证态同款视觉，遮住 iframe 自身灰底灰边 */
  .login-card .ts-widget .ts-done {
    display: none; position: absolute; inset: 0; z-index: 4;
    align-items: center; justify-content: space-between; padding: 0 16px;
    background: var(--lg-ts-bg); color: var(--lg-text);
    font-family: var(--font-apple); font-size: 14px;
  }
  .login-card .ts-widget.is-done .ts-done { display: flex; }
  .login-card .ts-widget.is-done iframe { visibility: hidden; }
  .ts-done .ts-done-left { display: flex; align-items: center; gap: 10px; }
  .ts-done .ts-done-check { width: 24px; height: 24px; flex: none; }
  .ts-done .ts-done-brand { display: flex; align-items: center; gap: 7px; opacity: .85; }
  .ts-done .ts-done-brand svg { width: 22px; height: 14px; display: block; }
  .ts-done .ts-done-brand span { font-size: 10px; font-weight: 700; letter-spacing: .3px; line-height: 1.1; text-align: right; }
  .login-card .ts-widget ~ .login-submit { margin-top: 16px; }
  /* Apple 风格验证提示条（失败 / 过期 / 超时 / 加载错误各态统一） */
  body.login-body .ts-msg {
    margin-top: 10px; padding: 10px 13px; border-radius: var(--lg-radius-ctrl);
    background: var(--lg-err-bg); color: var(--lg-err-text);
    font-size: 13px; line-height: 1.5; animation: loginErrIn 200ms var(--lg-ease);
  }
  body.login-body .ts-msg.info { background: rgba(0,122,255,.10); color: var(--lg-blue); }
  /* 登录页底部信息栏：保留原半透明毛玻璃胶囊样式，收窄到与登录卡片等宽并优化自适应换行 */
  body.login-body .site-foot {
    margin: 0 auto; padding: 0 0 calc(16px + env(safe-area-inset-bottom));
    width: 100%; max-width: 420px;
  }
  body.login-body .site-foot .foot-card {
    display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: 6px 10px;
    padding: 10px 12px; background: var(--lg-foot-bg); border: 1px solid var(--lg-foot-border);
    border-radius: 18px; box-shadow: var(--lg-foot-shadow);
    -webkit-backdrop-filter: saturate(180%) blur(20px); backdrop-filter: saturate(180%) blur(20px);
    font-size: 11px; line-height: 1.6; color: var(--lg-muted); text-align: center;
  }
  body.login-body .site-foot .foot-group { gap: 5px 9px; }
  body.login-body .site-foot .foot-main { flex: 1 1 100%; justify-content: center; flex-wrap: nowrap; white-space: nowrap; }
  body.login-body .site-foot .foot-project-wrap,
  body.login-body .site-foot .foot-thanks { flex-wrap: nowrap; white-space: nowrap; }
  body.login-body .site-foot .foot-label,
  body.login-body .site-foot .foot-based { color: var(--lg-muted); }
  body.login-body .site-foot .foot-brand { color: var(--lg-text); }
  body.login-body .site-foot .foot-pill {
    flex: 0 0 auto; padding: 2px 7px;
    background: transparent; border-color: var(--lg-foot-border); color: var(--lg-blue);
  }
  body.login-body .site-foot .foot-thanks { flex: 0 0 auto; justify-content: center; }
  body.login-body .site-foot a { color: var(--lg-blue); text-decoration: none; border-bottom: none; }
  body.login-body .site-foot a:hover,
  body.login-body .site-foot a:focus-visible { text-decoration: underline; border-bottom-color: transparent; }
  body.login-body .site-foot .foot-pill:hover { border-color: var(--lg-blue); text-decoration: underline; }
  body.login-body .site-foot .foot-dot { background: #34C759; box-shadow: 0 0 0 3px rgba(52,199,89,.14); }
  @media (max-width: 520px) {
    .login-scene { padding: 20px 16px; }
    .login-card { margin: auto 0; padding: 40px 24px 32px; border-radius: var(--lg-radius-card); }
    .login-card .brand { gap: 10px; margin-bottom: 28px; }
    .login-card .brand .logo { width: 56px; height: 56px; border-radius: 15px; }
    .login-card .brand .logo svg { width: 30px; height: 30px; }
    .login-card h1 { font-size: 21px; }
    .login-input-wrap input { font-size: 14px; padding-right: 64px; height: 52px; }
    .login-input-wrap input::placeholder { font-size: 13px; }
    .login-input-wrap .eye { width: 48px; height: 30px; font-size: 12px; }
    .login-submit { height: 52px; }
    body.login-body .site-foot { max-width: none; padding: 0 16px calc(16px + env(safe-area-inset-bottom)); }
    body.login-body .site-foot .foot-card { gap: 6px 9px; padding: 9px 10px; font-size: 10.5px; }
    body.login-body .site-foot .foot-main { flex-wrap: wrap; white-space: normal; gap: 3px 6px; }
    body.login-body .site-foot .foot-pill { padding: 2px 6px; }
    body.login-body .site-foot .foot-thanks { white-space: nowrap; }
  }
  @media (max-width: 380px) {
    .login-card { padding: 26px 20px; }
  }
  @media (max-height: 560px) and (orientation: landscape) {
    .login-scene { align-items: flex-start; padding: 12px; }
    .login-card { margin: auto 0; padding: 24px 28px; }
    .login-card .brand { margin-bottom: 16px; }
  }
  @media (prefers-color-scheme: dark) {
    .login-input-wrap .eye:hover { border-color: var(--lg-focus-border); background: rgba(10,132,255,.18); }
    .login-input-wrap .eye:active { background: rgba(10,132,255,.24); }
  }
  @media (prefers-reduced-motion: reduce) {
    .login-card, .login-err { animation: none; }
    .login-submit, .login-input-wrap input, .login-input-wrap .eye, .login-card .ts-widget { transition: none; }
  }

  /* ---------- Turnstile 人机验证 ---------- */
  /* 组件容器必须在渲染时可见（display:none 会让 iframe 尺寸为 0），故不做隐藏切换 */
  .ts-widget { margin: 16px 0; min-height: 65px; }
  .ts-msg {
    display: none; margin-top: 10px; padding: 8px 10px; border-radius: 9px;
    background: rgba(220,38,38,.10); color: var(--danger); font-size: 12px;
  }
  .ts-msg.show { display: block; }
  .ts-msg.info { background: rgba(79,140,255,.10); color: var(--primary); }
  .primary:disabled { opacity: .55; cursor: not-allowed; }

  /* ---------- v2.0：手动主题覆盖（优先级高于系统偏好）；v3.8.37 补全 --fill 与阴影令牌，修复手动切暗色时卡片发白 ---------- */
  :root[data-theme="light"] {
    color-scheme: light; --bg:#F5F5F7; --card:rgba(255,255,255,.78); --card-solid:#ffffff;
    --glass:rgba(255,255,255,.72); --fill:#F2F2F7; --glass-border:rgba(0,0,0,.08);
    --text:#1D1D1F; --muted:#6E6E73; --muted-strong:#424245; --border:rgba(0,0,0,.09);
    --primary:#007AFF; --primary-hover:#0066D6; --danger:#FF3B30; --ok:#34C759; --orange:#FF9500;
    --shadow:0 8px 30px rgba(0,0,0,.08); --card-shadow:0 8px 30px rgba(0,0,0,.08);
    --card-shadow-hover:0 12px 36px rgba(0,0,0,.11);
  }
  :root[data-theme="dark"] {
    color-scheme: dark; --bg:#000000; --card:rgba(44,44,46,.82); --card-solid:#2C2C2E;
    --glass:rgba(44,44,46,.76); --fill:#1C1C1E; --glass-border:rgba(255,255,255,.12);
    --text:#F5F5F7; --muted:#98989D; --muted-strong:#D1D1D6; --border:rgba(255,255,255,.12);
    --primary:#0A84FF; --primary-hover:#409CFF; --danger:#FF453A; --ok:#30D158; --orange:#FF9F0A;
    --shadow:0 8px 30px rgba(0,0,0,.45); --card-shadow:0 8px 30px rgba(0,0,0,.45);
    --card-shadow-hover:0 12px 36px rgba(0,0,0,.55);
  }

  /* ---------- v3.4：快捷工具栏；v3.8.12 去掉重复分区导航，改为全局快捷操作 ---------- */
  .quick-nav {
    display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin:0 0 18px;
    padding:10px 12px; background:var(--card); border:var(--line);
    border-radius:14px; box-shadow:var(--card-shadow);
    -webkit-backdrop-filter:var(--blur-glass); backdrop-filter:var(--blur-glass);
  }
  .quick-nav .quick-action {
    display:inline-flex; align-items:center; gap:6px; flex:none; white-space:nowrap;
    font-size:11.5px; font-weight:550; color:var(--muted-strong); cursor:pointer; text-decoration:none;
    border:1px solid var(--border); border-radius:999px; padding:6px 12px; background:var(--bg);
    transition:background .15s, color .15s, border-color .15s, transform var(--dur-press) ease-out, opacity var(--dur-press) ease-out;
  }
  .quick-nav .quick-action svg { width:13px; height:13px; flex:none; }
  .quick-nav .quick-action:hover { color:var(--primary); border-color:var(--primary); background:var(--card); }
  .quick-nav .quick-action:active { transform:scale(.96); opacity:.72; }
  /* 连接状态移到导航行最右侧；窄屏独占一行，避免挤压导航项 */
  /* 静默时段快捷开关：位于「已连接」状态前，一键切换并即时保存 */
  .quick-nav .quiet-toggle {
    display:inline-flex; align-items:center; gap:6px; margin-left:auto;
    font-size:11.5px; color:var(--muted); border:1px solid var(--border);
    border-radius:999px; padding:6px 11px; background:var(--bg); cursor:pointer;
    transition:background .15s, color .15s, border-color .15s, transform var(--dur-press) ease-out, opacity var(--dur-press) ease-out;
  }
  .quick-nav .quiet-toggle:active { transform:scale(.96); opacity:.78; }
  .quick-nav .quiet-toggle:hover { border-color:var(--primary); color:var(--primary); }
  .quick-nav .quiet-toggle.on { color:var(--orange); border-color:var(--orange); background:rgba(255,149,0,.14); }
  .quick-nav .quiet-toggle svg { width:13px; height:13px; flex:none; }
  .quick-nav .quiet-toggle .q-state { font-weight:600; opacity:.9; }
  .quick-nav .nav-status { display:inline-flex; align-items:center; gap:7px; font-size:11.5px; color:var(--muted); white-space:nowrap; }
  @media (max-width: 600px) {
    .quick-nav .quiet-toggle { margin-left:0; }
    .quick-nav .nav-status { flex:1 1 100%; margin-left:0; padding-left:2px; }
  }

  /* ---------- 配置自检 / 服务状态：Apple UI 双排分组卡弹窗（v3.8.41 / v3.8.42） ---------- */
  #sec-diag, #sec-health { padding: 2px 2px 0; }
  .side-popup-body #sec-diag.active,
  .side-popup-body #sec-health.active { display: block; animation: apple-pop-in .26s var(--ease-spring) both; }
  .status-lead {
    margin: 0 0 16px; font-size: 12.5px; line-height: 1.7; color: var(--muted-strong);
    padding: 12px 14px; border-radius: 12px; background: var(--fill); border: 1px solid var(--border);
  }
  .status-lead b { color: var(--text); font-weight: 700; }
  .status-group-label {
    display: flex; align-items: center; gap: 8px; margin: 0 0 10px;
    font-size: 12px; font-weight: 700; color: var(--muted);
  }
  .status-list { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; min-width: 0; }
  .status-row {
    display: grid; grid-template-columns: 24px minmax(0,1fr) auto; align-items: center;
    gap: 4px 9px; padding: 11px 12px; border-radius: 12px;
    background: var(--card-solid); border: 1px solid var(--border);
    box-shadow: 0 2px 8px rgba(0,0,0,.04); min-width: 0;
  }
  .status-row-ico {
    grid-column: 1; grid-row: 1; width: 24px; height: 24px; border-radius: 8px; color: #fff;
    display: inline-flex; align-items: center; justify-content: center;
    background: #34C759; box-shadow: 0 2px 6px rgba(52,199,89,.30);
  }
  .status-row.bad .status-row-ico { background: #FF3B30; box-shadow: 0 2px 6px rgba(255,59,48,.30); }
  .status-row-ico svg { width: 14px; height: 14px; }
  .status-row-body { display: contents; }
  .status-row-body b {
    grid-column: 2; grid-row: 1; font-size: 12px; font-weight: 600; color: var(--text);
    line-height: 1.35; min-width: 0; word-break: break-word;
  }
  .status-row-body p {
    grid-column: 2 / 4; grid-row: 2; margin: 0; font-size: 11px; line-height: 1.5;
    color: var(--muted-strong); word-break: break-word; min-width: 0;
  }
  .status-pill {
    grid-column: 3; grid-row: 1; flex: none; font-size: 10px; font-weight: 700;
    color: #34C759; white-space: nowrap;
  }
  .status-row.bad .status-pill { color: #FF3B30; }
  @media (max-width: 600px) {
    .status-row { gap: 4px 7px; padding: 10px 10px; }
    .status-row-body b { font-size: 11px; word-break: normal; overflow-wrap: normal; }
    .status-row-body p { font-size: 10.5px; line-height: 1.45; }
    .status-pill { font-size: 9.5px; }
  }
  @media (max-width: 340px) {
    .status-row-body b { overflow-wrap: anywhere; }
  }
  .status-warn {
    margin-top: 12px; padding: 11px 13px; border-radius: 12px;
    background: rgba(255,59,48,.08); border: 1px solid rgba(255,59,48,.22);
    font-size: 11.5px; line-height: 1.65; color: var(--muted-strong);
  }
  .status-warn b { color: #FF3B30; }
  .health-summary {
    display: flex; align-items: center; gap: 13px; margin-bottom: 14px; padding: 15px 16px;
    border-radius: 14px; background: rgba(52,199,89,.09); border: 1px solid rgba(52,199,89,.24);
  }
  .health-summary.bad { background: rgba(255,59,48,.08); border-color: rgba(255,59,48,.24); }
  .health-summary-ico {
    flex: none; width: 40px; height: 40px; border-radius: 12px; color: #fff;
    display: inline-flex; align-items: center; justify-content: center;
    background: #34C759; box-shadow: 0 4px 12px rgba(52,199,89,.34);
  }
  .health-summary.bad .health-summary-ico { background: #FF3B30; box-shadow: 0 4px 12px rgba(255,59,48,.32); }
  .health-summary-ico svg { width: 22px; height: 22px; }
  .health-summary-body { flex: 1 1 auto; min-width: 0; }
  .health-summary-body b { display: block; font-size: 14px; color: var(--text); margin-bottom: 3px; }
  .health-summary-body p { margin: 0; font-size: 11.5px; color: var(--muted-strong); }
  .health-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; min-width: 0; }
  .health-item {
    display: flex; align-items: center; gap: 9px; padding: 11px 12px; border-radius: 12px;
    background: var(--card-solid); border: 1px solid var(--border);
    box-shadow: 0 2px 8px rgba(0,0,0,.04); min-width: 0;
  }
  .health-item .flag {
    flex: none; width: 24px; height: 24px; border-radius: 8px; color: #fff;
    display: inline-flex; align-items: center; justify-content: center;
    font-size: 13px; font-weight: 700; background: #34C759; box-shadow: 0 2px 6px rgba(52,199,89,.30);
  }
  .health-item.bad .flag { background: #FF3B30; box-shadow: 0 2px 6px rgba(255,59,48,.30); }
  .health-item .h-name { flex: 1 1 auto; font-size: 12px; font-weight: 600; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .health-item .h-state { flex: none; font-size: 10px; font-weight: 700; color: #34C759; }
  .health-item.bad .h-state { color: #FF3B30; }

  /* ---------- 使用帮助：Apple UI 分组卡上手指南（v3.8.40） ---------- */
  #sec-tips { padding: 2px 2px 0; }
  .side-popup-body #sec-tips.active { display: block; }
  #sec-tips .help-lead {
    margin: 0 0 16px; font-size: 12.5px; line-height: 1.7; color: var(--muted-strong);
    padding: 12px 14px; border-radius: 12px; background: var(--fill); border: 1px solid var(--border);
  }
  #sec-tips .help-lead b { color: var(--text); font-weight: 700; }
  #sec-tips .help-group { margin-bottom: 16px; min-width: 0; }
  #sec-tips .help-group-head {
    display: flex; align-items: center; gap: 8px; margin-bottom: 10px;
    font-size: 13px; font-weight: 700; color: var(--text);
  }
  #sec-tips .help-sec-ico {
    width: 22px; height: 22px; flex: none; border-radius: 7px; color: #fff;
    display: inline-flex; align-items: center; justify-content: center;
    font-size: 11px; font-weight: 700;
  }
  #sec-tips .help-sec-ico.c-blue { background: #007AFF; box-shadow: 0 2px 6px rgba(0,122,255,.32); }
  #sec-tips .help-sec-ico.c-red { background: #FF3B30; box-shadow: 0 2px 6px rgba(255,59,48,.30); }
  #sec-tips .help-sec-ico.c-green { background: #34C759; box-shadow: 0 2px 6px rgba(52,199,89,.30); }
  #sec-tips .help-sec-ico.c-orange { background: #FF9500; box-shadow: 0 2px 6px rgba(255,149,0,.30); }
  #sec-tips .help-sec-ico.c-gray { background: #8E8E93; box-shadow: 0 2px 6px rgba(142,142,147,.30); }

  #sec-tips .help-steps { display: grid; gap: 8px; min-width: 0; }
  #sec-tips .help-step {
    display: flex; gap: 11px; padding: 12px 13px; border-radius: 12px; min-width: 0;
    background: var(--card-solid); border: 1px solid var(--border);
    box-shadow: 0 2px 8px rgba(0,0,0,.04);
  }
  #sec-tips .help-step-no {
    flex: none; font-size: 12px; font-weight: 800; color: var(--primary);
    background: color-mix(in srgb, var(--primary) 12%, transparent);
    width: 26px; height: 26px; border-radius: 8px; display: inline-flex;
    align-items: center; justify-content: center; font-variant-numeric: tabular-nums;
  }
  #sec-tips .help-step-body { flex: 1 1 auto; min-width: 0; }
  #sec-tips .help-step-body b { display: block; font-size: 12.5px; color: var(--text); margin-bottom: 3px; }
  #sec-tips .help-step-body p { margin: 0; font-size: 11.5px; line-height: 1.65; color: var(--muted-strong); }
  #sec-tips .help-step-body code, #sec-tips .help-card code {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px;
    padding: 1px 5px; border-radius: 5px; background: var(--fill); color: var(--primary);
  }
  #sec-tips .help-code {
    margin-top: 8px; padding: 9px 11px; border-radius: 9px; background: var(--fill);
    border: 1px solid var(--border); overflow-x: auto; max-width: 100%; min-width: 0;
  }
  #sec-tips .help-code code {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px;
    color: var(--text); white-space: nowrap; background: none; padding: 0;
  }

  #sec-tips .help-kv {
    display: grid; gap: 7px; padding: 11px 13px; border-radius: 12px;
    background: var(--card-solid); border: 1px solid var(--border);
  }
  #sec-tips .help-kv-row { display: flex; align-items: flex-start; gap: 9px; font-size: 11.5px; line-height: 1.6; color: var(--muted-strong); }
  #sec-tips .help-kv-row b { color: var(--text); }
  #sec-tips .help-key-tag {
    flex: none; font-size: 10.5px; font-weight: 700; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    padding: 3px 8px; border-radius: 999px; white-space: nowrap;
  }
  #sec-tips .help-key-tag.t-admin { background: rgba(255,59,48,.13); color: #FF3B30; }
  #sec-tips .help-key-tag.t-rotate { background: rgba(52,199,89,.14); color: #34C759; }
  #sec-tips .help-key-tag.t-read { background: rgba(0,122,255,.13); color: #007AFF; }

  #sec-tips .help-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  #sec-tips .help-card {
    display: flex; gap: 9px; padding: 11px 12px; border-radius: 12px;
    background: var(--card-solid); border: 1px solid var(--border);
    box-shadow: 0 2px 8px rgba(0,0,0,.04);
  }
  #sec-tips .help-card-ico {
    flex: none; width: 26px; height: 26px; border-radius: 8px; color: #fff;
    display: inline-flex; align-items: center; justify-content: center;
    font-size: 12px; font-weight: 800;
  }
  #sec-tips .help-card-ico.i-blue { background: #007AFF; }
  #sec-tips .help-card-ico.i-orange { background: #FF9500; }
  #sec-tips .help-card-ico.i-cyan { background: #5AC8FA; }
  #sec-tips .help-card-ico.i-purple { background: #AF52DE; }
  #sec-tips .help-card b { display: block; font-size: 12px; color: var(--text); margin-bottom: 3px; }
  #sec-tips .help-card p { margin: 0; font-size: 11px; line-height: 1.6; color: var(--muted-strong); }

  #sec-tips .help-menu {
    display: grid; grid-template-columns: 1fr 1fr; gap: 0 14px;
    padding: 8px 13px; border-radius: 12px; background: var(--card-solid); border: 1px solid var(--border);
  }
  #sec-tips .help-menu > div {
    display: flex; align-items: baseline; justify-content: space-between; gap: 8px;
    padding: 7px 0; border-bottom: 1px solid var(--border);
  }
  #sec-tips .help-menu > div:nth-last-child(-n+2) { border-bottom: 0; }
  #sec-tips .help-menu b { font-size: 11.5px; color: var(--text); font-weight: 600; white-space: nowrap; }
  #sec-tips .help-menu span { font-size: 10.5px; color: var(--muted); text-align: right; }

  #sec-tips .help-faq {
    display: grid; gap: 7px; padding: 11px 13px; border-radius: 12px;
    background: var(--card-solid); border: 1px solid var(--border);
  }
  #sec-tips .help-faq > div { font-size: 11.5px; line-height: 1.6; color: var(--muted-strong); }
  #sec-tips .help-faq b { color: var(--text); margin-right: 6px; }

  .tips-foot { display:flex; gap:8px; margin-top:14px; flex-wrap:wrap; }
  .tips-foot a, .tips-foot span {
    font-size:11px; color:var(--muted); text-decoration:none;
    border:var(--line); border-radius:999px; padding:5px 10px; background:transparent;
  }
  .tips-foot a:hover { color:var(--primary); border-color:var(--primary); }
  #sec-tips .tips-foot { margin-top: 4px; }
  :root[data-theme="dark"] #sec-tips .help-key-tag.t-admin { color: #FF6961; }
  :root[data-theme="dark"] #sec-tips .help-key-tag.t-rotate { color: #30D158; }
  :root[data-theme="dark"] #sec-tips .help-key-tag.t-read { color: #409CFF; }
  @media (max-width: 600px) {
    #sec-tips .help-grid, #sec-tips .help-menu { grid-template-columns: 1fr; }
    #sec-tips .help-menu > div { border-bottom: 1px solid var(--border); }
    #sec-tips .help-menu > div:last-child { border-bottom: 0; }
  }

  /* ---------- v2.0：渠道配置卡片 ---------- */
  .channel-card { border:var(--line); border-radius:10px; padding:11px; background:var(--bg); margin-bottom:9px; }
  .channel-top { display:flex; align-items:center; justify-content:space-between; gap:8px; }
  .channel-name { font-size:12.5px; font-weight:600; }
  .channel-card input[type="password"], .channel-card input[type="text"] { font-size:12px; padding:7px 9px; }
  .switch { display:flex; align-items:center; gap:5px; font-size:11px; color:var(--muted); cursor:pointer; }
  .channel-state { font-size:10px; color:var(--muted); }
  .channel-state.on { color:var(--ok); }

  /* ---------- v2.3：版本切换（个人版 / 团队版）+ 直达目标 ---------- */
  .edition-toggle {
    display:inline-flex; align-items:center; gap:6px; padding:3px 5px 3px 9px;
    margin:0; border:var(--line); border-radius:999px; font-size:11px; color:var(--muted); cursor:pointer;
    user-select:none; white-space:nowrap;
  }
  .edition-toggle .et-name { font-weight:600; color:var(--text); }
  .edition-toggle .et-track {
    position:relative; width:34px; height:18px; border-radius:999px;
    background:var(--border); transition:background .2s; flex:none;
  }
  .edition-toggle .et-track::after {
    content:''; position:absolute; left:2px; top:2px; width:14px; height:14px;
    border-radius:50%; background:#fff; transition:transform .2s; box-shadow:0 1px 2px rgba(0,0,0,.25);
  }
  .edition-toggle input { position:absolute; opacity:0; width:0; height:0; }
  .edition-toggle input:checked + .et-track { background:var(--primary); }
  .edition-toggle input:checked + .et-track::after { transform:translateX(16px); }
  .team-only { display:none !important; }
  body.team-mode .team-only { display:flex !important; }
  body.team-mode .team-only.section { display:block !important; }
  body.team-mode .personal-only { display:none !important; }
  .reach-type-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(96px,1fr)); gap:6px; margin:8px 0 12px; }
  .reach-type-btn {
    font-size:11px; padding:8px 4px; border:var(--line); border-radius:9px;
    background:var(--bg); color:var(--muted); cursor:pointer; text-align:center;
  }
  .reach-type-btn.active { color:#fff; background:var(--primary); border-color:var(--primary); }
  .reach-fields { display:none; }
  .reach-fields.active { display:block; }
  .reach-card .reach-top { display:flex; align-items:center; justify-content:space-between; gap:8px; }
  .reach-card .reach-tag { font-size:10px; color:var(--primary); border:var(--line); border-radius:999px; padding:1px 7px; }
  .member-row {
    display:flex; align-items:center; justify-content:space-between; gap:8px;
    border:var(--line); border-radius:9px; padding:9px 11px; margin-bottom:7px; font-size:12px;
  }
  .member-row .m-id { font-family:var(--font-mono); font-size:11px; color:var(--muted); }
  .member-row .m-quota { font-size:11px; color:var(--muted); }
  .member-form { border:var(--line); border-radius:10px; padding:12px; background:var(--bg); margin-bottom:10px; }
  .member-form .row { margin-top:10px; }

  /* ---------- v2.0：消息搜索/过滤/操作 ---------- */
  .search-box { position:relative; flex:1 1 220px; min-width:160px; }
  .search-box input { font-size:12px; padding:7px 10px 7px 28px; }
  .search-box::before { content:'⌕'; position:absolute; left:9px; top:4px; color:var(--muted); font-size:15px; }
  .chips { display:flex; gap:5px; flex-wrap:wrap; margin:0 0 10px; }
  .chip {
    font-size:10.5px; padding:3px 9px; border-radius:999px; border:var(--line);
    background:transparent; color:var(--muted); cursor:pointer;
  }
  .chip.active { color:#fff; background:var(--primary); border-color:var(--primary); }
  /* v3.7.0：来源分类 chip + 单独清空按钮（点击 × 只清该分类） */
  .chip-group { display:inline-flex; align-items:stretch; border-radius:999px; border:var(--line); overflow:hidden; }
  .chip-group .chip { border:0; border-radius:0; padding-right:5px; }
  .chip-group.active { border-color:var(--primary); }
  .chip-clear {
    font-size:13px; line-height:1; padding:2px 7px 3px 4px; border:0; cursor:pointer;
    background:transparent; color:var(--muted); transition:color .15s ease, background .15s ease;
  }
  .chip-clear:hover, .chip-clear:focus-visible { color:var(--danger); background:rgba(220,38,38,.10); outline:none; }
  .day-group {
    font-size:11px; color:var(--muted); margin:12px 0 6px; padding-left:2px;
    display:flex; align-items:center; gap:8px;
  }
  .day-group::after { content:''; flex:1; height:1px; background:var(--line); }
  .msg-actions { display:flex; gap:6px; flex-wrap:wrap; margin-top:9px; }
  .msg-actions button { font-size:11px; padding:4px 9px; }
  .delivery-line { font-size:11px; color:var(--muted); margin-top:7px; line-height:1.7; }
  .delivery-line .ok { color:var(--ok); }
  .delivery-line .bad { color:var(--danger); }

  /* ---------- v2.0：代码块复制按钮 ---------- */
  .code-wrap { position:relative; }
  .code-copy {
    position:absolute; right:7px; top:7px; font-size:10px; padding:3px 7px;
    border-radius:6px; border:var(--line); background:var(--card); opacity:.75;
  }
  .code-copy:hover { opacity:1; }

  /* ---------- v2.0：自定义确认弹窗 ---------- */
  .confirm-box {
    width:100%; max-width:380px; background:var(--card); border:var(--line);
    border-radius:24px; box-shadow:var(--card-shadow-hover); padding:24px;
    -webkit-backdrop-filter:var(--blur-glass); backdrop-filter:var(--blur-glass);
    animation:apple-sheet-in .32s var(--ease-spring) both;
  }
  .confirm-box h3 { margin:0 0 8px; font-size:15px; }
  .confirm-box p { margin:0 0 16px; font-size:12.5px; color:var(--muted); line-height:1.7; }
  .confirm-box .row { justify-content:flex-end; margin-top:0; }

  /* ---------- v2.0：<600px 移动端深度适配 ---------- */
  @media (max-width: 600px) {
    .wrap { padding:16px var(--page-pad) 16px; }
    header.top { align-items:flex-start; }
    /* v3.8.17：顶部栏所有操作按钮（个人版开关 + 主题/EN/GitHub/退出）在一行显示 */
    .status { width:100%; justify-content:flex-start; flex-wrap:nowrap; gap:7px; }
    .edition-toggle { flex:none; }
    .status-actions { flex:0 1 auto; display:flex; flex-wrap:nowrap; gap:6px; justify-content:flex-start; }
    .status .ghost, .status .icon-link { height:34px; padding:0 8px; font-size:12px; }
    .status .icon-link { width:34px; padding:0; flex:none; }
    .brand h1 { font-size:17px; }
    .section { padding:18px 16px; }
    .panel-cols { grid-template-columns:1fr; }
    .intg-tabs { grid-template-columns:repeat(2,minmax(0,1fr)); }
    .code-body { max-height:240px; font-size:12.5px; line-height:1.75; }
    .row { flex-direction:column; align-items:stretch; }
    .row button { width:100%; }
    input, textarea { font-size:16px; }
    #sec-team input { font-size:16px; }
    .msg-head { padding:9px 10px; gap:7px; }
    .msg .m-title { font-size:13px; }
    .msg-detail { padding:0 10px 10px 10px; }
    .msg .m-body { max-height:260px; }
    .list-actions { width:100%; }
    .list-actions button { flex:1 1 auto; }
    .search-box { flex-basis:100%; }
    .bottom-bar {
      position:fixed; left:0; right:0; bottom:0; z-index:30; display:flex; gap:6px;
      padding:8px 12px calc(8px + env(safe-area-inset-bottom)); border-top:var(--line);
      background:var(--card); box-shadow:0 -4px 16px rgba(0,0,0,.06);
    }
    .bottom-bar button { flex:1; font-size:12px; padding:7px 4px; }
  }
  @media (min-width: 601px) { .bottom-bar { display:none; } }

  /* ---------- 右下角「顶部」按钮：始终可见，点击平滑回到页面顶部 ---------- */
  .back-to-top {
    position:fixed; right:26px; bottom:28px; z-index:40;
    display:inline-flex; align-items:center; justify-content:center; gap:6px;
    padding:9px 15px; font-size:12px; font-weight:600;
    border:var(--line); border-radius:999px; background:var(--card); color:var(--muted-strong);
    box-shadow:0 8px 30px rgba(0,0,0,.14); cursor:pointer;
    -webkit-backdrop-filter:var(--blur-glass); backdrop-filter:var(--blur-glass);
    transition:background .15s ease, color .15s ease, border-color .15s ease, transform var(--dur-press) var(--ease-press);
  }
  .back-to-top:hover { color:var(--primary); border-color:var(--primary); background:var(--card-solid); transform:translateY(-2px); }
  .back-to-top:active { transform:scale(.96); }
  .back-to-top:focus-visible { outline:2px solid var(--primary); outline-offset:3px; }
  .back-to-top svg { width:15px; height:15px; display:block; }
  /* v3.8.17：手机版底部栏已含「回到顶部」，隐藏右下角悬浮「顶部」按钮避免功能重叠 */
  @media (max-width: 600px) { .back-to-top { display:none !important; } }
  @media (prefers-reduced-motion: reduce) { * { transition:none !important; animation:none !important; } }

  /* ---------- v2.1：U4 语法高亮 / E7 登录页 / L4 统计 / L5 文档 ---------- */
  /* v3.8.44：示例代码块 Apple UI 字体美化——正体注释、加大字号行高、提高对比度、Xcode 语义配色 */
  .code-body { overflow:auto; max-height:280px;
    border-radius:12px; border:var(--line); background:var(--fill);
    font-family:"SF Mono", SFMono-Regular, ui-monospace, Menlo, Monaco, Consolas,
                "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", monospace;
    font-size:12.5px; line-height:1.78; letter-spacing:.01em;
    font-variant-ligatures:none; -webkit-font-smoothing:antialiased; }
  .intg-code { margin:0; padding:12px 46px 12px 14px;
    white-space:pre-wrap; word-break:normal; overflow-wrap:anywhere; }
  /* 默认（暗色背景）：Apple Xcode 深色配色，注释正体且清晰 */
  .tok-kw { color:#BF5AF2; font-weight:600; }
  .tok-str { color:#30D158; }
  .tok-com { color:#A1A1A6; font-style:normal; }
  .tok-num { color:#FF9F0A; }
  :root[data-theme="light"] .tok-kw { color:#AF52DE; }
  :root[data-theme="light"] .tok-str { color:#248A3D; }
  :root[data-theme="light"] .tok-com { color:#6E6E73; }
  :root[data-theme="light"] .tok-num { color:#C86A00; }
  .code-more { display:inline-block; margin-top:6px; font-size:11px; color:var(--primary); cursor:pointer; }
  .code-more:hover { text-decoration:underline; }

  /* v3.8.34：统计看板 Apple UI 图标卡（与功能菜单图标卡风格统一）。
     4 个 KPI 卡：彩色顶条 + 图标徽章 + 标签 + 30px 大号等宽数字；
     来源分布 / 渠道投递：浅灰分组卡 + 胶囊渐变进度条（修复 .fill 原 inline 无宽高缺陷）。 */
  #sec-stats .tool-badge {
    background: var(--fill); border: 0; color: var(--muted-strong);
    font-weight: 600; font-size: 11px; padding: 3px 10px;
  }
  #sec-stats .tool-badge.on { background: rgba(52,199,89,.14); color: var(--ok); }
  .stats-grid { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:10px; margin-bottom:10px; }
  #sec-stats .stats-grid { gap:12px; margin-bottom:14px; }
  #sec-stats .stat-card {
    position: relative; overflow: hidden;
    background: var(--card-solid); border: 1px solid var(--border);
    border-radius: 16px; padding: 14px 15px 13px;
    box-shadow: 0 2px 10px rgba(0,0,0,.05);
  }
  #sec-stats .stat-card:not(.sk)::before {
    content: ''; position: absolute; left: 0; right: 0; top: 0; height: 3px;
    background: var(--sc, var(--primary));
  }
  /* 首屏骨架占位：与统计卡片同形，避免裸「加载中…」文字 */
  .sk { position:relative; overflow:hidden; }
  .sk::after { content:""; position:absolute; inset:0; transform:translateX(-100%);
    background:linear-gradient(90deg,transparent,rgba(127,127,127,.13),transparent); animation:sk-shimmer 1.4s infinite; }
  .sk-line { height:11px; border-radius:6px; background:rgba(127,127,127,.16); }
  .sk-line.wide { width:72%; }
  @keyframes sk-shimmer { 100% { transform:translateX(100%); } }
  @media (prefers-reduced-motion: reduce) { .sk::after { animation:none; } }
  #sec-stats .stat-card .stat-top { display: flex; align-items: center; gap: 7px; }
  #sec-stats .stat-card .stat-ico {
    width: 22px; height: 22px; flex: none; border-radius: 7px;
    background: var(--sc, var(--primary));
    display: flex; align-items: center; justify-content: center;
    box-shadow: 0 2px 6px color-mix(in srgb, var(--sc, var(--primary)) 32%, transparent);
  }
  #sec-stats .stat-card .stat-ico::after {
    content: ''; width: 8px; height: 8px; border-radius: 2.5px; background: rgba(255,255,255,.94);
  }
  #sec-stats .stat-card .k { font-size:11.5px; color:var(--muted); margin:0; font-weight:600; letter-spacing:-.1px; }
  #sec-stats .stat-card .v { font-size:30px; font-weight:700; line-height:1.15; letter-spacing:-.8px; margin-top:10px; font-variant-numeric:tabular-nums; color: var(--text); }
  /* v3.8.16：去掉两个柱状图后压缩统计看板占用，保留来源分布/渠道投递与采样脚注 */
  /* v3.8.18：来源分布与渠道投递左右两列并排；v3.8.34 改为浅灰分组卡 */
  #sec-stats .stat-split { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px; margin-top:0; }
  #sec-stats .stat-split .stat-block { margin-top:0; min-width:0; }
  #sec-stats .stat-block { margin-top:10px; background: var(--fill); border-radius: 14px; padding: 13px 15px 14px; }
  #sec-stats .stat-block h3 { font-size:12px; margin:0 0 10px; color:var(--muted-strong); font-weight:600; letter-spacing:-.1px; }
  #sec-stats .stat-row { display:flex; align-items:center; gap:10px; font-size:12px; margin:7px 0; }
  #sec-stats .stat-row .n { flex:0 1 auto; min-width:0; max-width:60%; color:var(--text); font-weight:500; overflow-wrap:anywhere; line-height:1.35; }
  #sec-stats .stat-row .track { flex:1 1 auto; min-width:40px; height:8px; background:var(--card-solid); border-radius:999px; overflow:hidden; box-shadow: inset 0 0 0 1px var(--border); }
  #sec-stats .stat-row .fill { display:block; height:100%; border-radius:999px;
    background: linear-gradient(90deg, var(--bc, #007AFF), color-mix(in srgb, var(--bc, #007AFF) 76%, #fff)); }
  #statsSources { --bc: #007AFF; }
  #statsChannels { --bc: #34C759; }
  #sec-stats .stat-row .c { flex:0 0 46px; text-align:right; color:var(--muted-strong); font-variant-numeric:tabular-nums; font-weight:600; }
  #sec-stats .stat-foot { font-size:11px; color:var(--muted); margin-top:12px; line-height:1.5; text-align:center; }

  .doc-table { overflow-x:auto; }
  .doc-table table { width:100%; border-collapse:collapse; font-size:12px; }
  .doc-table th, .doc-table td { text-align:left; padding:8px 9px; border-bottom:1px solid var(--line); vertical-align:top; }
  .doc-table th { color:var(--muted); font-weight:600; }
  .doc-verb { display:inline-block; min-width:46px; text-align:center; padding:2px 6px; border-radius:5px;
    font-size:10px; font-weight:700; color:#fff; background:#4f8cff; }
  .doc-verb.post { background:#2e9e6b; }
  .doc-verb.put { background:#d99a2b; }
  .doc-verb.delete { background:#d9534f; }

  .auth-back { display:inline-block; margin-top:16px; font-size:12px; color:var(--primary); }
  .auth-lead { font-size:12.5px; line-height:1.75; color:var(--muted); }
  .auth-err.show { display:block !important; }

  @media (max-width: 600px) {
    .stats-grid { grid-template-columns:repeat(2,minmax(0,1fr)); }
    #sec-stats .stat-split { grid-template-columns:1fr; gap:12px; }
    #sec-stats .stat-row .n { max-width:52%; }
    .doc-table { font-size:11px; }
  }

  /* ---------- v2.2：主密钥保存开关 ---------- */
  .remember-master { margin:8px 0 2px; font-size:12px; color:var(--muted); }
  .remember-master input { width:auto; margin:0; accent-color:var(--primary); }
  #masterSaveHint { min-height:16px; }
  #forgetMasterRow { margin-top:6px; }

  /* ============================================================
     v3.5 全设备响应式适配
     断点：1600 / 1180 / 980 / 760 / 600 / 380 / 横屏矮屏
     兼顾鼠标、键盘与触控；优先保证无横向溢出、无重叠、功能可用。
     ============================================================ */
  :root { --space-page: clamp(14px, 2.2vw, 28px); }
  html { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
  img, svg, video, canvas { max-width: 100%; }
  img { height: auto; }
  /* 弹性栅格：所有可能承载长文本的容器都允许收缩 */
  .wrap { width:100%; max-width: var(--max-w); }
  .tool-head, .msg-row, .channel-top, .reach-card .reach-top, .member-row, .list-head { min-width: 0; }
  .tool-head h2, .channel-name, .intg-name, .tips-item .tips-txt { min-width: 0; overflow-wrap: anywhere; }
  /* 表格与代码块在容器内滚动，不把页面撑宽 */
  .doc-table { -webkit-overflow-scrolling: touch; overscroll-behavior-x: contain; }
  .doc-table table { width:100%; min-width: 520px; }
  .intg-code, .m-body.rich pre { -webkit-overflow-scrolling: touch; overscroll-behavior-x: contain; }
  /* 统一键盘焦点可见性 */
  a:focus-visible, button:focus-visible, input:focus-visible, textarea:focus-visible,
  select:focus-visible, [tabindex]:focus-visible { outline:2px solid var(--primary); outline-offset:2px; }
  /* 通用最小点击高度与最小可读字号（桌面同样受益） */
  .intg-copy, .code-copy, .channel-card .ghost, .chip, .msg-actions button, .toggle-all,
  .login-input-wrap .eye { min-height:32px; }
  .channel-enabled, #fQuietEnabled, #chkRememberMaster { width:16px; height:16px; }
  .tool-badge, .channel-card .channel-state, .reach-card .reach-tag, .msg .m-source { font-size:11px; }

  /* 触控设备：放大点击目标与字号，去掉依赖悬停的提示 */
  @media (pointer: coarse) {
    .quick-nav a, .chip, .intg-tab, .reach-type-btn, .msg-actions button,
    .toggle-all, .code-copy, .intg-copy, .tips-foot a, .tips-foot span,
    .auth-back, .code-more { min-height:36px; display:inline-flex; align-items:center; justify-content:center; }
    .login-input-wrap .eye { min-height:40px; display:inline-flex; align-items:center; justify-content:center; }
    .switch, .remember-master, .channel-enabled { min-height:32px; }
    input[type="checkbox"], input[type="radio"] { width:20px; height:20px; accent-color:var(--primary); }
    .tool-badge, .channel-card .channel-state, .reach-card .reach-tag, .msg .m-source { font-size:12px; }
    .m-hint { opacity:.7; }
  }
  @media (hover: none) { .m-hint { opacity:.6; } }

  /* 超宽屏：保持 960px 居中限宽（Apple 克制留白） */
  @media (min-width: 1600px) {
    .wrap { max-width: var(--max-w); }
    .section { padding:24px; }
    .tool-head h2 { font-size:var(--fs-sub); }
    .tool-note, .hint, .tips-item .tips-txt { font-size:var(--fs-aux); }
    .stat-card .v { font-size:26px; }
  }
  /* 笔记本 / 小桌面：全宽平铺，统计卡片两列不拥挤 */
  @media (max-width: 1180px) {
    :root { --page-pad: 20px; }
    .panel-cols { gap:14px; }
    .section { padding:20px; }
    .stats-grid { grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; }
  }
  /* 平板：统计与通知改单列，统计与服务状态自适应铺满 */
  @media (max-width: 980px) {
    .panel-cols { grid-template-columns:1fr; }
    .stats-grid { grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); }
    .stat-card { padding:12px; }
  }
  /* 小平板 / 大手机：长标题换行，头部与详情留白收紧 */
  @media (max-width: 760px) {
    :root { --page-pad: 20px; }
    .wrap { padding:14px var(--page-pad) 72px; }
    .intg-tabs { grid-template-columns:repeat(2,minmax(0,1fr)); }
    .reach-type-grid { grid-template-columns:repeat(auto-fit,minmax(88px,1fr)); }
    .tool-head { flex-wrap:wrap; }
    .tool-head .tool-badge { margin-left:auto; }
    .msg-row { flex-wrap:wrap; }
    .msg .m-source { max-width:90px; }
    .member-row { flex-wrap:wrap; }
    .health-inner, .diag-inner { padding-left:14px; padding-right:14px; }
  }
  /* 手机：长文本换行，操作条与提示避让底部导航 */
  @media (max-width: 600px) {
    :root { --space-page:12px; }
    .wrap { padding:12px var(--page-pad) 12px; }
    .intg-tabs { grid-template-columns:repeat(2,minmax(0,1fr)); }
    .intg-tab { font-size:10.5px; }
    .stats-grid { grid-template-columns:repeat(2,minmax(0,1fr)); }
    .stat-card .v { font-size:20px; }
    .msg .m-title { white-space:normal; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; }
    .msg .m-time { order:2; }
    .msg .m-source { order:3; max-width:100px; }
    .doc-table table { min-width:480px; }
    .toast { top:calc(12px + env(safe-area-inset-top)); max-width:calc(100% - 24px); text-align:center; }
    .bottom-bar { padding-left:max(8px, env(safe-area-inset-left)); padding-right:max(8px, env(safe-area-inset-right)); }
  }
  /* 超小屏：更紧的间距与字号，仍保留两列统计 */
  @media (max-width: 380px) {
    :root { --page-pad: 20px; }
    .section { padding:18px 16px; }
    .intg-tab { font-size:10px; padding:8px 2px; }
    .stat-card .v { font-size:18px; }
    .stat-row .n { max-width:48%; }
    .bottom-bar button { font-size:11px; }
  }
  /* 横屏矮屏（手机横屏 / 平板分屏）：压缩纵向间距，登录卡片可滚动 */
  @media (max-height: 560px) and (orientation: landscape) {
    .wrap { padding-top:10px; padding-bottom:20px; }
    header.top { margin-bottom:8px; }
    .quick-nav { margin-bottom:10px; padding-top:6px; padding-bottom:6px; }
    .section { padding:14px 16px; }
    .tool-head { padding-bottom:8px; margin-bottom:10px; }
    .tool-note { margin:4px 0 10px; }
    .row { margin-top:10px; }
    .bottom-bar { padding-top:5px; padding-bottom:calc(5px + env(safe-area-inset-bottom)); }
  }

  /* ---------- Apple UI：组件化交互层（press / hover / focus / disabled + 卡片错峰入场） ---------- */
  /* 卡片逐张淡入上移，30ms 错峰，形成丝滑的层级展开感 */
  .panel-side > .section:nth-child(2), .panel-main > .section:nth-child(2) { animation-delay: 40ms; }
  .panel-side > .section:nth-child(3), .panel-main > .section:nth-child(3) { animation-delay: 80ms; }
  .panel-side > .section:nth-child(4), .panel-main > .section:nth-child(4) { animation-delay: 120ms; }
  .panel-side > .section:nth-child(5), .panel-main > .section:nth-child(5) { animation-delay: 160ms; }
  /* 输入控件：iOS 浅灰填充、无边框、聚焦蓝色外发光 */
  input, textarea {
    background: var(--fill); border: 1px solid transparent; border-radius: var(--radius-input);
    transition: box-shadow var(--dur-press) var(--ease-press), background var(--dur-press) var(--ease-press);
  }
  input:focus, textarea:focus {
    border-color: transparent;
    box-shadow: 0 0 0 3px rgba(0,122,255,.28);
  }
  input:disabled, textarea:disabled { opacity: .5; cursor: not-allowed; }
  /* 链接 / 芯片 / 直达类型按钮 / 来源过滤 / 消息操作：统一按压与可访问状态 */
  .chip, .reach-type-btn, .source-chip, .msg-actions button, .pager-nav button, .status .ghost, .status .icon-link, .status .edition-toggle, .tips-foot a, .site-foot a {
    transition: background var(--dur-press) var(--ease-press), color var(--dur-press) var(--ease-press),
                border-color var(--dur-press) var(--ease-press), opacity var(--dur-press) var(--ease-press),
                transform var(--dur-press) var(--ease-press);
  }
  .chip:active, .reach-type-btn:active, .source-chip:active, .msg-actions button:active,
  .pager-nav button:active, .status .ghost:active, .status .edition-toggle:active {
    transform: scale(.98); opacity: .8;
  }
  .chip:disabled, .reach-type-btn:disabled, .msg-actions button:disabled, .pager-nav button:disabled {
    opacity: .45; cursor: not-allowed; transform: none;
  }
  /* 通用键盘焦点环：无障碍高对比 */
  a:focus-visible, button:focus-visible, [role="switch"]:focus-visible, [role="menuitem"]:focus-visible {
    outline: 2px solid var(--primary); outline-offset: 2px;
  }
  /* 页脚卡片同步毛玻璃与圆角 */
  .site-foot .foot-card {
    -webkit-backdrop-filter: var(--blur-glass); backdrop-filter: var(--blur-glass);
    border-radius: 20px;
  }
  /* 深色模式卡片使用 #2C2C2E（含手动与系统偏好两条路径） */
  @media (prefers-color-scheme: dark) {
    .login-box, .channel-card, .tips-item, .status-row, .health-item, .hint.box, .confirm-box { background: #2C2C2E; }
  }
  :root[data-theme="dark"] .login-box, :root[data-theme="dark"] .channel-card,
  :root[data-theme="dark"] .tips-item, :root[data-theme="dark"] .status-row,
  :root[data-theme="dark"] .health-item,
  :root[data-theme="dark"] .hint.box, :root[data-theme="dark"] .confirm-box { background: #2C2C2E; }
  /* 减少动效：尊重系统无障碍偏好，禁用入场与弹簧动画 */
  @media (prefers-reduced-motion: reduce) {
    .section, .confirm-box, .toast, .back-to-top { animation: none !important; }
  }
`;

// L3：中英文字典随页面下发，不依赖外部资源；模板注入点由 applyTurnstile 统一处理。
const I18N_JS = `
(function (w) {
  'use strict';
  var D = {
    zh: {
      'app.name': 'Cloudflare Notify',
      'app.sub': 'Cloudflare Notify 消息推送中心 · 开源 · 免费 · 免服务器的消息通知服务',
      'nav.integration': '接入', 'nav.channels': '渠道', 'nav.rules': '规则', 'nav.keys': '密钥',
      'nav.send': '发送', 'nav.list': '通知', 'nav.stats': '统计', 'nav.docs': 'API 文档', 'nav.quiet': '静默', 'nav.menu': '导航',
      'quiet.on': '开', 'quiet.off': '关', 'quiet.tip': '启用或关闭静默时段（消息仍存入通知中心，只暂停外部推送）',
      'header.theme': '主题', 'header.diag': '配置自检', 'header.health': '服务状态', 'header.logout': '退出', 'header.lang': 'EN', 'header.more': '更多',
      'header.github': 'GitHub 项目主页', 'header.backTop': '回到顶部',
      'tips.title': '使用小贴士', 'tips.badge': '快速上手', 'tips.selfhost': '单文件 · 自托管',
      'tips.help': '<p class="help-lead">欢迎使用 <b>Cloudflare Notify</b> —— 数据存于自有 Cloudflare KV 的单文件通知中心。按下面几步，几分钟即可完成上手。</p>    <div class="help-group">     <div class="help-group-head"><span class="help-sec-ico c-blue">1</span><b>三步快速开始</b></div>     <div class="help-steps">       <div class="help-step"><span class="help-step-no">01</span><div class="help-step-body">         <b>登录通知中心</b>         <p>打开部署后的域名，输入「查看密钥（READ_TOKEN）」即可进入收件箱；该查看密钥在 Cloudflare Worker 环境变量中配置。</p>       </div></div>       <div class="help-step"><span class="help-step-no">02</span><div class="help-step-body">         <b>生成轮换推送密钥</b>         <p>进入「密钥轮换」，填入管理主密钥 SEND_TOKEN，点「生成新密钥」得到轮换推送密钥。之后所有软件、脚本只填这把轮换密钥。</p>       </div></div>       <div class="help-step"><span class="help-step-no">03</span><div class="help-step-body">         <b>发送第一条通知</b>         <p>把下面命令里的域名和 <code>&lt;轮换密钥&gt;</code> 换成自己的，回车即可发送；消息会立刻出现在「最近通知」。</p>         <div class="help-code"><code>curl "https://你的域名/send?token=&lt;轮换密钥&gt;&amp;title=构建完成&amp;content=耗时23秒"</code></div>       </div></div>     </div>   </div>    <div class="help-group">     <div class="help-group-head"><span class="help-sec-ico c-red">2</span><b>三把密钥，各司其职</b></div>     <div class="help-kv">       <div class="help-kv-row"><span class="help-key-tag t-admin">SEND_TOKEN</span><span>管理主密钥：仅用于生成/轮换密钥与保存配置，<b>切勿填进任何客户端或软件</b>。</span></div>       <div class="help-kv-row"><span class="help-key-tag t-rotate">轮换推送密钥</span><span>填进软件、Webhook、脚本的发送密钥；泄露可一键作废并重新生成，无需改其它配置。</span></div>       <div class="help-kv-row"><span class="help-key-tag t-read">READ_TOKEN</span><span>查看密钥：登录网页收件箱阅读消息用，与发送端分离。</span></div>     </div>   </div>    <div class="help-group">     <div class="help-group-head"><span class="help-sec-ico c-green">3</span><b>常见接入方式</b></div>     <div class="help-grid">       <div class="help-card"><span class="help-card-ico i-blue">↗</span><div><b>Webhook</b><p>把「推送接入」中的发送地址填入软件通知设置；报文格式固定时配合「JSON 报文适配器」映射字段。</p></div></div>       <div class="help-card"><span class="help-card-ico i-orange">&lt;/&gt;</span><div><b>脚本 / CI/CD</b><p>调用 <code>examples/notify.py</code>（零依赖标准库），或在流水线末尾加一条 HTTP 请求、密钥由 Secret 注入。</p></div></div>       <div class="help-card"><span class="help-card-ico i-cyan">▣</span><div><b>手机直达</b><p>配置 Bark / PushDeer / Telegram，通知实时推到手机；也可把收件箱地址收藏到桌面。</p></div></div>       <div class="help-card"><span class="help-card-ico i-purple">◈</span><div><b>群机器人</b><p>企微 / 钉钉 / 飞书可同时启用；消息始终存入收件箱，静默时段只暂停外部推送。</p></div></div>     </div>   </div>    <div class="help-group">     <div class="help-group-head"><span class="help-sec-ico c-orange">4</span><b>功能菜单速览</b></div>     <div class="help-menu">       <div><b>推送接入</b><span>11 种方式的可复制示例</span></div>       <div><b>密钥轮换</b><span>生成 / 查看 / 作废密钥</span></div>       <div><b>通知渠道</b><span>企微 / 钉钉 / 飞书配置</span></div>       <div><b>通知测试</b><span>一键验证推送链路</span></div>       <div><b>手机直达</b><span>Bark / PushDeer / TG</span></div>       <div><b>规则模板</b><span>静默 / 模板 / 适配器</span></div>       <div><b>使用帮助</b><span>本页快速上手指南</span></div>     </div>   </div>    <div class="help-group">     <div class="help-group-head"><span class="help-sec-ico c-gray">5</span><b>遇到问题？</b></div>     <div class="help-faq">       <div><b>消息没收到？</b><span>先用「通知测试」验证链路，再用快捷工具栏的「配置自检」「服务状态」定位密钥或网络问题。</span></div>       <div><b>群机器人推送失败？</b><span>所有消息都会保留在「最近通知」中，可在页面补看，不影响数据完整性。</span></div>     </div>   </div>',
      'status.connecting': '正在连接…', 'status.live': '已连接', 'status.error': '连接失败',
      'sec.integration': '推送接入', 'sec.channels': '通知渠道', 'sec.rules': '规则与模板',
      'sec.keys': '密钥与轮换', 'sec.send': '通知测试', 'sec.list': '最近通知', 'sec.stats': '统计看板',
      'badge.ways': '11 种方式', 'badge.optional': '可选',
      'note.integration': '点标签查看示例，复制后把示例里的密钥换成下方生成的轮换推送密钥即可。',
      'note.channels': '企微 / 钉钉 / 飞书可同时启用。Webhook 只保存在你自己的 KV，面板展示时自动脱敏。',
      'note.rules': '静默时段开关已移到顶部导航栏「已连接」前；时段内的消息仍会存入通知中心，只是不推送到外部渠道。',
      'note.keys': '软件里只填轮换推送密钥；SEND_TOKEN 是管理主密钥，仅用于下方操作，不要填进软件。',
      'label.rememberMaster': '记住主密钥（仅存本机浏览器）',
      'hint.masterSaved': '已保存：下次打开会自动填入。公共电脑上请勿勾选。',
      'hint.masterUnsaved': '未保存：刷新后需重新输入主密钥。',
      'btn.forgetMaster': '清除已保存的主密钥',
      'confirm.forgetMaster': '将立即从本机浏览器删除已保存的主密钥并清空输入框，确定继续吗？',
      'toast.masterSaved': '主密钥已保存到本机浏览器',
      'toast.masterCleared': '已清除本机保存的主密钥',
      'err.masterRequired': '请先输入主密钥，再勾选记住',
      'note.send': '先填标题或内容，点「发送通知」验证链路；密钥可留空以使用浏览器保存值。',
      'note.list': '折叠时显示标题与内容摘要，点击标题行展开全文；支持按来源过滤与按时间分组。',
      'btn.copyExample': '复制示例', 'btn.copy': '复制', 'btn.copyPushUrl': '复制推送地址',
      'btn.saveChannels': '保存渠道配置', 'btn.saveRules': '保存规则', 'btn.previewVars': '预览变量',
      'btn.viewKey': '查看当前密钥', 'btn.rotateKey': '生成新密钥', 'btn.send': '发送通知',
      'btn.copyCurl': '复制 curl', 'btn.testWecom': '测试企微', 'btn.testDingtalk': '测试钉钉', 'btn.testFeishu': '测试飞书', 'btn.toggleAll': '全部展开',
      'btn.collapseAll': '全部折叠', 'btn.refresh': '刷新', 'btn.clear': '清空',
      'chip.all': '全部', 'chip.clearSource': '清空「{name}」分类通知',
      'confirm.clearSourceTitle': '清空该分类', 'confirm.clearSource': '将删除来源为「{name}」的全部通知，其它分类不受影响，且无法恢复。确定继续吗？',
      'toast.sourceCleared': '已清空「{name}」分类 {n} 条', 'toast.clearFailed': '清空失败：',
      'btn.exportJson': '导出 JSON', 'btn.exportCsv': '导出 CSV', 'btn.exportMd': '导出 MD',
      'label.search': '搜索标题、内容或来源…', 'empty.list': '暂无通知。用左侧表单发送一条，或调用 /send 接口。',
      'empty.filter': '没有匹配的通知，试试调整搜索词或来源过滤。',
      'stats.total': '累计消息', 'stats.today': '今日消息', 'stats.sources': '来源分布',
      'stats.channels': '渠道投递', 'stats.rate': '成功率', 'stats.sample': '基于最近 {n} 条统计',
      'stats.hourly': '24 小时活跃 / UTC+8',
      'quick.copy': '复制接入地址', 'quick.copy.tip': '复制当前站点的发送接口地址',
      'quick.copied': '已复制接入地址：{url}',
      'quick.refresh': '刷新', 'quick.refresh.tip': '刷新消息、统计与连接状态', 'quick.refreshed': '已刷新',
      'quick.top': '顶部', 'quick.top.tip': '回到页面顶部',
      'login.title': '访问验证', 'login.lead': '该通知服务已开启查看验证。请输入查看密钥（READ_TOKEN）以查看通知与接入地址。',
      'login.token': '查看密钥', 'login.enter': '进入通知中心', 'login.err': '验证失败',
      'login.badge': '私密访问 · 端到端保护', 'login.token.tip': 'READ_TOKEN', 'login.token.ph': '请输入查看密钥（READ_TOKEN）',
      'login.home': '回到首页', 'login.pending': '正在验证…',
      'nav.reach': '直达', 'nav.team': '团队',
      'side.menu': '功能菜单', 'side.hint': '点击打开', 'side.close': '关闭',
      'side.d.integration': '11 种接入方式', 'side.d.keys': '轮换密钥 / 主密钥',
      'side.d.channels': '企微 / 钉钉 / 飞书', 'side.d.send': '验证推送链路',
      'side.d.reach': 'Bark / PushDeer / TG', 'side.d.rules': '静默 / 模板 / 适配器',
      'side.d.tips': '快速上手',
      'menu.keys': '密钥轮换', 'menu.send': '通知测试',
      'menu.rules': '规则模板', 'menu.tips': '使用帮助',
      'edition.personal': '个人版', 'edition.team': '团队版',
      'sec.reach': '手机直达', 'sec.team': '团队成员',
      'badge.reach': '读取中', 'badge.team': '成员 0',
      'note.reach': '把通知直接推到你的手机：Bark / PushDeer / Telegram / 企微应用。密钥只存你自己的 KV，面板自动脱敏。',
      'note.team': '团队版可添加成员、分配独立密钥与每日配额。成员数据与个人版隔离；关闭开关即回到个人版。',
      'label.reachType': '推送方式', 'label.reachName': '备注名称',
      'btn.addReach': '添加直达', 'btn.saveReach': '保存直达配置', 'btn.testReach': '测试',
      'btn.addMember': '添加成员', 'btn.saveMember': '保存成员',
      'toast.reachSaved': '直达配置已保存', 'toast.reachAdded': '已添加，记得点保存',
      'toast.teamSaved': '成员已保存',
      'empty.reach': '尚未配置直达目标。选一种推送方式，填入密钥即可添加。',
      'empty.team': '还没有团队成员。添加一个成员，为其生成独立密钥与配额。',
      'toast.refreshed': '已刷新', 'toast.copied': '已复制', 'toast.exported': '已生成导出文件'
    },
    en: {
      'app.name': 'Cloudflare Notify',
      'app.sub': 'Cloudflare Notify · Open source · Free · Serverless message notification service',
      'nav.integration': 'Integrations', 'nav.channels': 'Channels', 'nav.rules': 'Rules', 'nav.keys': 'Keys',
      'nav.send': 'Send', 'nav.list': 'Messages', 'nav.stats': 'Stats', 'nav.docs': 'API Docs', 'nav.quiet': 'Quiet', 'nav.menu': 'Menu',
      'quiet.on': 'On', 'quiet.off': 'Off', 'quiet.tip': 'Toggle quiet hours (messages are still stored, only outbound pushes pause)',
      'header.theme': 'Theme', 'header.diag': 'Diagnostics', 'header.health': 'Service status', 'header.logout': 'Sign out', 'header.lang': '中文', 'header.more': 'More',
      'header.github': 'GitHub repository', 'header.backTop': 'Back to top',
      'tips.title': 'Quick tips', 'tips.badge': 'Getting started', 'tips.selfhost': 'Single file · Self-hosted',
      'tips.help': '<p class="help-lead">Welcome to <b>Cloudflare Notify</b> — a single-file notification center backed by your own Cloudflare KV. Follow a few steps below to get started in minutes.</p>    <div class="help-group">     <div class="help-group-head"><span class="help-sec-ico c-blue">1</span><b>Quick start in 3 steps</b></div>     <div class="help-steps">       <div class="help-step"><span class="help-step-no">01</span><div class="help-step-body">         <b>Sign in to the notification center</b>         <p>Open your deployed domain and enter the Read Token (READ_TOKEN) to access the inbox. The read token is configured in your Cloudflare Worker environment variables.</p>       </div></div>       <div class="help-step"><span class="help-step-no">02</span><div class="help-step-body">         <b>Generate a rotating send key</b>         <p>Open "Keys &amp; rotation", enter the admin master key SEND_TOKEN, and click "Generate new key" to get a rotating send key. Use only this rotating key in all apps and scripts.</p>       </div></div>       <div class="help-step"><span class="help-step-no">03</span><div class="help-step-body">         <b>Send your first notification</b>         <p>Replace the domain and <code>&lt;rotating key&gt;</code> below with your own, then hit Enter to send; the message appears instantly in "Recent notifications".</p>         <div class="help-code"><code>curl "https://your-domain/send?token=&lt;rotating key&gt;&amp;title=Build%20done&amp;content=23s"</code></div>       </div></div>     </div>   </div>    <div class="help-group">     <div class="help-group-head"><span class="help-sec-ico c-red">2</span><b>Three keys, three roles</b></div>     <div class="help-kv">       <div class="help-kv-row"><span class="help-key-tag t-admin">SEND_TOKEN</span><span>Admin master key: only for generating / rotating keys and saving settings, <b>never paste it into any client or app</b>.</span></div>       <div class="help-kv-row"><span class="help-key-tag t-rotate">Rotating key</span><span>The send key for apps, Webhooks and scripts; if leaked, revoke and regenerate with one click, no other changes needed.</span></div>       <div class="help-kv-row"><span class="help-key-tag t-read">READ_TOKEN</span><span>Read token: for signing in to the web inbox to read messages, kept separate from sending.</span></div>     </div>   </div>    <div class="help-group">     <div class="help-group-head"><span class="help-sec-ico c-green">3</span><b>Common integrations</b></div>     <div class="help-grid">       <div class="help-card"><span class="help-card-ico i-blue">↗</span><div><b>Webhook</b><p>Paste the send address from "Integrations" into your app notification settings; for fixed payloads, use the JSON payload adapter to map fields.</p></div></div>       <div class="help-card"><span class="help-card-ico i-orange">&lt;/&gt;</span><div><b>Scripts / CI/CD</b><p>Use <code>examples/notify.py</code> (stdlib only), or add an HTTP request at the end of your pipeline with the key injected from a Secret.</p></div></div>       <div class="help-card"><span class="help-card-ico i-cyan">▣</span><div><b>Phone push</b><p>Configure Bark / PushDeer / Telegram for real-time phone alerts; you can also bookmark the inbox on your home screen.</p></div></div>       <div class="help-card"><span class="help-card-ico i-purple">◈</span><div><b>Group bots</b><p>WeCom / DingTalk / Feishu can be enabled together; messages are always stored in the inbox, quiet hours only pause outbound pushes.</p></div></div>     </div>   </div>    <div class="help-group">     <div class="help-group-head"><span class="help-sec-ico c-orange">4</span><b>Menu at a glance</b></div>     <div class="help-menu">       <div><b>Integrations</b><span>11 copy-ready examples</span></div>       <div><b>Keys &amp; rotation</b><span>Generate / view / revoke</span></div>       <div><b>Channels</b><span>WeCom / DingTalk / Feishu</span></div>       <div><b>Notification test</b><span>Verify the push chain</span></div>       <div><b>Phone push</b><span>Bark / PushDeer / TG</span></div>       <div><b>Rules &amp; templates</b><span>Quiet / template / adapter</span></div>       <div><b>Help</b><span>This quick-start guide</span></div>     </div>   </div>    <div class="help-group">     <div class="help-group-head"><span class="help-sec-ico c-gray">5</span><b>Troubleshooting</b></div>     <div class="help-faq">       <div><b>Message not received?</b><span>First use "Notification test" to verify the chain, then use "Diagnostics" and "Service status" in the quick toolbar to pinpoint key or network issues.</span></div>       <div><b>Group bot push failed?</b><span>All messages are kept in "Recent notifications" and can be read on the page — no data loss.</span></div>     </div>   </div>',
      'status.connecting': 'Connecting…', 'status.live': 'Connected', 'status.error': 'Connection failed',
      'sec.integration': 'Push integrations', 'sec.channels': 'Channels', 'sec.rules': 'Rules & templates',
      'sec.keys': 'Keys & rotation', 'sec.send': 'Notification test', 'sec.list': 'Recent messages', 'sec.stats': 'Statistics',
      'badge.ways': '11 ways', 'badge.optional': 'Optional',
      'note.integration': 'Pick a tab, copy the sample, then replace the key with the rotating key generated below.',
      'note.channels': 'WeCom / DingTalk / Feishu can be enabled together. Webhooks stay in your own KV and are masked in the panel.',
      'note.rules': 'The quiet-hours switch is now in the top bar before "Connected". Messages during quiet hours are still stored, only outbound pushes are skipped.',
      'note.keys': 'Put only the rotating key in your apps. SEND_TOKEN is the admin key — never paste it into clients.',
      'label.rememberMaster': 'Remember admin key (this browser only)',
      'hint.masterSaved': 'Saved: it will be filled in next time. Do not enable on a shared computer.',
      'hint.masterUnsaved': 'Not saved: you will need to enter it again after a refresh.',
      'btn.forgetMaster': 'Forget saved admin key',
      'confirm.forgetMaster': 'This removes the saved admin key from this browser and clears the input. Continue?',
      'toast.masterSaved': 'Admin key saved in this browser',
      'toast.masterCleared': 'Saved admin key removed',
      'err.masterRequired': 'Enter the admin key before enabling remember',
      'note.send': 'Enter a title or body and click Send. Leave the key blank to use the saved one.',
      'note.list': 'Click a row to expand. Search, source filters and day grouping are supported.',
      'btn.copyExample': 'Copy sample', 'btn.copy': 'Copy', 'btn.copyPushUrl': 'Copy push URL',
      'btn.saveChannels': 'Save channels', 'btn.saveRules': 'Save rules', 'btn.previewVars': 'Preview vars',
      'btn.viewKey': 'Show current key', 'btn.rotateKey': 'Rotate key', 'btn.send': 'Send',
      'btn.copyCurl': 'Copy curl', 'btn.testWecom': 'Test WeCom', 'btn.testDingtalk': 'Test DingTalk', 'btn.testFeishu': 'Test Feishu', 'btn.toggleAll': 'Expand all',
      'btn.collapseAll': 'Collapse all', 'btn.refresh': 'Refresh', 'btn.clear': 'Clear',
      'chip.all': 'All', 'chip.clearSource': 'Clear {name} category',
      'confirm.clearSourceTitle': 'Clear category', 'confirm.clearSource': 'This removes all messages from source "{name}". Other categories are unaffected and this cannot be undone. Continue?',
      'toast.sourceCleared': 'Cleared {n} messages from {name}', 'toast.clearFailed': 'Clear failed: ',
      'btn.exportJson': 'Export JSON', 'btn.exportCsv': 'Export CSV', 'btn.exportMd': 'Export MD',
      'label.search': 'Search title, body or source…', 'empty.list': 'No messages yet. Send one below or call /send.',
      'empty.filter': 'No matching messages. Try another keyword or source filter.',
      'stats.total': 'Total messages', 'stats.today': 'Today', 'stats.sources': 'Sources',
      'stats.channels': 'Delivery', 'stats.rate': 'Success rate', 'stats.sample': 'Based on the latest {n} messages',
      'stats.hourly': 'Last 24 hours / UTC+8',
      'quick.copy': 'Copy URL', 'quick.copy.tip': 'Copy the send endpoint URL of this site',
      'quick.copied': 'Copied send URL: {url}',
      'quick.refresh': 'Refresh', 'quick.refresh.tip': 'Refresh messages, stats and status', 'quick.refreshed': 'Refreshed',
      'quick.top': 'Top', 'quick.top.tip': 'Back to top',
      'login.title': 'Access verification', 'login.lead': 'This notification service requires verification. Enter READ_TOKEN to view messages and integration URLs.',
      'login.token': 'Read token', 'login.enter': 'Enter notification center', 'login.err': 'Verification failed',
      'login.badge': 'Private access · Protected', 'login.token.tip': 'READ_TOKEN', 'login.token.ph': 'Enter your read token (READ_TOKEN)',
      'login.home': 'Back to home', 'login.pending': 'Verifying…',
      'nav.reach': 'Reach', 'nav.team': 'Team',
      'side.menu': 'Tools', 'side.hint': 'Click to open', 'side.close': 'Close',
      'side.d.integration': '11 ways to connect', 'side.d.keys': 'Rotating / admin key',
      'side.d.channels': 'WeCom / DingTalk / Feishu', 'side.d.send': 'Test delivery',
      'side.d.reach': 'Bark / PushDeer / TG', 'side.d.rules': 'Quiet / templates / adapters',
      'side.d.tips': 'Quick start',
      'menu.keys': 'Key rotation', 'menu.send': 'Notification test',
      'menu.rules': 'Rules', 'menu.tips': 'Help',
      'edition.personal': 'Personal', 'edition.team': 'Team',
      'sec.reach': 'Mobile reach', 'sec.team': 'Team members',
      'badge.reach': 'Loading', 'badge.team': '0 members',
      'note.reach': 'Push notifications straight to your phone: Bark / PushDeer / Telegram / WeCom app. Keys stay in your own KV and are masked in the panel.',
      'note.team': 'Team mode lets you add members with their own keys and daily quotas. Member data is isolated; turn the switch off to return to personal mode.',
      'label.reachType': 'Push service', 'label.reachName': 'Display name',
      'btn.addReach': 'Add reach', 'btn.saveReach': 'Save reach config', 'btn.testReach': 'Test',
      'btn.addMember': 'Add member', 'btn.saveMember': 'Save member',
      'toast.reachSaved': 'Reach config saved', 'toast.reachAdded': 'Added — click save to persist',
      'toast.teamSaved': 'Member saved',
      'empty.reach': 'No reach targets yet. Pick a push service and enter its key to add one.',
      'empty.team': 'No team members yet. Add one to assign a dedicated key and quota.',
      'toast.refreshed': 'Refreshed', 'toast.copied': 'Copied', 'toast.exported': 'Export file generated'
    }
  };
  function lang() { try { return localStorage.getItem('cfn_lang') === 'en' ? 'en' : 'zh'; } catch (e) { return 'zh'; } }
  function setLang(v) { try { localStorage.setItem('cfn_lang', v); } catch (e) {} }
  function t(k, vars) {
    var d = D[lang()] || D.zh;
    var s = d[k] != null ? d[k] : (D.zh[k] != null ? D.zh[k] : k);
    if (vars) for (var key in vars) s = s.split('{' + key + '}').join(vars[key]);
    return s;
  }
  function apply(root) {
    var scope = root || document;
    var a = scope.querySelectorAll('[data-i18n]');
    for (var i = 0; i < a.length; i++) a[i].textContent = t(a[i].getAttribute('data-i18n'));
    var b = scope.querySelectorAll('[data-i18n-ph]');
    for (var j = 0; j < b.length; j++) b[j].setAttribute('placeholder', t(b[j].getAttribute('data-i18n-ph')));
    var c = scope.querySelectorAll('[data-i18n-title]');
    for (var k = 0; k < c.length; k++) c[k].setAttribute('title', t(c[k].getAttribute('data-i18n-title')));
    var e = scope.querySelectorAll('[data-i18n-html]');
    for (var m = 0; m < e.length; m++) e[m].innerHTML = t(e[m].getAttribute('data-i18n-html'));
    document.documentElement.lang = lang() === 'en' ? 'en' : 'zh-CN';
  }
  w.I18N = { t: t, apply: apply, lang: lang, setLang: setLang, dict: D };
})(window);
`;

// U4：纯前端轻量高亮器（关键字/字符串/注释/数字四类），无依赖、无外部资源。
const HIGHLIGHT_JS = `
(function (w) {
  'use strict';
  var NL = String.fromCharCode(10);
  var BS = String.fromCharCode(92);
  var KW = {};
  ('curl import from const let var function return await async if else for in of new print run name uses with method headers json body data true false null None True False --data-urlencode pip install').split(' ').forEach(function (k) { KW[k] = 1; });
  function esc(s) {
    s = s.split('&').join('&amp;').split('<').join('&lt;').split('>').join('&gt;');
    s = s.split('"').join('&quot;').split(String.fromCharCode(39)).join('&#39;');
    return s;
  }
  function wordStart(c) { return /[A-Za-z_$]/.test(c); }
  function wordChar(c) { return /[A-Za-z0-9_$]/.test(c); }
  function highlight(src) {
    var s = String(src || '');
    var out = '';
    var i = 0;
    while (i < s.length) {
      var c = s.charAt(i);
      if (c === '#' || (c === '/' && s.charAt(i + 1) === '/')) {
        var j = i;
        while (j < s.length && s.charAt(j) !== NL) j++;
        out += '<span class="tok-com">' + esc(s.slice(i, j)) + '</span>';
        i = j;
      } else if (c === '"' || c === String.fromCharCode(39)) {
        var q = c;
        var k = i + 1;
        while (k < s.length) {
          if (s.charAt(k) === BS) { k += 2; continue; }
          if (s.charAt(k) === q) { k++; break; }
          k++;
        }
        out += '<span class="tok-str">' + esc(s.slice(i, k)) + '</span>';
        i = k;
      } else if (c >= '0' && c <= '9') {
        var d = i;
        while (d < s.length && /[0-9.]/.test(s.charAt(d))) d++;
        out += '<span class="tok-num">' + esc(s.slice(i, d)) + '</span>';
        i = d;
      } else if (wordStart(c)) {
        var e = i + 1;
        while (e < s.length && wordChar(s.charAt(e))) e++;
        var w = s.slice(i, e);
        out += KW[w] ? '<span class="tok-kw">' + esc(w) + '</span>' : esc(w);
        i = e;
      } else {
        out += esc(c);
        i++;
      }
    }
    return out;
  }
  w.highlightCode = highlight;
})(window);
`;

const UI_HTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
${FAVICON_LINK}
<title>Cloudflare Notify</title>
<script>
/* v3.8.38 主题调度配置：仅读取浏览器/系统当前时间（new Date 本地时钟），不获取地理位置、经纬度或时区定位，不调用任何定位 API。
   dayStart / dayEnd：明亮主题区间（本地 HH:MM）；dayEnd 到次日 dayStart 为暗色主题。 */
window.__CFN_THEME_CFG__ = {
  dayStart: '06:30',           // 明亮主题开始（本地时间）
  dayEnd: '18:30',             // 明亮主题结束 / 暗色主题开始（本地时间）
  storageKey: 'cfn_theme',     // localStorage 键名，取值 'auto' | 'light' | 'dark'
  minCheckIntervalMs: 1000,    // visibilitychange 恢复时的最小重算间隔（节流，非轮询）
  settleMs: 50                 // setTimeout 到点容差，避免提前触发仍落在旧分钟
};
(function () {
  try {
    var c = window.__CFN_THEME_CFG__;
    function mins(s) { var a = String(s).split(':'); return (+a[0]) * 60 + (+a[1]); }
    var mode = localStorage.getItem(c.storageKey);
    var t;
    if (mode === 'light' || mode === 'dark') {
      t = mode; // 手动选择优先，刷新后仍生效
    } else {
      var n = new Date(), x = n.getHours() * 60 + n.getMinutes(), s = mins(c.dayStart), e = mins(c.dayEnd);
      t = (s <= e ? (x >= s && x < e) : (x >= s || x < e)) ? 'light' : 'dark';
    }
    document.documentElement.setAttribute('data-theme', t);
  } catch (e) {}
})();
</script>
<!--@I18N_JS@-->
<!--@HIGHLIGHT_JS@-->
<style>${UI_CSS}</style>
</head>
<body>
<div class="wrap">
  <header class="top">
    <div class="brand">
      <div class="logo" aria-hidden="true"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 1.5c.7 5.1 4.4 8.8 9.5 9.5-5.1.7-8.8 4.4-9.5 9.5-.7-5.1-4.4-8.8-9.5-9.5C7.6 10.3 11.3 6.6 12 1.5z"/></svg></div>
      <div>
        <h1 data-i18n="app.name">Cloudflare Notify</h1>
        <div class="sub" data-i18n="app.sub">Cloudflare Notify 消息推送中心 · 开源 · 免费 · 免服务器的消息通知服务</div>
      </div>
    </div>
    <div class="status">
      <label class="edition-toggle" id="editionToggle" title="个人版 / 团队版切换">
        <span class="et-name" id="editionName" data-i18n="edition.personal">个人版</span>
        <input type="checkbox" id="chkTeamMode" />
        <span class="et-track"></span>
      </label>
      <span class="status-actions">
        <button class="ghost" id="btnTheme" data-i18n-title="header.theme" title="切换主题">自动</button>
        <button class="ghost" id="btnLang" data-i18n="header.lang" title="切换语言">EN</button>
        <a class="icon-link" href="https://github.com/CKevens/cloudflare-notify" target="_blank" rel="noopener noreferrer" title="GitHub 项目主页" data-i18n-title="header.github" aria-label="GitHub 项目主页">
          <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z"></path></svg>
        </a>
        <button class="ghost" id="btnLogout" style="display:none" data-i18n="header.logout">退出</button>
      </span>
    </div>
  </header>

  <nav class="quick-nav" id="quickNav" aria-label="快捷工具栏">
    <a class="quick-action" href="/docs" data-i18n-title="nav.docs" title="API 文档" role="menuitem">
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 2.2h5.4L12.5 5.3v8.5H4z"/><path d="M9.4 2.2v3.1h3.1"/><path d="M6 8.5h4.5M6 11h3.2"/></svg>
      <span data-i18n="nav.docs">API 文档</span>
    </a>
    <button type="button" class="quick-action" id="btnDiag" style="display:none" data-i18n-title="header.diag" title="配置自检" role="menuitem">
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2 13 4v3.6c0 3-2.1 5.2-5 6.4-2.9-1.2-5-3.4-5-6.4V4z"/><path d="m5.8 7.9 1.5 1.5 3-3.1"/></svg>
      <span data-i18n="header.diag">配置自检</span>
    </button>
    <button type="button" class="quick-action" id="btnHealth" style="display:none" data-i18n-title="header.health" title="服务状态" role="menuitem">
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 8h2.3l1.7-4 2.2 8 1.7-4H14"/></svg>
      <span data-i18n="header.health">服务状态</span>
    </button>
    <button type="button" class="quick-action" id="btnQuickRefresh" data-i18n-title="quick.refresh.tip" title="刷新消息、统计与连接状态">
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9"/><path d="M13.5 2.8v2.6h-2.6"/></svg>
      <span data-i18n="quick.refresh">刷新</span>
    </button>
    <button type="button" class="quiet-toggle" id="btnQuiet" role="switch" aria-checked="false" data-i18n-title="quiet.tip" title="启用或关闭静默时段（消息仍存入通知中心，只暂停外部推送）">
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 9.5A5.5 5.5 0 0 1 6.5 3a5.5 5.5 0 1 0 6.5 6.5z"/></svg>
      <span data-i18n="nav.quiet">静默</span>
      <span class="q-state" id="quietState">关</span>
    </button>
    <span class="nav-status" role="status">
      <span class="dot" id="dot"></span>
      <span id="statusText">正在连接…</span>
    </span>
  </nav>

  <div class="panel">
    <div class="panel-cols">
      <div class="panel-side">
        <!-- v3.8.9：左侧功能入口菜单（点击弹出对应功能窗，DUX 登录弹窗风格） -->
        <section class="section side-menu-card" id="sideMenuCard">
          <div class="tool-head">
            <h2 data-i18n="side.menu">功能菜单</h2>
            <span class="tool-badge" data-i18n="side.hint">点击打开</span>
          </div>
          <div class="side-menu-grid" id="sideMenuGrid">
            <button type="button" class="side-item" data-popup="sec-integration" style="--accent:#007AFF">
              <span class="side-dot"><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 3 10.5 13.5M21 3l-6.6 18-3.9-7.5L3 9.6 21 3z"/></svg></span>
              <span class="side-txt"><b data-i18n="sec.integration">推送接入</b><small data-i18n="side.d.integration">11 种接入方式</small></span>
              <span class="side-arrow">›</span>
            </button>
            <button type="button" class="side-item" data-popup="sec-key" style="--accent:#FF3B30">
              <span class="side-dot"><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="12" r="4"/><path d="M12 12h9M18 12v3M21 12v2"/></svg></span>
              <span class="side-txt"><b data-i18n="menu.keys">密钥轮换</b><small data-i18n="side.d.keys">轮换密钥 / 主密钥</small></span>
              <span class="side-arrow">›</span>
            </button>
            <button type="button" class="side-item" data-popup="sec-channels" style="--accent:#AF52DE">
              <span class="side-dot"><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0"/></svg></span>
              <span class="side-txt"><b data-i18n="sec.channels">通知渠道</b><small data-i18n="side.d.channels">企微 / 钉钉 / 飞书</small></span>
              <span class="side-arrow">›</span>
            </button>
            <button type="button" class="side-item" data-popup="sec-send" style="--accent:#34C759">
              <span class="side-dot"><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z"/></svg></span>
              <span class="side-txt"><b data-i18n="menu.send">通知测试</b><small data-i18n="side.d.send">验证推送链路</small></span>
              <span class="side-arrow">›</span>
            </button>
            <button type="button" class="side-item" data-popup="sec-reach" style="--accent:#5AC8FA">
              <span class="side-dot"><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/></svg></span>
              <span class="side-txt"><b data-i18n="sec.reach">手机直达</b><small data-i18n="side.d.reach">Bark / PushDeer / TG</small></span>
              <span class="side-arrow">›</span>
            </button>
            <button type="button" class="side-item" data-popup="sec-rules" style="--accent:#FF9500">
              <span class="side-dot"><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg></span>
              <span class="side-txt"><b data-i18n="menu.rules">规则模板</b><small data-i18n="side.d.rules">静默 / 模板 / 适配器</small></span>
              <span class="side-arrow">›</span>
            </button>
            <button type="button" class="side-item" data-popup="sec-tips" style="--accent:#8E8E93">
              <span class="side-dot"><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 4 2c-.9.7-1.5 1.2-1.5 2.3M12 17h.01"/></svg></span>
              <span class="side-txt"><b data-i18n="menu.tips">使用帮助</b><small data-i18n="side.d.tips">快速上手</small></span>
              <span class="side-arrow">›</span>
            </button>
          </div>
        </section>

        <!-- 弹出式功能窗：遮罩 + 居中圆角卡片，承载左侧 7 个功能模块 -->
        <div class="side-popup" id="sidePopup" hidden role="dialog" aria-modal="true" aria-labelledby="sidePopupTitle">
          <div class="side-popup-mask" id="sidePopupMask"></div>
          <div class="side-popup-card">
            <div class="side-popup-head" id="sidePopupHead">
              <h3 id="sidePopupTitle"><span class="popup-ico" id="popupIco"></span><span id="popupTitleText"></span></h3>
              <div class="popup-right" id="popupRight"><button type="button" class="side-popup-close" id="btnCloseSidePopup" aria-label="关闭" title="关闭" data-i18n-title="side.close">×</button></div>
            </div>
            <div class="side-popup-body" id="sidePopupBody">
        <section class="section" id="sec-integration">
          <div class="tool-head">
            <h2 data-i18n="sec.integration">推送接入</h2>
            <span class="tool-badge" data-i18n="badge.ways">11 种方式</span>
          </div>
          <p class="tool-note" data-i18n="note.integration">点标签查看示例，复制后把示例里的密钥换成下方生成的轮换推送密钥即可。</p>
          <div class="intg-tabs" id="intgTabs"></div>
          <div class="intg-card">
            <div class="intg-head">
              <div class="intg-name" id="intgName"></div>
              <button class="ghost intg-copy" id="btnCopyIntg">复制示例</button>
            </div>
            <div class="intg-scene" id="intgScene"></div>
            <div class="code-wrap">
              <div class="code-body">
                <pre class="intg-code" id="intgCode"></pre>
              </div>
              <button class="code-copy" id="btnCodeCopy" type="button" data-i18n="btn.copy">复制</button>
            </div>
            <span class="code-more" id="btnCodeMore" style="display:none"></span>
            <div class="hint" id="intgNote"></div>
          </div>
          <div class="inline-status" id="intgStatus" role="status"></div>
          <div id="scQuick" style="display:none">
            <div class="intg-sep"></div>
            <div class="intg-quick-label">方糖 / Server酱 专用地址（已填好密钥，可直接粘进软件）</div>
            <div class="hint box dashed" id="scUrl"></div>
            <div class="row">
              <button class="ghost" id="btnCopyScUrl">复制推送地址</button>
            </div>
            <div class="hint" id="scHint"></div>
          </div>
        </section>
        <section class="section" id="sec-key">
          <div class="tool-head">
            <h2 data-i18n="sec.keys">密钥与轮换</h2>
            <span class="tool-badge" id="keyBadge">读取中</span>
          </div>
          <p class="tool-note" data-i18n="note.keys">软件里只填轮换推送密钥；SEND_TOKEN 是管理主密钥，仅用于下方操作，不要填进软件。</p>
          <label for="fMasterToken">管理主密钥 SEND_TOKEN</label>
          <input id="fMasterToken" type="password" placeholder="仅用于生成 / 查看轮换密钥" autocomplete="off" />
          <label class="switch remember-master"><input type="checkbox" id="chkRememberMaster" /><span data-i18n="label.rememberMaster">记住主密钥（仅存本机浏览器）</span></label>
          <div class="hint" id="masterSaveHint"></div>
          <div class="row" id="forgetMasterRow" style="display:none">
            <button class="ghost danger" id="btnForgetMaster" data-i18n="btn.forgetMaster">清除已保存的主密钥</button>
          </div>
          <div class="hint" id="keyStatus">正在读取轮换密钥状态…</div>
          <div class="row">
            <button class="ghost" id="btnViewKey">查看当前密钥</button>
            <button class="primary" id="btnRotateKey">生成新密钥</button>
          </div>
          <div class="inline-status" id="keyFeedback" role="status"></div>
          <div class="hint box ok key-box" id="rotatedKeyBox" style="display:none"></div>
          <div class="hint" id="rotateHint"></div>
        </section>
        <section class="section" id="sec-channels">
          <div class="tool-head">
            <h2 data-i18n="sec.channels">通知渠道</h2>
            <span class="tool-badge" id="channelBadge">读取中</span>
          </div>
          <p class="tool-note" data-i18n="note.channels">企微 / 钉钉 / 飞书可同时启用。Webhook 只保存在你自己的 KV，面板展示时自动脱敏。</p>
          <div id="channelList"></div>
          <div class="inline-status" id="channelStatus" role="status"></div>
          <div class="row">
            <button class="primary" id="btnSaveChannels">保存渠道配置</button>
          </div>
          <div class="hint" id="channelHint">保存需要管理主密钥 SEND_TOKEN。</div>
        </section>
        <section class="section" id="sec-send">
          <div class="tool-head">
            <h2 data-i18n="sec.send">通知测试</h2>
            <span class="tool-badge" id="wecomBadge">企微 —</span>
            <span class="tool-badge" id="sendChannelsBadge">渠道 —</span>
          </div>
          <p class="tool-note" data-i18n="note.send">先填标题或内容，点「发送通知」验证链路；密钥可留空以使用浏览器保存值。</p>
          <label for="fTitle">标题</label>
          <input id="fTitle" placeholder="例如：构建完成" autocomplete="off" />
          <label for="fContent">内容</label>
          <textarea id="fContent" placeholder="支持 {date} 等变量模板，留空亦可发送"></textarea>
          <label for="fSendToken">发送密钥（SEND_TOKEN 或轮换密钥）</label>
          <input id="fSendToken" type="password" placeholder="留空则使用已保存的密钥" autocomplete="off" />
          <div class="hint" id="sendHint"></div>
          <div class="row">
            <button class="primary" id="btnSend">发送通知</button>
            <button class="ghost" id="btnCopyCurl">复制 curl</button>
            <button class="ghost" id="btnTestFeishu" data-i18n="btn.testFeishu">测试飞书</button>
            <button class="ghost" id="btnTestWecom" data-i18n="btn.testWecom">测试企微</button>
            <button class="ghost" id="btnTestDingtalk" data-i18n="btn.testDingtalk">测试钉钉</button>
          </div>
          <div class="inline-status" id="sendFeedback" role="status"></div>
          <div class="hint" id="wecomHint"></div>
          <div class="hint box" id="curlBox" style="display:none"></div>
        </section>
        <section class="section" id="sec-reach">
          <div class="tool-head">
            <h2 data-i18n="sec.reach">手机直达</h2>
            <span class="tool-badge" id="reachBadge" data-i18n="badge.reach">读取中</span>
          </div>
          <p class="tool-note" data-i18n="note.reach">把通知直接推到你的手机：Bark / PushDeer / Telegram / 企微应用。密钥只存你自己的 KV，面板自动脱敏。</p>
          <div class="hint" data-i18n="label.reachType">推送方式</div>
          <div class="reach-type-grid" id="reachTypes"></div>
          <div class="reach-fields" id="reachFieldsBark">
            <label>推送地址（Bark）</label>
            <input type="text" id="fReachBarkUrl" placeholder="https://api.day.app/你的设备Key" autocomplete="off" />
          </div>
          <div class="reach-fields" id="reachFieldsPushdeer">
            <label>PushDeer pushkey</label>
            <input type="password" id="fReachPushdeerKey" placeholder="选填，留空用官方 API" autocomplete="off" />
            <label>API 地址（自建可改）</label>
            <input type="text" id="fReachPushdeerUrl" placeholder="https://api2.pushdeer.com/message/push" autocomplete="off" />
          </div>
          <div class="reach-fields" id="reachFieldsTelegram">
            <label>Bot Token</label>
            <input type="password" id="fReachTelegramToken" placeholder="123456:ABC-DEF..." autocomplete="off" />
            <label>Chat ID</label>
            <input type="text" id="fReachTelegramChat" placeholder="数字 ID 或 @频道名" autocomplete="off" />
          </div>
          <div class="reach-fields" id="reachFieldsWecomapp">
            <label>CorpID</label>
            <input type="text" id="fReachWecomCorp" autocomplete="off" />
            <label>Secret</label>
            <input type="password" id="fReachWecomSecret" autocomplete="off" />
            <label>AgentID</label>
            <input type="text" id="fReachWecomAgent" autocomplete="off" />
            <label>成员账号（touser）</label>
            <input type="text" id="fReachWecomTo" placeholder="如 @all 或成员 UserID" autocomplete="off" />
          </div>
          <div class="reach-fields" id="reachFieldsCustom">
            <label>Webhook 地址（HTTPS）</label>
            <input type="text" id="fReachCustomUrl" placeholder="https://your-domain.com/hook" autocomplete="off" />
          </div>
          <label data-i18n="label.reachName">备注名称</label>
          <input type="text" id="fReachName" placeholder="例如：我的 iPhone" autocomplete="off" />
          <div class="row" style="margin-top:10px">
            <button class="primary" id="btnAddReach" data-i18n="btn.addReach">添加直达</button>
          </div>
          <div id="reachList" style="margin-top:12px"></div>
          <div class="inline-status" id="reachStatus" role="status"></div>
          <div class="row" style="margin-top:10px">
            <button class="primary" id="btnSaveReach" data-i18n="btn.saveReach">保存直达配置</button>
          </div>
          <div class="hint" id="reachHint">保存需要管理主密钥 SEND_TOKEN。</div>
        </section>
        <section class="section" id="sec-rules">
          <div class="tool-head">
            <h2 data-i18n="sec.rules">规则与模板</h2>
            <span class="tool-badge" id="ruleBadge" data-i18n="badge.optional">可选</span>
          </div>
          <p class="tool-note" data-i18n="note.rules">静默时段开关已移到顶部导航栏「已连接」前；时段内的消息仍会存入通知中心，只是不推送到外部渠道。</p>
          <label>静默时段起止（GMT+8）</label>
          <div class="row" style="margin-top:8px">
            <input type="time" id="fQuietStart" value="23:00" style="flex:1" />
            <input type="time" id="fQuietEnd" value="07:00" style="flex:1" />
          </div>
          <label for="fTemplates">通知模板（JSON）</label>
          <textarea id="fTemplates" style="min-height:76px;font-size:11px" placeholder='{"deploy":{"title":"{title}","content":"{content}"}}'></textarea>
          <label for="fAdapters">JSON报文适配器（入站来源，JSON）</label>
          <textarea id="fAdapters" style="min-height:96px;font-size:11px" placeholder='{"vohive2":{"name":"VoHive2","match":{"fields":["event","text","meta"],"hasNoTitle":true},"map":{"title":"[{{meta.device_label}}] {{event}}","content":"{{text}}","type":"text","source":"vohive2"}}}'></textarea>
          <div class="hint">通用 JSON 报文适配器：面向 VoHive2 / GitHub / Grafana / NAS 等报文格式固定、发端改不了字段的 Webhook，按来源把字段映射到标题与正文，避免正文全进标题被截断（详见「推送接入 → JSON报文适配器」）。<code>match.fields</code> 按报文特征自动识别（无需改发端），也可用 <code>match.source</code> 或发送时 URL 加 <code>?adapter=名称</code> 精确指定；映射支持 <code>{{字段路径}}</code>（如 <code>{{text}}</code>、<code>{{meta.device_label}}</code>）与 <code>{内置变量}</code>。</div>
          <div class="row">
            <button class="primary" id="btnSaveRules">保存规则</button>
            <button class="ghost" id="btnPreviewVars">预览变量</button>
          </div>
          <div class="inline-status" id="ruleStatus" role="status"></div>
          <div class="hint box" id="varPreview" style="display:none"></div>
        </section>
        <section class="section" id="sec-tips">
          <div class="tool-head">
            <h2 data-i18n="tips.title">使用小贴士</h2>
            <span class="tool-badge" data-i18n="tips.badge">快速上手</span>
          </div>
          <div class="help-body" data-i18n-html="tips.help">
            <p class="help-lead">欢迎使用 <b>Cloudflare Notify</b> —— 数据存于自有 Cloudflare KV 的单文件通知中心。按下面几步，几分钟即可完成上手。</p>

              <div class="help-group">
                <div class="help-group-head"><span class="help-sec-ico c-blue">1</span><b>三步快速开始</b></div>
                <div class="help-steps">
                  <div class="help-step"><span class="help-step-no">01</span><div class="help-step-body">
                    <b>登录通知中心</b>
                    <p>打开部署后的域名，输入「查看密钥（READ_TOKEN）」即可进入收件箱；该查看密钥在 Cloudflare Worker 环境变量中配置。</p>
                  </div></div>
                  <div class="help-step"><span class="help-step-no">02</span><div class="help-step-body">
                    <b>生成轮换推送密钥</b>
                    <p>进入「密钥轮换」，填入管理主密钥 SEND_TOKEN，点「生成新密钥」得到轮换推送密钥。之后所有软件、脚本只填这把轮换密钥。</p>
                  </div></div>
                  <div class="help-step"><span class="help-step-no">03</span><div class="help-step-body">
                    <b>发送第一条通知</b>
                    <p>把下面命令里的域名和 <code>&lt;轮换密钥&gt;</code> 换成自己的，回车即可发送；消息会立刻出现在「最近通知」。</p>
                    <div class="help-code"><code>curl "https://你的域名/send?token=&lt;轮换密钥&gt;&amp;title=构建完成&amp;content=耗时23秒"</code></div>
                  </div></div>
                </div>
              </div>

              <div class="help-group">
                <div class="help-group-head"><span class="help-sec-ico c-red">2</span><b>三把密钥，各司其职</b></div>
                <div class="help-kv">
                  <div class="help-kv-row"><span class="help-key-tag t-admin">SEND_TOKEN</span><span>管理主密钥：仅用于生成/轮换密钥与保存配置，<b>切勿填进任何客户端或软件</b>。</span></div>
                  <div class="help-kv-row"><span class="help-key-tag t-rotate">轮换推送密钥</span><span>填进软件、Webhook、脚本的发送密钥；泄露可一键作废并重新生成，无需改其它配置。</span></div>
                  <div class="help-kv-row"><span class="help-key-tag t-read">READ_TOKEN</span><span>查看密钥：登录网页收件箱阅读消息用，与发送端分离。</span></div>
                </div>
              </div>

              <div class="help-group">
                <div class="help-group-head"><span class="help-sec-ico c-green">3</span><b>常见接入方式</b></div>
                <div class="help-grid">
                  <div class="help-card"><span class="help-card-ico i-blue">↗</span><div><b>Webhook</b><p>把「推送接入」中的发送地址填入软件通知设置；报文格式固定时配合「JSON 报文适配器」映射字段。</p></div></div>
                  <div class="help-card"><span class="help-card-ico i-orange">&lt;/&gt;</span><div><b>脚本 / CI/CD</b><p>调用 <code>examples/notify.py</code>（零依赖标准库），或在流水线末尾加一条 HTTP 请求、密钥由 Secret 注入。</p></div></div>
                  <div class="help-card"><span class="help-card-ico i-cyan">▣</span><div><b>手机直达</b><p>配置 Bark / PushDeer / Telegram，通知实时推到手机；也可把收件箱地址收藏到桌面。</p></div></div>
                  <div class="help-card"><span class="help-card-ico i-purple">◈</span><div><b>群机器人</b><p>企微 / 钉钉 / 飞书可同时启用；消息始终存入收件箱，静默时段只暂停外部推送。</p></div></div>
                </div>
              </div>

              <div class="help-group">
                <div class="help-group-head"><span class="help-sec-ico c-orange">4</span><b>功能菜单速览</b></div>
                <div class="help-menu">
                  <div><b>推送接入</b><span>11 种方式的可复制示例</span></div>
                  <div><b>密钥轮换</b><span>生成 / 查看 / 作废密钥</span></div>
                  <div><b>通知渠道</b><span>企微 / 钉钉 / 飞书配置</span></div>
                  <div><b>通知测试</b><span>一键验证推送链路</span></div>
                  <div><b>手机直达</b><span>Bark / PushDeer / TG</span></div>
                  <div><b>规则模板</b><span>静默 / 模板 / 适配器</span></div>
                  <div><b>使用帮助</b><span>本页快速上手指南</span></div>
                </div>
              </div>

              <div class="help-group">
                <div class="help-group-head"><span class="help-sec-ico c-gray">5</span><b>遇到问题？</b></div>
                <div class="help-faq">
                  <div><b>消息没收到？</b><span>先用「通知测试」验证链路，再用快捷工具栏的「配置自检」「服务状态」定位密钥或网络问题。</span></div>
                  <div><b>群机器人推送失败？</b><span>所有消息都会保留在「最近通知」中，可在页面补看，不影响数据完整性。</span></div>
                </div>
              </div>
          </div>
          <div class="tips-foot">
            <a href="/docs" data-i18n="nav.docs">API 文档</a>
            <a href="https://github.com/CKevens/cloudflare-notify" target="_blank" rel="noopener noreferrer">GitHub</a>
            <span data-i18n="tips.selfhost">单文件 · 自托管</span>
          </div>
        </section>
        <section class="section" id="sec-diag">
          <div class="tool-head"><h2 data-i18n="header.diag">配置自检</h2><span class="tool-badge" id="diagBadge">检查中</span></div>
          <div class="health-summary" id="diagSummary"></div>
          <div class="status-group-label">检查项</div>
          <div class="status-list" id="diagBody"></div>
          <div class="status-warn" id="diagWarn" hidden></div>
        </section>
        <section class="section" id="sec-health">
          <div class="tool-head"><h2 data-i18n="header.health">服务状态</h2><span class="tool-badge" id="healthBadge">检查中</span></div>
          <div class="health-summary" id="healthSummary"></div>
          <div class="status-group-label">运行指标</div>
          <div class="health-grid" id="healthGrid"></div>
          <p class="status-lead" style="margin:14px 0 0">全部消息都会保留在「最近通知」中，即使外部渠道暂时不可用也不会丢失。</p>
        </section>
            </div>
          </div>
        </div>

      </div>

      <div class="panel-main">
        <section class="section team-only" id="sec-team">
          <div class="tool-head">
            <h2 data-i18n="sec.team">团队成员</h2>
            <span class="tool-badge" id="teamBadge" data-i18n="badge.team">成员 0</span>
          </div>
          <p class="tool-note" data-i18n="note.team">团队版可添加成员、分配独立密钥与每日配额。成员数据与个人版隔离；关闭开关即回到个人版。</p>
          <div class="member-form" id="memberForm">
            <div class="row">
              <input type="text" id="fMemberId" placeholder="成员 ID（小写字母/数字，2-32 位）" autocomplete="off" style="flex:1" />
              <input type="text" id="fMemberName" placeholder="显示名称" autocomplete="off" style="flex:1" />
            </div>
            <div class="row" style="margin-top:8px">
              <input type="number" id="fMemberQuota" value="200" min="1" max="100000" placeholder="每日配额" style="flex:1" />
              <input type="password" id="fMemberSendKey" placeholder="发送密钥（留空自动生成）" autocomplete="off" style="flex:1" />
            </div>
            <div class="row" style="margin-top:8px">
              <button class="primary" id="btnSaveMember" data-i18n="btn.saveMember">保存成员</button>
            </div>
          </div>
          <div id="memberList"></div>
          <div class="inline-status" id="teamStatus" role="status"></div>
          <div class="hint" id="teamHint">需要管理主密钥 SEND_TOKEN。成员密钥只显示一次「已设置」，不会回显。</div>
        </section>

        <section class="section" id="sec-stats">
          <div class="tool-head">
            <h2 data-i18n="sec.stats">统计看板</h2>
            <span class="tool-badge" id="statsBadge">读取中</span>
          </div>
          <div class="stats-grid" id="statsCards"><div class="stat-card sk" aria-busy="true" aria-label="统计加载中"><div class="sk-line wide"></div><div class="sk-line" style="margin-top:9px;width:52%"></div></div></div>
          <div class="stat-split">
            <div class="stat-block"><h3 data-i18n="stats.sources">来源分布</h3><div id="statsSources"></div></div>
            <div class="stat-block"><h3 data-i18n="stats.channels">渠道投递</h3><div id="statsChannels"></div></div>
          </div>
          <div class="stat-foot" id="statsNote"></div>
        </section>

        <section class="section" id="sec-list">
          <div class="list-head">
            <h2 data-i18n="sec.list">最近通知</h2>
            <div class="list-actions">
              <span class="count" id="count"></span>
              <button class="ghost toggle-all" id="btnToggleAll" data-i18n="btn.toggleAll">全部展开</button>
              <button class="ghost" id="btnRefresh" data-i18n="btn.refresh">刷新</button>
              <button class="ghost danger" id="btnClear" data-i18n="btn.clear">清空</button>
              <button class="ghost" id="btnExportJson" data-i18n="btn.exportJson">导出 JSON</button>
              <button class="ghost" id="btnExportCsv" data-i18n="btn.exportCsv">导出 CSV</button>
              <button class="ghost" id="btnExportMd" data-i18n="btn.exportMd">导出 MD</button>
            </div>
          </div>
          <div class="list-head" style="margin-bottom:6px">
            <div class="search-box"><input id="fSearch" type="search" data-i18n-ph="label.search" placeholder="搜索标题、内容或来源…" autocomplete="off" /></div>
          </div>
          <div class="chips" id="sourceChips"></div>
          <!-- v3.6 通知分页：每页条数 + 上一页/下一页 + 页码；"全部"一次最多 200 条 -->
          <div class="pager" id="pager">
            <label class="pager-size">每页
              <select id="pageSize" aria-label="每页显示条数">
                <option value="10" selected>10 条</option>
                <option value="8">8 条</option>
                <option value="20">20 条</option>
                <option value="50">50 条</option>
                <option value="0">全部</option>
              </select>
            </label>
            <span class="pager-info" id="pagerInfo">—</span>
            <span class="pager-nav">
              <button type="button" class="ghost" id="pagePrev" aria-label="上一页">上一页</button>
              <span class="pager-page" id="pageNow">1 / 1</span>
              <button type="button" class="ghost" id="pageNext" aria-label="下一页">下一页</button>
            </span>
          </div>
          <div class="hint" style="margin:0 0 12px" data-i18n="note.list">折叠时显示标题与内容摘要，点击标题行展开全文；支持按来源过滤与按时间分组。</div>
          <div id="list">
            <div class="sk" aria-busy="true" aria-label="通知加载中" style="padding:14px 16px">
              <div class="sk-line wide"></div><div class="sk-line" style="margin-top:12px;width:88%"></div>
              <div class="sk-line" style="margin-top:20px;width:64%"></div><div class="sk-line" style="margin-top:12px;width:80%"></div>
            </div>
          </div>
        </section>

      </div>
    </div>
  </div>
</div>
${SITE_FOOTER_HTML}

<div class="overlay hidden" id="loginOverlay">
  <div class="login-box">
    <h2>会话已失效</h2>
    <p class="sec-desc">为安全起见，页面中的密钥与推送地址已清空。请重新验证以继续。</p>
    <label for="loginToken">查看密钥（READ_TOKEN）</label>
    <input id="loginToken" type="password" placeholder="READ_TOKEN" autocomplete="current-password" />
    <!--@TS_WIDGET@-->
    <div class="row">
      <button class="primary" id="btnLogin">重新验证</button>
    </div>
    <div class="auth-err" id="loginErr"></div>
  </div>
</div>

<div class="overlay hidden" id="confirmOverlay">
  <div class="confirm-box">
    <h3 id="confirmTitle">确认操作</h3>
    <p id="confirmText"></p>
    <div class="row">
      <button class="ghost" id="btnConfirmCancel">取消</button>
      <button class="danger" id="btnConfirmOk">确认</button>
    </div>
  </div>
</div>

<div class="bottom-bar">
  <button id="btnMobileRefresh">刷新</button>
  <button id="btnMobileToggle">展开全部</button>
  <button id="btnMobileTop">回到顶部</button>
</div>

<button class="back-to-top" id="btnBackTop" type="button" title="回到顶部" data-i18n-title="header.backTop" aria-label="回到顶部">
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13V3.5"/><path d="M4 7.5 8 3.5l4 4"/></svg>
  <span data-i18n="quick.top">顶部</span>
</button>

<div class="toast" id="toast"></div>

<!--@TS_SCRIPTS@-->
<script>
(function () {
  'use strict';

  var T = window.I18N ? window.I18N.t : function (k) { return k; };
  if (window.I18N) window.I18N.apply();

  var REFRESH_MS = 5000;
  var state = {
    status: null,
    sendToken: localStorage.getItem('cfn_send_token') || '',
    rotatingKey: '',
    messages: [],
    expanded: {},
    allExpanded: false,
    // v3.8.11 通知分页：默认每页 8 条（与统计看板等高对齐），0 表示显示全部；total 为服务端总数
    pageSize: 10,
    page: 1,
    total: 0,
    version: '',
    timer: null,
    idlePolls: 0,
    search: '',
    sourceFilter: 'all',
    channels: [],
    settings: null,
    templates: {},
    deliveries: {},
    adminMode: false,
    reachTargets: [],
    teamMode: false,
    teamMembers: []
  };

  var $ = function (id) { return document.getElementById(id); };

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function toast(msg) {
    var el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.classList.remove('show'); }, 2200);
  }

  // 自定义确认弹窗（E6）：替代原生 confirm，风格与主界面一致。
  function confirmAction(title, text, onOk) {
    $('confirmTitle').textContent = title || '确认操作';
    $('confirmText').textContent = text || '';
    $('confirmOverlay').classList.remove('hidden');
    function cleanup() {
      $('confirmOverlay').classList.add('hidden');
      $('btnConfirmOk').onclick = null;
      $('btnConfirmCancel').onclick = null;
    }
    $('btnConfirmOk').onclick = function () { cleanup(); onOk(); };
    $('btnConfirmCancel').onclick = cleanup;
  }

  // v2.2：主密钥保存是本机的显式选择，仅在用户勾选时写入 localStorage；
  // 不进 URL、不进日志、不随导出文件下载。公共设备可一键清除。
  var MASTER_KEY_STORAGE = 'cfn_master_token';
  function masterToken() {
    return $('fMasterToken') ? $('fMasterToken').value.trim() : '';
  }
  function savedMaster() {
    try { return localStorage.getItem(MASTER_KEY_STORAGE) || ''; } catch (e) { return ''; }
  }
  function updateMasterSaveUi() {
    var saved = savedMaster();
    var chk = $('chkRememberMaster');
    if (!chk) return;
    chk.checked = Boolean(saved);
    var row = $('forgetMasterRow');
    if (row) row.style.display = saved ? 'flex' : 'none';
    var hint = $('masterSaveHint');
    if (hint) hint.textContent = T(saved ? 'hint.masterSaved' : 'hint.masterUnsaved');
    var forget = $('btnForgetMaster');
    if (forget) forget.textContent = T('btn.forgetMaster');
  }
  function persistMaster() {
    var v = masterToken();
    var remember = $('chkRememberMaster') && $('chkRememberMaster').checked;
    try {
      if (v && remember) localStorage.setItem(MASTER_KEY_STORAGE, v);
      else localStorage.removeItem(MASTER_KEY_STORAGE);
    } catch (e) { /* 隐私模式下 localStorage 不可用时静默降级为不保存 */ }
    updateMasterSaveUi();
  }
  (function restoreMaster() {
    var saved = savedMaster();
    if (saved && $('fMasterToken') && !$('fMasterToken').value) $('fMasterToken').value = saved;
    updateMasterSaveUi();
  })();

  // 推送接入示例目录：所有端点与字段别名均与 worker.js 服务端实现一致。
  // 生成时用 location.origin 与当前轮换密钥，避免写死域名/密钥。
  var INTEGRATIONS = [
    {
      id: 'urlget', label: 'URL 直发',
      name: '浏览器 / 快捷指令：URL 直发（GET）',
      scene: '适用：地址栏、iOS 快捷指令、只支持 GET 的 Webhook、简单脚本。',
      note: 'title/text、content/desp 都是等价字段别名；type 可填 text 或 markdown。密钥写在 URL 会进历史与日志，仅建议可信环境使用。',
      code: function (o, k) { return o + '/send?token=' + k + '&title=构建完成&content=耗时%2023s&source=ci'; }
    },
    {
      id: 'json', label: 'JSON API',
      name: '程序调用：JSON API（POST，推荐）',
      scene: '适用：Node.js / Python / Go / 任意能发 HTTP 的服务端程序。密钥走 Header，不进 URL。',
      note: 'Body 支持 title/text、content/desp/body、type、source；返回 { ok:true, code:0, errno:0 }。Header 传参推荐 X-Token 或 Authorization: Bearer。',
      code: function (o, k) {
        return 'curl -X POST "' + o + '/api/send" \\\n' +
          '  -H "Content-Type: application/json" \\\n' +
          '  -H "X-Token: ' + k + '" \\\n' +
          '  -d \\'{"title":"构建完成","content":"耗时 23s"}\\'';
      }
    },
    {
      id: 'form', label: '表单 API',
      name: '表单提交：Form API（POST）',
      scene: '适用：curl、HTML 表单、curl 类工具、不擅长拼 JSON 的脚本。',
      note: '服务端按 Content-Type 自动解析 application/x-www-form-urlencoded 与 multipart/form-data；密钥同样可放 Header。',
      code: function (o, k) {
        return 'curl -X POST "' + o + '/api/send" \\\n' +
          '  -H "X-Token: ' + k + '" \\\n' +
          '  --data-urlencode "title=构建完成" \\\n' +
          '  --data-urlencode "content=耗时 23s"';
      }
    },
    {
      id: 'serverchan', label: '方糖/Server酱',
      name: '软件集成：方糖 / Server酱 兼容端点',
      scene: '适用：只支持 sc.ftqq.com 格式、但允许自定义域名/服务器地址的软件。把 key 放在路径里。',
      note: 'GET 用 text/title 作标题、desp/content 作正文；POST 用表单。返回同时带 errno（方糖）与 code（Server酱³）双码。写死 sc.ftqq.com 的软件无法迁移。',
      code: function (o, k) {
        return o + '/' + encodeURIComponent(k) + '.send?text=构建完成&desp=耗时%2023s';
      }
    },
    {
      id: 'python', label: 'Python',
      name: '脚本：Python 示例',
      scene: '适用：运维脚本、备份任务、数据采集后推送。用 requests 或标准库 urllib。',
      note: '用 Header 传 token，避免密钥进入 URL。requests 未安装时可用 urllib.request 替代。',
      code: function (o, k) {
        return '# pip install requests\\n' +
          'import requests\\n\\n' +
          'r = requests.post(\\n' +
          '    "' + o + '/api/send",\\n' +
          '    headers={"X-Token": "' + k + '", "Content-Type": "application/json"},\\n' +
          '    json={"title": "构建完成", "content": "耗时 23s"},\\n' +
          ')\\n' +
          'print(r.status_code, r.json())';
      }
    },
    {
      id: 'node', label: 'Node.js',
      name: '脚本：Node.js 示例',
      scene: '适用：Node 服务、npm 脚本、Serverless 函数中调用。无需额外依赖，用内置 fetch。',
      note: 'Node 18+ 内置 fetch；更低版本可用 node-fetch 或 https 模块。',
      code: function (o, k) {
        return 'const r = await fetch("' + o + '/api/send", {\\n' +
          '  method: "POST",\\n' +
          '  headers: { "Content-Type": "application/json", "X-Token": "' + k + '" },\\n' +
          '  body: JSON.stringify({ title: "构建完成", content: "耗时 23s" }),\\n' +
          '});\\n' +
          'console.log(r.status, await r.json());';
      }
    },
    {
      id: 'ci', label: 'CI / 定时',
      name: 'CI 与定时任务：GitHub Actions / crontab',
      scene: '适用：构建完成、部署成功、备份结果、定时巡检推送到企微。',
      note: 'CI 里把密钥存进 Secrets，不要写死在 YAML；crontab 里用 % 需转义。两种写法都调用同一个 /send 端点。',
      code: function (o, k) {
        return '# GitHub Actions（把密钥放进 Secrets.SEND_TOKEN）\\n' +
          '- name: 发送通知\\n' +
          '  run: |\\n' +
          '    curl -sG "' + o + '/send" \\\n' +
          '      --data-urlencode "token=\${{ secrets.SEND_TOKEN }}" \\\n' +
          '      --data-urlencode "title=构建完成" \\\n' +
          '      --data-urlencode "content=分支已部署"\\n\\n' +
          '# Linux crontab：每 5 分钟推送一次\\n' +
          '*/5 * * * * curl -sG "' + o + '/send" --data-urlencode "token=' + k + '" \\\n' +
          '  --data-urlencode "title=定时巡检" --data-urlencode "content=服务正常"';
      }
    },
    {
      id: 'routerhook', label: 'RouterHook',
      name: '路由器：RouterHook 事件推送',
      scene: '适用：RouterHook 插件的 manuINFO / cronINFO / ifUP / newDHCP 与 rh_* 传感器事件（任意安装该插件的路由器均可用，非特定型号）。',
      note: '响应体含 success 字符串，RouterHook 据此判定成功；rh_* 传感器经 Durable Object 按设备聚合（默认 60 秒窗口），企微只收汇总不刷屏。多路由器用 ?device= 区分。插件介绍：koolcenter.com/t/topic/29344，接入详见 docs/ROUTERHOOK.md。',
      code: function (o, k) {
        return 'curl -X POST "' + o + '/api/routerhook/manuINFO?device=MyRouter" \\\n' +
          '  -H "Content-Type: application/json" \\\n' +
          '  -H "X-Token: ' + k + '" \\\n' +
          '  -d \\'{"msgTYPE":"manuINFO","desc":"WAN 重拨完成"}\\'';
      }
    },
    {
      id: 'vohive2', label: 'VoHive2',
      name: 'VoHive2 Webhook：固定报文自动映射（JSON报文适配器预设）',
      scene: '适用：VoHive2（短信/来电/IP 轮换等事件 → POST 固定 JSON 到本服务 → 企微群机器人/自建应用）。发端只出不进、只能配 urls 与 text_template，外层 JSON 固定为 event/timestamp/text/meta，不会发 title/content/desp，正文全在 text；需配适配器拆分，避免整段短信进标题被 200 字符截断。',
      note: '先在「规则与模板 → JSON报文适配器」保存下方 JSON；发端把 Webhook 地址填成下面第一行即可，无需改动发端格式。事件类型：sms_received / incoming_call / ip_rotated / notification / raw / webhook_test；text_template 仅支持 text/event/timestamp/device_id/device_name/device_label。match.fields 按报文特征（event/text/meta、无 title）自动识别，也可用 ?adapter=vohive2 精确指定（优先级最高）。映射支持 {{字段路径}} 与 {内置变量}。',
      code: function (o, k) {
        return '# 1) VoHive2 发端 Webhook 地址（填到 VoHive2 通知设置的 urls，text_template 无需改动）\\n' +
          o + '/send?token=' + k + '&adapter=vohive2\\n\\n' +
          '# 2) 面板「规则与模板 → JSON报文适配器」保存以下 JSON（发端无需改动）\\n' +
          '{ "vohive2": { "name": "VoHive2", "match": { "fields": ["event", "text", "meta"], "hasNoTitle": true }, "map": { "title": "[{{meta.device_label}}] {{event}}", "content": "{{text}}", "type": "text", "source": "vohive2" } } }\\n\\n' +
          '# 效果：标题为 [设备] 事件码（简短），正文为完整 text（上限 20000 字符，不再被标题长度截断）';
      }
    },
    {
      id: 'jsonadapter', label: 'JSON报文适配器',
      name: '通用 JSON 报文适配器：固定格式 Webhook 零改代码接入',
      scene: '适用：GitHub / Grafana / NAS / 各类设备那些报文格式固定、发端改不了字段的 Webhook；按来源自定义字段映射与标题模板，把任意 JSON 重排为标题与正文，无需改发端或写代码。',
      note: '在「规则与模板 → JSON报文适配器」按来源配置多条规则。match 支持 fields（按报文特征自动识别）、source（按来源标识）、hasNoTitle（无 title 时命中）；发端地址加 ?adapter=规则名 可精确指定（优先级最高）。map 支持 {{字段路径}}（点号嵌套如 {{meta.device_label}}，兼容扁平点号键）与 {内置变量} 混用，单次替换、控制字符清洗、防原型链、限长。未命中任何规则时按默认 title/text、content/desp/body 处理，完全向后兼容。',
      code: function (o, k) {
        return '# 1) 发端 Webhook 地址（加 ?adapter=规则名 精确命中；也可省略靠 match.fields 自动识别）\\n' +
          o + '/api/send?token=' + k + '&adapter=github\\n\\n' +
          '# 2) 面板「规则与模板 → JSON报文适配器」保存多条规则（示例：GitHub / Grafana / NAS）\\n' +
          '{\\n' +
          '  "github": { "name": "GitHub", "match": { "source": "github" }, "map": { "title": "[GitHub] {{repository.full_name}} {{action}}", "content": "{{issue.title}} · {{issue.body}}", "source": "github" } },\\n' +
          '  "grafana": { "name": "Grafana", "match": { "fields": ["title", "state", "alerts"] }, "map": { "title": "[Grafana {{state}}] {{title}}", "content": "{{message}}", "type": "markdown", "source": "grafana" } },\\n' +
          '  "nas": { "name": "NAS", "match": { "fields": ["hostname", "event", "message"], "hasNoTitle": true }, "map": { "title": "[{{hostname}}] {{event}}", "content": "{{message}}", "source": "nas" } }\\n' +
          '}\\n\\n' +
          '# 3) 各发端把 Webhook 指向对应地址（?adapter=github / grafana / nas），均无需改报文';
      }
    },
    {
      id: 'vars', label: '变量模板',
      name: '动态变量：内置 + 自定义',
      scene: '适用：定时巡检、CI 构建、或想让软件把标题/正文动态填入模板的场景。',
      note: '内置变量由服务端按 GMT+8 自动生成：date/time/datetime/timestamp/timestamp_ms/weekday/uuid/random/version/source；自定义变量用 v.名称=值（或 JSON body 的 v 对象）提供，同名时覆盖内置。未匹配占位符原样保留，替换值不再二次解析；空格与中文请做 URL 编码。',
      code: function (o, k) {
        return o + '/send?token=' + k + '&title={title}&content={date}%20{time}&source=ci&v.title=Build%20Done\\n' +
          '\\n' +
          '# 只用内置变量（无需 v.* 参数）：\\n' +
          o + '/send?token=' + k + '&title=check&content={datetime}%20OK';
      }
    }
  ];

  var stateIntg = 'urlget';
  var stateCodeExpanded = false;

  function currentKey() {
    return state.rotatingKey || $('fSendToken').value.trim() || state.sendToken || '<你的密钥>';
  }

  function renderIntegrations() {
    var tabs = $('intgTabs');
    if (!tabs.childNodes.length) {
      var html = '';
      for (var i = 0; i < INTEGRATIONS.length; i++) {
        html += '<button type="button" class="intg-tab' + (INTEGRATIONS[i].id === stateIntg ? ' active' : '') +
          '" data-intg="' + INTEGRATIONS[i].id + '">' + esc(INTEGRATIONS[i].label) + '</button>';
      }
      tabs.innerHTML = html;
      tabs.addEventListener('click', function (e) {
        var btn = e.target.closest && e.target.closest('.intg-tab');
        if (!btn) return;
        stateIntg = btn.getAttribute('data-intg');
        renderIntegrations();
      });
    }
    Array.prototype.forEach.call(tabs.childNodes, function (b) {
      b.className = 'intg-tab' + (b.getAttribute('data-intg') === stateIntg ? ' active' : '');
    });
    var item = currentIntg();
    $('intgName').textContent = item.name;
    $('intgScene').textContent = item.scene;
    $('intgNote').textContent = item.note;
    // U4：展示时脱敏密钥、纯正则高亮、行号与长代码折叠；完整值只放在 dataset 供复制。
    var fullCode = item.code(location.origin, currentKey());
    var key = currentKey();
    var shownCode = fullCode;
    if (key && key !== '<你的密钥>' && key.length > 4) {
      var masked = key.charAt(0) + '********' + key.charAt(key.length - 1);
      shownCode = fullCode.split(key).join(masked);
    }
    var allLines = shownCode.split(String.fromCharCode(10));
    var collapsed = allLines.length > 14 && !stateCodeExpanded;
    var viewLines = collapsed ? allLines.slice(0, 14) : allLines;
    var pre = $('intgCode');
    pre.innerHTML = window.highlightCode ? window.highlightCode(viewLines.join(String.fromCharCode(10))) : esc(viewLines.join(String.fromCharCode(10)));
    pre.dataset.full = fullCode;
    var more = $('btnCodeMore');
    more.style.display = allLines.length > 14 ? 'inline-block' : 'none';
    more.textContent = collapsed ? '展开全部（' + allLines.length + ' 行）' : '收起代码';
    // 方糖专用地址只在对应标签下显示，避免与其他标签的示例重复占位
    $('scQuick').style.display = stateIntg === 'serverchan' ? '' : 'none';
    if (stateIntg === 'serverchan') renderServerchanUrl();
    var hasKey = Boolean(currentKey() && currentKey() !== '<你的密钥>');
    setInline('intgStatus', 'info', hasKey
      ? '示例已自动填入当前密钥；复制即可用，密钥不会上传到第三方。'
      : '示例中的密钥为占位符。到「密钥与轮换」生成轮换密钥后会自动替换。');
  }

  function setStatus(kind, text) {
    $('dot').className = 'dot' + (kind ? ' ' + kind : '');
    $('statusText').textContent = text;
  }

  // 模块内行内反馈：成功/失败留在原地，不再只靠一闪而过的 toast。
  // 文本一律用 textContent 写入，避免把用户内容当作 HTML 解析。
  function setInline(id, kind, text) {
    var el = $(id);
    if (!el) return;
    el.className = 'inline-status' + (kind ? ' ' + kind : '') + (text ? ' show' : '');
    el.textContent = '';
    if (!text) return;
    var mark = document.createElement('span');
    mark.className = 'mark';
    mark.textContent = kind === 'err' ? '✕' : kind === 'ok' ? '✓' : 'i';
    var msg = document.createElement('span');
    msg.textContent = text;
    el.appendChild(mark);
    el.appendChild(msg);
  }

  function friendlyAuthError(err) {
    var m = String((err && err.message) || err || '请求失败');
    if (m === 'unauthorized' || m === 'invalid token' || m.indexOf('401') >= 0) {
      return '密钥不正确，请核对后重试（管理主密钥为 SEND_TOKEN）。';
    }
    return m;
  }

  function currentIntg() {
    for (var i = 0; i < INTEGRATIONS.length; i++) {
      if (INTEGRATIONS[i].id === stateIntg) return INTEGRATIONS[i];
    }
    return INTEGRATIONS[0];
  }

  function api(path, options) {
    options = options || {};
    var headers = options.headers || {};
    if (options.body && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    // 超时保护：15 秒无响应自动中止，避免请求悬挂
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 15000) : null;
    return fetch(path, {
      method: options.method || 'GET',
      headers: headers,
      body: options.body,
      credentials: 'same-origin',
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (res.status === 401) {
          requireReauth();
          throw new Error('unauthorized');
        }
        if (!res.ok || data.ok === false) {
          throw new Error(data.error || ('HTTP ' + res.status));
        }
        return data;
      });
    }).catch(function (err) {
      if (err && err.name === 'AbortError') throw new Error('请求超时，请稍后重试');
      if (err && err.name === 'TypeError') throw new Error('网络连接失败，请检查网络');
      throw err;
    }).finally(function () { if (timer) clearTimeout(timer); });
  }

  // 会话失效：立刻抹掉页面里已渲染的敏感信息，再要求重新验证
  function wipeSensitive() {
    state.rotatingKey = '';
    var sc = $('scUrl');
    if (sc) { sc.textContent = ''; sc.dataset.url = ''; }
    var rk = $('rotatedKeyBox');
    if (rk) { rk.textContent = ''; rk.dataset.key = ''; rk.style.display = 'none'; }
    var sh = $('scHint');
    if (sh) sh.textContent = '';
    var intgCode = $('intgCode');
    if (intgCode) intgCode.textContent = '';
  }

  function requireReauth() {
    clearInterval(state.timer);
    wipeSensitive();
    $('loginOverlay').classList.remove('hidden');
    $('btnLogout').style.display = 'none';
    setStatus('error', '需要重新验证');
    // 弹层此刻才可见 → 此时挂载 Turnstile 组件（不可见容器渲染出的 iframe 尺寸为 0）
    if (window.TS && window.TS.enabled()) window.TS.start();
  }

  function fmtTime(ts) {
    try {
      return new Date(ts).toLocaleString('zh-CN', { hour12: false });
    } catch (e) { return String(ts); }
  }

  function previewOf(content) {
    var s = String(content || '').replace(/\\s+/g, ' ').trim();
    if (!s) return '';
    return s.length > 140 ? s.slice(0, 140) + '…' : s;
  }

  function renderDiagnostics(s) {
    var d = s.diagnostics;
    if (!d) return;
    var rows = [
      ['Worker 服务', true, '可访问（本页已成功加载）'],
      ['KV 存储绑定', d.kvOk, d.kvOk ? '正常，消息可存取' : (d.kvError || '未绑定，请在 Settings → Variables → KV Namespace Bindings 添加 NOTIFICATIONS')],
      ['发送密钥 SEND_TOKEN', d.sendTokenSet, d.sendTokenSet ? '已设置，方糖地址可用' : '未设置，请先添加 Secret'],
      ['查看密钥 READ_TOKEN', d.readTokenSet, d.readTokenSet ? '已设置，查看需验证' : '未设置，查看页公开'],
      ['企微推送渠道', d.wecomWebhookSet, d.wecomWebhookSet ? '已配置，可主动推送' : '未配置，仅网页收件箱'],
      ['人机验证 TURNSTILE', d.turnstileEnabled || !d.turnstileMisconfigured,
        d.turnstileEnabled ? '已启用，登录需完成人机验证'
          : (d.turnstileMisconfigured ? '配置不完整：TURNSTILE_SITE_KEY 与 TURNSTILE_SECRET_KEY 必须同时设置'
                                       : '未启用（可选）')],    ];
    var allOk = true, good = 0;
    var html = '';
    for (var i = 0; i < rows.length; i++) {
      var label = rows[i][0], okFlag = rows[i][1], note = rows[i][2];
      if (okFlag) good++;
      if (!okFlag && label !== '查看密钥 READ_TOKEN' && label !== '企微推送渠道') allOk = false;
      html += '<div class="status-row' + (okFlag ? '' : ' bad') + '">' +
        '<span class="status-row-ico">' + (okFlag
          ? '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3.2 8.4 3 3 6.6-6.8"/></svg>'
          : '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>') + '</span>' +
        '<div class="status-row-body"><b>' + esc(label) + '</b><p>' + esc(note) + '</p></div>' +
        '<span class="status-pill">' + (okFlag ? '正常' : '异常') + '</span></div>';
    }
    $('diagBody').innerHTML = html;
    $('diagSummary').className = 'health-summary' + (allOk ? '' : ' bad');
    $('diagSummary').innerHTML =
      '<span class="health-summary-ico">' + (allOk
        ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>'
        : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 8v5M12 17h.01"/></svg>') + '</span>' +
      '<div class="health-summary-body"><b>' + (allOk ? '配置检查正常' : '部分配置需要关注') + '</b>' +
      '<p>' + good + ' / ' + rows.length + ' 项检查通过' + (allOk ? '，关键配置已就绪' : '，请查看标红项并处理') + '</p></div>';
    $('diagBadge').textContent = allOk ? '全部正常' : '发现异常';
    $('diagBadge').className = 'tool-badge' + (allOk ? ' on' : '');
    var warn = $('diagWarn');
    if (!allOk) {
      warn.innerHTML = '<b>存在异常项</b>。若访问的是 *.workers.dev 地址且打不开，多为网络原因，建议绑定自定义域名（Settings → Triggers → Custom Domains）。';
      warn.hidden = false;
    } else warn.hidden = true;
    $('btnDiag').style.display = 'flex';
    renderHealth(s, allOk);
  }

  // 服务状态：顶部按钮点击弹出 Apple UI 分组卡弹窗；异常项用红色标识。
  function renderHealth(s, allOk) {
    if (!s || !s.diagnostics) return;
    var d = s.diagnostics;
    var readyChannels = (s.channels || []).filter(function (c) { return c.configured && c.enabled; }).length;
    var fails = d.delivery ? Number(d.delivery.consecutiveFailures || 0) : 0;
    var items = [
      ['Worker 服务', true],
      ['KV 存储', Boolean(d.kvOk)],
      ['推送渠道', readyChannels > 0],
      ['发送密钥', Boolean(d.sendTokenSet)],
      ['最近投递', fails < 3],
      ['安全配置', Boolean(d.sendTokenSet || d.readTokenSet)],
    ];
    var good = 0;
    var html = '';
    for (var i = 0; i < items.length; i++) {
      var ok = Boolean(items[i][1]);
      if (ok) good++;
      html += '<div class="health-item' + (ok ? '' : ' bad') + '">' +
        '<span class="flag">' + (ok ? '✓' : '✕') + '</span>' +
        '<span class="h-name">' + esc(items[i][0]) + '</span>' +
        '<span class="h-state">' + (ok ? '正常' : '异常') + '</span></div>';
    }
    $('healthGrid').innerHTML = html;
    var allGood = good === items.length;
    $('healthSummary').className = 'health-summary' + (allGood ? '' : ' bad');
    $('healthSummary').innerHTML =
      '<span class="health-summary-ico">' + (allGood
        ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>'
        : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 8v5M12 17h.01"/></svg>') + '</span>' +
      '<div class="health-summary-body"><b>' + (allGood ? '服务运行正常' : '部分服务需要关注') + '</b>' +
      '<p>' + good + ' / ' + items.length + ' 项检查通过' + (allGood ? '，消息收发链路已就绪' : '，请查看配置自检定位异常项') + '</p></div>';
    $('healthBadge').textContent = good + '/' + items.length + ' 正常';
    $('healthBadge').className = 'tool-badge' + (allGood ? ' on' : '');
    $('btnHealth').style.display = 'flex';
  }

  function renderServerchanUrl() {
    // 优先用轮换密钥（更安全），其次用户手填的密钥，最后浏览器保存的 SEND_TOKEN
    var token = state.rotatingKey || $('fSendToken').value.trim() || state.sendToken;
    var box = $('scUrl');
    if (!token) {
      box.textContent = '尚未取得密钥：先在「密钥与轮换」生成，或在下方填入发送密钥。';
      box.dataset.url = '';
      $('scHint').textContent = '轮换密钥可在泄露后一键作废，不要填 SEND_TOKEN。';
      return;
    }
    var url = location.origin + '/' + encodeURIComponent(token) + '.send?text=标题&desp=正文';
    box.textContent = url;
    box.dataset.url = url;
    $('scHint').textContent = '仅支持填「自定义 Webhook / 服务器地址」的软件；写死 sc.ftqq.com 的无法迁移。';
  }

  function renderKeyStatus(s) {
    $('keyStatus').textContent = s.rotatingKeyReady
      ? '轮换密钥已就绪' + (s.rotatedAt ? ' · ' + fmtTime(s.rotatedAt) + ' 更新' : '') + '。'
      : '尚未生成轮换密钥：填入 SEND_TOKEN 后点「生成新密钥」。';
    var badge = $('keyBadge');
    badge.textContent = s.rotatingKeyReady ? '已就绪' : '未生成';
    badge.className = 'tool-badge' + (s.rotatingKeyReady ? ' on' : '');
  }

  function sourceChips() {
    var counts = {};
    for (var i = 0; i < state.messages.length; i++) {
      var s = String(state.messages[i].source || 'api');
      counts[s] = (counts[s] || 0) + 1;
    }
    var keys = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; }).slice(0, 8);
    var html = '<button type="button" class="chip' + (state.sourceFilter === 'all' ? ' active' : '') +
      '" data-source="all">' + T('chip.all') + ' ' + state.messages.length + '</button>';
    for (var j = 0; j < keys.length; j++) {
      var key = keys[j];
      html += '<span class="chip-group' + (state.sourceFilter === key ? ' active' : '') + '">' +
        '<button type="button" class="chip' + (state.sourceFilter === key ? ' active' : '') +
        '" data-source="' + esc(key) + '">' + esc(key) + ' ' + counts[key] + '</button>' +
        '<button type="button" class="chip-clear" data-clear-source="' + esc(key) + '"' +
        ' title="' + esc(T('chip.clearSource', { name: key })) + '"' +
        ' aria-label="' + esc(T('chip.clearSource', { name: key })) + '">×</button>' +
        '</span>';
    }
    $('sourceChips').innerHTML = html;
  }

  function dayLabel(ts) {
    var d = new Date(ts);
    var today = new Date();
    var yest = new Date(Date.now() - 86400000);
    var same = function (a, b) {
      return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
    };
    if (same(d, today)) return '今天';
    if (same(d, yest)) return '昨天';
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function visibleMessages() {
    var q = String(state.search || '').trim().toLowerCase();
    var out = [];
    for (var i = 0; i < state.messages.length; i++) {
      var m = state.messages[i];
      if (state.sourceFilter !== 'all' && String(m.source || 'api') !== state.sourceFilter) continue;
      if (q) {
        var hay = String(m.title || '') + ' ' + String(m.content || '') + ' ' + String(m.source || '');
        if (hay.toLowerCase().indexOf(q) < 0) continue;
      }
      out.push(m);
    }
    return out;
  }

  function deliveryHtml(id) {
    var rows = (state.deliveries && state.deliveries[id]) || [];
    if (!rows.length) return '';
    var html = '<div class="delivery-line">投递：';
    for (var i = 0; i < rows.length; i++) {
      var label = { wecom: '企微', dingtalk: '钉钉', feishu: '飞书' }[rows[i].channel] || rows[i].channel;
      html += '<span class="' + (rows[i].ok ? 'ok' : 'bad') + '">' + esc(label) + (rows[i].ok ? ' ✓' : ' ✕') + '</span> ';
    }
    return html + '</div>';
  }

  // v3.8.35：来源 → Apple 系统色映射，驱动图标徽章与来源标签同色；未知来源按字典序稳定轮转
  function sourceColor(src) {
    var map = { vohive2: '#007AFF', cron: '#FF9500', serverchan: '#AF52DE', api: '#34C759', feishu: '#5AC8FA' };
    if (map[src]) return map[src];
    var palette = ['#007AFF', '#34C759', '#FF9500', '#AF52DE', '#5AC8FA', '#FF2D55'];
    var s = String(src || ''), h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return palette[h % palette.length];
  }

  // v3.6.2：分页信息渲染。无过滤时用服务端 total 作为真实总数，翻页按钮据此启用/禁用。
  function renderPager(filteredCount, totalPages, shown) {
    var info = $('pagerInfo');
    var now = $('pageNow');
    var prev = $('pagePrev');
    var next = $('pageNext');
    var sizeSel = $('pageSize');
    if (sizeSel && Number(sizeSel.value) !== state.pageSize) sizeSel.value = String(state.pageSize);
    // 搜索/来源过滤只作用于已加载的当前页，此时用本地条数；否则用服务端真实总数。
    var filtering = !!(state.search || (state.sourceFilter && state.sourceFilter !== 'all'));
    var total = filtering ? filteredCount : (state.total || filteredCount);
    var start = total ? (state.page - 1) * state.pageSize + 1 : 0;
    var end = total ? Math.min(start + shown - 1, total) : 0;
    if (info) info.textContent = total ? ('显示 ' + start + '–' + end + ' 条 / 共 ' + total + ' 条') : '共 0 条';
    if (now) now.textContent = state.page + ' / ' + totalPages;
    if (prev) prev.disabled = state.page <= 1;
    if (next) next.disabled = state.page >= totalPages;
  }

  function render() {
    var box = $('list');
    var filtered = visibleMessages();
    // v3.6.2：服务端已按 page/offset 返回当前页，这里不再做本地切片（曾导致第 2 页空白）。
    // 总页数必须用服务端 total 计算；用当前页条数会永远得到 1 页，下一页按钮被禁用。
    var filtering = !!(state.search || (state.sourceFilter && state.sourceFilter !== 'all'));
    var pageCount = filtering ? filtered.length : (state.total || filtered.length);
    var totalPages = state.pageSize > 0 ? Math.max(1, Math.ceil(pageCount / state.pageSize)) : 1;
    if (state.page > totalPages) state.page = totalPages;
    if (state.page < 1) state.page = 1;
    var list = filtered;
    renderPager(filtered.length, totalPages, list.length);
    $('count').textContent = filtered.length + (filtered.length === state.messages.length ? '' : ' / ' + state.messages.length) + ' 条';
    $('count').className = 'count' + (filtered.length ? ' on' : '');
    sourceChips();

    if (!list.length) {
      box.innerHTML = '<div class="empty"><div class="icon">◇</div>' +
        '<p>' + (state.messages.length ? '没有匹配的通知，试试调整搜索词或来源过滤。' : '暂无通知。用左侧表单发送一条，或调用 /send 接口。') + '</p></div>';
      return;
    }

    var html = '';
    var lastDay = '';
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      var id = String(m.id || i);
      var day = dayLabel(m.timestamp);
      if (day !== lastDay) {
        html += '<div class="day-group">' + esc(day) + '</div>';
        lastDay = day;
      }
      var open = state.allExpanded || Boolean(state.expanded[id]);
      var mc = sourceColor(m.source || 'api');
      html += '<div class="msg' + (open ? ' open' : '') + '" style="--mc:' + mc + '" data-id="' + esc(id) + '">' +
        '<div class="msg-head" role="button" tabindex="0" aria-expanded="' + (open ? 'true' : 'false') + '">' +
        '<span class="msg-ico"></span>' +
        '<span class="msg-chevron">▶</span>' +
        '<div class="msg-main">' +
        '<div class="msg-row">' +
        '<span class="m-title">' + esc(m.title || '（无标题）') + '</span>' +
        (m.source ? '<span class="m-source">' + esc(m.source) + '</span>' : '') +
        '<span class="m-time">' + esc(fmtTime(m.timestamp)) + '</span>' +
        '</div>' +
        '<div class="m-preview">' + esc(m.previewText != null ? m.previewText : previewOf(m.content)) + '</div>' +
        '</div>' +
        '<span class="m-hint">展开</span>' +
        '</div>' +
        '<div class="msg-detail">' +
        // 富文本：服务端已按白名单消毒（contentHtml），这里不再二次转义；
        // 旧数据/旧接口无该字段时降级为纯文本转义，展示不劣化。
        (m.content ? '<div class="m-body ' + (m.isRich ? 'rich' : 'text') + '">' +
          (m.contentHtml || esc(m.content)) + '</div>' : '') +
        deliveryHtml(id) +
        '<div class="m-meta">来源：' + esc(m.source || 'api') + ' · ID：' + esc(id) + '</div>' +
        '<div class="msg-actions">' +
        '<button type="button" class="ghost" data-act="copy" data-id="' + esc(id) + '">复制内容</button>' +
        '<button type="button" class="ghost" data-act="resend" data-id="' + esc(id) + '">重新推送</button>' +
        '<button type="button" class="ghost danger" data-act="delete" data-id="' + esc(id) + '">删除</button>' +
        '</div>' +
        '</div></div>';
    }
    box.innerHTML = html;
    $('btnToggleAll').textContent = state.allExpanded ? '全部折叠' : '全部展开';
    var mobileToggle = $('btnMobileToggle');
    if (mobileToggle) mobileToggle.textContent = state.allExpanded ? '折叠全部' : '展开全部';
  }

  function toggleMessage(id) {
    if (state.allExpanded) {
      // 从"全部展开"状态下单独折叠某条：先固化每条为展开，再翻转目标
      for (var k = 0; k < state.messages.length; k++) state.expanded[String(state.messages[k].id || k)] = true;
      state.allExpanded = false;
      state.expanded[id] = false;
    } else {
      state.expanded[id] = !state.expanded[id];
    }
    render();
  }

  function loadMessages() {
    // v3.6：每页请求对应 offset，首屏带 version 做增量短路；"全部"取上限 200 条。
    var size = state.pageSize > 0 ? state.pageSize : 200;
    var offset = state.pageSize > 0 ? (state.page - 1) * size : 0;
    var url = '/api/messages?limit=' + size + '&offset=' + offset +
      (offset === 0 && state.version ? '&version=' + encodeURIComponent(state.version) : '');
    return api(url).then(function (data) {
      state.version = data.version || state.version;
      if (typeof data.total === 'number') state.total = data.total;
      if (!data.unchanged) {
        state.messages = data.messages || [];
        if (data.deliveries) state.deliveries = data.deliveries;
        state.idlePolls = 0;
        render();
      }
      setStatus('live', '已连接 · ' + fmtTime(Date.now()) + ' 更新');
    }).catch(function (err) {
      if (err.message === 'unauthorized') return;
      setStatus('error', '连接失败：' + err.message);
    });
  }

  // ---------- v2.1：L4 统计看板 / L1 消息导出 ----------
  function loadStats() {
    return api('/api/stats').then(function (s) {
      if (!s || !s.ok) return;
      var badge = $('statsBadge');
      badge.textContent = s.total + ' 条';
      badge.className = 'tool-badge' + (s.total ? ' on' : '');
      var NL = String.fromCharCode(10);
      // v3.8.34：Apple UI 图标卡（彩色顶条 + 图标徽章 + 标签 + 大号等宽数字）
      var statCard = function (v, k, color) {
        return '<div class="stat-card" style="--sc:' + color + '"><div class="stat-top">' +
          '<span class="stat-ico"></span><div class="k">' + esc(k) + '</div></div>' +
          '<div class="v">' + v + '</div></div>';
      };
      $('statsCards').innerHTML =
        statCard(s.total, T('stats.total'), '#007AFF') +
        statCard(s.daily.length ? s.daily[s.daily.length - 1].count : 0, T('stats.today'), '#34C759') +
        statCard(s.sources.length, T('stats.sources'), '#FF9500') +
        statCard(s.channels.filter(function (c) { return c.ok + c.fail > 0; }).length, T('stats.channels'), '#AF52DE');
      var smax = 1;
      for (var j = 0; j < s.sources.length; j++) smax = Math.max(smax, s.sources[j].count);
      $('statsSources').innerHTML = s.sources.length
        ? s.sources.map(function (x) {
            return '<div class="stat-row"><span class="n">' + esc(x.name) + '</span>' +
              '<span class="track"><span class="fill" style="width:' + Math.round(x.count * 100 / smax) + '%"></span></span>' +
              '<span class="c">' + x.count + '</span></div>';
          }).join('')
        : '<div class="hint">—</div>';
      $('statsChannels').innerHTML = s.channels.map(function (c) {
        return '<div class="stat-row"><span class="n">' + esc(c.name) + '</span>' +
          '<span class="track"><span class="fill" style="width:' + (c.rate == null ? 0 : c.rate) + '%"></span></span>' +
          '<span class="c">' + (c.rate == null ? '—' : c.rate + '%') + '</span></div>';
      }).join('');
      $('statsNote').textContent = T('stats.sample', { n: s.sampled });
    }).catch(function () {
      $('statsBadge').textContent = '—';
    });
  }

  function exportMessages(format) {
    // v3.6：导出基于当前搜索/过滤后的可见数据（分页只影响展示，不影响过滤集合）
    var list = visibleMessages();
    var NL = String.fromCharCode(10);
    var stamp = new Date().toISOString().slice(0, 10);
    var text;
    var mime;
    var ext;
    var cell = function (v) {
      var s = String(v == null ? '' : v);
      var first = s.charAt(0);
      if (first === '=' || first === '+' || first === '-' || first === '@' ||
          first === String.fromCharCode(9) || first === String.fromCharCode(13)) s = "'" + s;
      return '"' + s.split('"').join('""') + '"';
    };
    if (format === 'csv') {
      var lines = ['id,title,content,type,source,timestamp,time,deliveries'];
      for (var i = 0; i < list.length; i++) {
        var m = list[i];
        var ds = (state.deliveries && state.deliveries[m.id]) || [];
        lines.push([m.id, m.title, m.content, m.type, m.source, m.timestamp,
          new Date(Number(m.timestamp)).toISOString(),
          ds.map(function (d) { return d.channel + ':' + (d.ok ? 'ok' : 'fail'); }).join('|')].map(cell).join(','));
      }
      text = String.fromCharCode(65279) + lines.join(String.fromCharCode(13) + NL);
      mime = 'text/csv;charset=utf-8';
      ext = 'csv';
    } else if (format === 'md') {
      var out = ['# 通知导出', '', '数量：' + list.length, ''];
      for (var k = 0; k < list.length; k++) {
        var x = list[k];
        out.push('## ' + (x.title || '（无标题）'), '',
          '- 时间：' + new Date(Number(x.timestamp)).toISOString(),
          '- 来源：' + (x.source || 'api'), '- ID：' + String(x.id), '', String(x.content || ''), '');
      }
      text = out.join(NL);
      mime = 'text/markdown;charset=utf-8';
      ext = 'md';
    } else {
      text = JSON.stringify({
        version: (state.status && state.status.version) || '', exportedAt: new Date().toISOString(),
        count: list.length,
        messages: list.map(function (m) {
          return { id: m.id, title: m.title, content: m.content, type: m.type, source: m.source,
            timestamp: m.timestamp, time: new Date(Number(m.timestamp)).toISOString(),
            deliveries: (state.deliveries && state.deliveries[m.id]) || [] };
        }),
      }, null, 2);
      mime = 'application/json;charset=utf-8';
      ext = 'json';
    }
    var blob = new Blob([text], { type: mime });
    var href = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = href;
    a.download = 'notify-' + stamp + '.' + ext;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(href); }, 1000);
    toast(T('toast.exported'));
  }

  ['json', 'csv', 'md'].forEach(function (fmt) {
    var btn = $('btnExport' + fmt.charAt(0).toUpperCase() + fmt.slice(1));
    if (btn) btn.addEventListener('click', function () { exportMessages(fmt); });
  });

  // ==================== v2.3：最后一公里直达 + 团队版切换 ====================
  var REACH_UI = [
    { id: 'bark', label: 'Bark', fields: 'reachFieldsBark' },
    { id: 'pushdeer', label: 'PushDeer', fields: 'reachFieldsPushdeer' },
    { id: 'telegram', label: 'Telegram', fields: 'reachFieldsTelegram' },
    { id: 'wecomapp', label: '企微应用', fields: 'reachFieldsWecomapp' },
    { id: 'custom', label: '自定义', fields: 'reachFieldsCustom' },
  ];
  var reachChoice = 'bark';

  function renderReachTypes() {
    var box = $('reachTypes');
    if (!box) return;
    box.innerHTML = REACH_UI.map(function (t) {
      return '<button type="button" class="reach-type-btn' + (t.id === reachChoice ? ' active' : '') +
        '" data-reach="' + t.id + '">' + esc(t.label) + '</button>';
    }).join('');
    REACH_UI.forEach(function (t) {
      var el = $(t.fields);
      if (el) el.classList.toggle('active', t.id === reachChoice);
    });
  }

  function collectReachDraft() {
    var id = reachChoice;
    var d = { type: id, name: ($('fReachName').value || '').trim() };
    if (id === 'bark') {
      d.url = $('fReachBarkUrl').value.trim();
    } else if (id === 'pushdeer') {
      d.token = $('fReachPushdeerKey').value.trim();
      d.url = $('fReachPushdeerUrl').value.trim();
    } else if (id === 'telegram') {
      d.token = $('fReachTelegramToken').value.trim();
      d.target = $('fReachTelegramChat').value.trim();
    } else if (id === 'wecomapp') {
      d.account = $('fReachWecomCorp').value.trim();
      d.token = $('fReachWecomSecret').value.trim();
      d.agentId = $('fReachWecomAgent').value.trim();
      d.target = $('fReachWecomTo').value.trim();
    } else if (id === 'custom') {
      d.url = $('fReachCustomUrl').value.trim();
    }
    return d;
  }

  function renderReachList() {
    var box = $('reachList');
    if (!box) return;
    var items = state.reachTargets || [];
    if (!items.length) {
      box.innerHTML = '<div class="hint">' + esc(T('empty.reach')) + '</div>';
    } else {
      box.innerHTML = items.map(function (t, i) {
        var tag = esc(t.typeName || t.type);
        // 绝不把真实密钥写进 DOM；只显示尾 4 位掩码。
        var secret = String(t.token || '');
        var shown = secret ? (secret.indexOf('***') === 0 ? secret : '***' + secret.slice(-4)) : '—';
        var urlShown = String(t.url || '');
        if (urlShown.indexOf('***') < 0) urlShown = urlShown.replace(/([?&](?:key|token|access_token)=)[^&\\s]+/gi, '$1***')
          .replace(/\\/([A-Za-z0-9_-]{10,})$/, '/***');
        return '<div class="channel-card reach-card" data-index="' + i + '">' +
          '<div class="reach-top"><span class="channel-name">' + esc(t.name || tag) + '</span>' +
          '<span class="reach-tag">' + tag + '</span></div>' +
          '<div class="hint">' + (t.enabled !== false ? '已启用' : '已停用') +
          ' · 密钥：' + esc(shown) + (urlShown ? ' · 地址：' + esc(urlShown) : '') + '</div>' +
          '<div class="msg-actions">' +
          '<button type="button" class="ghost" data-act="test" data-index="' + i + '">' + esc(T('btn.testReach')) + '</button>' +
          '<button type="button" class="ghost" data-act="toggle" data-index="' + i + '">' + (t.enabled ? '停用' : '启用') + '</button>' +
          '<button type="button" class="ghost danger" data-act="del" data-index="' + i + '">删除</button>' +
          '</div></div>';
      }).join('');
    }
    var badge = $('reachBadge');
    var ready = items.filter(function (t) { return t.configured && t.enabled !== false; }).length;
    badge.textContent = ready + '/' + items.length + ' 已配置';
    badge.className = 'tool-badge' + (ready ? ' on' : '');
  }

  function loadReach() {
    api('/api/reach').then(function (d) {
      state.reachTargets = d.targets || [];
      var types = d.types || REACH_UI.map(function (t) { return { id: t.id, name: t.label }; });
      renderReachTypes();
      renderReachList();
    }).catch(function (err) {
      if (err.message !== 'unauthorized') setInline('reachStatus', 'err', '直达配置读取失败：' + err.message);
    });
  }

  function saveReach() {
    var btn = $('btnSaveReach');
    var headers = adminHeaders();
    if (!headers) { setInline('reachStatus', 'err', '请先填入管理主密钥 SEND_TOKEN。'); return; }
    btn.disabled = true;
    setInline('reachStatus', 'info', '正在保存直达配置…');
    // 全量替换：已存在且未被用户改动的条目用掩码占位，服务端保留原密钥。
    var payload = state.reachTargets.map(function (t) {
      return {
        id: t.id, type: t.type, name: t.name, enabled: t.enabled,
        url: t.url, token: t.token, target: t.target, account: t.account, agentId: t.agentId,
        keepSecret: true,
      };
    });
    api('/api/reach', { method: 'PUT', headers: headers, body: JSON.stringify({ targets: payload }) })
      .then(function (d) {
        state.reachTargets = d.targets || [];
        renderReachList();
        setInline('reachStatus', 'ok', T('toast.reachSaved'));
      })
      .catch(function (err) { setInline('reachStatus', 'err', '保存失败：' + friendlyAuthError(err)); })
      .finally(function () { btn.disabled = false; });
  }

  function testReach(index) {
    var t = state.reachTargets[index];
    if (!t) return;
    var btn = $('reachList').querySelector('[data-act="test"][data-index="' + index + '"]');
    if (btn) btn.disabled = true;
    var headers = adminHeaders();
    if (!headers) { setInline('reachStatus', 'err', '请先填入管理主密钥 SEND_TOKEN。'); if (btn) btn.disabled = false; return; }
    setInline('reachStatus', 'info', '正在测试 ' + (t.name || t.type) + '…');
    api('/api/reach/test', { method: 'POST', headers: headers, body: JSON.stringify({ id: t.id }) })
      .then(function () { setInline('reachStatus', 'ok', '测试消息已发出，请到手机查看。'); })
      .catch(function (err) { setInline('reachStatus', 'err', '测试失败：' + friendlyAuthError(err)); })
      .finally(function () { if (btn) btn.disabled = false; });
  }

  // ---------- 团队版开关 ----------
  function initEdition() {
    var sw = $('chkTeamMode');
    if (!sw) return;
    var stored = 'personal';
    try { stored = localStorage.getItem('cfn_edition') === 'team' ? 'team' : 'personal'; } catch (e) {}
    applyEdition(stored === 'team');
    sw.addEventListener('change', function () {
      applyEdition(sw.checked);
      try { localStorage.setItem('cfn_edition', sw.checked ? 'team' : 'personal'); } catch (e) {}
      if (sw.checked) loadTeamMembers();
    });
  }

  function applyEdition(isTeam) {
    var sw = $('chkTeamMode');
    if (sw) sw.checked = Boolean(isTeam);
    state.teamMode = Boolean(isTeam);
    document.body.classList.toggle('team-mode', Boolean(isTeam));
    var name = $('editionName');
    if (name) name.textContent = T(isTeam ? 'edition.team' : 'edition.personal');
    if (isTeam) loadTeamMembers();
  }

  // ---------- 团队成员（复用 L6 /api/tenants）----------
  function loadTeamMembers() {
    if (!state.teamMode) return;
    var headers = adminHeaders();
    if (!headers) return;
    api('/api/tenants', { headers: headers }).then(function (d) {
      state.teamMembers = d.tenants || [];
      renderTeamMembers();
    }).catch(function (err) {
      if (err.message !== 'unauthorized') setInline('teamStatus', 'err', '成员读取失败：' + err.message);
    });
  }

  function renderTeamMembers() {
    var box = $('memberList');
    if (!box) return;
    var items = state.teamMembers || [];
    if (!items.length) {
      box.innerHTML = '<div class="hint">' + esc(T('empty.team')) + '</div>';
    } else {
      box.innerHTML = items.map(function (m, i) {
        return '<div class="member-row" data-index="' + i + '">' +
          '<div><div><b>' + esc(m.name || m.id) + '</b> <span class="m-id">' + esc(m.id) + '</span></div>' +
          '<div class="m-quota">配额 ' + esc(m.dailyQuota) + '/天 · 今日 ' + esc(m.usedToday || 0) +
          ' · 密钥 ' + (m.sendKeySet ? '已设置' : '未设置') + ' · ' + (m.enabled ? '启用' : '停用') + '</div></div>' +
          '<div class="msg-actions" style="margin:0">' +
          '<button type="button" class="ghost" data-act="toggle" data-index="' + i + '">' + (m.enabled ? '停用' : '启用') + '</button>' +
          '<button type="button" class="ghost danger" data-act="del" data-index="' + i + '">删除</button>' +
          '</div></div>';
      }).join('');
    }
    var badge = $('teamBadge');
    if (badge) {
      badge.textContent = items.length + ' 成员';
      badge.className = 'tool-badge' + (items.length ? ' on' : '');
    }
  }

  function saveMember() {
    var headers = adminHeaders();
    if (!headers) { setInline('teamStatus', 'err', '请先填入管理主密钥 SEND_TOKEN。'); return; }
    var id = ($('fMemberId').value || '').trim().toLowerCase();
    var name = ($('fMemberName').value || '').trim();
    var quota = Number($('fMemberQuota').value) || 200;
    var key = ($('fMemberSendKey').value || '').trim();
    if (!/^[a-z0-9][a-z0-9_-]{1,31}$/.test(id)) {
      setInline('teamStatus', 'err', '成员 ID 需为 2-32 位小写字母、数字、下划线或短横线。'); return;
    }
    var existing = state.teamMembers.find(function (m) { return m.id === id; });
    var body = { id: id, name: name || id, dailyQuota: quota, enabled: true, status: 'active' };
    if (key) body.sendKey = key;
    else if (existing) body.sendKey = ''; // PUT 合并时保留原值
    var path = existing ? '/api/tenants/' + id : '/api/tenants';
    var method = existing ? 'PUT' : 'POST';
    setInline('teamStatus', 'info', '正在保存成员…');
    api(path, { method: method, headers: headers, body: JSON.stringify(body) })
      .then(function () {
        $('fMemberId').value = ''; $('fMemberName').value = ''; $('fMemberSendKey').value = '';
        setInline('teamStatus', 'ok', T('toast.teamSaved'));
        loadTeamMembers();
      })
      .catch(function (err) { setInline('teamStatus', 'err', '保存失败：' + friendlyAuthError(err)); });
  }

  // ---------- 事件绑定（直达 + 团队）----------
  (function bindReachTeam() {
    var rt = $('reachTypes');
    if (rt) rt.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-reach]');
      if (!b) return;
      reachChoice = b.getAttribute('data-reach');
      renderReachTypes();
    });
    var add = $('btnAddReach');
    if (add) add.addEventListener('click', function () {
      var d = collectReachDraft();
      var hasValue = Boolean(d.url || d.token);
      if (!hasValue) { setInline('reachStatus', 'err', '请先填写所选方式的密钥或地址。'); return; }
      if (!state.reachTargets) state.reachTargets = [];
      // 内存里保留真实密钥（仅渲染时脱敏），否则保存时掩码会被当成「保持原值」而丢失。
      state.reachTargets.push(Object.assign({}, d, {
        id: 'reach_' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36),
        configured: true, enabled: true, typeName: (REACH_UI.find(function (x) { return x.id === d.type; }) || {}).label,
      }));
      renderReachList();
      setInline('reachStatus', 'ok', T('toast.reachAdded'));
      $('fReachName').value = '';
      ['fReachBarkUrl', 'fReachPushdeerKey', 'fReachPushdeerUrl', 'fReachTelegramToken',
       'fReachTelegramChat', 'fReachWecomCorp', 'fReachWecomSecret', 'fReachWecomAgent',
       'fReachWecomTo', 'fReachCustomUrl'].forEach(function (id) { if ($(id)) $(id).value = ''; });
    });
    if ($('btnSaveReach')) $('btnSaveReach').addEventListener('click', saveReach);
    var rl = $('reachList');
    if (rl) rl.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-act]');
      if (!b) return;
      var i = Number(b.getAttribute('data-index'));
      var act = b.getAttribute('data-act');
      if (act === 'test') return testReach(i);
      if (act === 'toggle') {
        var t = state.reachTargets[i];
        if (t) { t.enabled = t.enabled === false; renderReachList(); setInline('reachStatus', 'info', '已改动，记得点保存。'); }
      } else if (act === 'del') {
        state.reachTargets.splice(i, 1);
        renderReachList();
        setInline('reachStatus', 'info', '已移除，记得点保存。');
      }
    });
    if ($('btnSaveMember')) $('btnSaveMember').addEventListener('click', saveMember);
    var ml = $('memberList');
    if (ml) ml.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-act]');
      if (!b) return;
      var i = Number(b.getAttribute('data-index'));
      var act = b.getAttribute('data-act');
      var m = state.teamMembers[i];
      if (!m) return;
      var headers = adminHeaders();
      if (!headers) { setInline('teamStatus', 'err', '请先填入管理主密钥 SEND_TOKEN。'); return; }
      if (act === 'del') {
        confirmAction('删除成员', '确定删除成员 ' + (m.name || m.id) + '？历史数据保留。', function () {
          api('/api/tenants/' + m.id, { method: 'DELETE', headers: headers })
            .then(function () { loadTeamMembers(); })
            .catch(function (err) { setInline('teamStatus', 'err', '删除失败：' + err.message); });
        });
      } else if (act === 'toggle') {
        api('/api/tenants/' + m.id, {
          method: 'PUT', headers: headers,
          body: JSON.stringify({ id: m.id, name: m.name, dailyQuota: m.dailyQuota, enabled: !m.enabled }),
        }).then(function () { loadTeamMembers(); })
          .catch(function (err) { setInline('teamStatus', 'err', '操作失败：' + err.message); });
      }
    });
  })();

  function init() {
    fetch('/api/status', { credentials: 'same-origin' }).then(function (r) {
      if (r.status === 401) { requireReauth(); throw new Error('unauthorized'); }
      return r.json();
    }).then(function (s) {
      state.status = s;
      $('btnLogout').style.display = 'inline-block';
      $('sendHint').textContent = s.needSendToken
        ? '服务端要求发送密钥：填入 SEND_TOKEN 或轮换密钥。'
        : '服务端未要求发送密钥，可直接发送。';
      var cfgOf = function (id) {
        return (s.channels || []).find(function (c) { return c.id === id; }) || null;
      };
      var wecomCfg = cfgOf('wecom');
      var wecomReady = Boolean(s.wecomConfigured || (wecomCfg && wecomCfg.configured));
      $('wecomHint').textContent = wecomReady
        ? '新消息会同步推到企微群。'
        : '未配置企微渠道，可在「通知渠道」面板中填写 Webhook 后开启推送。';
      var wb = $('wecomBadge');
      wb.textContent = wecomReady ? '企微已开启' : '企微未配置';
      wb.className = 'tool-badge' + (wecomReady ? ' on' : '');
      // v2.2：三个渠道的测试按钮按各自配置状态独立启用，不再依赖企微 Webhook。
      var ids = [
        ['btnTestFeishu', 'feishu', '飞书'],
        ['btnTestWecom', 'wecom', '企微'],
        ['btnTestDingtalk', 'dingtalk', '钉钉'],
      ];
      var ready = 0;
      ids.forEach(function (item) {
        var btn = $(item[0]);
        if (!btn) return;
        var c = cfgOf(item[1]);
        var on = Boolean(c && c.configured);
        if (on) ready++;
        btn.disabled = !on;
        btn.title = on ? '向' + item[2] + '群发送一条测试消息' : '未配置' + item[2] + ' Webhook，无法测试';
        if (window.I18N) btn.textContent = T('btn.test' + item[1].charAt(0).toUpperCase() + item[1].slice(1));
      });
      var cb = $('sendChannelsBadge');
      if (cb) {
        cb.textContent = ready + '/' + ids.length + ' 渠道可用';
        cb.className = 'tool-badge' + (ready ? ' on' : '');
      }
      renderDiagnostics(s);
      renderKeyStatus(s);
      renderServerchanUrl();
      loadChannels();
      loadReach();
      initEdition();
      loadRules();
      renderIntegrations();
      loadStats();
      start();
    }).catch(function (err) {
      if (err.message === 'unauthorized') return;
      setStatus('error', '无法获取服务状态');
    });
  }

  function start() {
    loadMessages();
    clearInterval(state.timer);
    // 自适应轮询：无变化时逐步从 5s 降到 15s / 30s，显著减少 KV 读次数。
    state.timer = setInterval(function () {
      if (document.hidden) return;
      state.idlePolls++;
      var every = state.idlePolls < 4 ? 1 : (state.idlePolls < 12 ? 3 : 6);
      if (state.idlePolls % every === 0) loadMessages();
    }, REFRESH_MS);
  }

  // 事件委托：点标题行展开/折叠（不用 inline onclick，便于严格 CSP）
  $('list').addEventListener('click', function (e) {
    var head = e.target.closest && e.target.closest('.msg-head');
    if (!head) return;
    var card = head.parentNode;
    if (card && card.dataset && card.dataset.id) toggleMessage(card.dataset.id);
  });
  $('list').addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    var head = e.target.closest && e.target.closest('.msg-head');
    if (!head) return;
    e.preventDefault();
    var card = head.parentNode;
    if (card && card.dataset && card.dataset.id) toggleMessage(card.dataset.id);
  });

  $('btnToggleAll').addEventListener('click', function () {
    state.allExpanded = !state.allExpanded;
    state.expanded = {};
    render();
  });

  $('btnRefresh').addEventListener('click', function () {
    state.idlePolls = 0;
    loadMessages().then(function () { toast('已刷新'); });
  });

  // ---------- v3.8.38 主题调度：按系统本地时间自动切换 + 手动「明亮/暗色/自动」三模式 ----------
  // 仅读取浏览器/系统当前时间（new Date 本地时钟），不获取地理位置、经纬度、时区定位，不调用任何定位 API。
  // 配置项集中在 head 内联脚本 window.__CFN_THEME_CFG__（dayStart/dayEnd/storageKey/minCheckIntervalMs/settleMs）。
  var THEME_CFG = window.__CFN_THEME_CFG__ || {
    dayStart: '06:30', dayEnd: '18:30', storageKey: 'cfn_theme',
    minCheckIntervalMs: 1000, settleMs: 50
  };
  var _themeTimer = null;
  var _lastThemeCheck = 0;

  function themeMins(hhmm) {
    var a = String(hhmm).split(':');
    return (+a[0]) * 60 + (+a[1]);
  }
  function themeIsDaytime(d) {
    var x = d.getHours() * 60 + d.getMinutes();
    var s = themeMins(THEME_CFG.dayStart), e = themeMins(THEME_CFG.dayEnd);
    return s <= e ? (x >= s && x < e) : (x >= s || x < e);
  }
  // 距下一个白天/夜晚切换点的毫秒数：今天与明天各两个切换点，取最近的未来时刻
  function themeNextSwitchMs(now) {
    var s = themeMins(THEME_CFG.dayStart), e = themeMins(THEME_CFG.dayEnd);
    var y = now.getFullYear(), mo = now.getMonth(), da = now.getDate();
    var pts = [];
    for (var off = 0; off <= 1; off++) {
      pts.push(new Date(y, mo, da + off, Math.floor(s / 60), s % 60, 0, 0).getTime());
      pts.push(new Date(y, mo, da + off, Math.floor(e / 60), e % 60, 0, 0).getTime());
    }
    var next = Infinity, t = now.getTime();
    for (var i = 0; i < pts.length; i++) if (pts[i] > t && pts[i] < next) next = pts[i];
    return next === Infinity ? 0 : Math.max(0, next - t + (THEME_CFG.settleMs || 0));
  }
  function getThemeMode() {
    var v = null;
    try { v = localStorage.getItem(THEME_CFG.storageKey); } catch (e) {}
    return (v === 'light' || v === 'dark' || v === 'auto') ? v : 'auto';
  }
  function applyAutoTheme() {
    document.documentElement.setAttribute('data-theme', themeIsDaytime(new Date()) ? 'light' : 'dark');
  }
  function clearThemeSchedule() {
    if (_themeTimer !== null) { clearTimeout(_themeTimer); _themeTimer = null; }
  }
  function scheduleAutoTheme() {
    clearThemeSchedule();
    if (getThemeMode() !== 'auto') return;
    applyAutoTheme(); // 页面加载/恢复时立即判断一次，不做每分钟轮询
    var delay = themeNextSwitchMs(new Date());
    _themeTimer = setTimeout(function () {
      _themeTimer = null;
      if (getThemeMode() !== 'auto') return;
      applyAutoTheme();
      scheduleAutoTheme(); // 切换完成后再计算下一次切换点
    }, delay);
  }
  function themeModeLabel(m) {
    var en = (window.I18N && window.I18N.lang() === 'en');
    if (m === 'light') return en ? 'Light' : '明亮';
    if (m === 'dark') return en ? 'Dark' : '暗色';
    return en ? 'Auto' : '自动';
  }
  function updateThemeBtn() {
    var b = $('btnTheme');
    if (!b) return;
    var m = getThemeMode();
    var en = (window.I18N && window.I18N.lang() === 'en');
    b.textContent = themeModeLabel(m);
    b.title = en ? 'Theme: ' + themeModeLabel(m) + ' (click to cycle)'
                : '主题：' + themeModeLabel(m) + '（点击切换）';
  }
  function setThemeMode(m) {
    if (m !== 'auto' && m !== 'light' && m !== 'dark') return;
    try { localStorage.setItem(THEME_CFG.storageKey, m); } catch (e) {}
    if (m === 'auto') {
      scheduleAutoTheme(); // 重新选择自动模式后重新计算调度
    } else {
      clearThemeSchedule(); // 手动后取消自动调度，当天不再自动切换，刷新后仍生效，直到改回自动
      document.documentElement.setAttribute('data-theme', m);
    }
    updateThemeBtn();
  }
  $('btnTheme').addEventListener('click', function () {
    var order = ['auto', 'light', 'dark'];
    var next = order[(order.indexOf(getThemeMode()) + 1) % order.length];
    setThemeMode(next);
    var en = (window.I18N && window.I18N.lang() === 'en');
    toast(en ? 'Theme: ' + themeModeLabel(next) : '主题：' + themeModeLabel(next));
  });
  // 页面从后台恢复时立即重新判断，避免后台定时器被浏览器节流后错过切换
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) return;
    var now = Date.now();
    if (now - _lastThemeCheck < (THEME_CFG.minCheckIntervalMs || 0)) return;
    _lastThemeCheck = now;
    scheduleAutoTheme();
  });
  // 初始化：按存储模式恢复；自动模式立即判断并预约下一次切换
  (function initThemeSchedule() {
    var m = getThemeMode();
    if (m === 'auto') scheduleAutoTheme();
    else { clearThemeSchedule(); document.documentElement.setAttribute('data-theme', m); }
    updateThemeBtn();
  })();

  // L3：语言切换（偏好存 localStorage，下次打开保持）
  $('btnLang').addEventListener('click', function () {
    var next = (window.I18N && window.I18N.lang() === 'en') ? 'zh' : 'en';
    if (window.I18N) {
      window.I18N.setLang(next);
      window.I18N.apply();
    }
    updateThemeBtn(); // 主题按钮文案随语言同步（自动/明亮/暗色）
    this.textContent = next === 'en' ? '中文' : 'EN';
    render();
    renderIntegrations();
    renderQuietToggle();
    if (activePopup) {
      var h2 = $(activePopup) && $(activePopup).querySelector('.tool-head h2');
      if (h2) $('popupTitleText').textContent = h2.textContent.trim();
    }
    toast(next === 'en' ? 'Switched to English' : '已切换为中文');
  });

  // v3.8.9：左侧功能菜单 → DUX 风格点击弹出窗
  // 7 个功能 section 常驻在 #sidePopupBody 内，打开时切 .active，关闭时全部收起
  // v3.8.39：顶部标题栏承载专属图标徽章 + 功能名 + 状态胶囊，内容区 .tool-head 去重隐藏
  var POPUP_SECTIONS = ['sec-integration','sec-key','sec-channels','sec-send','sec-reach','sec-rules','sec-tips','sec-diag','sec-health'];
  var POPUP_ACCENTS = { 'sec-diag': '#007AFF', 'sec-health': '#34C759' };
  var POPUP_ICONS = {
    'sec-integration': '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 3 10.5 13.5M21 3l-6.6 18-3.9-7.5L3 9.6 21 3z"/></svg>',
    'sec-key': '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="12" r="4"/><path d="M12 12h9M18 12v3M21 12v2"/></svg>',
    'sec-channels': '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0"/></svg>',
    'sec-send': '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z"/></svg>',
    'sec-reach': '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/></svg>',
    'sec-rules': '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>',
    'sec-tips': '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 4 2c-.9.7-1.5 1.2-1.5 2.3M12 17h.01"/></svg>',
    'sec-diag': '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2 20 5v6c0 5-3.4 8.6-8 10-4.6-1.4-8-5-8-10V5z"/><path d="m8.8 12 2.2 2.2 4.4-4.5"/></svg>',
    'sec-health': '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12h4l2.4-6 3.6 12 2.4-6H22"/></svg>'
  };
  var activePopup = null;
  // 状态胶囊搬移到顶部标题栏；关闭或切换时归还各自 .tool-head，保证动态更新与 i18n 不受影响
  function popupReturnBadges() {
    var right = $('popupRight');
    if (!right) return;
    Array.prototype.slice.call(right.querySelectorAll('.tool-badge')).forEach(function (b) {
      if (b._homeHead) b._homeHead.appendChild(b);
    });
  }
  function popupMoveBadges(id) {
    popupReturnBadges();
    var target = $(id), right = $('popupRight'), close = $('btnCloseSidePopup');
    if (!target || !right) return;
    var badges = target.querySelectorAll('.tool-head .tool-badge');
    Array.prototype.forEach.call(badges, function (b) {
      if (!b._homeHead) b._homeHead = b.parentNode;
      right.insertBefore(b, close);
    });
  }
  function closeSidePopup() {
    var pop = $('sidePopup');
    if (!pop) return;
    pop.hidden = true;
    document.body.style.overflow = '';
    popupReturnBadges();
    Array.prototype.forEach.call($('sidePopupBody').querySelectorAll('.section'), function (s) {
      s.classList.remove('active');
    });
    Array.prototype.forEach.call($('sideMenuGrid').querySelectorAll('.side-item'), function (b) {
      b.classList.remove('active');
    });
    activePopup = null;
  }
  function openSidePopup(id) {
    if (POPUP_SECTIONS.indexOf(id) < 0) return;
    var pop = $('sidePopup'), body = $('sidePopupBody'), target = $(id);
    if (!pop || !body || !target) return;
    Array.prototype.forEach.call(body.querySelectorAll('.section'), function (s) {
      s.classList.toggle('active', s === target);
    });
    Array.prototype.forEach.call($('sideMenuGrid').querySelectorAll('.side-item'), function (b) {
      b.classList.toggle('active', b.getAttribute('data-popup') === id);
    });
    var btn = document.querySelector('#sideMenuGrid .side-item[data-popup="' + id + '"]');
    var accent = btn ? getComputedStyle(btn).getPropertyValue('--accent').trim() : (POPUP_ACCENTS[id] || '');
    $('sidePopupHead').style.setProperty('--popup-accent', accent || '#007AFF');
    $('popupIco').innerHTML = POPUP_ICONS[id] || '';
    var h2 = target.querySelector('.tool-head h2');
    $('popupTitleText').textContent = h2 ? h2.textContent.trim() : '';
    popupMoveBadges(id);
    pop.hidden = false;
    document.body.style.overflow = 'hidden';
    activePopup = id;
  }

  $('sideMenuGrid').addEventListener('click', function (e) {
    var btn = e.target.closest && e.target.closest('.side-item');
    if (btn) openSidePopup(btn.getAttribute('data-popup'));
  });
  $('btnCloseSidePopup').addEventListener('click', closeSidePopup);
  $('sidePopupMask').addEventListener('click', closeSidePopup);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && activePopup) closeSidePopup();
  });

  // v3.8.14 快捷工具栏：API 文档 / 配置自检 / 服务状态 / 刷新；「顶部」移至右下角悬浮按钮
  (function bindQuickActions() {
    var btnRefresh = $('btnQuickRefresh');
    if (btnRefresh) btnRefresh.addEventListener('click', function () {
      state.idlePolls = 0;
      loadMessages().then(function () { loadStats(); }).then(function () { toast(T('quick.refreshed')); });
    });
    // v3.8.41：配置自检 / 服务状态改为 Apple UI 弹窗，复用功能菜单弹窗
    var btnDiag = $('btnDiag'), btnHealth = $('btnHealth');
    if (btnDiag) btnDiag.addEventListener('click', function () { openSidePopup('sec-diag'); });
    if (btnHealth) btnHealth.addEventListener('click', function () { openSidePopup('sec-health'); });
  })();

  $('fSearch').addEventListener('input', function () {
    state.search = this.value;
    state.page = 1;
    render();
  });
  $('sourceChips').addEventListener('click', function (e) {
    // v3.7.0：分类旁的 × 只清空该来源，不影响其它分类
    var clearBtn = e.target.closest && e.target.closest('[data-clear-source]');
    if (clearBtn) {
      var source = clearBtn.getAttribute('data-clear-source') || '';
      if (!source) return;
      confirmAction(T('confirm.clearSourceTitle'), T('confirm.clearSource', { name: source }), function () {
        api('/api/clear', {
          method: 'POST',
          headers: (function () {
            var mt = masterToken();
            return mt ? { 'X-Token': mt } : {};
          })(),
          body: JSON.stringify({ source: source })
        }).then(function (data) {
          toast(T('toast.sourceCleared', { name: source, n: data.deleted || 0 }));
          if (state.sourceFilter === source) state.sourceFilter = 'all';
          state.page = 1;
          state.version = '';
          loadMessages();
        }).catch(function (err) {
          if (err.message !== 'unauthorized') toast(T('toast.clearFailed') + friendlyAuthError(err));
        });
      });
      return;
    }
    var b = e.target.closest && e.target.closest('.chip[data-source]');
    if (!b) return;
    state.sourceFilter = b.getAttribute('data-source') || 'all';
    state.page = 1;
    render();
  });

  // v3.6：分页交互。切换每页条数/翻页都重新按页拉取服务端数据。
  if ($('pageSize')) $('pageSize').addEventListener('change', function () {
    state.pageSize = Number(this.value) || 0;
    state.page = 1;
    // v3.6.1：切换每页条数必须清掉 version 强制拉取，否则服务端「无变化」短路会让列表看起来没反应。
    state.version = '';
    loadMessages();
    render();
  });
  if ($('pagePrev')) $('pagePrev').addEventListener('click', function () {
    if (state.page <= 1) return;
    state.page--;
    loadMessages();
  });
  if ($('pageNext')) $('pageNext').addEventListener('click', function () {
    state.page++;
    loadMessages();
  });

  $('list').addEventListener('click', function (e) {
    var btn = e.target.closest && e.target.closest('[data-act]');
    if (!btn) return;
    var id = btn.getAttribute('data-id');
    var act = btn.getAttribute('data-act');
    var m = null;
    for (var i = 0; i < state.messages.length; i++) {
      if (String(state.messages[i].id) === id) { m = state.messages[i]; break; }
    }
    if (!m) return;

    if (act === 'copy') {
      if (navigator.clipboard) {
        navigator.clipboard.writeText(String(m.content || m.title || '')).then(function () {
          toast('已复制消息内容');
        });
      } else {
        toast('当前环境不支持自动复制');
      }
      return;
    }
    if (act === 'resend') {
      var headers = {};
      var t = state.rotatingKey || state.sendToken;
      if (t) headers['X-Token'] = t;
      api('/api/send', {
        method: 'POST',
        headers: headers,
        body: JSON.stringify({ title: m.title, content: m.content, source: m.source || 'resend' }),
      }).then(function () {
        toast('已重新推送');
        return loadMessages();
      }).catch(function (err) {
        if (err.message !== 'unauthorized') toast('重新推送失败：' + err.message);
      });
      return;
    }
    if (act === 'delete') {
      confirmAction('删除这条通知', '删除后无法恢复，确定要删除「' + String(m.title || '无标题').slice(0, 40) + '」吗？', function () {
        var mt = masterToken();
        var h = mt ? { 'X-Token': mt } : {};
        api('/api/messages/' + encodeURIComponent(id), { method: 'DELETE', headers: h })
          .then(function () { toast('已删除'); return loadMessages(); })
          .catch(function (err) {
            if (err.message !== 'unauthorized') toast('删除失败：' + err.message);
          });
      });
    }
  });

  if ($('btnMobileRefresh')) $('btnMobileRefresh').addEventListener('click', function () {
    state.idlePolls = 0;
    loadMessages().then(function () { toast('已刷新'); });
  });
  if ($('btnMobileToggle')) $('btnMobileToggle').addEventListener('click', function () {
    state.allExpanded = !state.allExpanded;
    state.expanded = {};
    render();
  });
  function scrollTop() {
    if ('scrollBehavior' in document.documentElement.style) window.scrollTo({ top: 0, behavior: 'smooth' });
    else window.scrollTo(0, 0);
  }
  if ($('btnMobileTop')) $('btnMobileTop').addEventListener('click', scrollTop);
  var backTop = $('btnBackTop');
  if (backTop) backTop.addEventListener('click', scrollTop);
  $('btnCodeMore').addEventListener('click', function () {
    stateCodeExpanded = !stateCodeExpanded;
    renderIntegrations();
  });
  $('btnCodeCopy').addEventListener('click', function () {
    var el = $('intgCode');
    var text = el.dataset.full || el.textContent;
    if (!text) { setInline('intgStatus', 'err', '示例为空，请刷新页面后重试。'); return; }
    if (!navigator.clipboard) { setInline('intgStatus', 'err', '当前环境不支持自动复制。'); return; }
    navigator.clipboard.writeText(text).then(function () {
      setInline('intgStatus', 'ok', '示例代码已复制。');
    });
  });

  // ---------- v2.0 交互：渠道 / 规则 ----------
  function renderChannels() {
    var html = '';
    for (var i = 0; i < state.channels.length; i++) {
      var c = state.channels[i];
      html += '<div class="channel-card" data-channel="' + esc(c.id) + '">' +
        '<div class="channel-top">' +
        '<span class="channel-name">' + esc(c.name) + '</span>' +
        '<span class="channel-state' + (c.configured ? ' on' : '') + '">' + (c.configured ? '已配置' : '未配置') + '</span>' +
        '</div>' +
        '<input type="password" class="channel-webhook" value="' + esc(c.webhook || '') + '" placeholder="留空则不启用该渠道" autocomplete="off" />' +
        '<div class="row" style="margin-top:8px">' +
        '<label class="switch"><input type="checkbox" class="channel-enabled" ' + (c.enabled ? 'checked' : '') + ' />启用</label>' +
        '<button type="button" class="ghost" data-test="' + esc(c.id) + '">测试发送</button>' +
        '</div></div>';
    }
    $('channelList').innerHTML = html;
    var ready = state.channels.filter(function (c) { return c.configured && c.enabled; }).length;
    $('channelBadge').textContent = ready + '/' + state.channels.length + ' 已配置';
    $('channelBadge').className = 'tool-badge' + (ready ? ' on' : '');
  }

  function loadChannels() {
    // 带主密钥读取配置：保存过主密钥时面板直接进入可编辑模式，不必再次手工输入。
    var mt = masterToken();
    var headers = mt ? { 'X-Token': mt } : {};
    return api('/api/channels', { headers: headers }).then(function (data) {
      state.channels = data.channels || [];
      state.adminMode = Boolean(data.editable);
      renderChannels();
      setInline('channelStatus', 'info', state.adminMode
        ? '可在面板直接保存渠道配置，Webhook 仅存于你的 KV。'
        : '当前只读：填入管理主密钥 SEND_TOKEN 后可修改配置。');
      return data;
    }).catch(function (err) {
      if (err.message !== 'unauthorized') setInline('channelStatus', 'err', '渠道读取失败：' + err.message);
    });
  }

  $('channelList').addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-test]');
    if (!b) return;
    var mt = masterToken();
    if (!mt) { setInline('channelStatus', 'err', '请先填入管理主密钥 SEND_TOKEN。'); return; }
    var id = b.getAttribute('data-test');
    b.disabled = true;
    setInline('channelStatus', 'info', '正在测试 ' + id + ' 渠道…');
    api('/api/channels/test', {
      method: 'POST',
      headers: { 'X-Token': mt },
      body: JSON.stringify({ id: id }),
    }).then(function (data) {
      setInline('channelStatus', 'ok', '测试消息已发往 ' + id + '，请到对应群查看。');
    }).catch(function (err) {
      setInline('channelStatus', 'err', '测试失败：' + err.message);
    }).finally(function () { b.disabled = false; });
  });

  $('btnSaveChannels').addEventListener('click', function () {
    var mt = masterToken();
    if (!mt) { setInline('channelStatus', 'err', '请先填入管理主密钥 SEND_TOKEN。'); return; }
    var cards = $('channelList').querySelectorAll('.channel-card');
    var cfg = [];
    for (var i = 0; i < cards.length; i++) {
      cfg.push({
        id: cards[i].getAttribute('data-channel'),
        webhook: cards[i].querySelector('.channel-webhook').value.trim(),
        enabled: cards[i].querySelector('.channel-enabled').checked,
      });
    }
    var btn = this;
    btn.disabled = true;
    api('/api/channels', {
      method: 'PUT',
      headers: { 'X-Token': mt },
      body: JSON.stringify({ channels: cfg }),
    }).then(function (data) {
      state.channels = data.channels || [];
      renderChannels();
      setInline('channelStatus', 'ok', '渠道配置已保存并立即生效。');
    }).catch(function (err) {
      setInline('channelStatus', 'err', '保存失败：' + err.message);
    }).finally(function () { btn.disabled = false; });
  });

  // 顶部静默时段快捷开关：与 state.settings.quietEnabled 同步，一键切换并即时保存
  function renderQuietToggle() {
    var on = Boolean(state.settings && state.settings.quietEnabled);
    var btn = $('btnQuiet');
    if (!btn) return;
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-checked', on ? 'true' : 'false');
    var label = $('quietState');
    if (label) label.textContent = T(on ? 'quiet.on' : 'quiet.off');
  }

  $('btnQuiet').addEventListener('click', function () {
    var mt = masterToken();
    if (!mt) { toast('请先填入管理主密钥 SEND_TOKEN。'); return; }
    var cur = state.settings || {};
    var settings = {
      quietEnabled: !cur.quietEnabled,
      quietStart: ($('fQuietStart') && $('fQuietStart').value) || cur.quietStart || '23:00',
      quietEnd: ($('fQuietEnd') && $('fQuietEnd').value) || cur.quietEnd || '07:00',
      quietChannels: cur.quietChannels || ['wecom', 'dingtalk', 'feishu'],
    };
    var btn = this;
    btn.disabled = true;
    api('/api/settings', {
      method: 'PUT', headers: { 'X-Token': mt }, body: JSON.stringify({ settings: settings }),
    }).then(function () {
      state.settings = settings;
      renderQuietToggle();
      toast(settings.quietEnabled ? '静默时段已启用' : '静默时段已关闭');
    }).catch(function (err) {
      toast('保存失败：' + err.message);
    }).finally(function () { btn.disabled = false; });
  });

  function loadRules() {
    return api('/api/settings').then(function (data) {
      state.settings = data.settings || null;
      if (state.settings) {
        $('fQuietStart').value = state.settings.quietStart || '23:00';
        $('fQuietEnd').value = state.settings.quietEnd || '07:00';
      }
      renderQuietToggle();
      return api('/api/templates');
    }).then(function (data) {
      state.templates = data.templates || {};
      $('fTemplates').value = JSON.stringify(state.templates, null, 2);
      return api('/api/adapters');
    }).then(function (data) {
      state.adapters = data.adapters || {};
      $('fAdapters').value = JSON.stringify(state.adapters, null, 2);
      $('ruleBadge').textContent = Object.keys(state.templates).length + ' 模板 · ' + Object.keys(state.adapters).length + ' 适配器';
    }).catch(function (err) {
      if (err.message !== 'unauthorized') setInline('ruleStatus', 'err', '规则读取失败：' + err.message);
    });
  }

  $('btnSaveRules').addEventListener('click', function () {
    var mt = masterToken();
    if (!mt) { setInline('ruleStatus', 'err', '请先填入管理主密钥 SEND_TOKEN。'); return; }
    var settings = {
      quietEnabled: Boolean(state.settings && state.settings.quietEnabled),
      quietStart: $('fQuietStart').value,
      quietEnd: $('fQuietEnd').value,
      quietChannels: ['wecom', 'dingtalk', 'feishu'],
    };
    var templates;
    try { templates = JSON.parse($('fTemplates').value.trim() || '{}'); }
    catch (e) { setInline('ruleStatus', 'err', '模板 JSON 格式不正确：' + e.message); return; }
    var adapters;
    try { adapters = JSON.parse($('fAdapters').value.trim() || '{}'); }
    catch (e) { setInline('ruleStatus', 'err', '适配器 JSON 格式不正确：' + e.message); return; }
    var btn = this;
    btn.disabled = true;
    api('/api/settings', {
      method: 'PUT', headers: { 'X-Token': mt }, body: JSON.stringify({ settings: settings }),
    }).then(function () {
      return api('/api/templates', {
        method: 'PUT', headers: { 'X-Token': mt }, body: JSON.stringify({ templates: templates }),
      });
    }).then(function () {
      return api('/api/adapters', {
        method: 'PUT', headers: { 'X-Token': mt }, body: JSON.stringify({ adapters: adapters }),
      });
    }).then(function (data) {
      state.adapters = data.adapters || {};
      state.templates = templates;
      state.settings = settings;
      $('fAdapters').value = JSON.stringify(state.adapters, null, 2);
      $('fTemplates').value = JSON.stringify(state.templates, null, 2);
      $('ruleBadge').textContent = Object.keys(state.templates).length + ' 模板 · ' + Object.keys(state.adapters).length + ' 适配器';
      setInline('ruleStatus', 'ok', '规则、模板与适配器已保存。');
    }).catch(function (err) {
      setInline('ruleStatus', 'err', '保存失败：' + err.message);
    }).finally(function () { btn.disabled = false; });
  });

  function previewVars() {
    var src = $('fContent').value || $('fTitle').value || '';
    var d = new Date();
    var p = function (n) { return String(n).padStart(2, '0'); };
    var map = {
      date: d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()),
      time: p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()),
      datetime: d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()),
      timestamp: String(Math.floor(d.getTime() / 1000)),
      timestamp_ms: String(d.getTime()),
      weekday: '星期' + '日一二三四五六'[d.getDay()],
      version: '2.0.0',
      source: 'preview',
    };
    var out = '';
    var pos = 0;
    while (true) {
      var a = src.indexOf('{', pos);
      if (a < 0) { out += src.slice(pos); break; }
      var b = src.indexOf('}', a + 1);
      if (b < 0) { out += src.slice(pos); break; }
      var name = src.slice(a + 1, b);
      out += src.slice(pos, a);
      out += Object.prototype.hasOwnProperty.call(map, name) ? map[name] : ('{' + name + '}');
      pos = b + 1;
    }
    $('varPreview').textContent = '预览：' + (out || '（内容为空）');
    $('varPreview').style.display = 'block';
  }
  $('btnPreviewVars').addEventListener('click', previewVars);

  $('btnLogin').addEventListener('click', function () {
    var btn = this;
    var token = $('loginToken').value.trim();
    if (!token) { $('loginErr').textContent = '请输入查看密钥'; $('loginErr').classList.add('show'); return; }
    // Turnstile 启用时必须先拿到验证 token 才能提交（服务端会独立校验）
    var tsToken = '';
    if (window.TS && window.TS.enabled()) {
      tsToken = window.TS.token();
      if (!tsToken) { $('loginErr').textContent = '请先完成人机验证'; $('loginErr').classList.add('show'); return; }
    }
    btn.disabled = true;
    fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: token, turnstileToken: tsToken, 'cf-turnstile-response': tsToken }),
      credentials: 'same-origin'
    }).then(function (r) {
      return r.json().then(function (d) { return { s: r.status, d: d }; });
    }).then(function (res) {
      if (!res.d.ok) throw new Error(res.d.error || ('HTTP ' + res.s));
      location.reload();
    }).catch(function (err) {
      $('loginErr').textContent = T('login.err') + '：' + err.message;
      $('loginErr').classList.add('show');
      // token 单次使用：失败后必须重置组件拿新 token
      if (window.TS && window.TS.enabled()) window.TS.reset();
    }).finally(function () { btn.disabled = false; });
  });
  $('loginToken').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') $('btnLogin').click();
  });

  $('btnLogout').addEventListener('click', function () {
    fetch('/api/logout', { method: 'POST', credentials: 'same-origin' }).then(function () {
      location.reload();
    });
  });

  $('btnSend').addEventListener('click', function () {
    var btn = this;
    var token = $('fSendToken').value.trim() || state.sendToken;
    var payload = { title: $('fTitle').value.trim(), content: $('fContent').value.trim() };
    if (!payload.title && !payload.content) {
      setInline('sendFeedback', 'err', '请至少填写标题或内容。');
      return;
    }

    btn.disabled = true;
    setInline('sendFeedback', 'info', '正在发送…');
    // 密钥走 X-Token Header，不进 URL，避免留在浏览器历史与日志里
    var headers = { 'Content-Type': 'application/json' };
    if (token) headers['X-Token'] = token;
    fetch('/api/send', {
      method: 'POST',
      headers: headers,
      body: JSON.stringify(payload),
      credentials: 'same-origin'
    }).then(function (r) { return r.json().then(function (d) { return { s: r.status, d: d }; }); })
      .then(function (res) {
        if (!res.d.ok) throw new Error(res.d.error || ('HTTP ' + res.s));
        if (token) {
          state.sendToken = token;
          localStorage.setItem('cfn_send_token', token);
          renderServerchanUrl();
          renderIntegrations();
        }
        $('fTitle').value = '';
        $('fContent').value = '';
        var w = res.d.wecom || {};
        var channels = res.d.channels || [];
        var msg = '已存入通知中心';
        if (w.configured && w.ok === false) {
          msg += ' · 企微推送失败：' + (w.error || '未知错误');
        } else if (w.configured) {
          msg += ' · 企微已送达';
        } else {
          msg += ' · 未配置企微推送';
        }
        var others = channels.filter(function (c) { return c.id !== 'wecom' && c.configured && c.ok; })
          .map(function (c) { return c.name || c.id; });
        if (others.length) msg += ' · 另已送达 ' + others.join('/');
        setInline('sendFeedback', w.configured && w.ok === false ? 'err' : 'ok', msg);
        return loadMessages();
      })
      .catch(function (err) { setInline('sendFeedback', 'err', '发送失败：' + friendlyAuthError(err)); })
      .finally(function () { btn.disabled = false; });
  });

  $('btnClear').addEventListener('click', function () {
    confirmAction('清空全部通知', '此操作会删除收件箱里的全部消息，且无法恢复。确定继续吗？', function () {
      var mt = masterToken();
      var h = mt ? { 'X-Token': mt } : {};
      api('/api/clear', { method: 'POST', headers: h }).then(function (data) {
        toast('已清空 ' + (data.deleted || 0) + ' 条');
        return loadMessages();
      }).catch(function (err) {
        if (err.message !== 'unauthorized') toast('清空失败：' + err.message);
      });
    });
  });

  // ---------- v2.2：主密钥保存 ----------
  if ($('chkRememberMaster')) $('chkRememberMaster').addEventListener('change', function () {
    if (this.checked && !masterToken()) {
      this.checked = false;
      setInline('keyFeedback', 'err', T('err.masterRequired'));
      return;
    }
    persistMaster();
    setInline('keyFeedback', 'ok', T(this.checked ? 'toast.masterSaved' : 'toast.masterCleared'));
  });
  if ($('fMasterToken')) $('fMasterToken').addEventListener('change', persistMaster);
  if ($('btnForgetMaster')) $('btnForgetMaster').addEventListener('click', function () {
    confirmAction(T('btn.forgetMaster'), T('confirm.forgetMaster'), function () {
      try { localStorage.removeItem(MASTER_KEY_STORAGE); } catch (e) {}
      $('fMasterToken').value = '';
      updateMasterSaveUi();
      setInline('keyFeedback', 'ok', T('toast.masterCleared'));
    });
  });

  $('btnCopyIntg').addEventListener('click', function () {
    var text = $('intgCode').textContent;
    if (!text) { setInline('intgStatus', 'err', '示例为空，请刷新页面后重试。'); return; }
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text).then(function () {
        setInline('intgStatus', 'ok', '已复制「' + currentIntg().label + '」示例。');
      }).catch(function () {
        setInline('intgStatus', 'err', '复制失败，请手动选中代码框内容复制。');
      });
    } else {
      setInline('intgStatus', 'err', '当前环境不支持自动复制，请手动选中代码框内容。');
    }
  });

  $('btnCopyCurl').addEventListener('click', function () {
    var token = state.rotatingKey || $('fSendToken').value.trim() || state.sendToken || '<YOUR_KEY>';
    var title = $('fTitle').value.trim() || '测试标题';
    var content = $('fContent').value.trim() || '测试内容';
    // 用 Header 传密钥：密钥不进 URL，不会留在浏览器历史/日志/Referer 中
    var cmd = 'curl -X POST "' + location.origin + '/api/send" \\\n' +
      '  -H "Content-Type: application/json" \\\n' +
      '  -H "X-Token: ' + token + '" \\\n' +
      "  -d '" + JSON.stringify({ title: title, content: content }) + "'";
    var box = $('curlBox');
    box.textContent = cmd;
    box.style.display = 'block';
    if (navigator.clipboard) {
      navigator.clipboard.writeText(cmd).then(function () {
        setInline('sendFeedback', 'ok', '已复制 curl 示例，密钥走 Header、不进 URL。');
      }).catch(function () {
        setInline('sendFeedback', 'info', '已生成 curl 示例，请手动复制上方内容。');
      });
    } else {
      setInline('sendFeedback', 'info', '已生成 curl 示例，请手动复制上方内容。');
    }
  });

  $('fSendToken').addEventListener('input', function () {
    renderServerchanUrl();
    renderIntegrations();
  });
  function copyScUrl() {
    var url = $('scUrl').dataset.url;
    if (!url) {
      setInline('intgStatus', 'err', '尚无专用地址：请先生成轮换密钥或填入发送密钥。');
      return;
    }
    if (!navigator.clipboard) {
      setInline('intgStatus', 'err', '当前环境不支持自动复制，请手动选中地址复制。');
      return;
    }
    navigator.clipboard.writeText(url).then(function () {
      setInline('intgStatus', 'ok', '已复制方糖 / Server酱 专用地址。');
    }).catch(function () {
      setInline('intgStatus', 'err', '复制失败，请手动选中地址复制。');
    });
  }
  $('scUrl').addEventListener('click', copyScUrl);
  $('btnCopyScUrl').addEventListener('click', copyScUrl);

  // v2.2：三个渠道统一走 /api/test-channel，用发送密钥即可；测试请求同样受限流与可选签名保护。
  function runChannelTest(id, name, btn) {
    var token = $('fSendToken').value.trim() || state.sendToken || masterToken();
    btn.disabled = true;
    setInline('sendFeedback', 'info', '正在测试' + name + '推送…');
    var headers = { 'Content-Type': 'application/json' };
    if (token) headers['X-Token'] = token;
    fetch('/api/test-channel', {
      method: 'POST',
      headers: headers,
      body: JSON.stringify({ id: id }),
      credentials: 'same-origin'
    }).then(function (r) {
      return r.json().then(function (d) { return { s: r.status, d: d }; });
    }).then(function (res) {
      if (!res.d.ok) throw new Error(res.d.error || ('HTTP ' + res.s));
      setInline('sendFeedback', 'ok', '测试消息已发到' + name + '，请查收。');
    }).catch(function (err) {
      setInline('sendFeedback', 'err', name + '测试失败：' + friendlyAuthError(err));
    }).finally(function () {
      // 未配置的渠道保持禁用，配置过的恢复可点。
      var c = (state.status && state.status.channels || []).find(function (x) { return x.id === id; });
      btn.disabled = !(c && c.configured);
    });
  }
  [
    ['btnTestFeishu', 'feishu', '飞书'],
    ['btnTestWecom', 'wecom', '企微'],
    ['btnTestDingtalk', 'dingtalk', '钉钉'],
  ].forEach(function (item) {
    var btn = $(item[0]);
    if (btn) btn.addEventListener('click', function () { runChannelTest(item[1], item[2], this); });
  });

  function showRotatedKey(key, isNew) {
    state.rotatingKey = key;
    var box = $('rotatedKeyBox');
    box.textContent = key;
    box.dataset.key = key;
    box.style.display = 'block';
    $('rotateHint').textContent = '轮换后旧 key 立即失效，记得同步更新软件里的配置。';
    setInline('keyFeedback', 'ok', isNew
      ? '新密钥已生效，旧密钥立即失效；请到软件里替换。'
      : '已读取当前生效的轮换密钥。');
    var badge = $('keyBadge');
    badge.textContent = '已就绪';
    badge.className = 'tool-badge on';
    renderServerchanUrl();
    renderIntegrations();
  }

  function adminHeaders() {
    var m = $('fMasterToken').value.trim();
    if (!m) {
      setInline('keyFeedback', 'err', '请先填入管理主密钥 SEND_TOKEN，再执行此操作。');
      return null;
    }
    return { 'Content-Type': 'application/json', 'X-Token': m };
  }

  $('btnRotateKey').addEventListener('click', function () {
    var btn = this;
    var headers = adminHeaders();
    if (!headers) return;
    btn.disabled = true;
    setInline('keyFeedback', 'info', '正在生成新推送密钥…');
    fetch('/api/key/rotate', { method: 'POST', headers: headers, credentials: 'same-origin' }).then(function (r) {
      return r.json().then(function (d) { return { s: r.status, d: d }; });
    }).then(function (res) {
      if (!res.d.ok) throw new Error(res.d.error || ('HTTP ' + res.s));
      showRotatedKey(res.d.key, true);
    }).catch(function (err) {
      setInline('keyFeedback', 'err', '生成失败：' + friendlyAuthError(err));
    }).finally(function () { btn.disabled = false; });
  });

  $('btnViewKey').addEventListener('click', function () {
    var btn = this;
    var headers = adminHeaders();
    if (!headers) return;
    btn.disabled = true;
    setInline('keyFeedback', 'info', '正在读取当前轮换密钥…');
    fetch('/api/key/current', { headers: headers, credentials: 'same-origin' }).then(function (r) {
      return r.json().then(function (d) { return { s: r.status, d: d }; });
    }).then(function (res) {
      if (!res.d.ok) throw new Error(res.d.error || ('HTTP ' + res.s));
      if (!res.d.key) {
        setInline('keyFeedback', 'info', '尚未生成轮换密钥，点「生成新密钥」创建。');
        return;
      }
      showRotatedKey(res.d.key, false);
    }).catch(function (err) {
      setInline('keyFeedback', 'err', '读取失败：' + friendlyAuthError(err));
    }).finally(function () { btn.disabled = false; });
  });

  $('rotatedKeyBox').addEventListener('click', function () {
    var key = this.dataset.key;
    if (!key) return;
    if (!navigator.clipboard) {
      setInline('keyFeedback', 'err', '当前环境不支持自动复制，请手动选中密钥。');
      return;
    }
    navigator.clipboard.writeText(key).then(function () {
      setInline('keyFeedback', 'ok', '已复制轮换密钥。');
    }).catch(function () {
      setInline('keyFeedback', 'err', '复制失败，请手动选中密钥。');
    });
  });

  init();
})();
</script>
</body>
</html>`;

// 未通过服务端鉴权时返回的最小登录页：
// 里面**没有**任何推送地址、密钥、通知列表等敏感 DOM，
// 即便攻击者删掉遮罩 div 也拿不到任何信息。
const LOGIN_HTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
${FAVICON_LINK}
<title>Cloudflare Notify</title>
<!--@I18N_JS@-->
<!--@HIGHLIGHT_JS@-->
<style>${UI_CSS}</style>
</head>
<body class="login-body">
<div class="login-scene">
  <main class="login-card">
    <div class="brand">
      <div class="logo" aria-hidden="true"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 1.5c.7 5.1 4.4 8.8 9.5 9.5-5.1.7-8.8 4.4-9.5 9.5-.7-5.1-4.4-8.8-9.5-9.5C7.6 10.3 11.3 6.6 12 1.5z"/></svg></div>
      <div class="brand-text">
        <h1 data-i18n="app.name">Cloudflare Notify</h1>
        <div class="sub">Cloudflare Notify 消息推送中心 · <span id="loginVersion">v3.7.1</span></div>
      </div>
      <span class="login-badge"><span class="dot"></span><span data-i18n="login.badge">私密访问 · 端到端保护</span></span>
    </div>
    <h2 class="login-title" data-i18n="login.title">访问验证</h2>
    <p class="login-lead" data-i18n="login.lead">该通知服务已开启查看验证。请输入查看密钥（READ_TOKEN）以查看通知与接入地址。</p>
    <!--@PUBLIC_HINT@-->
    <form id="loginForm" novalidate>
      <div class="login-field">
        <div class="login-input-wrap">
          <input id="loginToken" type="password" data-i18n-ph="login.token.ph" placeholder="请输入查看密钥（READ_TOKEN）" aria-label="查看密钥" autocomplete="current-password" spellcheck="false" aria-describedby="loginErr" />
          <button class="eye" id="btnEye" type="button" aria-label="显示密钥" title="显示密钥">显示</button>
        </div>
      </div>
      <div class="login-err" id="loginErr" role="alert" aria-live="assertive"><span class="ico" aria-hidden="true"><svg viewBox="0 0 16 16" fill="currentColor"><path d="M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zm0 3a.85.85 0 0 1 .85.85v3.3a.85.85 0 0 1-1.7 0V5.35A.85.85 0 0 1 8 4.5zm0 7.1a1 1 0 1 1 0-2 1 1 0 0 1 0 2z"/></svg></span><span class="msg"></span></div>
      <!--@TS_WIDGET@-->
      <button class="login-submit" id="btnLogin" type="submit"><span class="spinner" aria-hidden="true"></span><span class="label" data-i18n="login.enter">进入通知中心</span></button>
    </form>
  </main>
</div>
${SITE_FOOTER_HTML}

<div class="toast" id="toast"></div>

<!--@TS_SCRIPTS@-->
<script>
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var T = window.I18N ? window.I18N.t : function (k) { return k; };
  if (window.I18N) window.I18N.apply();
  var ver = document.getElementById('loginVersion');
  if (ver && window.CFN_VERSION) ver.textContent = 'v' + window.CFN_VERSION;

  function toast(msg) {
    var el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    setTimeout(function () { el.classList.remove('show'); }, 2200);
  }
  function showErr(msg) {
    var box = $('loginErr');
    box.querySelector('.msg').textContent = msg;
    box.classList.add('show');
    $('loginToken').setAttribute('aria-invalid', 'true');
  }
  function clearErr() {
    $('loginErr').classList.remove('show');
    $('loginToken').removeAttribute('aria-invalid');
  }

  // 显示 / 隐藏密钥：只切换 type 与按钮文案，不调用 inp.focus()
  // （点击后强制聚焦会在移动端弹出软键盘顶起页面，造成输入框与按钮视觉错位）
  $('btnEye').addEventListener('click', function () {
    var inp = $('loginToken');
    var show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    this.textContent = show ? '隐藏' : '显示';
    this.setAttribute('aria-label', show ? '隐藏密钥' : '显示密钥');
    this.setAttribute('title', show ? '隐藏密钥' : '显示密钥');
  });
  $('loginToken').addEventListener('input', clearErr);

  $('loginForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var btn = $('btnLogin');
    if (btn.disabled) return;
    clearErr();
    var token = $('loginToken').value.trim();
    if (!token) {
      showErr(T('login.err') + ': ' + T('login.token'));
      $('loginToken').focus();
      return;
    }
    // Turnstile 启用时必须先拿到验证 token 才能提交（服务端会独立校验）
    var tsToken = '';
    if (window.TS && window.TS.enabled()) {
      tsToken = window.TS.token();
      if (!tsToken) {
        showErr(T('login.err') + ': Turnstile');
        return;
      }
    }
    btn.disabled = true;
    btn.classList.add('loading');
    btn.querySelector('.label').textContent = T('login.pending');
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 15000) : null;
    fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: token, turnstileToken: tsToken, 'cf-turnstile-response': tsToken }),
      credentials: 'same-origin',
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (r) {
      return r.json().then(function (d) { return { s: r.status, d: d }; });
    }).then(function (res) {
      if (!res.d.ok) throw new Error(res.d.error || ('HTTP ' + res.s));
      // 从 /docs 被门禁送到登录页时，验证通过后回到文档，而不是首页
      location.replace(location.pathname === '/docs' ? '/docs' : '/');
    }).catch(function (err) {
      var msg = (err && err.name === 'AbortError') ? '请求超时，请稍后重试'
        : (err && err.name === 'TypeError') ? '网络连接失败，请检查网络'
        : (err && err.message) || '未知错误';
      showErr(T('login.err') + '：' + msg);
      btn.disabled = false;
      btn.classList.remove('loading');
      btn.querySelector('.label').textContent = T('login.enter');
      // token 单次使用：失败后必须重置组件拿新 token
      if (window.TS && window.TS.enabled()) window.TS.reset();
      $('loginToken').focus();
    }).finally(function () { if (timer) clearTimeout(timer); });
  });

  $('loginToken').focus();

  // 组件渲染（登录页容器始终可见，可直接挂载）
  if (window.TS && window.TS.enabled()) window.TS.start();
})();
</script>
</body>
</html>`;

// ============================== 工具函数 ==============================
// CORS 默认收紧：不设置 Access-Control-Allow-Origin，跨站浏览器脚本无法读取响应。
// 同源页面、curl、服务端 Webhook 调用均不受影响（它们不依赖 CORS）。
// 这是有意的收窄——旧版用 '*' 允许任意站点读取 API，已移除。
const CORS_PREFLIGHT_HEADERS = {
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Token, X-Idempotency-Key, X-Cfn-Signature',
  'Access-Control-Max-Age': '86400',
};

// 统一的安全响应头（纵深防御）
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
};

// UI 为单文件内嵌（内联 script/style 是它运行的前提），CSP 收紧到 self + unsafe-inline。
// 若移除 unsafe-inline，需要把脚本与样式拆成独立静态资源，届时不再是单文件。
const HTML_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join('; ');

// ============================== Turnstile 人机验证 ==============================
// Cloudflare Turnstile 人机验证（可选功能，默认关闭）。
// 官方文档：https://developers.cloudflare.com/turnstile/
//
// 官方明确要求的三条，缺一不可：
//   1) 前端组件本身**不构成保护**（token 可伪造）→ 必须在服务端调用 Siteverify 校验；
//   2) token 单次使用、生成后 300 秒过期 → 校验失败后前端要 reset() 重新挑战；
//   3) 客户端组件需要 CSP 放行 challenges.cloudflare.com（script-src + frame-src）。
//
// 启用方式（两个环境变量必须同时存在）：
//   TURNSTILE_SITE_KEY   —— Cloudflare 控制台给出的公开 site key（0x... 开头），可放普通变量
//   TURNSTILE_SECRET_KEY —— 同一 widget 的 secret key，**只能放 Secrets**，绝不写进代码
// 只配一个 → 视为未启用（并在 /api/status 标出"配置不完整"），避免把用户锁在门外。
// 未启用时不加载任何外部资源、不放宽 CSP，对现有部署零影响。
const TURNSTILE_ACTION = 'login';
const TURNSTILE_DEFAULT_ORIGIN = 'https://challenges.cloudflare.com';

/**
 * 组件与校验接口的源站。
 * 默认全球站；中国大陆部署可设 TURNSTILE_API_ORIGIN=https://challenges.cloudflare-cn.com
 * （该地址对应 Cloudflare 中国区 widget，与 site key 所属区域必须一致）
 */
function turnstileOrigin(env) {
  const raw = String((env && env.TURNSTILE_API_ORIGIN) || '').trim().replace(/\/+$/, '');
  return raw || TURNSTILE_DEFAULT_ORIGIN;
}

function turnstileSiteKey(env) {
  return String((env && env.TURNSTILE_SITE_KEY) || '').trim();
}

function turnstileSecretKey(env) {
  return String((env && env.TURNSTILE_SECRET_KEY) || '').trim();
}

/**
 * 期望的 hostname 白名单（官方推荐做法）。
 * 解析 TURNSTILE_HOSTNAMES="a.com,b.com"，去掉空项与首尾空白。
 * 官方提醒：生产环境白名单里不要出现 localhost / 127.0.0.1。
 */
function turnstileHostnames(env) {
  const raw = String((env && env.TURNSTILE_HOSTNAMES) || '');
  return raw.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
}

/** 两个变量都在才算启用 */
function turnstileEnabled(env) {
  return Boolean(turnstileSiteKey(env)) && Boolean(turnstileSecretKey(env));
}

/** 只配了一半 → 配置不完整（页面可显示，服务端不放行校验，避免直接锁死用户） */
function turnstileMisconfigured(env) {
  return Boolean(turnstileSiteKey(env)) !== Boolean(turnstileSecretKey(env));
}

/** 页面 CSP：启用 Turnstile 时放行 challenges.cloudflare.com（官方要求的 script-src + frame-src） */
function buildCsp(env) {
  if (!turnstileEnabled(env)) return HTML_CSP;
  const origin = turnstileOrigin(env);
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline' ${origin}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    `connect-src 'self' ${origin}`,
    "font-src 'self' data:",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    `frame-src 'self' ${origin}`,
    "form-action 'self'",
  ].join('; ');
}

/** 合法 IP 才作为 remoteip 上报（X-Forwarded-For 可能是多段列表，非法值会让 Siteverify 报错） */
function normalizeIp(ip) {
  const s = String(ip || '').trim();
  if (!s || s === 'unknown') return '';
  if (/^[0-9]{1,3}(\.[0-9]{1,3}){3}$/.test(s)) return s;
  if (s.indexOf(':') >= 0 && /^[0-9a-fA-F:.]+$/.test(s)) return s;
  return '';
}

/**
 * 服务端校验 Turnstile token（Siteverify）。
 * 返回 { ok, code, hostname }；code 只写进服务端日志，不返回给客户端（避免泄露内部细节）。
 * 失败一律拒绝（fail closed）：宁可让人重试，也不放行未经验证的请求。
 *
 * 按官方「已有 widget」接入流程实现：
 *   - Siteverify 用 application/x-www-form-urlencoded，10 秒超时；
 *   - 必须校验 success === true、action 一致、hostname 在允许列表内；
 *   - 绝不在浏览器里调 Siteverify（浏览器 → 自己的后端 → siteverify）。
 */
async function verifyTurnstileToken(env, token, ip, requestHost) {
  const secret = turnstileSecretKey(env);
  if (!secret) return { ok: true, code: 'disabled' };

  const response = String(token || '').trim();
  if (!response) return { ok: false, code: 'missing-input-response' };
  if (response.length > 2048) return { ok: false, code: 'invalid-input-response' };

  const payload = { secret, response };
  const remoteip = normalizeIp(ip);
  if (remoteip) payload.remoteip = remoteip;
  // v3.7.1 安全加固：幂等键每次校验随机生成，仅在本次网络重试间复用。
  // 不能用 token 派生——否则同一 token 每次都得到相同幂等键，会被 Cloudflare 当作
  // 「故意重试」而豁免 timeout-or-duplicate，令一次性 token 可被无限重放。
  payload.idempotency_key = crypto.randomUUID();

  for (let attempt = 0; attempt < 2; attempt++) {
    let data = null;
    try {
      const res = await fetch(`${turnstileOrigin(env)}/turnstile/v0/siteverify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(payload).toString(),
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) {
        if (attempt === 0) continue; // 网络抖动重试（同幂等键）
        return { ok: false, code: 'http-' + res.status };
      }
      data = await res.json();
    } catch (e) {
      if (attempt === 0) continue; // 网络异常/超时重试
      return { ok: false, code: 'network-error' };
    }

    if (!data || typeof data !== 'object') return { ok: false, code: 'bad-response' };
    if (data.success === true) {
      // 官方建议：action 与预期不符也要拒绝（测试密钥不返回 action，跳过该判断）
      if (data.action && data.action !== TURNSTILE_ACTION) {
        return { ok: false, code: 'action-mismatch' };
      }
      const hostname = String(data.hostname || '');
      if (!turnstileHostnameAllowed(env, hostname, requestHost)) {
        return { ok: false, code: 'hostname-mismatch' };
      }
      return { ok: true, code: 'ok', hostname };
    }

    const codes = Array.isArray(data['error-codes']) ? data['error-codes'] : [];
    // internal-error 是 Cloudflare 侧故障，可安全重试；timeout-or-duplicate（token 已用过/过期）不能重试
    if (codes.indexOf('internal-error') >= 0 && attempt === 0) continue;
    return { ok: false, code: codes.join(',') || 'unknown' };
  }
  return { ok: false, code: 'unknown' };
}

/**
 * hostname 允许列表判定（官方建议：服务端同时校验 hostname / action）。
 *   1) 显式配置 TURNSTILE_HOSTNAMES → 必须命中白名单；
 *   2) 未配置 → 退化为「必须等于本次请求的 Host」，等效更严格，且不会把用户锁死；
 *   3) 官方测试密钥返回 dummy-key.invalid → 跳过（仅用于本地自测）。
 */
function turnstileHostnameAllowed(env, hostname, requestHost) {
  const h = String(hostname || '').trim().toLowerCase();
  if (!h || h === 'dummy-key.invalid') return true; // 测试密钥无真实域名
  const explicit = turnstileHostnames(env);
  if (explicit.length) return explicit.indexOf(h) >= 0;
  const req = String(requestHost || '').trim().toLowerCase();
  if (!req) return true; // 拿不到 Host 则不做此项判断（其余校验仍然生效）
  return h === req;
}

// ------------------------------ 客户端组件 ------------------------------
// 显式渲染（render=explicit）：由我们自己控制挂载时机与回调。
// 为什么不在页面加载时直接挂载：主界面的重新验证弹层默认 display:none，
// 组件在不可见容器里渲染会拿到 0 尺寸的 iframe，导致组件显示异常。
// 所以：api.js 按需动态注入（不进 <head>，不拖慢主界面），容器可见后再 render()。

// 客户端脚本（登录页与主界面弹层共用）。刻意保持 ES5 写法，兼容老浏览器。
const TURNSTILE_CLIENT_JS = [
  '(function () {',
  "  'use strict';",
  '  var CFG = window.__TS_CFG__ || {};',
  '  var st = { token: "", id: null, started: false, injected: false, tries: 0 };',
  '  function el(id) { return document.getElementById(id); }',
  '  function note(text, info) {',
  '    var m = el("tsMsg");',
  '    if (!m) return;',
  '    m.textContent = text || "";',
  '    m.className = "ts-msg" + (text ? " show" : "") + (info ? " info" : "");',
  '  }',
  '  function fire(type) {',
  '    try {',
  '      document.dispatchEvent(new CustomEvent(type, { detail: { token: st.token } }));',
  '    } catch (e) {',
  '      try { document.dispatchEvent(new Event(type)); } catch (e2) {}',
  '    }',
  '  }',
  '  function visible(box) {',
  '    // 容器不可见时 iframe 会拿到 0 尺寸，组件将无法正常显示，必须等可见后再渲染',
  '    return !!(box.offsetWidth || box.offsetHeight || box.getClientRects().length);',
  '  }',
  '  function draw() {',
  '    var box = el("tsWidget");',
  '    if (!box || !window.turnstile || st.id !== null) return;',
  '    if (!visible(box)) {',
  '      st.tries += 1;',
  '      if (st.tries < 60) { setTimeout(draw, 50); }',
  '      return;',
  '    }',
  '    st.tries = 0;',
  '    function mark(done) { box.classList.toggle("is-done", !!done); }',
  '    st.id = window.turnstile.render(box, {',
  '      sitekey: CFG.sitekey,',
  '      action: CFG.action || "login",',
  '      theme: "auto",',
  '      // flexible：组件宽度自适应容器，与登录输入框左右边缘严丝合缝',
  '      size: "flexible",',
  '      callback: function (t) { st.token = t; mark(true); note(""); fire("ts:token"); },',
  '      "error-callback": function () { st.token = ""; mark(false); note("人机验证加载失败，请刷新页面重试"); fire("ts:token"); },',
  '      "expired-callback": function () { st.token = ""; mark(false); note("验证已过期，请重新验证"); fire("ts:token"); },',
  '      "timeout-callback": function () { st.token = ""; mark(false); note("验证超时，请重新验证"); fire("ts:token"); }',
  '    });',
  '  }',
  '  function ready(fn) {',
  '    // 注意：显式渲染（render=explicit）模式下 turnstile.ready() 的回调并不保证被触发，',
  '    // 因此这里不依赖它，onload= 参数回调 + script.onload 才是可靠的触发点。',
  '    var called = false;',
  '    function once() { if (called) return; called = true; fn(); }',
  '    if (window.turnstile && window.turnstile.ready) {',
  '      try { window.turnstile.ready(once); } catch (e) {}',
  '    }',
  '    setTimeout(once, 1200);',
  '  }',
  '  function inject() {',
  '    if (st.injected) return;',
  '    st.injected = true;',
  '    // 官方推荐的显式渲染写法：api.js?onload=<全局回调名>，API 就绪时回调被调用。',
  '    // 再叠一层 script.onload 兜底；两者都调用幂等的 draw()，重复调用无副作用。',
  '    var CB = "__tsOnLoad";',
  '    window[CB] = function () { ready(draw); };',
  '    var s = document.createElement("script");',
  '    s.src = CFG.origin + "/turnstile/v0/api.js?render=explicit&onload=" + CB;',
  '    s.async = true;',
  '    s.defer = true;',
  '    s.onload = function () { ready(draw); };',
  '    s.onerror = function () {',
  '      st.injected = false;',
  '      note("人机验证组件加载失败，请检查网络后刷新重试");',
  '    };',
  '    document.head.appendChild(s);',
  '  }',
  '  window.TS = {',
  '    enabled: function () { return !!CFG.sitekey; },',
  '    token: function () { return st.token; },',
  '    reset: function () {',
  '      st.token = "";',
  '      var b = el("tsWidget"); if (b) b.classList.remove("is-done");',
  '      if (st.id !== null && window.turnstile && window.turnstile.reset) {',
  '        try { window.turnstile.reset(st.id); } catch (e) {}',
  '      }',
  '      fire("ts:token");',
  '    },',
  '    start: function () {',
  '      if (!CFG.sitekey) return;',
  '      if (window.turnstile && window.turnstile.render) {',
  '        // API 已就绪（例如弹层第二次打开），直接渲染；容器不可见时 draw() 会自行重试',
  '        draw();',
  '        return;',
  '      }',
  '      inject();',
  '    }',
  '  };',
  '})();',
].join('\n');

/** Turnstile 组件容器（仅在启用时插入，避免未启用时页面出现空块） */
function tsWidgetBlock() {
  return [
    '<div class="ts-widget" id="tsWidget">',
    '  <div class="ts-done" aria-hidden="true">',
    '    <div class="ts-done-left">',
    '      <svg class="ts-done-check" viewBox="0 0 24 24" fill="none">',
    '        <circle cx="12" cy="12" r="12" fill="#34C759"/>',
    '        <path d="M7.2 12.4l3.2 3.2 6.4-6.6" stroke="#fff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>',
    '      </svg>',
    '      <span>成功！</span>',
    '    </div>',
    '    <div class="ts-done-brand">',
    '      <svg viewBox="0 0 40 26" fill="none">',
    '        <path d="M27.6 22H9.4a6.2 6.2 0 0 1-.6-12.4 9 9 0 0 1 17.2-2.1A5.8 5.8 0 0 1 27.6 22z" fill="#F38020"/>',
    '        <path d="M33.5 22h4.8a3.7 3.7 0 0 0 .3-7.4 5.1 5.1 0 0 0-9.6-1.3" fill="#F38020" opacity=".85"/>',
    '      </svg>',
    '      <span>CLOUDFLARE<br>隐私 · 条款</span>',
    '    </div>',
    '  </div>',
    '</div>',
    '<div class="ts-msg" id="tsMsg"></div>',
  ].join('\n');
}

/** Turnstile 客户端脚本（仅在启用时插入；未启用时页面不引用任何外部资源） */
function tsScriptBlock(env) {
  const cfg = JSON.stringify({
    sitekey: turnstileSiteKey(env),
    action: TURNSTILE_ACTION,
    origin: turnstileOrigin(env),
  }).replace(/</g, '\\u003c'); // 防止 JSON 里的 < 提前闭合 script 标签
  return [
    `<script>window.__TS_CFG__=${cfg};</script>`,
    `<script>${TURNSTILE_CLIENT_JS}</script>`,
  ].join('\n');
}

/**
 * 把模板里的 Turnstile 占位符换成真实内容。
 * 未启用 → 占位符替换为空串（页面完全不引用外部资源，CSP 保持最严）。
 */
function applyTurnstile(tpl, env) {
  const widget = turnstileEnabled(env) ? tsWidgetBlock() : '';
  const scripts = turnstileEnabled(env) ? tsScriptBlock(env) : '';
  const publicHint = String((env && env.READ_TOKEN) || '').trim()
    ? ''
    : '<div class="hint box" style="margin-bottom:12px">当前为公开模式，未设置查看密钥（READ_TOKEN）。建议设置后限制通知内容可见范围。</div>';
  return tpl
    .split('<!--@I18N_JS@-->').join('<script>window.CFN_VERSION=' + JSON.stringify(VERSION) + ';</script><script>' + I18N_JS + '</script>')
    .split('<!--@HIGHLIGHT_JS@-->').join('<script>' + HIGHLIGHT_JS + '</script>')
    .split('<!--@PUBLIC_HINT@-->').join(publicHint)
    .split('<!--@TS_WIDGET@-->').join(widget)
    .split('<!--@TS_SCRIPTS@-->').join(scripts);
}

// ============================== 会话与鉴权 ==============================
// 会话 Cookie 用 READ_TOKEN 作 HMAC 密钥签名（无状态，不需要 KV）。
// 好处：密钥不落在 localStorage / JS 变量里，HttpOnly 让 XSS 也读不到；
// 改 READ_TOKEN 会让所有旧会话立刻失效。
const SESSION_COOKIE = 'cfn_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 天

/** 常量时间字符串比较，避免时序侧信道泄露密钥 */
function timingSafeEqual(a, b) {
  const sa = a == null ? '' : String(a);
  const sb = b == null ? '' : String(b);
  const la = sa.length;
  const lb = sb.length;
  let diff = la ^ lb;
  const len = Math.max(la, lb);
  for (let i = 0; i < len; i++) {
    const ca = i < la ? sa.charCodeAt(i) : 0;
    const cb = i < lb ? sb.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0;
}

/** HMAC-SHA256(secret, message) → 十六进制 */
async function hmacHex(secret, message) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(String(secret)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(String(message)));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function base64url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** 生成会话令牌：<过期毫秒>.<随机数>.<HMAC签名> */
async function createSessionToken(env) {
  const exp = Date.now() + SESSION_TTL_MS;
  const nonce = base64url(crypto.getRandomValues(new Uint8Array(12)));
  const payload = `${exp}.${nonce}`;
  const sig = await hmacHex(env.READ_TOKEN, payload);
  return `${payload}.${sig}`;
}

/** 校验会话令牌：格式、有效期、签名三者都要过 */
async function verifySessionToken(env, token) {
  if (!token || !env.READ_TOKEN) return false;
  const parts = String(token).split('.');
  if (parts.length !== 3) return false;
  const exp = Number(parts[0]);
  if (!Number.isFinite(exp) || exp < Date.now()) return false;
  const payload = `${parts[0]}.${parts[1]}`;
  const sig = await hmacHex(env.READ_TOKEN, payload);
  return timingSafeEqual(sig, parts[2]);
}

/** 从 Cookie 头取指定值 */
function getCookie(request, name) {
  const raw = request.headers.get('Cookie') || '';
  const parts = raw.split(';');
  for (const p of parts) {
    const idx = p.indexOf('=');
    if (idx < 0) continue;
    if (p.slice(0, idx).trim() === name) {
      try {
        return decodeURIComponent(p.slice(idx + 1).trim());
      } catch (e) {
        return '';
      }
    }
  }
  return '';
}

function sessionCookieHeader(token, secure) {
  const attrs = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
    'HttpOnly',
    'SameSite=Strict',
  ];
  if (secure) attrs.push('Secure');
  return attrs.join('; ');
}

function clearSessionCookieHeader(secure) {
  const attrs = [`${SESSION_COOKIE}=`, 'Path=/', 'Max-Age=0', 'HttpOnly', 'SameSite=Strict'];
  if (secure) attrs.push('Secure');
  return attrs.join('; ');
}

/** 登录失败限速：单 isolate 内按 IP 计数（尽力而为，生产环境建议再加 WAF 规则） */
const loginAttempts = new Map();
const LOGIN_WINDOW_MS = 5 * 60 * 1000;
const LOGIN_MAX_FAILS = 8;

function loginBlocked(ip) {
  const rec = loginAttempts.get(ip);
  if (!rec) return false;
  if (Date.now() - rec.first > LOGIN_WINDOW_MS) {
    loginAttempts.delete(ip);
    return false;
  }
  return rec.count >= LOGIN_MAX_FAILS;
}

function noteLoginFailure(ip) {
  const rec = loginAttempts.get(ip);
  if (!rec || Date.now() - rec.first > LOGIN_WINDOW_MS) {
    loginAttempts.set(ip, { first: Date.now(), count: 1 });
    return;
  }
  rec.count += 1;
}

function clearLoginFailures(ip) {
  loginAttempts.delete(ip);
}

function clientIp(request) {
  return (
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For') ||
    'unknown'
  );
}

function json(data, status = 200, extraHeaders = {}, env) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...SECURITY_HEADERS,
      ...extraHeaders,
    },
  });
}

function html(body, status = 200, extraHeaders = {}, env = null) {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': buildCsp(env),
      ...SECURITY_HEADERS,
      ...extraHeaders,
    },
  });
}

/**
 * 从 query / X-Token / Authorization: Bearer / POST body 四种方式提取密钥。
 * 推荐用 Header 或 body，避免密钥写进 URL（URL 会进浏览器历史、日志、Referer）。
 * body 是已解析的对象（可选），仅在没有更优先来源时读取。
 */
function extractToken(request, url, body) {
  const fromQuery = url.searchParams.get('token') || url.searchParams.get('sendkey');
  if (fromQuery) return fromQuery;
  const fromHeader = request.headers.get('X-Token');
  if (fromHeader) return fromHeader;
  const auth = request.headers.get('Authorization') || '';
  if (auth.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim();
  if (body && typeof body === 'object') {
    const fromBody = body.token || body.sendkey || body.key;
    if (fromBody) return String(fromBody);
  }
  return null;
}

/**
 * 读取/校验查看密钥。未配置时视为公开访问。
 * 接受三种凭据：READ_TOKEN 直传（query/Header/body）、已签发的会话 Cookie。
 */
async function hasReadPermission(request, url, env) {
  const expected = env.READ_TOKEN;
  if (!expected) return true;
  const direct = extractToken(request, url);
  if (direct && timingSafeEqual(direct, expected)) return true;
  const session = getCookie(request, SESSION_COOKIE);
  if (session && (await verifySessionToken(env, session))) return true;
  return false;
}

/**
 * 校验发送凭证：管理主密钥 SEND_TOKEN，或 KV 中当前生效的轮换密钥，任一匹配即可。
 * 未配置任何发送密钥时视为公开（兼容旧行为）。
 */
async function hasSendPermission(request, url, env, body) {
  const token = extractToken(request, url, body);
  const master = String(env.SEND_TOKEN || '').trim();
  const current = await getCurrentSendKey(env);
  if (!master && !current) return true;
  if (!token) return false;
  if (master && timingSafeEqual(token, master)) return true;
  return Boolean(current) && timingSafeEqual(token, current);
}

/**
 * 管理凭据只从 Header / Authorization / Body 读取，禁止走 URL query。
 * 原因：query 会进入浏览器历史、Referer、CDN 与网关日志，主密钥一旦出现在 URL 即视为泄露。
 */
function extractAdminToken(request, body) {
  const fromHeader = request.headers.get('X-Token');
  if (fromHeader) return fromHeader;
  const auth = request.headers.get('Authorization') || '';
  if (auth.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim();
  if (body && typeof body === 'object') {
    const fromBody = body.token || body.sendkey || body.key;
    if (fromBody) return String(fromBody);
  }
  return null;
}

/** 管理操作鉴权：只认管理主密钥 SEND_TOKEN，轮换密钥无权调用，且不接受 URL 中的 token */
function hasAdminPermission(request, url, env, body) {
  const master = String(env.SEND_TOKEN || '').trim();
  if (!master) return false;
  const token = extractAdminToken(request, body);
  return Boolean(token) && timingSafeEqual(token, master);
}

/**
 * 写操作鉴权（删除 / 清空 / 配置变更）：
 * 1) 管理主密钥 SEND_TOKEN 优先；
 * 2) 已启用 READ_TOKEN 时，会话 Cookie / READ_TOKEN 也可执行（方便面板操作）；
 * 3) 两个密钥都没配置的完全公开模式，保持旧行为可用。
 */
async function hasWritePermission(request, url, env, body) {
  if (hasAdminPermission(request, url, env, body)) return true;
  if (env.READ_TOKEN && (await hasReadPermission(request, url, env))) return true;
  return !env.SEND_TOKEN && !env.READ_TOKEN;
}

/**
 * 入站 HMAC 签名（可选）：设置 INBOUND_SIGNING_SECRET 后，所有写请求必须带
 * X-Cfn-Signature: sha256=<HMAC-SHA256(secret, 原始请求体)>，防止伪造 Webhook。
 * 未设置密钥时保持旧行为（签名校验关闭）。
 */
async function verifyInboundSignature(request, env) {
  const secret = String((env && env.INBOUND_SIGNING_SECRET) || '').trim();
  if (!secret) return { ok: true };
  const provided = String(request.headers.get('X-Cfn-Signature') || '').trim();
  if (!/^sha256=[0-9a-f]{64}$/i.test(provided)) return { ok: false, error: '缺少或无效的 X-Cfn-Signature' };
  const raw = await request.clone().text();
  if (raw.length > 262144) return { ok: false, error: '请求体过大' };
  const expected = 'sha256=' + await hmacHex(secret, raw);
  return timingSafeEqual(provided.toLowerCase(), expected.toLowerCase())
    ? { ok: true }
    : { ok: false, error: '签名校验失败' };
}

/**
 * 发送入口限流（E2）：按 IP 与密钥指纹双维度做滑动窗口计数。
 * 计数在 isolate 内存中，尽力而为；生产环境建议同时配置 Cloudflare WAF Rate Limiting。
 * 默认值：单 IP 60 次/分、500 次/天；单密钥 120 次/分、1000 次/天。
 */
const rateBuckets = new Map();
const RATE_BUCKET_MAX = 4096;

function rateBucket(key, windowMs, now) {
  let rec = rateBuckets.get(key);
  if (!rec || now - rec.start >= windowMs) {
    rec = { start: now, count: 0 };
    rateBuckets.set(key, rec);
  }
  rec.count += 1;
  if (rateBuckets.size > RATE_BUCKET_MAX) {
    for (const [k, v] of rateBuckets) {
      if (now - v.start >= Math.max(60000, windowMs)) rateBuckets.delete(k);
    }
    while (rateBuckets.size > RATE_BUCKET_MAX) {
      const oldest = rateBuckets.keys().next().value;
      if (oldest === undefined) break;
      rateBuckets.delete(oldest);
    }
  }
  return rec;
}

async function checkSendRateLimit(request, env) {
  const now = Date.now();
  const ip = clientIp(request).slice(0, 80);
  const token = String(
    request.headers.get('X-Token') ||
    (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '') ||
    new URL(request.url).searchParams.get('token') || ''
  );
  const fp = token ? (await sha256Hex(token)).slice(0, 16) : 'anon';
  const num = (name, dflt) => {
    const v = Number(env && env[name]);
    return Number.isFinite(v) && v > 0 ? Math.floor(v) : dflt;
  };
  const limits = [
    ['ip-m:' + ip, 60000, num('SEND_RATE_PER_MIN', 60)],
    ['ip-d:' + ip, 86400000, num('SEND_RATE_PER_DAY', 500)],
    ['key-m:' + fp, 60000, num('KEY_RATE_PER_MIN', 120)],
    ['key-d:' + fp, 86400000, num('KEY_RATE_PER_DAY', 1000)],
  ];
  for (const [key, windowMs, max] of limits) {
    const rec = rateBucket(key, windowMs, now);
    if (rec.count > max) {
      const retry = Math.max(1, Math.ceil((rec.start + windowMs - now) / 1000));
      return json(
        { ok: false, error: '请求过于频繁，请稍后重试', retryAfter: retry },
        429,
        { 'Retry-After': String(retry) }
      );
    }
  }
  return null;
}

// v3.7.9：同毫秒并发落库时，纯「时间戳 + 7 位随机」既可能撞 key，也会让顺序完全随机。
// 加入 isolate 内单调序号 + 96bit 随机后缀：同一 isolate 内严格递增，跨 isolate 靠随机后缀防撞。
// 全局严格顺序由 DO 序号补齐（见 nextMessageSeq / saveMessage），未绑定 DO 时仍保持旧行为可用。
let localSeq = 0;
function generateId() {
  localSeq = (localSeq + 1) % 1000000;
  const rnd = (typeof crypto !== 'undefined' && crypto.getRandomValues)
    ? Array.from(crypto.getRandomValues(new Uint8Array(6)))
      .map((b) => b.toString(16).padStart(2, '0')).join('')
    : Math.random().toString(16).slice(2, 14).padEnd(12, '0');
  return Date.now().toString(36) + '-' + localSeq.toString(36).padStart(4, '0') + '-' + rnd;
}

// ============================== KV 存储层 ==============================
const PREFIX = 'msg:';
const VERSION_KEY = 'meta:version';
const SENDKEY_KEY = 'meta:sendkey';
const ROTATED_AT_KEY = 'meta:sendkey_rotated_at';
const CHANNELS_KEY = 'meta:channels';
const TEMPLATES_KEY = 'meta:templates';
const ADAPTERS_KEY = 'meta:adapters';
const SETTINGS_KEY = 'meta:settings';
const AUDIT_KEY = 'meta:audit';
const TENANTS_KEY = 'meta:tenants';
const TENANT_QUOTA_PREFIX = 'meta:tenantquota:';
const IDEM_PREFIX = 'meta:idem:';
const IDEM_TTL_SECONDS = 24 * 60 * 60;
const CHANNEL_IDS = Object.freeze(['feishu', 'wecom', 'dingtalk']);
const CHANNEL_NAMES = Object.freeze({ wecom: '企微', dingtalk: '钉钉', feishu: '飞书' });
const AUDIT_MAX = 30;

// ---- v3.6.6 list 优化：KV 边界常量与缓存窗口 ----
// 集中定义，避免 list 相关函数各自硬编码导致口径不一致。
const KV_SCAN_LIMIT = 1000;          // KV 单次 list 上限（硬限制）
const LIST_MAX_LIMIT = 200;          // 对外单页最大条数
const LIST_DEFAULT_LIMIT = 50;       // 对外默认单页条数
const LIST_MAX_OFFSET = 1000;        // 最大翻页偏移
const COUNT_CACHE_KEY = 'meta:count'; // 消息总数缓存键
const COUNT_CACHE_TTL = 6 * 3600 * 1000; // 缓存有效期 6h：TTL 过期漂移最多滞后 6h 后自愈

/**
 * v3.6.6 数值边界归一化：把任意输入收敛成 [min,max] 区间内的整数。
 * 统一处理 NaN / Infinity / 小数 / 负数 / 字符串数字 / 超限，避免各处重复且口径不一致。
 * @param {*} raw 原始输入
 * @param {number} fallback 非法值回退的默认整数
 * @param {number} min 下界（含）
 * @param {number} max 上界（含）
 */
function clampInt(raw, fallback, min, max) {
  // null / undefined / 空字符串一律回退默认值（Number(null)=0，直接 clamp 会错误地收敛到下界）
  if (raw == null || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(Math.floor(n), max));
}

/** 列表单页条数归一：[1, LIST_MAX_LIMIT]，非法回退默认值 */
function clampLimit(raw) {
  return clampInt(raw, LIST_DEFAULT_LIMIT, 1, LIST_MAX_LIMIT);
}

/** 列表翻页偏移归一：[0, LIST_MAX_OFFSET]，非法回退 0 */
function clampOffset(raw) {
  return clampInt(raw, 0, 0, LIST_MAX_OFFSET);
}

/**
 * v3.6.6 共享 KV 前缀迭代器：统一 cursor 分页遍历，消除 findMessageKey/countMessages/
 * clearMessages 中三份重复的 do/while 循环。回调返回 true 可提前终止遍历。
 * 边界：keys 非数组、cursor 缺失、cursor 不再前进都做防御，避免死循环。
 * @param {object} env Worker 环境
 * @param {string} prefix 键前缀
 * @param {(name:string)=>boolean|void} onKey 逐键回调，返回 true 终止
 */
async function iteratePrefix(env, prefix, onKey) {
  let cursor;
  // 防御性上限：即使 KV 异常返回重复 cursor 也不会死循环
  const maxPages = 10000;
  for (let page = 0; page < maxPages; page++) {
    const result = await env.NOTIFICATIONS.list({ prefix, cursor, limit: KV_SCAN_LIMIT });
    const keys = Array.isArray(result && result.keys) ? result.keys : [];
    for (const key of keys) {
      if (onKey && onKey(key.name) === true) return;
    }
    if (!result || result.list_complete !== false) return;
    const next = result.cursor;
    if (!next || next === cursor) return; // cursor 缺失或不再前进 → 结束
    cursor = next;
  }
}

// ============ v2.3 最后一公里触达（Reach）============
// 与群机器人渠道解耦：直达目标存独立 KV key，推送到个人手机（Bark/PushDeer/Telegram/企微应用/自定义 Webhook）。
// 不改 CHANNEL_IDS，避免影响现有渠道配置、静默、测试按钮与统计。
const REACH_KEY = 'meta:reach';
const REACH_IDS = Object.freeze(['bark', 'pushdeer', 'telegram', 'wecomapp', 'custom']);
const REACH_NAMES = Object.freeze({
  bark: 'Bark', pushdeer: 'PushDeer', telegram: 'Telegram',
  wecomapp: '企微应用', custom: '自定义 Webhook',
});
const REACH_MAX = 20;
const MAX_TIMESTAMP = Number.MAX_SAFE_INTEGER;

/**
 * 读取数据版本号（对外始终返回纯时间戳字符串，兼容前端 version 比较与旧数据）。
 * v3.6.6：VERSION_KEY 内部仍存纯时间戳，总数走独立 COUNT_CACHE_KEY，两者解耦，
 * 确保旧部署升级后无需数据迁移、前端逻辑零改动。
 */
async function getVersion(env) {
  return (await env.NOTIFICATIONS.get(VERSION_KEY)) || '0';
}

/**
 * v3.6.6 总数缓存读取：命中且未过期时返回非负整数，否则返回 null 触发全量重算。
 * 仅做一次 KV get，替代 countMessages 每次的整表 list。
 */
async function readCountCache(env) {
  try {
    const raw = await env.NOTIFICATIONS.get(COUNT_CACHE_KEY);
    if (!raw) return null;
    const o = JSON.parse(raw);
    // v3.7.9：dirty 标记表示有并发写入后缓存已失效，直接触发全量重算。
    if (o && o.dirty === true) return null;
    const n = Number(o && o.n);
    const at = Number(o && o.at);
    // 校验：n 必须是非负安全整数；at 必须是合法时间戳且在有效期内
    if (!Number.isSafeInteger(n) || n < 0) return null;
    if (!Number.isFinite(at) || at <= 0) return null;
    if (Date.now() - at > COUNT_CACHE_TTL) return null;
    return n;
  } catch (_) {
    return null; // 缓存损坏 → 当作未命中
  }
}

/** v3.6.6 写入总数缓存；失败只告警不影响主流程 */
async function writeCountCache(env, n) {
  try {
    const safe = Math.max(0, Math.floor(Number(n) || 0));
    await env.NOTIFICATIONS.put(COUNT_CACHE_KEY, JSON.stringify({ n: safe, at: Date.now() }));
  } catch (e) {
    console.warn('[notify] count cache write failed:', e && e.message ? e.message : e);
  }
}

/**
 * 总数缓存变更通知。
 * v3.6.6 原实现是 read → +delta → write；KV 没有 CAS，消息并发到达时两个请求会读到同一基线、
 * 又各自写回 N+1，造成计数少算（状态覆盖）。v3.7.9 改为只写一个失效标记：
 * 写操作仍是同一 key 覆盖（不额外消耗写额度），下一次 countMessages 走一次 list 重算真值。
 * 面板有 version 短路，一批并发消息只会触发一次重算，不会回到「每次轮询全表 list」的旧开销。
 * 参数保留是为了兼容既有调用点，语义统一为「缓存已失效」。
 */
async function bumpCountCache(env, delta, absolute) {
  try {
    if (!env || !env.NOTIFICATIONS) return;
    await env.NOTIFICATIONS.put(COUNT_CACHE_KEY, JSON.stringify({ n: 0, at: 0, dirty: true }));
  } catch (e) {
    console.warn('[notify] count cache invalidation failed:', e && e.message ? e.message : e);
  }
}

/** 用 Web Crypto 生成 32 字节随机密钥（64 位十六进制），比时间戳类 key 更难猜 */
function generateSendKey() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map(function (b) {
    return b.toString(16).padStart(2, '0');
  }).join('');
}

/** 读取当前生效的轮换密钥；无 KV 绑定或从未生成时返回空串 */
async function getCurrentSendKey(env) {
  if (!env.NOTIFICATIONS) return '';
  try {
    return String((await env.NOTIFICATIONS.get(SENDKEY_KEY)) || '');
  } catch (e) {
    return '';
  }
}

/** 轮换：生成新密钥写入 KV 并覆盖旧值；旧的立即失效 */
async function rotateSendKey(env) {
  const key = generateSendKey();
  await env.NOTIFICATIONS.put(SENDKEY_KEY, key);
  await env.NOTIFICATIONS.put(ROTATED_AT_KEY, String(Date.now()));
  await env.NOTIFICATIONS.put(VERSION_KEY, String(Date.now()));
  return key;
}

/** SHA-256 十六进制（幂等键 / 审计指纹使用，不用于密钥派生） */
async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * 版本号自增：面板改配置后轮询客户端能立刻拿到新数据。
 * v3.6.6：可选同步消息总数缓存——save/delete/clear 传 countDelta/countAbsolute，
 * 其余配置变更调用点不传参，行为与旧版完全一致。
 * @param {object} env Worker 环境
 * @param {number} [countDelta] 总数增量（+1 新增 / -1 删除）
 * @param {number} [countAbsolute] 总数绝对值（清空时传 0），优先于 countDelta
 */
async function bumpVersion(env, countDelta, countAbsolute) {
  try {
    // v3.7.1：加随机后缀，避免同一毫秒内两次变更得到相同版本号、导致前端轮询短路漏刷新
    if (env && env.NOTIFICATIONS) await env.NOTIFICATIONS.put(VERSION_KEY, Date.now() + '-' + Math.random().toString(36).slice(2, 8));
  } catch (e) {
    console.warn('[notify] bump version failed:', e && e.message ? e.message : e);
  }
  if (countDelta != null || countAbsolute != null) {
    await bumpCountCache(env, countDelta, countAbsolute);
  }
}

/** 操作审计：只记录动作与脱敏摘要，不记录密钥原文 */
async function appendAudit(env, action, detail) {
  try {
    if (!env || !env.NOTIFICATIONS) return;
    const raw = await env.NOTIFICATIONS.get(AUDIT_KEY);
    let items = [];
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.items)) items = parsed.items;
    }
    items.unshift({ at: Date.now(), action: String(action || '').slice(0, 60), detail: String(detail || '').slice(0, 200) });
    await env.NOTIFICATIONS.put(AUDIT_KEY, JSON.stringify({ items: items.slice(0, AUDIT_MAX) }));
  } catch (e) {
    console.warn('[notify] audit write failed:', e && e.message ? e.message : e);
  }
}

/** 默认静默时段设置（不改变既有行为） */
function defaultSettings() {
  return {
    quietEnabled: false,
    quietStart: '23:00',
    quietEnd: '07:00',
    quietChannels: ['wecom', 'dingtalk', 'feishu'],
  };
}

async function readSettings(env) {
  const fallback = defaultSettings();
  try {
    if (!env || !env.NOTIFICATIONS) return fallback;
    const raw = await env.NOTIFICATIONS.get(SETTINGS_KEY);
    if (!raw) return fallback;
    const v = JSON.parse(raw);
    if (!v || typeof v !== 'object') return fallback;
    const timeOk = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s || ''));
    return {
      quietEnabled: Boolean(v.quietEnabled),
      quietStart: timeOk(v.quietStart) ? v.quietStart : fallback.quietStart,
      quietEnd: timeOk(v.quietEnd) ? v.quietEnd : fallback.quietEnd,
      quietChannels: Array.isArray(v.quietChannels)
        ? v.quietChannels.filter((x) => CHANNEL_IDS.indexOf(x) >= 0)
        : fallback.quietChannels.slice(),
    };
  } catch (_) {
    return fallback;
  }
}

function normalizeSettings(input) {
  if (!input || typeof input !== 'object') throw new Error('设置必须是对象');
  const timeOk = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s || ''));
  if (!timeOk(input.quietStart) || !timeOk(input.quietEnd)) throw new Error('静默时段格式应为 HH:MM');
  const channels = Array.isArray(input.quietChannels)
    ? input.quietChannels.filter((x) => CHANNEL_IDS.indexOf(x) >= 0)
    : [];
  return {
    quietEnabled: Boolean(input.quietEnabled),
    quietStart: String(input.quietStart),
    quietEnd: String(input.quietEnd),
    quietChannels: channels,
  };
}

/** 判断当前（GMT+8）是否处于静默时段；跨零点与同区间均可正确处理 */
function isQuietNow(settings, now) {
  if (!settings || !settings.quietEnabled) return false;
  const d = shift8(now || new Date());
  const cur = d.getUTCHours() * 60 + d.getUTCMinutes();
  const toMin = (s) => {
    const p = String(s || '00:00').split(':');
    return Number(p[0]) * 60 + Number(p[1]);
  };
  const a = toMin(settings.quietStart);
  const b = toMin(settings.quietEnd);
  if (a === b) return false;
  return a < b ? (cur >= a && cur < b) : (cur >= a || cur < b);
}

async function readTemplates(env) {
  try {
    if (!env || !env.NOTIFICATIONS) return {};
    const raw = await env.NOTIFICATIONS.get(TEMPLATES_KEY);
    if (!raw) return {};
    const v = JSON.parse(raw);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch (_) {
    return {};
  }
}

function normalizeTemplates(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('模板配置必须是对象');
  const out = {};
  const names = Object.keys(input);
  if (names.length > 30) throw new Error('模板数量最多 30 个');
  for (const name of names) {
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(name)) throw new Error('模板名只能包含字母、数字、下划线和短横线');
    const t = input[name];
    if (!t || typeof t !== 'object') throw new Error('模板 ' + name + ' 格式不正确');
    const title = String(t.title || '').slice(0, 200);
    const content = String(t.content || '').slice(0, 4000);
    if (!title && !content) throw new Error('模板 ' + name + ' 的标题与内容不能同时为空');
    out[name] = { title, content };
  }
  return out;
}

/** Webhook 安全校验：只允许公网 HTTPS，阻止内网地址（SSRF 防护） */
/** v3.7.1 安全加固：判断主机名是否指向内网/环回/保留地址（覆盖 IPv6 与 DNS 尾点绕过） */
function isPrivateHost(rawHost) {
  let h = String(rawHost || '').toLowerCase().trim();
  if (h.startsWith('[') && h.endsWith(']')) h = h.slice(1, -1); // WHATWG URL 的 IPv6 hostname 带方括号
  while (h.endsWith('.')) h = h.slice(0, -1);                    // DNS 根点：localhost. 等价于 localhost
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local')) return true;

  // IPv4-mapped IPv6：::ffff:127.0.0.1 / ::ffff:7f00:1 都要展开成 IPv4 再判断
  const mappedV4 = h.match(/^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  if (mappedV4) h = mappedV4[1];
  else {
    const m = h.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (m) {
      const hi = parseInt(m[1], 16), lo = parseInt(m[2], 16);
      h = ((hi >>> 8) & 255) + '.' + (hi & 255) + '.' + ((lo >>> 8) & 255) + '.' + (lo & 255);
    }
  }

  // 纯 IPv6 字面量（::1、fc00::/7、fe80::/10、::ffff:* 等）：Webhook 场景无需，一律拒绝
  if (h.indexOf(':') >= 0) return true;

  const parts = h.split('.');
  if (parts.length !== 4 || parts.some((p) => !/^\d{1,3}$/.test(p) || Number(p) > 255)) return false; // 域名，放行
  const ip = parts.reduce((n, p) => (n * 256 + Number(p)) >>> 0, 0);
  const blocks = [
    [0x00000000, 0xff000000], // 0.0.0.0/8
    [0x0a000000, 0xff000000], // 10.0.0.0/8
    [0x7f000000, 0xff000000], // 127.0.0.0/8
    [0xa9fe0000, 0xffff0000], // 169.254.0.0/16（云元数据）
    [0xc0a80000, 0xffff0000], // 192.168.0.0/16
    [0xac100000, 0xfff00000], // 172.16.0.0/12
    [0x64400000, 0xffc00000], // 100.64.0.0/10
    [0xc0000000, 0xffffff00], // 192.0.0.0/24
    [0xc0000200, 0xffffff00], // 192.0.2.0/24
    [0xc6120000, 0xfffe0000], // 198.18.0.0/15
    [0xc6336400, 0xffffff00], // 198.51.100.0/24
    [0xcb007100, 0xffffff00], // 203.0.113.0/24
    [0xe0000000, 0xf0000000], // 224.0.0.0/4 组播
    [0xffffffff, 0xffffffff], // 255.255.255.255
  ];
  return blocks.some(([net, mask]) => ((ip & mask) >>> 0) === (net >>> 0));
}

function normalizeWebhook(value) {
  const s = String(value || '').trim();
  if (!s) return '';
  if (s.length > 2048) throw new Error('Webhook 地址过长');
  let u;
  try { u = new URL(s); } catch (_) { throw new Error('Webhook 必须是合法 URL'); }
  if (u.protocol !== 'https:') throw new Error('Webhook 必须使用 HTTPS');
  if (isPrivateHost(u.hostname)) throw new Error('Webhook 不允许指向内网或保留地址');
  return s;
}

function maskWebhook(url) {
  const s = String(url || '');
  if (!s) return '';
  return s
    // query 形态：企微 key / 钉钉 access_token 等
    .replace(/([?&](?:key|token|access_token|secret)=)[^&\s]+/gi, '$1***')
    // 路径形态：飞书 /open-apis/bot/v2/hook/<token>，以及通用 /hook/<token>
    .replace(/(\/(?:hook|v2\/hook)\/)[A-Za-z0-9_-]{8,}/gi, '$1***')
    // Bark 路径形态：https://api.day.app/<device-key>（可能是自建域名，用 host 白名单判断）
    .replace(/(day\.app\/)[A-Za-z0-9_-]{8,}/gi, '$1***');
}

function defaultChannelConfigs() {
  return CHANNEL_IDS.map((id) => ({
    id,
    name: CHANNEL_NAMES[id],
    webhook: '',
    enabled: true,
  }));
}

/** 面板配置保存到 KV meta:channels；未配置时返回空渠道，不读取任何环境变量 */
async function readChannelConfigs(env) {
  const fallback = defaultChannelConfigs();
  try {
    if (!env || !env.NOTIFICATIONS) return fallback;
    const raw = await env.NOTIFICATIONS.get(CHANNELS_KEY);
    if (!raw) return fallback;
    const stored = JSON.parse(raw);
    if (!Array.isArray(stored)) return fallback;
    return fallback.map((d) => {
      const s = stored.find((x) => x && x.id === d.id) || {};
      return {
        id: d.id,
        name: d.name,
        webhook: typeof s.webhook === 'string' ? s.webhook : '',
        enabled: s.enabled !== false,
      };
    });
  } catch (_) {
    return fallback;
  }
}

function normalizeChannelConfigs(input) {
  if (!Array.isArray(input)) throw new Error('渠道配置必须是数组');
  if (input.length > CHANNEL_IDS.length) throw new Error('渠道数量超出上限');
  const out = [];
  for (const item of input) {
    if (!item || CHANNEL_IDS.indexOf(item.id) < 0) throw new Error('不支持的渠道');
    if (out.some((x) => x.id === item.id)) throw new Error('渠道不能重复');
    out.push({
      id: item.id,
      name: CHANNEL_NAMES[item.id],
      webhook: normalizeWebhook(item.webhook),
      enabled: item.enabled !== false,
    });
  }
  return out;
}

// ---------------- v2.3 直达目标：配置读写 / 规范化 / 脱敏 ----------------
function defaultReachTargets() { return []; }

async function readReachTargets(env) {
  try {
    if (!env || !env.NOTIFICATIONS) return [];
    const raw = await env.NOTIFICATIONS.get(REACH_KEY);
    if (!raw) return [];
    const v = JSON.parse(raw);
    const items = v && Array.isArray(v.items) ? v.items : (Array.isArray(v) ? v : []);
    return items.filter((x) => x && REACH_IDS.indexOf(x.type) >= 0).slice(0, REACH_MAX).map((x) => ({
      id: String(x.id || '').slice(0, 40),
      name: String(x.name || REACH_NAMES[x.type] || x.type).slice(0, 60),
      type: x.type,
      enabled: x.enabled !== false,
      url: String(x.url || ''),
      token: String(x.token || ''),
      target: String(x.target || ''),
      account: String(x.account || ''),
      agentId: String(x.agentId || ''),
    }));
  } catch (_) { return []; }
}

/** 掩码值（面板回显的 ***xxxx）视为「保持原值」，从旧配置继承，避免密钥被覆盖成掩码 */
function keepOld(masked, oldValue) {
  const s = String(masked || '');
  return s.indexOf('***') >= 0 ? String(oldValue || '') : s;
}

function normalizeReachTargets(input, existing) {
  if (!Array.isArray(input)) throw new Error('直达目标必须是数组');
  if (input.length > REACH_MAX) throw new Error('直达目标最多 ' + REACH_MAX + ' 个');
  const prev = Array.isArray(existing) ? existing : [];
  const out = [];
  const seen = {};
  for (const item of input) {
    if (!item || typeof item !== 'object') throw new Error('直达目标格式不正确');
    const type = String(item.type || '').trim();
    if (REACH_IDS.indexOf(type) < 0) throw new Error('不支持的直达类型: ' + type);
    let id = String(item.id || '').trim();
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) id = 'reach_' + generateId().slice(0, 12);
    if (seen[id]) throw new Error('直达目标 ID 重复');
    seen[id] = 1;
    const old = prev.find((x) => x && x.id === id) || {};
    const name = String(item.name || REACH_NAMES[type]).trim().slice(0, 60) || REACH_NAMES[type];
    const obj = { id, name, type, enabled: item.enabled !== false, url: '', token: '', target: '', account: '', agentId: '' };
    const token = keepOld(item.token, old.token).trim().slice(0, 300);
    const target = keepOld(item.target, old.target).trim().slice(0, 200);
    if (type === 'bark') {
      obj.url = normalizeWebhook(keepOld(item.url, old.url));
      if (!obj.url) throw new Error('Bark 需要填写推送地址');
    } else if (type === 'pushdeer') {
      obj.url = normalizeWebhook(keepOld(item.url, old.url) || 'https://api2.pushdeer.com/message/push');
      if (!token) throw new Error('PushDeer 需要填写 pushkey');
      obj.token = token;
    } else if (type === 'telegram') {
      if (!token) throw new Error('Telegram 需要填写 Bot Token');
      if (!/^-?\d{1,20}$|^@[A-Za-z0-9_]{4,32}$/.test(target)) throw new Error('Telegram 需要填写合法的 Chat ID');
      obj.token = token;
      obj.target = target;
    } else if (type === 'wecomapp') {
      const account = keepOld(item.account, old.account).trim().slice(0, 100);
      const agentId = keepOld(item.agentId, old.agentId).trim().slice(0, 40);
      if (!account || !token || !agentId || !target) throw new Error('企微应用需要填写 CorpID / Secret / AgentID / 成员账号');
      obj.account = account; obj.token = token; obj.agentId = agentId; obj.target = target;
    } else if (type === 'custom') {
      obj.url = normalizeWebhook(keepOld(item.url, old.url));
      if (!obj.url) throw new Error('自定义 Webhook 需要填写地址');
    }
    out.push(obj);
  }
  return out;
}

/** 直达目标对外一律脱敏：token 只留尾 4 位，url 走 maskWebhook，避免密钥进 DOM / 日志 */
function maskReachTarget(t) {
  const tail = (s, n) => {
    const v = String(s || '');
    return v ? '***' + v.slice(-Math.min(n, v.length)) : '';
  };
  return {
    id: t.id, name: t.name, type: t.type, enabled: t.enabled,
    typeName: REACH_NAMES[t.type] || t.type,
    url: maskWebhook(t.url || ''),
    token: tail(t.token, 4),
    target: tail(t.target, 4),
    account: tail(t.account, 4),
    agentId: t.agentId ? '***' : '',
    configured: Boolean(t.url || t.token),
  };
}

/** 幂等：从 Header / query / body 中取幂等键并做长度限制 */
function getIdempotencyKey(meta, data) {
  const fromMeta = meta && meta.idempotencyKey;
  const raw = fromMeta || (data && (data.idempotency_key || data.idempotencyKey));
  const key = String(raw || '').trim();
  return key.length <= 200 ? key : '';
}

async function readIdempotency(env, key) {
  if (!key || !env || !env.NOTIFICATIONS) return null;
  try {
    const raw = await env.NOTIFICATIONS.get(IDEM_PREFIX + await sha256Hex(key));
    if (!raw) return null;
    const v = JSON.parse(raw);
    return v && typeof v === 'object' ? v : null;
  } catch (_) {
    return null;
  }
}

async function writeIdempotency(env, key, status, body) {
  if (!key || !env || !env.NOTIFICATIONS) return;
  try {
    await env.NOTIFICATIONS.put(
      IDEM_PREFIX + await sha256Hex(key),
      JSON.stringify({ status, body, at: Date.now() }),
      { expirationTtl: IDEM_TTL_SECONDS }
    );
  } catch (e) {
    console.warn('[notify] idempotency write failed:', e && e.message ? e.message : e);
  }
}

// ==================== v3.7.9 并发接收协调 ====================
// KV 没有 CAS，幂等抢占 / 全局序号 / 环形日志追加这类「读-改-写」在并发下会互相覆盖。
// 复用项目已有的 RouterHook Durable Object 绑定：同一个 DO 实例是单线程 actor，
// 天然串行化这些操作。未绑定 DO 的个人部署自动退回原来的 KV 行为，功能不缺失。
const INGEST_DO_NAME = '__ingest__';
const IDEM_PENDING_MS = 60000; // 抢占窗口：覆盖多渠道推送的最长耗时，正常请求在落库后立刻 settle

/** 调用协调 DO；无绑定或调用异常时返回 null（调用方按旧逻辑降级）。 */
async function coordinate(env, op, payload) {
  const ns = env && env.ROUTERHOOK_SENSOR;
  if (!ns || typeof ns.idFromName !== 'function' || typeof ns.get !== 'function') return null;
  try {
    const stub = ns.get(ns.idFromName(INGEST_DO_NAME));
    const res = await stub.fetch(new Request('https://ingest-do/coordinate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ op }, payload || {})),
    }));
    if (!res || !res.ok) return null;
    return await res.json();
  } catch (_) {
    return null;
  }
}

/** 取全局单调递增序号；未绑定 DO 时返回 0，落库仍用 isolate 内序号兜底。 */
async function nextMessageSeq(env) {
  const r = await coordinate(env, 'sequence');
  return r && r.ok && Number.isFinite(r.seq) ? r.seq : 0;
}

/**
 * 幂等抢占：成功返回 { mode:'do', token }；命中已完成的请求返回 duplicate；
 * 同键请求正在处理返回 conflict（避免第二条消息/第二次推送）；无 DO 时退回 KV 读。
 */
async function acquireIdempotency(env, key) {
  if (!key) return { mode: 'none' };
  const h = await sha256Hex(key);
  const r = await coordinate(env, 'claim', { h });
  if (r && r.ok) {
    if (r.duplicate) return { mode: 'do', h, duplicate: r.body, status: r.status };
    if (r.pending) {
      // 并发重放：短暂等待后重读一次。正常请求完成很快，等待比直接拒绝更友好。
      for (let i = 0; i < 3; i++) {
        await new Promise((resolve) => setTimeout(resolve, 120));
        const again = await coordinate(env, 'claim', { h });
        if (again && again.duplicate) return { mode: 'do', h, duplicate: again.body, status: again.status };
        if (!again || !again.pending) break;
      }
      return { mode: 'do', h, conflict: true };
    }
    return { mode: 'do', h, token: r.token };
  }
  const hit = await readIdempotency(env, key);
  if (hit && hit.body) return { mode: 'kv', key, duplicate: hit.body, status: hit.status };
  return { mode: 'kv', key };
}

/** 幂等落定：把本次响应写回，后续同键请求直接复用。 */
async function settleIdempotency(env, claim, status, body) {
  if (!claim || claim.mode === 'none') return;
  if (claim.mode === 'do') {
    await coordinate(env, 'settle', { h: claim.h, token: claim.token, status, body });
  } else {
    await writeIdempotency(env, claim.key, status, body);
  }
}

/** 校验失败等提前返回时释放抢占，避免同键重试被 pending 窗口卡住。 */
async function releaseIdempotency(env, claim) {
  if (!claim || claim.mode !== 'do' || !claim.token) return;
  await coordinate(env, 'release', { h: claim.h, token: claim.token });
}

/**
 * 投递日志追加：走 DO 串行化，避免并发推送时两个请求读到同一份日志、各自 unshift 后互相覆盖。
 * 返回最新 items 供告警判断；无 DO 时维持原来的 KV 读-改-写。
 */
async function appendDeliveryEntries(env, entries) {
  const list = Array.isArray(entries) ? entries.slice(0, DELIVERY_MAX) : [];
  if (!list.length) return null;
  const r = await coordinate(env, 'delivery', { entries: list });
  if (r && r.ok && Array.isArray(r.items)) {
    return { items: r.items, lastAlertAt: Number(r.lastAlertAt) || 0 };
  }
  const log = await readDeliveryLog(env);
  for (const e of list) log.items.unshift(e);
  log.items = log.items.slice(0, DELIVERY_MAX);
  await writeDeliveryLog(env, log);
  return log;
}

// ==================== 富文本消息渲染（v1.7，安全白名单） ====================
// 设计：escape-then-allowlist（先转义再放行）。
//   1) 先把整个内容做 HTML 转义——所有 < > & " ' 都变成实体；
//   2) 再把「转义后的白名单标签」还原成真标签。
// 任何不在白名单里的标签（script/iframe/img/svg/...）和**所有属性**都保持转义状态、
// 以纯文本显示——从根上杜绝 XSS，不依赖黑名单枚举，"onerror=" 之类注入天然无效。
// a 是唯一带属性的例外：只还原 href，协议必须是 http/https/mailto，其他写法一律
// 丢弃；同时强制 target="_blank" rel="noopener noreferrer" 防 tab 劫持。
// 纯文本消息（不含任何 HTML 标签）由前端用 pre-wrap 原样保留换行，两条链路展示一致。

const RICH_ALLOWED_TAGS = [
  'b', 'strong', 'i', 'em', 'u', 's', 'del', 'ins', 'mark', 'small', 'sub', 'sup',
  'code', 'pre', 'br', 'hr',
  'p', 'div', 'span', 'blockquote',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'ul', 'ol', 'li', 'a',
];

/** 服务端版 HTML 转义（与前端 esc() 规则一致，保证往返无损） */
function escapeHtmlText(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function sanitizeRichHtml(content) {
  // 1) 全量转义（null/undefined 容错为空串）
  let out = escapeHtmlText(content == null ? '' : content);
  // 2) 还原白名单标签。转义后标签形如 &lt;div class=&quot;x&quot;&gt;；
  //    原文中的真实 < > 已全部转义，非贪婪匹配到第一个 &gt; 边界可靠。
  out = out.replace(/&lt;(\/?)([a-zA-Z][a-zA-Z0-9]*)([\s\S]*?)\/?&gt;/g, (m, slash, tag, attrs) => {
    tag = tag.toLowerCase();
    if (RICH_ALLOWED_TAGS.indexOf(tag) === -1) return m; // 不在白名单 → 保持转义显示
    if (slash) return '</' + tag + '>';                  // 闭合标签：属性无意义，直接还原
    if (tag === 'br') return '<br>';
    if (tag === 'hr') return '<hr>';
    if (tag === 'a') {
      // 仅提取 href 属性（引号转义后是 &quot; / &#39;，用反向引用保证配对）
      const href = /href\s*=\s*(&quot;|&#39;)([\s\S]*?)\1/i.exec(attrs);
      if (!href) return '<a>';
      const value = href[2].trim();
      // 协议白名单：javascript:/data:/vbscript: 等危险协议一律丢弃，
      // 不做实体解码——实体形态的绕过（&#106;avascript:）同样不匹配、同样被丢弃
      if (!/^(https?:\/\/|mailto:)/i.test(value)) return '<a>';
      // value 保持转义状态输出（&amp; 等实体由浏览器自行解码），不引入二次解码风险
      return '<a href="' + value + '" target="_blank" rel="noopener noreferrer">';
    }
    return '<' + tag + '>'; // 其余白名单标签：属性全部丢弃
  });
  return out;
}

/** 剥离全部标签取纯文本（折叠摘要预览用；< 后必须跟字母/斜杠/! 才视为标签，避免误伤 "a < b"） */
function stripTagsText(content, maxLen = 220) {
  let s = String(content || '');
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<\/(p|div|blockquote|pre|h[1-6]|li|tr|ul|ol)>/gi, '\n');
  s = s.replace(/<[a-zA-Z/!][^>]*>/g, '');
  s = s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return s.slice(0, maxLen);
}

/** HTML → 企微 markdown：加粗/斜体/行内代码/链接/换行转换，其余标签剥离后解码实体 */
function htmlToMarkdown(content) {
  let s = String(content || '');
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<\/(p|div|blockquote|pre|h[1-6]|li|tr|ul|ol)>/gi, '\n');
  s = s.replace(/<(strong|b)>/gi, '**').replace(/<\/(strong|b)>/gi, '**');
  s = s.replace(/<(em|i)>/gi, '*').replace(/<\/(em|i)>/gi, '*');
  s = s.replace(/<code>/gi, '`').replace(/<\/code>/gi, '`');
  s = s.replace(/<a\s[^>]*href\s*=\s*["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi, (m, href, text) => {
    const safe = /^(https?:\/\/|mailto:)/i.test(href) ? href : '';
    const label = text.replace(/<[^>]*>/g, '');
    return safe ? '[' + label + '](' + safe + ')' : label;
  });
  s = s.replace(/<[a-zA-Z/!][^>]*>/g, '');
  s = s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  return s;
}

/** 判定内容是否含 HTML 标签（决定前端 rich / text 两种渲染模式） */
function looksLikeHtml(content) {
  return /<\s*\/?\s*[a-zA-Z][^>]*>/.test(String(content || ''));
}

/** 为 API 输出附加渲染字段（只加字段不改存储，旧客户端与新字段互不影响） */
function decorateMessage(m) {
  if (!m || typeof m !== 'object') return m;
  const content = String(m.content || '');
  return Object.assign({}, m, {
    isRich: looksLikeHtml(content),
    contentHtml: sanitizeRichHtml(content),
    previewText: stripTagsText(content),
  });
}

/**
 * 保存一条消息。v3.6.6：落库后 bumpVersion 时同步把总数缓存 +1。
 * v3.7.9：key 追加全局单调序号（seq）。KV list 按 key 字典序返回，
 * 倒序时间戳只精确到毫秒，同毫秒并发消息原本靠随机 ID 排序（会乱序）；
 * 序号把同一毫秒内的到达顺序固定下来，且每条消息仍是独立 key，互不覆盖。
 * TTL 边界沿用 90 天默认（1～365 可配），保持原有行为不变。
 */
async function saveMessage(env, input, seq) {
  const id = generateId();
  const now = Date.now();
  const order = Number.isFinite(seq) && seq > 0 ? Math.floor(seq) : 0;
  const key = `${PREFIX}${String(MAX_TIMESTAMP - now).padStart(16, '0')}-` +
    `${String(order).padStart(12, '0')}-${id}`;
  const message = {
    id,
    title: String(input.title || '').slice(0, 200),
    content: String(input.content || '').slice(0, 20000),
    type: input.type || 'text',
    source: String(input.source || '').slice(0, 100),
    timestamp: now,
  };
  // 历史消息自动过期，防止免费版 KV 1GB 上限被长期累积的消息占满。
  // 默认 90 天，可通过 MESSAGE_TTL_DAYS 变量调整（1～365 天）。
  const ttlDays = clampInt((env && env.MESSAGE_TTL_DAYS) || 90, 90, 1, 365);
  await env.NOTIFICATIONS.put(key, JSON.stringify(message), {
    metadata: { id: message.id, timestamp: message.timestamp },
    expirationTtl: ttlDays * 86400,
  });
  await bumpVersion(env, +1);
  return message;
}

/**
 * 按消息 ID 找到 KV key（key 内嵌 id，避免逐条 getValue 消耗读额度）。
 * v3.6.6：改用共享迭代器；命中即提前终止遍历，非法 id 直接返回 null。
 */
async function findMessageKey(env, id) {
  const target = String(id || '');
  if (!target || !/^[A-Za-z0-9-]{1,40}$/.test(target)) return null;
  let found = null;
  await iteratePrefix(env, PREFIX, (name) => {
    if (name.endsWith('-' + target)) {
      found = name;
      return true; // 终止遍历
    }
  });
  return found;
}

/** 删除单条消息；返回是否命中。v3.6.6：命中删除后总数缓存 -1 */
async function deleteMessage(env, id) {
  const key = await findMessageKey(env, id);
  if (!key) return false;
  await env.NOTIFICATIONS.delete(key);
  await bumpVersion(env, -1);
  return true;
}

/**
 * 分页读取消息（最新在前）。
 * v3.6.6：limit/offset 统一走 clampLimit/clampOffset；keys 非数组防御；
 * offset+limit 受 KV_SCAN_LIMIT 约束，超出部分安全截断而非报错。
 */
async function listMessages(env, limit = LIST_DEFAULT_LIMIT, offset = 0) {
  const safeLimit = clampLimit(limit);
  const safeOffset = clampOffset(offset);
  // KV list 单次上限 1000；offset+limit 超过上限时把 limit 收敛到可读取范围，
  // 保证边界请求（如 offset=1000&limit=200）不越界、不抛错。
  const scanLimit = Math.min(safeLimit + safeOffset, KV_SCAN_LIMIT);
  const result = await env.NOTIFICATIONS.list({ prefix: PREFIX, limit: scanLimit });
  const allKeys = Array.isArray(result && result.keys) ? result.keys : [];
  const keys = allKeys.slice(safeOffset, safeOffset + safeLimit);
  const messages = await Promise.all(
    keys.map(async (key) => {
      try {
        const raw = await env.NOTIFICATIONS.get(key.name);
        return raw ? JSON.parse(raw) : null;
      } catch {
        return null;
      }
    })
  );
  return messages.filter(Boolean);
}

/** 清空全部消息。v3.6.6：复用共享迭代器，删除后总数缓存直接置 0 */
async function clearMessages(env) {
  let deleted = 0;
  const batch = [];
  await iteratePrefix(env, PREFIX, (name) => {
    batch.push(name);
    if (batch.length >= KV_SCAN_LIMIT) return true; // 单批上限，防御性
  });
  if (batch.length) {
    await Promise.all(batch.map((name) => env.NOTIFICATIONS.delete(name)));
    deleted = batch.length;
  }
  if (deleted > 0) await bumpVersion(env, null, 0);
  return deleted;
}

/**
 * v3.7.0：按来源分类清空消息。先列出全部键，逐条读取后只删 source 匹配的消息。
 * 只在用户显式点击某个来源的「清空」时调用，频率低；删除成功后总数缓存按条数递减。
 * @param {object} env Worker 环境
 * @param {string} source 来源名（缺省视为 api）
 */
async function clearMessagesBySource(env, source) {
  const target = String(source == null ? '' : source).slice(0, 80);
  if (!target) return 0;
  const names = [];
  await iteratePrefix(env, PREFIX, (name) => { names.push(name); });
  let deleted = 0;
  for (let i = 0; i < names.length; i += KV_SCAN_LIMIT) {
    const batch = names.slice(i, i + KV_SCAN_LIMIT);
    const hits = await Promise.all(batch.map(async (name) => {
      try {
        const raw = await env.NOTIFICATIONS.get(name);
        if (!raw) return null;
        const m = JSON.parse(raw);
        return String((m && m.source) || 'api') === target ? name : null;
      } catch (_) { return null; }
    }));
    const victims = hits.filter(Boolean);
    if (victims.length) {
      await Promise.all(victims.map((name) => env.NOTIFICATIONS.delete(name)));
      deleted += victims.length;
    }
  }
  if (deleted > 0) await bumpVersion(env, -deleted);
  return deleted;
}

/**
 * 统计消息总数。
 * v3.6.6 两级策略：
 *   1) 先读 COUNT_CACHE_KEY 缓存（1 次 get），命中且新鲜 → 直接返回，零 list；
 *   2) 缓存缺失/过期/损坏 → 用共享迭代器全量 list 重算，并写回缓存供后续复用。
 * 这样面板版本变化后的那次拉取省掉一次整表 list；TTL 自然过期造成的漂移
 * 最多滞后 COUNT_CACHE_TTL（6h）后自愈，不影响业务正确性。
 */
async function countMessages(env) {
  const cached = await readCountCache(env);
  if (cached != null) return cached;
  let total = 0;
  await iteratePrefix(env, PREFIX, () => { total++; });
  await writeCountCache(env, total);
  return total;
}

// ============================== L6 多租户准备 ==============================
// 租户注册表存在账号级 KV（不经 scopeEnv 包装）；租户自己的消息/配置/审计
// 全部通过 scopeEnv 加 `t:<id>:` 前缀，做到数据、密钥、配额三层隔离。
const TENANT_ID_RE = /^[a-z0-9][a-z0-9_-]{1,31}$/;

function normalizeTenant(input, existing) {
  const src = Object.assign({}, existing || {}, input || {});
  const id = String(src.id || '').trim().toLowerCase();
  if (!TENANT_ID_RE.test(id)) throw new Error('租户 ID 需为 2-32 位小写字母、数字、下划线或短横线');
  const out = {
    id,
    name: String(src.name || id).slice(0, 60),
    sendKey: src.sendKey == null ? '' : String(src.sendKey).slice(0, 200),
    readToken: src.readToken == null ? '' : String(src.readToken).slice(0, 200),
    enabled: src.enabled !== false,
    dailyQuota: Math.max(1, Math.min(100000, Number(src.dailyQuota || 200) || 200)),
    plan: String(src.plan || 'free').slice(0, 40),
    status: String(src.status || 'active').slice(0, 40),
    createdAt: existing && existing.createdAt ? existing.createdAt : Date.now(),
  };
  return out;
}

function publicTenant(t, used) {
  return {
    id: t.id, name: t.name, enabled: t.enabled, dailyQuota: t.dailyQuota,
    plan: t.plan, status: t.status, createdAt: t.createdAt,
    sendKeySet: Boolean(t.sendKey), readTokenSet: Boolean(t.readToken),
    usedToday: used || 0,
  };
}

async function readTenants(env) {
  try {
    const raw = await env.NOTIFICATIONS.get(TENANTS_KEY);
    const v = raw ? JSON.parse(raw) : null;
    return v && Array.isArray(v.items) ? v.items : [];
  } catch (_) { return []; }
}

async function writeTenants(env, items) {
  await env.NOTIFICATIONS.put(TENANTS_KEY, JSON.stringify({ items }));
  await bumpVersion(env);
}

function tenantPrefix(id) {
  return id && id !== 'default' ? 't:' + id + ':' : '';
}

/** 生成租户作用域 env：KV 键加前缀，SEND_TOKEN / READ_TOKEN 替换为租户自己的密钥。 */
function scopeEnv(env, tenantId, tenant) {
  const prefix = tenantPrefix(tenantId);
  const base = env.NOTIFICATIONS;
  const scoped = Object.assign({}, env);
  scoped.__raw = env;
  scoped.TENANT_ID = tenantId || '';
  if (!prefix) return scoped;
  scoped.NOTIFICATIONS = {
    async get(k, o) { return base.get(prefix + k, o); },
    async put(k, v, o) { return base.put(prefix + k, v, o); },
    async delete(k) { return base.delete(prefix + k); },
    async list(o) {
      const opt = Object.assign({}, o || {});
      opt.prefix = prefix + (opt.prefix || '');
      const r = await base.list(opt);
      return Object.assign({}, r, {
        keys: (r.keys || []).map((k) => Object.assign({}, k, {
          name: k.name.indexOf(prefix) === 0 ? k.name.slice(prefix.length) : k.name,
        })),
      });
    },
  };
  if (tenant) {
    if (tenant.sendKey) scoped.SEND_TOKEN = tenant.sendKey;
    if (tenant.readToken) scoped.READ_TOKEN = tenant.readToken;
  }
  return scoped;
}

function quotaKey(tenantId, ts) {
  const day = new Date(Number(ts) + 8 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, '');
  return TENANT_QUOTA_PREFIX + tenantId + ':' + day;
}

async function tenantQuotaUsage(env, tenantId) {
  if (!tenantId || tenantId === 'default') return 0;
  const raw = await (env.__raw || env).NOTIFICATIONS.get(quotaKey(tenantId, Date.now()));
  return Math.max(0, Number(raw || 0) || 0);
}

/** 发送前调用：租户校验 + 日配额计数（TTL 48h，跨天后自然归零）。 */
async function checkTenantQuota(env) {
  const id = env.TENANT_ID || '';
  if (!id || id === 'default') return null;
  const base = env.__raw || env;
  const tenants = await readTenants(base);
  const t = tenants.find((x) => x.id === id);
  if (!t || !t.enabled || t.status !== 'active') {
    return json({ ok: false, error: '租户未启用或已停用' }, 403);
  }
  const used = await tenantQuotaUsage(env, id);
  if (used >= t.dailyQuota) {
    return json({ ok: false, error: '租户当日发送配额已用完', quota: t.dailyQuota, used }, 429);
  }
  await base.NOTIFICATIONS.put(quotaKey(id, Date.now()), String(used + 1), { expirationTtl: 172800 });
  return null;
}

async function resolveTenantContext(env, request, url) {
  const raw = String(request.headers.get('X-Tenant-ID') || url.searchParams.get('tenant') || '').trim().toLowerCase();
  if (!raw || raw === 'default') return { env, tenantId: '', tenant: null, error: null };
  if (!TENANT_ID_RE.test(raw)) {
    return { env, tenantId: raw, tenant: null, error: json({ ok: false, error: 'invalid tenant id' }, 400) };
  }
  const list = await readTenants(env);
  const found = list.find((x) => x.id === raw);
  if (!found) return { env, tenantId: raw, tenant: null, error: json({ ok: false, error: '未知租户' }, 404) };
  if (!found.enabled || found.status !== 'active') {
    return { env, tenantId: raw, tenant: null, error: json({ ok: false, error: '租户已停用' }, 403) };
  }
  return { env: scopeEnv(env, raw, found), tenantId: raw, tenant: found, error: null };
}

// ============================== 企微推送 ==============================
/** 毫秒时间戳 → 北京时间字符串（固定 UTC+8，不依赖 Intl 时区数据） */
function fmtWecomTime(ts) {
  return new Date(Number(ts) + 8 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');
}

// ---- 投递可观测性：单 KV key 环形缓冲（省免费写额度）+ 失败告警 ----
const DELIVERY_KEY = 'meta:delivery';
const DELIVERY_MAX = 30;
const ALERT_THRESHOLD = 3;          // 连续失败 N 次触发告警
const ALERT_COOLDOWN_MS = 10 * 60 * 1000; // 告警静默窗口，防刷屏

/** 错误脱敏：去掉完整 URL、query key/token、控制字符，绝不让 Webhook key 进日志或 KV */
function sanitizePushError(err) {
  let s = err == null ? '' : (typeof err === 'string' ? err : (err.message || String(err)));
  s = s.replace(/https?:\/\/[^\s"'<>]+/gi, '[url]')
       .replace(/([?&](?:key|token|sendkey|access_token)=)[^&\s"']+/gi, '$1***')
       .replace(/[\u0000-\u001f\u007f]/g, ' ');
  return s.slice(0, 240) || 'unknown error';
}

/** 读投递日志；任何异常都退化为空，绝不影响主流程 */
async function readDeliveryLog(env) {
  try {
    const raw = await env.NOTIFICATIONS.get(DELIVERY_KEY);
    if (!raw) return { items: [], lastAlertAt: 0 };
    const v = JSON.parse(raw);
    if (!v || !Array.isArray(v.items)) return { items: [], lastAlertAt: 0 };
    return { items: v.items.slice(0, DELIVERY_MAX), lastAlertAt: Number(v.lastAlertAt) || 0 };
  } catch (_) {
    return { items: [], lastAlertAt: 0 };
  }
}

async function writeDeliveryLog(env, log) {
  try {
    await env.NOTIFICATIONS.put(DELIVERY_KEY, JSON.stringify({
      items: (log.items || []).slice(0, DELIVERY_MAX),
      lastAlertAt: Number(log.lastAlertAt) || 0,
    }));
  } catch (e) {
    console.warn('[notify] delivery log write failed:', e && e.message ? e.message : e);
  }
}

async function recordDelivery(env, entry) {
  const log = await readDeliveryLog(env);
  log.items.unshift(entry);
  log.items = log.items.slice(0, DELIVERY_MAX);
  await writeDeliveryLog(env, log);
  return log;
}

/** 从最新一条往前数连续失败次数 */
function consecutiveFailures(items) {
  let n = 0;
  for (const it of items || []) {
    if (it && it.ok === false) n++;
    else break;
  }
  return n;
}

/**
 * 连续失败达到阈值且过了静默窗口时，写一条系统告警消息到通知中心。
 * 关键：告警直接 saveMessage，不经过 pushToWecom —— 天然防环（告警不会再触发告警）。
 */
async function maybeAlertWecom(env, log, watchedItems) {
  const fails = consecutiveFailures(watchedItems || log.items);
  if (fails < ALERT_THRESHOLD) return;
  const now = Date.now();
  if (log.lastAlertAt && now - log.lastAlertAt < ALERT_COOLDOWN_MS) return;
  const lastErr = ((log.items || []).find((x) => x && x.error) || {}).error || 'unknown error';
  log.lastAlertAt = now;
  await writeDeliveryLog(env, log); // 先落告警时间，防并发重复告警
  try {
    await saveMessage(env, {
      title: '⚠️ 企微推送失败告警',
      content: '连续 ' + fails + ' 次推送失败。最近错误：' + lastErr +
        '。请检查「通知渠道」中的企微 Webhook、群机器人是否有效、是否被限流（群机器人约 20 条/分钟）。' +
        '本告警直接进入通知中心，不会再次触发推送。',
      type: 'text',
      source: 'system/alert',
    });
    console.warn('[notify] wecom failure alert sent, consecutive=' + fails);
  } catch (e) {
    console.warn('[notify] wecom failure alert failed:', e && e.message ? e.message : e);
  }
}

/** 供 /api/status 使用的投递摘要（已鉴权端点，字段均已脱敏） */
async function readDeliverySummary(env) {
  const log = await readDeliveryLog(env);
  const items = log.items || [];
  const last = items[0] || null;
  const lastOk = items.find((x) => x && x.ok === true) || null;
  return {
    lastAt: last ? last.ts : 0,
    lastOkAt: lastOk ? lastOk.ts : 0,
    lastError: last && last.ok === false ? (last.error || '') : '',
    consecutiveFailures: consecutiveFailures(items),
    recentFailures: items.filter((x) => x && x.ok === false).length,
    sampled: items.length,
    recent: items.slice(0, 10).map((x) => ({
      ts: x.ts, ok: x.ok, source: x.source || '', error: x.error || '',
    })),
  };
}

/**
 * 统一渠道发送接口（C1）。所有渠道返回同构结果：
 *   { id, name, configured, ok, skipped?, error?, ms? }
 * 新增渠道只需在这里加一个分支 + 在 CHANNEL_IDS 注册，核心流程无需改动。
 */
async function sendChannel(channel, message, env) {
  const id = channel.id;
  const name = channel.name || CHANNEL_NAMES[id] || id;
  const webhook = String(channel.webhook || '').trim();
  if (!webhook) return { id, name, configured: false, ok: false, skipped: true };

  // 正文先做 HTML→markdown 转换，避免群聊里出现字面 HTML 标签碎片。
  const title = stripTagsText(message.title || '', 100) || '（无标题）';
  const body = htmlToMarkdown(message.content).slice(0, 1000);
  const meta = String(message.source || 'api').slice(0, 60) + ' · ' + fmtWecomTime(message.timestamp || Date.now());

  let payload;
  if (id === 'wecom') {
    payload = {
      msgtype: 'markdown',
      markdown: { content: '**' + title + '**' + (body ? '\n' + body : '') + '\n> ' + meta },
    };
  } else if (id === 'dingtalk') {
    // 钉钉 markdown 不支持 '>' 引用块，元信息改为普通行；title 为 markdown 类型必填字段。
    payload = {
      msgtype: 'markdown',
      markdown: { title: title.slice(0, 80), text: '### ' + title + '\n\n' + body + '\n\n' + meta },
    };
  } else if (id === 'feishu') {
    // 飞书自定义机器人：交互式卡片，视觉层级优于纯文本。
    payload = {
      msg_type: 'interactive',
      card: {
        config: { wide_screen_mode: true },
        header: { title: { tag: 'plain_text', content: title.slice(0, 100) }, template: 'blue' },
        elements: [
          { tag: 'div', text: { tag: 'lark_md', content: body || '（无正文）' } },
          { tag: 'hr' },
          { tag: 'note', elements: [{ tag: 'plain_text', content: meta }] },
        ],
      },
    };
  } else {
    return { id, name, configured: false, ok: false, error: 'unsupported channel' };
  }

  let result;
  try {
    const res = await fetch(webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000), redirect: 'manual',
    });
    let p = {};
    try { p = await res.json(); } catch (_) { /* 部分机器人异常时返回非 JSON */ }
    const ok = res.ok && (id === 'feishu' ? (p.code === 0 || p.StatusCode === 0) : p.errcode === 0);
    result = ok
      ? { id, name, configured: true, ok: true }
      : { id, name, configured: true, ok: false, error: sanitizePushError(p.errmsg || p.msg || ('HTTP ' + res.status)) };
  } catch (err) {
    result = { id, name, configured: true, ok: false, error: sanitizePushError(err) };
  }
  return result;
}

/**
 * 分发到所有已启用且已配置的渠道（C1/C4/C6）。
 * - 静默时段内只跳过外发渠道，消息仍正常落库；
 * - 各渠道并行发送，单个失败不影响其他渠道；
 * - 统一写入脱敏投递日志，企微连续失败时触发系统告警（防环）。
 * 返回 { channels, wecom, silenced }，其中 wecom 保持旧结构向后兼容。
 */
async function dispatchChannels(env, message) {
  const configs = await readChannelConfigs(env);
  const settings = await readSettings(env);
  const silenced = isQuietNow(settings);
  const quietIds = settings.quietChannels || [];
  const targets = configs.filter((c) => c.enabled !== false && c.webhook && (!silenced || quietIds.indexOf(c.id) < 0));
  const skippedOf = (c) => ({
    id: c.id,
    name: c.name || CHANNEL_NAMES[c.id] || c.id,
    configured: false,
    ok: false,
    skipped: true,
    silenced: silenced && quietIds.indexOf(c.id) >= 0,
  });

  if (!targets.length) {
    return {
      channels: configs.map(skippedOf),
      wecom: Object.assign(skippedOf(configs.find((c) => c.id === 'wecom') || { id: 'wecom' }), { silenced }),
      silenced,
    };
  }

  const results = await Promise.all(targets.map(async (c) => {
    const t0 = Date.now();
    const r = await sendChannel(c, message, env);
    r.ms = Date.now() - t0;
    return r;
  }));

  try {
    const entries = results.map((r) => ({
      ts: Date.now(),
      ms: r.ms || 0,
      ok: r.ok,
      channel: r.id,
      source: String((message && message.source) || 'api').slice(0, 60),
      eventId: String((message && message.id) || ''),
      error: r.ok ? '' : String(r.error || '').slice(0, 240),
    }));
    // v3.7.9：并发推送时走 DO 串行追加，避免两个请求读到同一份日志后互相覆盖。
    const log = await appendDeliveryEntries(env, entries);
    const wecom = results.find((r) => r.id === 'wecom');
    if (wecom && wecom.ok === false && log) {
      // 只看企微记录，避免其他渠道失败误触发企微告警
      const wecomItems = log.items.filter((x) => !x.channel || x.channel === 'wecom');
      await maybeAlertWecom(env, log, wecomItems);
    }
  } catch (e) {
    console.warn('[notify] delivery bookkeeping failed:', e && e.message ? e.message : e);
  }

  return {
    channels: configs.map((c) => results.find((r) => r.id === c.id) || skippedOf(c)),
    wecom: results.find((r) => r.id === 'wecom') || skippedOf({ id: 'wecom', name: '企微' }),
    silenced,
  };
}

/**
 * v2.3 直达渠道发送：把消息推到个人（Bark / PushDeer / Telegram / 企微应用 / 自定义 Webhook）。
 * 与群机器人 sendChannel 解耦；所有请求都走 HTTPS + 8s 超时，错误一律脱敏。
 */
async function sendReach(target, message, env) {
  const id = String(target.id || '').slice(0, 40);
  const name = target.name || REACH_NAMES[target.type] || target.type;
  const type = target.type;
  const title = stripTagsText(message.title || '', 100) || '（无标题）';
  const body = htmlToMarkdown(message.content).slice(0, 1000);
  const fail = (error) => ({ id, name, type, ok: false, error: sanitizePushError(error) });
  try {
    let res;
    let p = {};
    if (type === 'bark') {
      // Bark：POST https://api.day.app/<key>  JSON {title, body, group}
      res = await fetch(target.url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, body: body || title, group: 'cloudflare-notify' }),
        signal: AbortSignal.timeout(8000), redirect: 'manual',
      });
      try { p = await res.json(); } catch (_) { /* 部分实现返回非 JSON */ }
    } else if (type === 'pushdeer') {
      // PushDeer：POST {pushkey, text, desp}
      res = await fetch(target.url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pushkey: target.token, text: title, desp: body || title }),
        signal: AbortSignal.timeout(8000), redirect: 'manual',
      });
      try { p = await res.json(); } catch (_) { /* ignore */ }
    } else if (type === 'telegram') {
      // Telegram Bot API：URL 内嵌 token，错误里必须脱敏（sanitizePushError 会抹掉 URL）
      const url = 'https://api.telegram.org/bot' + encodeURIComponent(target.token) + '/sendMessage';
      res = await fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: target.target, text: title + (body ? '\n' + body : ''), disable_web_page_preview: true }),
        signal: AbortSignal.timeout(8000), redirect: 'manual',
      });
      try { p = await res.json(); } catch (_) { /* ignore */ }
    } else if (type === 'wecomapp') {
      // 企微应用消息：两步（取 access_token → 发 text 消息），可送达微信插件/企微 App。
      const tokenUrl = 'https://qyapi.weixin.qq.com/cgi-bin/gettoken?corpid=' +
        encodeURIComponent(target.account) + '&corpsecret=' + encodeURIComponent(target.token);
      const tRes = await fetch(tokenUrl, { signal: AbortSignal.timeout(8000) });
      let tBody = {};
      try { tBody = await tRes.json(); } catch (_) { /* ignore */ }
      if (!tRes.ok || tBody.errcode !== 0 || !tBody.access_token) {
        return fail('获取 access_token 失败：' + (tBody.errmsg || ('HTTP ' + tRes.status)));
      }
      res = await fetch('https://qyapi.weixin.qq.com/cgi-bin/message/send?access_token=' +
        encodeURIComponent(tBody.access_token), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          touser: target.target, msgtype: 'text',
          agentid: Number(target.agentId) || 0,
          text: { content: title + (body ? '\n' + body : '') },
        }),
        signal: AbortSignal.timeout(8000), redirect: 'manual',
      });
      try { p = await res.json(); } catch (_) { /* ignore */ }
    } else if (type === 'custom') {
      // 自定义 Webhook：统一 JSON 结构，兼容方糖 / 钉钉 / 自定义下游。
      res = await fetch(target.url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, content: body, desp: body, source: String(message.source || 'api'), timestamp: message.timestamp || Date.now() }),
        signal: AbortSignal.timeout(8000), redirect: 'manual',
      });
      try { p = await res.json(); } catch (_) { /* ignore */ }
    } else {
      return { id, name, type, ok: false, error: 'unsupported reach type' };
    }
    const ok = res.ok && (
      type === 'custom' ? true
        : type === 'bark' ? (p.code === 0 || p.status === 200 || p.code == null)
          : type === 'pushdeer' ? p.code === 0
            : type === 'telegram' ? p.ok === true
              : p.errcode === 0 // wecomapp
    );
    return ok
      ? { id, name, type, ok: true }
      : fail(p.errmsg || p.msg || p.description || p.message || ('HTTP ' + res.status));
  } catch (err) {
    return fail(err);
  }
}

/** 分发到所有已启用的直达目标；静默时段跳过；写投递日志（channel=reach:<id>）。 */
async function dispatchReach(env, message) {
  const targets = await readReachTargets(env);
  const active = targets.filter((t) => t.enabled !== false && (t.url || t.token));
  if (!active.length) return [];
  const settings = await readSettings(env);
  if (isQuietNow(settings)) {
    return active.map((t) => ({
      id: t.id, name: t.name, type: t.type, configured: true,
      ok: false, skipped: true, silenced: true,
    }));
  }
  const results = await Promise.all(active.map(async (t) => {
    const t0 = Date.now();
    const r = await sendReach(t, message, env);
    r.ms = Date.now() - t0;
    return r;
  }));
  try {
    // v3.7.9：与群机器人日志共用 DO 串行追加，并发时不再互相覆盖
    await appendDeliveryEntries(env, results.map((r) => ({
      ts: Date.now(), ms: r.ms || 0, ok: r.ok,
      channel: 'reach:' + r.id, source: String((message && message.source) || 'api').slice(0, 60),
      eventId: String((message && message.id) || ''),
      error: r.ok ? '' : String(r.error || '').slice(0, 240),
    })));
  } catch (e) {
    console.warn('[notify] reach bookkeeping failed:', e && e.message ? e.message : e);
  }
  return results;
}

/** 兼容旧调用方（RouterHook DO / 测试端点）：仍返回旧的 wecom 结构 */
async function pushToWecom(env, message) {
  const result = await dispatchChannels(env, message);
  return result.wecom;
}

// ============================== RouterHook 兼容模块 ==============================
// 说明：字段以 RouterHook 实际源码（sdlyfjx/rogsoft RouterHook 分支）为准。
// 普通事件靠 body.msgTYPE 识别；虚拟传感器 body 无 msgTYPE，只能靠 URL 路径事件名识别。
// 所有内容最终都会经过 decorateMessage → sanitizeRichHtml 白名单消毒后再进 innerHTML，
// 因此这里拼接的白名单标签（h3/div/hr/pre/code）会被保留，其它一切内容（含注入）会被转义为文本。

const RH_MAX_JSON_CHARS = 12000;
const RH_EVENT_TITLE = {
  manuINFO: '手动状态报告',
  cronINFO: '定时状态报告',
  ifUP: '网络重拨通知',
  newDHCP: '新设备上线',
};
const RH_SENSOR_NAME = {
  rh_load: '系统负载',
  rh_mem_free: '空闲内存',
  rh_swap_free: '空闲 SWAP',
  rh_cpu_temp: 'CPU 温度',
  rh_24g_temp: '2.4G 温度',
  rh_5g1_temp: '5G-1 温度',
  rh_dev: '聚合设备在线状态',
};

/** 安全文本化：null/undefined/空串返回空；对象转 JSON；布尔转 true/false */
function rhText(v, fallback) {
  if (v === undefined || v === null || v === '') return fallback == null ? '' : String(fallback);
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'object') {
    try { return JSON.stringify(v); } catch (_) { return ''; }
  }
  return String(v);
}

/** 设备标识规范化：保留原始名称用于展示，同时生成安全 key（仅字母数字_-.） */
function rhDeviceKey(raw) {
  const s = rhText(raw, '').trim() || 'Router';
  const safe = s.replace(/[^A-Za-z0-9._-]/g, '_').replace(/_+/g, '_').slice(0, 64);
  return { display: s.slice(0, 80), key: safe || 'Router' };
}

/** 解析设备标识：URL device 参数优先 → sysINFO.routerNAME → 默认 Router */
function rhResolveDevice(event, body, url) {
  const fromUrl = url.searchParams.get('device');
  const fromBody = body && body.sysINFO ? body.sysINFO.routerNAME : null;
  return rhDeviceKey(fromUrl || fromBody || 'Router');
}

function rhLine(label, value) {
  const s = rhText(value);
  return s ? '<div>' + label + '：' + s + '</div>' : '';
}

function rhSection(title, lines) {
  const body = lines.filter(Boolean).join('');
  return body ? '<h3>【' + title + '】</h3>' + body : '';
}

/** 完整原始 JSON：缩进展示，超长截断；内容交给 sanitizeRichHtml 统一消毒 */
function rhRawJson(obj) {
  let s;
  try { s = JSON.stringify(obj, null, 2); } catch (_) { s = rhText(obj); }
  if (!s) return '';
  if (s.length > RH_MAX_JSON_CHARS) s = s.slice(0, RH_MAX_JSON_CHARS) + '\n…（原始 JSON 过长，已截断）';
  return '<hr><h3>【完整原始 JSON】</h3><pre><code>' + s + '</code></pre>';
}

/** WAN / netSTATE 数组（兼容多 WAN） */
function rhWanLines(wans) {
  const arr = Array.isArray(wans) ? wans : (wans ? [wans] : []);
  const out = [];
  arr.forEach((w, i) => {
    if (!w || typeof w !== 'object') return;
    const tag = arr.length > 1 ? 'WAN' + i : 'WAN';
    if (rhText(w.proto)) out.push(rhLine(tag + ' 连接协议', w.proto));
    if (rhText(w.pubIPv4)) out.push(rhLine(tag + ' 公网 IPv4', w.pubIPv4));
    if (rhText(w.pubIPv6)) out.push(rhLine(tag + ' 公网 IPv6', w.pubIPv6));
    if (rhText(w.wanIPv4)) out.push(rhLine(tag + ' WAN IPv4', w.wanIPv4));
    if (Array.isArray(w.wanDNS) && w.wanDNS.some(rhText)) out.push(rhLine(tag + ' DNS', w.wanDNS.filter(rhText).join('、')));
    if (rhText(w.wanRX)) out.push(rhLine(tag + ' 接收流量', w.wanRX));
    if (rhText(w.wanTX)) out.push(rhLine(tag + ' 发送流量', w.wanTX));
  });
  return out;
}

/** 客户端 / DHCP 租期列表 */
function rhClientLines(arr) {
  const list = Array.isArray(arr) ? arr : [];
  const out = [];
  list.forEach((c) => {
    if (!c || typeof c !== 'object') return;
    const parts = [];
    if (rhText(c.name)) parts.push('名称：' + rhText(c.name));
    if (rhText(c.ip)) parts.push('IP：' + rhText(c.ip));
    if (rhText(c.mac)) parts.push('MAC：' + rhText(c.mac));
    if (parts.length) out.push('<div>' + parts.join('　') + '</div>');
  });
  return out;
}

/** manuINFO / cronINFO 中文摘要（字段不存在不显示，不虚构数据） */
function formatRhStatus(body, device, isCron) {
  const sys = body.sysINFO && typeof body.sysINFO === 'object' ? body.sysINFO : {};
  const temp = body.tempINFO && typeof body.tempINFO === 'object' ? body.tempINFO : {};
  const net = body.netINFO && typeof body.netINFO === 'object' ? body.netINFO : {};
  const basic = [];
  basic.push(rhLine('设备名称', sys.routerNAME || device.display));
  basic.push(rhLine('当前时间', sys.routerTIME));
  basic.push(rhLine('固件版本', sys.routerFIRMWARE));
  basic.push(rhLine('工作模式', sys.routerMODE));
  basic.push(rhLine('运行时间', sys.routerUPTIME));
  if (Array.isArray(sys.routerAVGLOAD)) {
    const lbl = ['系统负载(1min)', '系统负载(5min)', '系统负载(15min)'];
    sys.routerAVGLOAD.forEach((v, i) => basic.push(rhLine(lbl[i] || ('系统负载' + i), v)));
  }
  if (sys.routerMEM && typeof sys.routerMEM === 'object') {
    const unit = rhText(sys.routerMEM.unit, '');
    basic.push(rhLine('内存全部', rhText(sys.routerMEM.all) ? rhText(sys.routerMEM.all) + unit : ''));
    basic.push(rhLine('内存空闲', rhText(sys.routerMEM.free) ? rhText(sys.routerMEM.free) + unit : ''));
  }
  if (sys.routerSWAP && typeof sys.routerSWAP === 'object') {
    basic.push(rhLine('SWAP 空闲', sys.routerSWAP.free));
    basic.push(rhLine('SWAP 全部', sys.routerSWAP.total));
  }
  if (sys.routerJFFS && typeof sys.routerJFFS === 'object') {
    basic.push(rhLine('JFFS 已用', sys.routerJFFS.used));
    basic.push(rhLine('JFFS 全部', sys.routerJFFS.total));
    basic.push(rhLine('JFFS 可用', sys.routerJFFS.available));
    basic.push(rhLine('JFFS 使用率', sys.routerJFFS.use));
  }
  const temps = [];
  const tu = rhText(temp.unit, '');
  temps.push(rhLine('CPU 温度', rhText(temp.CPU) ? rhText(temp.CPU) + tu : ''));
  temps.push(rhLine('2.4G 温度', rhText(temp['24G']) ? rhText(temp['24G']) + tu : ''));
  temps.push(rhLine('5G-1 温度', rhText(temp['5G1']) ? rhText(temp['5G1']) + tu : ''));
  temps.push(rhLine('5G-2 温度', rhText(temp['5G2']) ? rhText(temp['5G2']) + tu : ''));
  const network = rhWanLines(net.WAN);
  network.push(rhLine('DDNS', net.DDNS));
  network.push(rhLine('国内网络', net.chinaSTATUS));
  network.push(rhLine('国外网络', net.foreignSTATUS));
  network.push(rhLine('LAN IP', net.routerLANIP));
  if (net.wifiINFO && typeof net.wifiINFO === 'object') {
    Object.keys(net.wifiINFO).forEach((k) => {
      if (k === 'end') return;
      network.push(rhLine('WiFi ' + k, net.wifiINFO[k]));
    });
  }
  if (net.guestINFO && typeof net.guestINFO === 'object') {
    Object.keys(net.guestINFO).forEach((k) => {
      if (k === 'end') return;
      network.push(rhLine('访客 WiFi ' + k, net.guestINFO[k]));
    });
  }
  const usb = [];
  if (Array.isArray(body.usbINFO)) {
    body.usbINFO.forEach((u, i) => {
      if (!u || typeof u !== 'object' || !Object.keys(u).length) return;
      const tag = 'USB' + (i + 1);
      usb.push(rhLine(tag + ' 设备', u.name));
      usb.push(rhLine(tag + ' 挂载状态', u.status));
      usb.push(rhLine(tag + ' 总容量', u.total));
      usb.push(rhLine(tag + ' 已使用', u.used));
      usb.push(rhLine(tag + ' 剩余容量', u.free));
      usb.push(rhLine(tag + ' 使用率', u.use));
    });
  }
  const clients = rhClientLines(body.cliINFO);
  const dhcp = rhClientLines(body.dhcpINFO);
  const countLine = (arr, label) => (Array.isArray(arr) && arr.length ? '<div>' + label + '：' + arr.length + '</div>' : '');
  let content = rhSection('设备基本信息', basic)
    + rhSection('温度信息', temps)
    + rhSection('网络信息', network)
    + rhSection('USB 信息', usb)
    + countLine(body.cliINFO, '在线设备数量') + rhSection('在线客户端', clients)
    + countLine(body.dhcpINFO, 'DHCP 租期设备数量') + rhSection('DHCP 租期列表', dhcp)
    + rhRawJson(body);
  return {
    title: device.display + ' · ' + (isCron ? '定时状态报告' : '手动状态报告'),
    content,
    source: 'RouterHook',
    isSensor: false,
  };
}

/** ifUP 网络重拨（兼容 netSTATE 多 WAN 数组） */
function formatRhIfUp(body, device) {
  const lines = [];
  lines.push(rhLine('重拨时间', body.rebootTIME));
  lines.push(rhLine('路由器运行时间', body.upTIME || body.value1));
  const network = rhWanLines(body.netSTATE);
  let content = rhSection('网络重拨', lines) + rhSection('网络状态', network) + rhRawJson(body);
  return { title: device.display + ' · 网络重拨通知', content, source: 'RouterHook', isSensor: false };
}

/** newDHCP 新设备上线 */
function formatRhNewDhcp(body, device) {
  const lines = [];
  lines.push(rhLine('新设备名称', body.cliNAME || body.value1));
  lines.push(rhLine('设备 IP', body.cliIP || body.value2));
  lines.push(rhLine('设备 MAC', body.cliMAC || body.value3));
  lines.push(rhLine('上线时间', body.upTIME));
  lines.push(rhLine('DHCP 到期时间', body.expTIME));
  let content = rhSection('新设备上线', lines);
  if (Array.isArray(body.cliLISTS) && body.cliLISTS.length) {
    content += '<div>当前 DHCP 租期内设备数量：' + body.cliLISTS.length + '</div>'
      + rhSection('DHCP 租期列表', rhClientLines(body.cliLISTS));
  }
  content += rhRawJson(body);
  return { title: device.display + ' · 新设备上线', content, source: 'RouterHook', isSensor: false };
}

/** 未知普通事件：通用接收，不丢弃有效数据 */
function formatRhUnknown(event, body, device) {
  const content = '<div>收到 RouterHook 事件：' + event + '</div>' + rhRawJson(body);
  return { title: device.display + ' · ' + event, content, source: 'RouterHook', isSensor: false };
}

/**
 * 解析传感器字段（供单条降级与 DO 聚合共用）。
 * 状态：state 优先 → value1；单位：attributes.unit_of_measurement → value2；名称：friendly_name → value3 → 事件映射。
 * ON/OFF 转为中文"在线/离线"，不当普通数值处理。
 */
function parseRhSensor(event, body) {
  const attrs = body.attributes && typeof body.attributes === 'object' ? body.attributes : {};
  let state = body.state !== undefined && body.state !== null && body.state !== '' ? body.state : body.value1;
  const rawState = rhText(state);
  const isOnOff = /^on$/i.test(rawState) || /^off$/i.test(rawState);
  const displayState = isOnOff ? (/^on$/i.test(rawState) ? '在线' : '离线') : rawState;
  const unit = rhText(attrs.unit_of_measurement) || rhText(body.value2);
  const name = rhText(attrs.friendly_name) || rhText(body.value3)
    || RH_SENSOR_NAME[event]
    || (event.indexOf('rh_dev_') === 0 ? '设备在线状态' : event);
  return {
    event,
    name,
    state, // 保留原始类型（数字/字符串/布尔），聚合比较与展示分离
    stateText: rawState,
    displayState,
    isOnOff,
    unit,
    friendlyName: rhText(attrs.friendly_name),
    raw: body,
    ts: Date.now(),
  };
}

function sensorDisplay(s) {
  return s.displayState + (s.unit ? ' ' + s.unit : '');
}

/** 传感器分组：系统状态 / 温度状态 / 设备在线状态 / 其它 */
function rhSensorGroup(s) {
  if (/_temp$/.test(s.event)) return '温度状态';
  if (s.event === 'rh_dev' || s.event.indexOf('rh_dev_') === 0) return '设备在线状态';
  if (s.event === 'rh_load' || s.event === 'rh_mem_free' || s.event === 'rh_swap_free') return '系统状态';
  return '其它传感器';
}

/** 传感器汇总正文（DO Alarm 到期时生成，供单条降级也复用） */
function formatRhSensorSummary(sensors, device, windowStart) {
  const groups = {};
  sensors.forEach((s) => {
    const g = rhSensorGroup(s);
    (groups[g] = groups[g] || []).push(s);
  });
  const order = ['系统状态', '温度状态', '设备在线状态', '其它传感器'];
  let content = '';
  order.forEach((g) => {
    const list = groups[g];
    if (!list || !list.length) return;
    const lines = list.map((s) => {
      // rh_load 有 1min/5min/15min 三种单位，用 unit 区分标签避免互相覆盖
      const label = s.event === 'rh_load' && s.unit ? '系统负载(' + s.unit + ')' : (s.friendlyName || s.name);
      return rhLine(label, sensorDisplay(s));
    });
    content += rhSection(g, lines);
  });
  if (windowStart) content += rhSection('更新时间', ['<div>聚合窗口开始：' + new Date(windowStart).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }) + '</div>']);
  const rawLines = sensors.map((s) => '<h3>【' + (s.friendlyName || s.name) + ' · 原始 JSON】</h3><pre><code>'
    + (() => { let j; try { j = JSON.stringify(s.raw, null, 2); } catch (_) { j = rhText(s.raw); } return j.length > RH_MAX_JSON_CHARS ? j.slice(0, RH_MAX_JSON_CHARS) : j; })()
    + '</code></pre>');
  content += '<hr><h3>【完整传感器 JSON】</h3>' + rawLines.join('');
  return { title: device.display + ' · 传感器状态汇总', content, source: 'RouterHook', isSensor: true };
}

/** 单条传感器降级（未绑定 DO 时使用，避免数据丢失） */
function formatRhSensorSingle(s, device) {
  return {
    title: device.display + ' · ' + s.name,
    content: rhSection('传感器状态', [rhLine(s.friendlyName || s.name, sensorDisplay(s))])
      + rhSection('更新时间', ['<div>' + new Date(s.ts).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }) + '</div>'])
      + rhRawJson(s.raw),
    source: 'RouterHook',
    isSensor: true,
  };
}

// ============================== 请求处理 ==============================
class BodyTooLargeError extends Error {}

/** 请求体解析：限制最大 256KB，避免大 body 消耗 CPU 与内存 */
async function parseBody(request) {
  const declared = Number(request.headers.get('Content-Length') || 0);
  if (declared > 262144) throw new BodyTooLargeError('request body too large');
  const contentType = request.headers.get('Content-Type') || '';
  if (contentType.includes('application/json')) {
    const text = await request.text();
    if (text.length > 262144) throw new BodyTooLargeError('request body too large');
    try { return JSON.parse(text); } catch { return {}; }
  }
  try {
    const form = await request.formData();
    return Object.fromEntries(form.entries());
  } catch {
    return {};
  }
}

/**
 * 变量标签渲染：把文本里的 {name} 占位符替换为实际值。
 * - 内置变量（服务端生成，时区 GMT+8，与用户所在时区一致）：
 *     {date} YYYY-MM-DD、{time} HH:MM:SS、{datetime} YYYY-MM-DD HH:MM:SS、
 *     {timestamp} 秒级 Unix、{timestamp_ms} 毫秒级、{weekday} 中文星期、
 *     {uuid} 随机 UUID、{random} 8 位随机串、{version} 版本号、{source} 来源标识。
 * - 自定义变量：调用方用 v.<name> 或 var.<name> 参数传入，如 &v.title=构建完成；
 *   自定义值优先于同名内置变量，允许覆盖（如 {date} 传业务日期）。
 * - 单次替换：替换值里的 { } 不会被二次解析，避免递归注入。
 * - 未匹配占位符原样保留，保证正文里字面花括号（如 JSON 片段）不被破坏。
 * - 自定义值长度上限，防止滥用；移除控制字符，降低注入风险。
 */
const VAR_BUILTIN = Object.freeze({
  date: (d) => fmt8(d, 'date'),
  time: (d) => fmt8(d, 'time'),
  datetime: (d) => fmt8(d, 'datetime'),
  timestamp: (d) => String(Math.floor(d.getTime() / 1000)),
  timestamp_ms: (d) => String(d.getTime()),
  weekday: (d) => '星期' + '日一二三四五六'[shift8(d).getUTCDay()],
  uuid: () => (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : generateId(),
  random: () => Math.random().toString(36).slice(2, 10).padEnd(8, '0'),
  version: () => VERSION,
});
const VAR_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const VAR_TOKEN_RE = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g;
const VAR_VALUE_MAX = 500;

/** 把 Date 换算到 GMT+8 后取 UTC 字段（Workers 恒定 UTC，手动平移避免依赖运行环境时区） */
function shift8(date) {
  return new Date(date.getTime() + 8 * 3600 * 1000);
}
function fmt8(date, kind) {
  const d = shift8(date);
  const p = (n) => String(n).padStart(2, '0');
  const ymd = d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate());
  const hms = p(d.getUTCHours()) + ':' + p(d.getUTCMinutes()) + ':' + p(d.getUTCSeconds());
  return kind === 'date' ? ymd : kind === 'time' ? hms : ymd + ' ' + hms;
}

/** 自定义变量值安全化：去控制字符、限长 */
function sanitizeVarValue(val) {
  if (val == null) return null;
  return String(val).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, VAR_VALUE_MAX);
}

/**
 * 提取调用方自定义变量，支持两种写法（后者优先）：
 *   扁平：v.<name> / var.<name>（URL query 与 JSON body 都适用）
 *   嵌套：JSON body 里的 "v": { "<name>": "..." } 或 "var": { ... }
 */
function collectCustomVars(data) {
  const out = {};
  if (!data || typeof data !== 'object') return out;
  for (const ns of ['v', 'var']) {
    const group = data[ns];
    if (group && typeof group === 'object' && !Array.isArray(group)) {
      for (const key of Object.keys(group)) {
        if (!VAR_NAME_RE.test(key)) continue;
        const val = sanitizeVarValue(group[key]);
        if (val !== null) out[key] = val;
      }
    }
  }
  for (const key of Object.keys(data)) {
    const m = /^(?:v|var)\.([A-Za-z_][A-Za-z0-9_]*)$/.exec(key);
    if (!m) continue;
    const val = sanitizeVarValue(data[key]);
    if (val !== null) out[m[1]] = val;
  }
  return out;
}

/** 渲染一段文本：内置变量 + 自定义变量，单次替换、未匹配原样保留 */
function renderVars(text, data, now) {
  const src = String(text == null ? '' : text);
  if (src.indexOf('{') === -1) return src; // 无占位符：零开销直通
  const custom = collectCustomVars(data);
  return src.replace(VAR_TOKEN_RE, (full, name) => {
    if (!VAR_NAME_RE.test(name)) return full;
    if (Object.prototype.hasOwnProperty.call(custom, name)) return custom[name];
    if (name === 'source') return String((data && data.source) || 'api');
    if (Object.prototype.hasOwnProperty.call(VAR_BUILTIN, name)) return VAR_BUILTIN[name](now);
    return full;
  });
}

// ==================== JSON报文适配器（入站来源适配器，按来源自定义字段映射） ====================
// 解决 VoHive2 / GitHub / Grafana / NAS 等「报文固定、发端改不了格式」的 webhook：其正文全在 text 字段，
// 旧逻辑把 text 当标题（title 上限 200、推送侧标题更短），导致内容截断。
// 适配器在落库前按来源把原始报文重排为 title / content / type / source，
// 让正文进 content（上限 20000），标题只放简短摘要。

const ADAPTER_MAX = 30;
const ADAPTER_FIELD_MAX = 120;       // 单个映射字段模板最大长度
const ADAPTER_TITLE_LEN = 200;       // 映射后标题上限（与 saveMessage 一致）
const ADAPTER_CONTENT_LEN = 20000;   // 映射后正文上限（与 saveMessage 一致）
const ADAPTER_PATH_RE = /^[A-Za-z0-9_.-]{1,80}$/;
const ADAPTER_TOKEN_RE = /\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g;
const ADAPTER_FORBIDDEN_SEG = /^(?:__proto__|constructor|prototype)$/;

/** 读取入站来源适配器表（id -> 规则），损坏时安全回退空表 */
async function readAdapters(env) {
  try {
    if (!env || !env.NOTIFICATIONS) return {};
    const raw = await env.NOTIFICATIONS.get(ADAPTERS_KEY);
    if (!raw) return {};
    const v = JSON.parse(raw);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch (_) {
    return {};
  }
}

/** 校验并归一化适配器配置；非法配置直接抛错，由接口转成 400 */
function normalizeAdapters(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('适配器配置必须是对象');
  const ids = Object.keys(input);
  if (ids.length > ADAPTER_MAX) throw new Error('适配器数量最多 ' + ADAPTER_MAX + ' 个');
  const out = {};
  for (const id of ids) {
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) throw new Error('适配器标识只能包含字母、数字、下划线和短横线：' + id.slice(0, 40));
    const a = input[id];
    if (!a || typeof a !== 'object' || Array.isArray(a)) throw new Error('适配器 ' + id + ' 格式不正确');
    const match = a.match && typeof a.match === 'object' ? a.match : {};
    const map = a.map && typeof a.map === 'object' ? a.map : {};
    const cleanMatch = {};
    if (match.source != null) {
      const s = String(match.source).trim().slice(0, 80);
      if (s) cleanMatch.source = s.toLowerCase();
    }
    if (Array.isArray(match.fields)) {
      cleanMatch.fields = match.fields
        .map((f) => String(f || '').trim())
        .filter((f) => ADAPTER_PATH_RE.test(f) && !f.split('.').some((seg) => ADAPTER_FORBIDDEN_SEG.test(seg)))
        .slice(0, 12);
    }
    if (match.hasNoTitle != null) cleanMatch.hasNoTitle = Boolean(match.hasNoTitle);
    if (!cleanMatch.source && !(cleanMatch.fields && cleanMatch.fields.length)) {
      throw new Error('适配器 ' + id + ' 至少需要一个匹配条件（source 或 fields）');
    }
    const cleanMap = {};
    for (const key of ['title', 'content', 'type', 'source']) {
      if (map[key] != null) cleanMap[key] = String(map[key]).slice(0, ADAPTER_FIELD_MAX);
    }
    if (!cleanMap.title && !cleanMap.content) {
      throw new Error('适配器 ' + id + ' 的 title 与 content 映射不能同时为空');
    }
    out[id] = {
      name: String(a.name || id).trim().slice(0, 60),
      match: cleanMatch,
      map: cleanMap,
    };
  }
  return out;
}

/** 按点号路径安全读取原始报文字段，禁止原型链段；兼容 GET query 的扁平点号键 */
function getInboundField(data, path) {
  if (!data || typeof data !== 'object' || !ADAPTER_PATH_RE.test(String(path || ''))) return '';
  const p = String(path);
  const segs = p.split('.');
  if (segs.some((seg) => ADAPTER_FORBIDDEN_SEG.test(seg))) return '';
  // 扁平键优先：GET /send?meta.device_label=xxx 会以字面键进入 data
  if (Object.prototype.hasOwnProperty.call(data, p)) {
    const flat = data[p];
    return flat == null ? '' : (typeof flat === 'object' ? JSON.stringify(flat) : String(flat));
  }
  let cur = data;
  for (const seg of segs) {
    if (!cur || typeof cur !== 'object' || !Object.prototype.hasOwnProperty.call(cur, seg)) return '';
    cur = cur[seg];
  }
  if (cur == null) return '';
  return typeof cur === 'object' ? JSON.stringify(cur) : String(cur);
}

/** 清洗字段值：去控制字符、限长；可选仅保留首行（用于标题摘要） */
function sanitizeAdapterValue(val, maxLen, firstLine) {
  let s = String(val == null ? '' : val).replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  if (firstLine) {
    const nl = s.indexOf('\n');
    if (nl >= 0) s = s.slice(0, nl).trim();
  }
  return s.slice(0, maxLen);
}

/** 渲染适配器映射模板：{{field.path}} 从原始报文取值，单次替换不二次解析 */
function renderAdapterMap(tpl, data, maxLen, firstLine) {
  const s = String(tpl == null ? '' : tpl);
  if (!s) return '';
  if (s.indexOf('{{') === -1) return sanitizeAdapterValue(s, maxLen, firstLine);
  const out = s.replace(ADAPTER_TOKEN_RE, (full, path) => {
    const val = getInboundField(data, path);
    if (!val) return '';
    // 占位符内容做单行化与限长，避免整段正文挤进标题
    return sanitizeAdapterValue(val, firstLine ? maxLen : ADAPTER_CONTENT_LEN, firstLine);
  });
  return sanitizeAdapterValue(out, maxLen, firstLine);
}

/** 判断一条适配器是否命中当前入站报文 */
function matchAdapter(rule, data, sourceHint) {
  const m = rule.match || {};
  const src = String((data && data.source) || sourceHint || '').trim().toLowerCase();
  if (m.source) {
    if (src !== m.source) return false;
  }
  if (Array.isArray(m.fields) && m.fields.length) {
    for (const f of m.fields) {
      const v = getInboundField(data, f);
      if (!v || !String(v).trim()) return false;
    }
  }
  if (m.hasNoTitle) {
    // 只检查标准标题/正文字段；text 是 VoHive2 等待映射的正文源，不算「已有标题」
    if (String((data && data.title) || '').trim()) return false;
    if (String((data && data.content) || (data && data.desp) || (data && data.body) || '').trim()) return false;
  }
  return true;
}

/**
 * 按来源选择并应用适配器。命中时返回映射后的新数据对象；未命中返回原数据。
 * 匹配优先级：显式 adapter 参数（URL ?adapter=）> 规则声明顺序。
 */
async function applyAdapter(env, data, meta) {
  const input = data && typeof data === 'object' ? data : {};
  const adapters = await readAdapters(env);
  const ids = Object.keys(adapters);
  if (!ids.length) return input;
  const explicit = String((meta && meta.adapter) || input.adapter || '').trim().toLowerCase();
  const sourceHint = String((meta && meta.source) || '').trim().toLowerCase();
  let rule = null;
  if (explicit && adapters[explicit]) {
    rule = adapters[explicit];
  } else {
    for (const id of ids) {
      if (matchAdapter(adapters[id], input, sourceHint)) { rule = adapters[id]; break; }
    }
  }
  if (!rule) return input;
  const map = rule.map || {};
  const out = Object.assign({}, input);
  const now = new Date();
  if (map.title) {
    const rawTitle = renderAdapterMap(map.title, input, ADAPTER_TITLE_LEN, false);
    out.title = renderVars(rawTitle, input, now);
    // 清除原始 text 别名：映射标题为空时不回退把长正文重新塞进标题
    delete out.text;
  }
  if (map.content) {
    const rawContent = renderAdapterMap(map.content, input, ADAPTER_CONTENT_LEN, false);
    out.content = renderVars(rawContent, input, now);
    delete out.desp;
    delete out.body;
  }
  if (map.type) out.type = renderAdapterMap(map.type, input, 40, false) || out.type;
  if (map.source) out.source = renderAdapterMap(map.source, input, 100, false) || out.source;
  return out;
}

async function createMessage(env, data, meta) {
  const input = data || {};
  const idemKey = getIdempotencyKey(meta, input);
  // v3.7.9：先抢占再处理。KV 无 CAS，原来「先读后写」会让并发的同一幂等键各落一条消息、
  // 各推一次渠道；DO 抢占把同一键的请求串行化，重复请求直接复用首次响应。
  const idem = await acquireIdempotency(env, idemKey);
  if (idem.duplicate) return json(Object.assign({}, idem.duplicate, { idempotent: true }), idem.status || 200);
  if (idem.conflict) {
    return json({ ok: false, error: '相同幂等键的请求正在处理中，请稍后重试' }, 409,
      { 'Retry-After': '1' });
  }
  // L6：租户日配额在幂等命中之后计数，重放不会重复扣减。
  const quotaLimited = await checkTenantQuota(env);
  if (quotaLimited) { await releaseIdempotency(env, idem); return quotaLimited; }

  const now = new Date();
  // 入站来源适配器：按来源把固定格式报文重排为 title/content，避免正文全挤进标题被截断
  let src = await applyAdapter(env, input, meta);
  const templateName = String(src.template || '').trim();
  if (templateName) {
    const templates = await readTemplates(env);
    const tpl = templates[templateName];
    if (!tpl) {
      await releaseIdempotency(env, idem);
      return json({ ok: false, error: '模板不存在：' + templateName.slice(0, 40) }, 400);
    }
    src = Object.assign({}, src, {
      title: src.title || src.text || tpl.title,
      content: src.content || src.desp || src.body || tpl.content,
    });
  }

  const title = renderVars(String(src.title || src.text || '').trim(), src, now);
  const content = renderVars(String(src.content || src.desp || src.body || '').trim(), src, now);
  if (!title && !content) {
    await releaseIdempotency(env, idem);
    return json({ ok: false, error: 'title 或 content 至少填写一个' }, 400);
  }
  const seq = await nextMessageSeq(env);
  const message = await saveMessage(env, {
    title: title || '（无标题）',
    content,
    type: src.type || 'text',
    source: src.source || 'api',
  }, seq);
  // 并行推送到所有已启用渠道（best-effort：失败不影响消息入库与 API 成功响应）
  const delivery = await dispatchChannels(env, message);
  // v2.3：直达目标（Bark/PushDeer/Telegram/企微应用）与群机器人并行，互不阻塞
  const reach = await dispatchReach(env, message);
  // 双返回码：errno（方糖）+ code（Server酱³），两种客户端都能判定成功
  const body = {
    ok: true,
    code: 0,
    errno: 0,
    message: '通知已接收',
    data: message,
    wecom: delivery.wecom,
    channels: delivery.channels,
    reach,
    silenced: delivery.silenced,
  };
  const response = json(body);
  await settleIdempotency(env, idem, 200, body);
  return response;
}

/**
 * 方糖 / Server酱 兼容发送：路径中的 key 为管理主密钥 SEND_TOKEN 或当前轮换密钥。
 * 同时返回 errno（方糖）与 code（Server酱³）以兼容各类客户端判定成功。
 */
async function serverchanSend(env, key, data, meta) {
  const master = String(env.SEND_TOKEN || '').trim();
  const current = await getCurrentSendKey(env);
  if (!master && !current) {
    return json({ code: 1, errno: 1, errmsg: '服务端未设置 SEND_TOKEN，请先配置密钥', message: '服务端未设置 SEND_TOKEN' }, 401);
  }
  // 常量时间比较，避免按字节时序差异猜测密钥
  const masterOk = Boolean(master) && timingSafeEqual(key, master);
  const currentOk = Boolean(current) && timingSafeEqual(key, current);
  if (!masterOk && !currentOk) {
    return json({ code: 1, errno: 1, errmsg: 'key 错误', message: 'invalid key' }, 401);
  }
  const idemKey = getIdempotencyKey(meta, data);
  const idem = await acquireIdempotency(env, idemKey);
  if (idem.duplicate) return json(Object.assign({}, idem.duplicate, { idempotent: true }), idem.status || 200);
  if (idem.conflict) {
    return json({ ok: false, code: 1, errno: 1, error: '相同幂等键的请求正在处理中，请稍后重试' }, 409,
      { 'Retry-After': '1' });
  }
  const now = new Date();
  const src = await applyAdapter(env, data, meta);
  const title = renderVars(String(src.title || src.text || '').trim(), src, now);
  const desp = renderVars(String(src.desp || src.content || src.body || '').trim(), src, now);
  if (!title && !desp) {
    await releaseIdempotency(env, idem);
    return json({ code: 1, errno: 1, errmsg: '标题或正文不能为空', message: 'empty content' }, 400);
  }
  const seq = await nextMessageSeq(env);
  const message = await saveMessage(env, {
    title: title || '（无标题）',
    content: desp,
    type: src.type || 'markdown',
    source: src.source || 'serverchan',
  }, seq);
  const delivery = await dispatchChannels(env, message);
  const reach = await dispatchReach(env, message);
  const body = {
    code: 0,
    errno: 0,
    ok: true,
    message: '',
    errmsg: 'success',
    data: {
      pushid: message.id,
      readkey: message.id,
      timestamp: message.timestamp,
      wecom: delivery.wecom,
      channels: delivery.channels,
      reach,
    },
  };
  await settleIdempotency(env, idem, 200, body);
  return json(body);
}

/**
 * RouterHook 传感器聚合 Durable Object。
 * 每台设备一个实例（idFromName(设备 key)），固定窗口 Alarm（默认 60 秒）：
 * - 首条数据设置一次 Alarm，后续数据只更新状态、不重置窗口（避免持续上报导致永不触发）；
 * - 同种传感器（event + unit）只保留最新值，不同传感器并存；
 * - Alarm 到期生成一条汇总通知，经 saveMessage + pushToWecom 落库推送；
 * - 刷新期间到达的数据进入下一窗口（不丢失）。
 */
// 生产环境（Cloudflare Workers）继承真正的 DurableObject 基类；
// Node 本地测试无该全局，用空类兜底，保证模块可 import。
const DOBase = typeof DurableObject !== 'undefined' ? DurableObject : class {};
export class RouterHookSensorDO extends DOBase {
  constructor(state, env) {
    super(state, env);
    this.state = state;
    this.env = env;
    this.storage = state.storage;
  }

  /** 聚合窗口秒数，可用 ROUTERHOOK_WINDOW_SECONDS 环境变量覆盖（30/60/120） */
  windowMs() {
    const raw = Number(this.env && this.env.ROUTERHOOK_WINDOW_SECONDS);
    const sec = [30, 60, 120].indexOf(raw) >= 0 ? raw : 60;
    return sec * 1000;
  }

  async fetch(request) {
    if (request.method !== 'POST') return json({ ok: false, error: 'method not allowed' }, 405);
    let input;
    try { input = await request.json(); } catch (_) { return json({ ok: false, error: 'invalid json' }, 400); }
    // v3.7.9：同一个 DO 复用为并发协调器（__ingest__ 实例）。这里只分流 /coordinate，
    // 原来的传感器 /ingest 逻辑完全不变，因此不会改变任何现有 RouterHook 行为。
    try {
      if (new URL(request.url).pathname === '/coordinate') return await this.coordinate(input);
    } catch (_) { /* 非标准 URL 时继续走原传感器逻辑 */ }
    const sensor = input && input.sensor;
    const deviceRaw = input && input.device;
    if (!sensor || !sensor.event) return json({ ok: false, error: 'missing sensor' }, 400);
    const device = rhDeviceKey(deviceRaw || 'Router');

    // 聚合状态：{ sensors: { "<event>|<unit>": sensor }, windowStart: number }
    const state = (await this.storage.get('agg')) || { sensors: {}, windowStart: 0 };
    const slot = sensor.event + '|' + (sensor.unit || '');
    state.sensors[slot] = sensor; // 同种传感器只保留最新
    if (!state.windowStart) state.windowStart = Date.now();
    await this.storage.put('agg', state);

    const alarm = await this.storage.getAlarm();
    if (alarm === null) await this.storage.setAlarm(Date.now() + this.windowMs());
    return json({ ok: true, success: 'success', aggregated: true, pending: Object.keys(state.sensors).length });
  }

  /**
   * v3.7.9 并发协调：单 actor 串行执行，消除 KV 无 CAS 带来的状态覆盖。
   * op=sequence  全局单调序号（决定同毫秒消息的稳定顺序）
   * op=claim/settle/release  幂等抢占、落定、提前释放
   * op=delivery  投递日志环形缓冲追加（并发推送不再互相覆盖）
   */
  async coordinate(input) {
    const op = String((input && input.op) || '');
    const h = String((input && input.h) || '').slice(0, 64);

    if (op === 'sequence') {
      const seq = (Number(await this.storage.get('ing:seq')) || 0) + 1;
      await this.storage.put('ing:seq', seq);
      return json({ ok: true, seq });
    }

    if (op === 'claim' || op === 'settle' || op === 'release') {
      if (!/^[a-f0-9]{64}$/.test(h)) return json({ ok: false, error: 'invalid idempotency hash' }, 400);
      const k = 'ing:idem:' + h;
      const token = String((input && input.token) || '');
      const rec = await this.storage.get(k);
      const now = Date.now();

      if (op === 'claim') {
        if (rec && rec.state === 'done' && now - rec.at < IDEM_TTL_SECONDS * 1000) {
          return json({ ok: true, duplicate: true, body: rec.body, status: rec.status });
        }
        if (rec && rec.state === 'pending' && now - rec.at < IDEM_PENDING_MS) {
          return json({ ok: true, pending: true });
        }
        const fresh = generateId();
        await this.storage.put(k, { state: 'pending', token: fresh, at: now });
        return json({ ok: true, token: fresh });
      }
      if (!rec || rec.token !== token) return json({ ok: false }); // 非抢占者无权落定/释放
      if (op === 'release') {
        await this.storage.delete(k);
        return json({ ok: true });
      }
      await this.storage.put(k, {
        state: 'done', token, at: Date.now(),
        status: Number(input.status) || 200,
        body: input.body,
      });
      return json({ ok: true });
    }

    if (op === 'delivery') {
      const entries = Array.isArray(input.entries) ? input.entries.slice(0, DELIVERY_MAX) : [];
      if (!entries.length) return json({ ok: true, items: [] });
      const log = await readDeliveryLog(this.env);
      for (const e of entries) log.items.unshift(e);
      log.items = log.items.slice(0, DELIVERY_MAX);
      await writeDeliveryLog(this.env, log);
      return json({ ok: true, items: log.items, lastAlertAt: log.lastAlertAt });
    }

    return json({ ok: false, error: 'unsupported op' }, 400);
  }

  async alarm() {
    // 防重入：先取走状态并清空，确保同一批数据只推送一次
    const state = (await this.storage.get('agg')) || { sensors: {}, windowStart: 0 };
    await this.storage.delete('agg');
    const sensors = Object.keys(state.sensors).map((k) => state.sensors[k]);
    if (!sensors.length) return;

    try {
      const device = rhDeviceKey(sensors[0] && sensors[0].device || 'Router');
      const formatted = formatRhSensorSummary(sensors, device, state.windowStart);
      // 同一 actor 内取号，和普通消息共用 ing:seq，保证两类消息顺序可比
      const seq = (Number(await this.storage.get('ing:seq')) || 0) + 1;
      await this.storage.put('ing:seq', seq);
      const message = await saveMessage(this.env, {
        title: formatted.title,
        content: formatted.content,
        type: 'text',
        source: formatted.source,
      }, seq);
      await pushToWecom(this.env, message); // best-effort：失败不影响落库
      await dispatchReach(this.env, message); // v2.3：直达目标同样 best-effort
    } catch (err) {
      // DO Alarm 失败不能丢失原始传感器数据：回写状态，下一窗口重试
      console.error('[routerhook-do] alarm error:', err && err.stack ? err.stack : err);
      const current = (await this.storage.get('agg')) || { sensors: {}, windowStart: 0 };
      sensors.forEach((s) => { current.sensors[s.event + '|' + (s.unit || '')] = s; });
      if (!current.windowStart) current.windowStart = state.windowStart;
      await this.storage.put('agg', current);
      await this.storage.setAlarm(Date.now() + this.windowMs());
    }
  }
}

const VERSION = '3.8.45';

// ============================== L5 开放 API 描述 ==============================
function apiOp(summary, parameters, extra) {
  return Object.assign({
    summary,
    responses: { 200: { description: '成功' }, 400: { description: '参数错误' }, 401: { description: '密钥无效' } },
  }, parameters ? { parameters } : {}, extra || {});
}
const Q_TOKEN = { name: 'token', in: 'query', required: false, description: '发送密钥，可替代 X-Token' };
const Q_TITLE = { name: 'title', in: 'query', required: false, description: '标题（text 为等价别名）' };
const Q_CONTENT = { name: 'content', in: 'query', required: false, description: '正文（desp / body 为等价别名）' };
const Q_FORMAT = { name: 'format', in: 'query', required: false, description: 'json / csv / md，默认 json' };
const Q_LIMIT = { name: 'limit', in: 'query', required: false, description: '条数，1~1000，默认 500' };
const H_TENANT = { name: 'X-Tenant-ID', in: 'header', required: false, description: '租户 ID；不传即默认租户' };
const H_IDEM = { name: 'X-Idempotency-Key', in: 'header', required: false, description: '24 小时幂等键' };

const OPENAPI_SPEC = {
  openapi: '3.0.3',
  info: {
    title: 'Cloudflare Notify API',
    version: VERSION,
    description: '自研单文件通知中心。除 /docs 与 /openapi.json 外，所有端点需密钥鉴权；管理类端点仅认管理主密钥 SEND_TOKEN，且只接受 Header/Body，不接受 URL query。',
  },
  servers: [{ url: '/' }],
  components: {
    securitySchemes: {
      XToken: { type: 'apiKey', in: 'header', name: 'X-Token' },
      Bearer: { type: 'http', scheme: 'bearer' },
      QueryToken: { type: 'apiKey', in: 'query', name: 'token' },
    },
  },
  security: [{ XToken: [] }, { Bearer: [] }, { QueryToken: [] }],
  paths: {
    '/api/send': {
      post: apiOp('发送通知（JSON / 表单）', [H_TENANT, H_IDEM], {
        description: 'Body 支持 title/text、content/desp/body、type、source、template 及 v.<name> 自定义变量。',
      }),
      get: apiOp('发送通知（URL 直发）', [Q_TOKEN, Q_TITLE, Q_CONTENT, H_TENANT]),
    },
    '/send': {
      get: apiOp('Server酱 / 方糖兼容发送（GET）', [Q_TOKEN, { name: 'text', in: 'query', required: false, description: '标题' }, { name: 'desp', in: 'query', required: false, description: '正文' }]),
      post: apiOp('Server酱 / 方糖兼容发送（POST 表单）'),
    },
    '/{key}.send': {
      get: apiOp('方糖兼容：密钥写在路径中', [Q_TITLE, Q_CONTENT]),
      post: apiOp('方糖兼容：密钥写在路径中（表单）'),
    },
    '/api/messages': {
      get: apiOp('读取通知列表（支持 version 增量判定）', [H_TENANT, { name: 'limit', in: 'query', required: false, description: '默认 50' }, { name: 'version', in: 'query', required: false, description: '版本号，未变化返回 unchanged' }]),
    },
    '/api/messages/{id}': {
      delete: apiOp('删除单条通知', [H_TENANT], { description: '需要管理权限：管理主密钥或已启用的查看验证。' }),
    },
    '/api/export': {
      get: apiOp('导出通知（JSON / CSV / Markdown）', [Q_FORMAT, Q_LIMIT, H_TENANT]),
    },
    '/api/stats': {
      get: apiOp('统计看板：近 14 天趋势、来源分布、渠道成功率', [H_TENANT]),
    },
    '/api/channels': {
      get: apiOp('读取渠道配置（Webhook 脱敏）', [H_TENANT]),
      put: apiOp('保存渠道配置（管理主密钥）', [H_TENANT]),
    },
    '/api/channels/test': {
      post: apiOp('测试指定渠道连通性（管理主密钥，不可从 URL 传密钥）', [H_TENANT]),
    },
    '/api/test-channel': {
      post: apiOp('测试企微/钉钉/飞书连通性（发送密钥即可）', [H_TENANT, { name: 'id', in: 'query', required: false, description: 'wecom / dingtalk / feishu，默认 wecom；也可放 JSON body' }]),
    },
    '/api/test-wecom': {
      post: apiOp('测试企微连通性（旧别名，等同 /api/test-channel?id=wecom）', [H_TENANT]),
    },
    '/api/reach': {
      get: apiOp('读取手机直达目标（密钥脱敏）', []),
      put: apiOp('保存手机直达目标（管理主密钥；支持 Bark/PushDeer/Telegram/企微应用/自定义 Webhook）', []),
    },
    '/api/reach/test': {
      post: apiOp('测试单个直达目标（管理主密钥；限流 + 可选签名 + 审计）', []),
    },
    '/api/templates': {
      get: apiOp('读取通知模板', [H_TENANT]),
      put: apiOp('保存通知模板（管理主密钥）', [H_TENANT]),
    },
    '/api/adapters': {
      get: apiOp('读取 JSON报文适配器（按来源自定义字段映射）', [H_TENANT]),
      put: apiOp('保存 JSON报文适配器（管理主密钥，支持 {{field.path}} 字段映射）', [H_TENANT]),
    },
    '/api/settings': {
      get: apiOp('读取静默时段等设置', [H_TENANT]),
      put: apiOp('保存设置（管理主密钥）', [H_TENANT]),
    },
    '/api/key/rotate': {
      post: apiOp('轮换推送密钥（管理主密钥）', []),
    },
    '/api/routerhook/{event}': {
      post: apiOp('RouterHook 事件接收（响应体含 success）', [H_TENANT, { name: 'device', in: 'query', required: false, description: '设备标识，用于多路由器区分与传感器聚合' }]),
    },
    '/api/tenants': {
      get: apiOp('列出租户（管理主密钥，密钥脱敏）', []),
      post: apiOp('创建租户（管理主密钥）', []),
    },
    '/api/tenants/{id}': {
      put: apiOp('更新租户（管理主密钥）', []),
      delete: apiOp('注销租户（管理主密钥，历史数据保留）', []),
    },
    '/api/tenant': {
      get: apiOp('查询当前租户信息与当日配额', [H_TENANT]),
    },
    '/api/login': {
      post: apiOp('用 READ_TOKEN 换取 HttpOnly 会话 Cookie', []),
    },
  },
};

function renderDocsHtml() {
  const rows = [];
  for (const [p, item] of Object.entries(OPENAPI_SPEC.paths)) {
    for (const [verb, op] of Object.entries(item)) {
      if (['get', 'post', 'put', 'delete'].indexOf(verb) < 0) continue;
      const params = (op.parameters || []).map((x) => x.name).join(', ');
      rows.push('<tr><td><span class="doc-verb ' + verb + '">' + verb.toUpperCase() + '</span></td>' +
        '<td><code>' + escapeHtmlText(p) + '</code></td>' +
        '<td>' + escapeHtmlText(op.summary || '') + '</td>' +
        '<td>' + escapeHtmlText(params || '—') + '</td></tr>');
    }
  }
  return '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8" />' +
    '<meta name="viewport" content="width=device-width, initial-scale=1.0" />' +
    FAVICON_LINK +
    '<title>Cloudflare Notify</title><style>' + UI_CSS + '</style></head><body>' +
    '<div class="wrap"><header class="top"><div class="brand"><div class="logo" aria-hidden="true"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 1.5c.7 5.1 4.4 8.8 9.5 9.5-5.1.7-8.8 4.4-9.5 9.5-.7-5.1-4.4-8.8-9.5-9.5C7.6 10.3 11.3 6.6 12 1.5z"/></svg></div><div>' +
    '<h1>API 文档</h1><div class="sub">Cloudflare Notify · v' + escapeHtmlText(VERSION) + '</div></div></div>' +
    '<div class="status"><a class="ghost" href="/">返回通知中心</a>' +
    '<a class="ghost" href="/openapi.json">OpenAPI JSON</a></div></header>' +
    '<div class="panel"><section class="section">' +
    '<h2>鉴权方式</h2><p class="tool-note">发送与读取端点接受 <code>X-Token</code> Header、<code>Authorization: Bearer</code> 或 <code>?token=</code>。' +
    '管理类端点（配置、轮换、租户）只认 <code>SEND_TOKEN</code>，且只接受 Header / Body，<b>不接受 URL query</b>，避免主密钥进入日志。' +
    '所有写操作同时支持可选 HMAC 入站签名与 256KB 请求体上限。</p>' +
    '<h2>端点一览</h2><div class="doc-table"><table><thead><tr><th>方法</th><th>路径</th><th>说明</th><th>主要参数</th></tr></thead>' +
    '<tbody>' + rows.join('') + '</tbody></table></div></section></div></div></body></html>';
}

export default {
  async fetch(request, rawEnv) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;
    // env 是「本次请求作用域」：默认等同 rawEnv；带 X-Tenant-ID / ?tenant= 时
    // 换成租户作用域（KV 前缀 + 租户自己的密钥），下游业务逻辑无需感知。
    let env = rawEnv;
    let tenantId = '';
    let tenant = null;

    if (method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_PREFLIGHT_HEADERS });
    }

    try {
      const resolved = await resolveTenantContext(rawEnv, request, url);
      if (resolved.error) return resolved.error;
      env = resolved.env;
      tenantId = resolved.tenantId;
      tenant = resolved.tenant;

      // ---- 登录 / 退出（会话 Cookie）----
      if (path === '/api/login' && method === 'POST') {
        const ip = clientIp(request);
        if (loginBlocked(ip)) {
          return json({ ok: false, error: '尝试次数过多，请稍后再试' }, 429);
        }
        const body = await parseBody(request);
        const provided = String(body.token || body.readToken || '').trim();
        const expected = String(env.READ_TOKEN || '').trim();
        if (!expected) {
          // 未配置 READ_TOKEN：无需登录，直接放行
          return json({ ok: true, message: '未启用查看验证' }, 200);
        }
        // Turnstile 人机验证：配置后必须先通过服务端校验（客户端组件本身不构成保护）
        if (turnstileEnabled(env)) {
          const verdict = await verifyTurnstileToken(
            env,
            body.turnstileToken || body['cf-turnstile-response'],
            ip,
            url.hostname
          );
          if (!verdict.ok) {
            // 只记服务端日志，不把具体错误码回给客户端
            console.warn('[notify] turnstile rejected:', verdict.code);
            // 官方语义：人机验证未通过属于"禁止访问" → 403（区别于密钥错误的 401）
            return json({ ok: false, error: '人机验证未通过，请重试' }, 403);
          }
        }
        if (!provided || !timingSafeEqual(provided, expected)) {
          noteLoginFailure(ip);
          return json({ ok: false, error: '密钥不正确' }, 401);
        }
        clearLoginFailures(ip);
        const session = await createSessionToken(env);
        return json(
          { ok: true, message: '验证通过' },
          200,
          { 'Set-Cookie': sessionCookieHeader(session, url.protocol === 'https:') }
        );
      }

      if (path === '/api/logout' && method === 'POST') {
        return json(
          { ok: true },
          200,
          { 'Set-Cookie': clearSessionCookieHeader(url.protocol === 'https:') }
        );
      }

      // ---- 查看页面（服务端鉴权后才下发完整 UI）----
      if (path === '/' || path === '/index.html') {
        const expected = String(env.READ_TOKEN || '').trim();
        if (!expected) {
          // 公开模式：未配置 READ_TOKEN，直接返回完整页面
          return html(applyTurnstile(UI_HTML, env), 200, {}, env);
        }
        const session = getCookie(request, SESSION_COOKIE);
        if (session && (await verifySessionToken(env, session))) {
          return html(applyTurnstile(UI_HTML, env), 200, {}, env);
        }
        // 兼容：URL / Header 直接带 READ_TOKEN → 立刻换成会话 Cookie 并 302 到干净地址，
        // 这样密钥不会长期留在浏览器历史、地址栏和 Referer 里。
        const direct = extractToken(request, url);
        if (direct && timingSafeEqual(direct, expected)) {
          const token = await createSessionToken(env);
          return new Response(null, {
            status: 302,
            headers: {
              Location: path === '/index.html' ? '/' : path,
              'Set-Cookie': sessionCookieHeader(token, url.protocol === 'https:'),
              'Cache-Control': 'no-store',
              ...SECURITY_HEADERS,
            },
          });
        }
        // 未鉴权：只返回最小登录页，不含任何密钥/地址/通知数据
        return html(applyTurnstile(LOGIN_HTML, env), 401, {}, env);
      }

      // 服务状态 + 配置自检（用于排查"页面打不开 / 功能异常"）
      if (path === '/api/status' && method === 'GET') {
        // 配置了 READ_TOKEN 时，状态接口同样需要鉴权，避免泄露配置细节
        if (!(await hasReadPermission(request, url, env))) {
          return json({ ok: false, error: 'unauthorized' }, 401);
        }
        let kvOk = false;
        let kvError = '';
        try {
          await env.NOTIFICATIONS.list({ limit: 1 });
          kvOk = true;
        } catch (e) {
          // 脱敏：只返回归类后的提示，不暴露底层异常原文（该端点无需鉴权）。
          kvError = 'KV 绑定不可用，请检查 NOTIFICATIONS 绑定';
        }
        const rotatingKey = await getCurrentSendKey(env);
        const rotatedAt = kvOk ? String((await env.NOTIFICATIONS.get(ROTATED_AT_KEY)) || '') : '';
        const channels = (await readChannelConfigs(env)).map((c) => ({
          id: c.id, name: c.name, enabled: c.enabled, configured: Boolean(c.webhook), webhook: maskWebhook(c.webhook),
        }));
        const wecomConfigured = channels.some((c) => c.id === 'wecom' && c.configured);
        return json({
          ok: true,
          service: 'cloudflare-notify',
          version: VERSION,
          single_file: true,
          needSendToken: Boolean(env.SEND_TOKEN),
          needReadToken: Boolean(env.READ_TOKEN),
          wecomConfigured,
          rotatingKeyReady: Boolean(rotatingKey),
          rotatedAt: rotatedAt ? Number(rotatedAt) : 0,
          features: ['channels', 'test-channels', 'reach', 'team-mode', 'templates', 'quiet-hours', 'idempotency', 'rate-limit', 'inbound-signature', 'message-ttl', 'export', 'stats', 'i18n', 'api-docs', 'tenants'],
          channels,
          reach: (await readReachTargets(env)).map(maskReachTarget),
          settings: await readSettings(env),
          templates: Object.keys(await readTemplates(env)),
          messageTtlDays: Math.max(1, Math.min(365, Number(env.MESSAGE_TTL_DAYS || 90) || 90)),
          diagnostics: {
            kvBound: Boolean(env.NOTIFICATIONS),
            kvOk,
            kvError,
            sendTokenSet: Boolean(env.SEND_TOKEN),
            readTokenSet: Boolean(env.READ_TOKEN),
            wecomWebhookSet: wecomConfigured,
            serverchanReady: Boolean(env.SEND_TOKEN || rotatingKey),
            rotatingKeyReady: Boolean(rotatingKey),
            turnstileEnabled: turnstileEnabled(env),
            turnstileSiteKeySet: Boolean(turnstileSiteKey(env)),
            turnstileSecretKeySet: Boolean(turnstileSecretKey(env)),
            turnstileMisconfigured: turnstileMisconfigured(env),
            turnstileHostnames: turnstileHostnames(env),
            inboundSignature: Boolean(env.INBOUND_SIGNING_SECRET),
            delivery: await readDeliverySummary(env),
            audit: await (async () => {
              try {
                const raw = await env.NOTIFICATIONS.get(AUDIT_KEY);
                const v = raw ? JSON.parse(raw) : null;
                return (v && Array.isArray(v.items) ? v.items : []).slice(0, 5);
              } catch (_) { return []; }
            })(),
          },
        });
      }

      // 生成/轮换推送密钥（管理主密钥鉴权；旧密钥立即失效）
      if (path === '/api/key/rotate' && method === 'POST') {
        const body = await parseBody(request);
        if (!hasAdminPermission(request, url, env, body)) {
          return json({ ok: false, error: 'unauthorized: 需要管理主密钥 SEND_TOKEN' }, 401);
        }
        if (!env.NOTIFICATIONS) {
          return json({ ok: false, error: '未绑定 KV 命名空间 NOTIFICATIONS，无法轮换' }, 400);
        }
        const key = await rotateSendKey(env);
        return json({
          ok: true,
          key,
          hint: '把这个新 key 填进软件并替换旧值；旧 key 已立即失效。',
        });
      }

      // 查看当前推送密钥（管理主密钥鉴权）
      if (path === '/api/key/current' && method === 'GET') {
        if (!hasAdminPermission(request, url, env)) {
          return json({ ok: false, error: 'unauthorized: 需要管理主密钥 SEND_TOKEN' }, 401);
        }
        const key = await getCurrentSendKey(env);
        return json({ ok: true, key, configured: Boolean(key) });
      }

      // 读取通知（增量检查）
      if (path === '/api/messages' && method === 'GET') {
        if (!(await hasReadPermission(request, url, env))) {
          return json({ ok: false, error: 'unauthorized' }, 401);
        }
        const version = await getVersion(env);
        const clientVersion = url.searchParams.get('version');
        // v3.6.6：边界归一统一走 clampLimit/clampOffset，与 listMessages 口径一致，
        // 处理 NaN/Infinity/小数/负数/超限字符串；offset 仅在显式翻页时生效。
        const limit = clampLimit(url.searchParams.get('limit'));
        const offset = clampOffset(url.searchParams.get('offset'));
        // v3.6.4：version 短路只看第一页，不再写死 limit=50。
        // 前端切换每页条数时会清空 state.version 强制刷新，因此可以安全地按 version 短路，
        // 避免面板轮询时每次都全量 list + N 次 get 把 KV 额度烧光。
        if (offset === 0 && clientVersion && clientVersion === version) {
          return json({ ok: true, unchanged: true, version });
        }
        const total = await countMessages(env);
        const messages = (await listMessages(env, limit, offset)).map(decorateMessage);
        // 投递明细按消息 ID 归组，供面板展示每个渠道的送达状态（C6）
        const deliveries = {};
        try {
          const log = await readDeliveryLog(env);
          for (const x of (log.items || [])) {
            const id = x && x.eventId;
            if (!id) continue;
            if (!deliveries[id]) deliveries[id] = [];
            deliveries[id].push({
              channel: x.channel || 'wecom',
              ok: Boolean(x.ok),
              error: String(x.error || '').slice(0, 120),
              ts: x.ts,
            });
          }
        } catch (_) { /* 投递日志读取失败不影响消息列表 */ }
        return json({
          ok: true,
          unchanged: false,
          version,
          count: messages.length,
          total,
          limit,
          offset,
          hasMore: offset + messages.length < total,
          messages,
          deliveries,
        });
      }

      // 发送消息：POST（密钥可放 query / Header / body）
      if ((path === '/api/send' || path === '/send') && method === 'POST') {
        const limited = await checkSendRateLimit(request, env);
        if (limited) return limited;
        const sig = await verifyInboundSignature(request, env);
        if (!sig.ok) return json({ ok: false, error: sig.error }, 403);
        const body = await parseBody(request);
        if (!(await hasSendPermission(request, url, env, body))) {
          return json({ ok: false, error: 'invalid token' }, 401);
        }
        return await createMessage(env, body, {
          idempotencyKey: request.headers.get('X-Idempotency-Key'),
          adapter: url.searchParams.get('adapter'),
          source: url.searchParams.get('source'),
        });
      }

      // 发送消息：GET（URL 直发）
      if ((path === '/api/send' || path === '/send') && method === 'GET') {
        const limited = await checkSendRateLimit(request, env);
        if (limited) return limited;
        if (!(await hasSendPermission(request, url, env))) {
          return json({ ok: false, error: 'invalid token' }, 401);
        }
        // 传入全部 query 参数，使 v.<name> / var.<name> 自定义变量一并进入渲染层；
        // title/content 的字段别名兼容逻辑仍在 createMessage 内统一处理。
        const data = Object.fromEntries(url.searchParams.entries());
        if (!data.source) data.source = 'url';
        return await createMessage(env, data, {
          idempotencyKey: request.headers.get('X-Idempotency-Key'),
          adapter: url.searchParams.get('adapter'),
          source: url.searchParams.get('source'),
        });
      }

      // 渠道连通性测试：企微 / 钉钉 / 飞书共用一套鉴权、限流与签名校验。
      // /api/test-wecom 保留为旧别名（默认 wecom），新面板三个按钮统一调用 /api/test-channel。
      if ((path === '/api/test-wecom' || path === '/api/test-channel') && method === 'POST') {
        const limited = await checkSendRateLimit(request, env);
        if (limited) return limited;
        const sig = await verifyInboundSignature(request, env);
        if (!sig.ok) return json({ ok: false, error: sig.error }, 403);
        if (!(await hasSendPermission(request, url, env))) {
          return json({ ok: false, error: 'invalid token' }, 401);
        }
        const testBody = await parseBody(request);
        const asked = String(
          (testBody && (testBody.id || testBody.channel)) || url.searchParams.get('id') || 'wecom'
        ).trim().toLowerCase();
        if (CHANNEL_IDS.indexOf(asked) < 0) return json({ ok: false, error: '不支持的渠道' }, 400);
        const configs = await readChannelConfigs(env);
        const channel = configs.find((c) => c.id === asked);
        if (!channel || !channel.webhook) {
          return json({ ok: false, error: '未配置 ' + (CHANNEL_NAMES[asked] || asked) + ' Webhook' }, 400);
        }
        const result = await sendChannel(channel, {
          title: (CHANNEL_NAMES[asked] || asked) + '推送测试',
          content: '看到这条消息即表示 Webhook 配置成功。',
          source: 'test',
          timestamp: Date.now(),
        }, env);
        await appendAudit(env, 'channel.test', 'id=' + asked + ' ok=' + (result.ok ? 1 : 0));
        return json(Object.assign({ id: asked }, result), result.ok ? 200 : 502);
      }

      // 清空（写操作：需要管理主密钥或已启用的查看验证）
      // v3.7.0：body/query 带 source 时只清空该来源分类，否则清空全部。
      if (path === '/api/clear' && method === 'POST') {
        if (!(await hasWritePermission(request, url, env))) {
          return json({ ok: false, error: 'unauthorized: 需要管理权限' }, 401);
        }
        const sig = await verifyInboundSignature(request, env);
        if (!sig.ok) return json({ ok: false, error: sig.error }, 403);
        const clearBody = await parseBody(request);
        const source = String(
          (clearBody && clearBody.source) || url.searchParams.get('source') || ''
        ).trim();
        const deleted = source
          ? await clearMessagesBySource(env, source)
          : await clearMessages(env);
        await appendAudit(env, source ? 'clear.source' : 'clear',
          (source ? 'source=' + source.slice(0, 40) + ' ' : '') + 'deleted=' + deleted);
        return json({ ok: true, deleted, source: source || null });
      }

      // 删除单条消息（E1）
      const deleteMatch = path.match(/^\/api\/messages\/([A-Za-z0-9_-]{1,40})$/);
      if (deleteMatch && method === 'DELETE') {
        if (!(await hasWritePermission(request, url, env))) {
          return json({ ok: false, error: 'unauthorized: 需要管理权限' }, 401);
        }
        const sig = await verifyInboundSignature(request, env);
        if (!sig.ok) return json({ ok: false, error: sig.error }, 403);
        const id = deleteMatch[1];
        const deleted = await deleteMessage(env, id);
        await appendAudit(env, 'message.delete', 'id=' + id + ' hit=' + deleted);
        return json({ ok: true, deleted, id }, deleted ? 200 : 404);
      }

      // 渠道配置：读取（查看权限，Webhook 脱敏）
      if (path === '/api/channels' && method === 'GET') {
        if (!(await hasReadPermission(request, url, env))) {
          return json({ ok: false, error: 'unauthorized' }, 401);
        }
        const configs = await readChannelConfigs(env);
        return json({
          ok: true,
          channels: configs.map((c) => ({
            id: c.id, name: c.name, enabled: c.enabled,
            configured: Boolean(c.webhook), webhook: maskWebhook(c.webhook),
          })),
          editable: hasAdminPermission(request, url, env),
        });
      }

      // 渠道配置：保存（管理主密钥；支持只提交部分渠道）
      if (path === '/api/channels' && method === 'PUT') {
        if (!hasAdminPermission(request, url, env)) {
          return json({ ok: false, error: 'unauthorized: 需要管理主密钥 SEND_TOKEN' }, 401);
        }
        const sig = await verifyInboundSignature(request, env);
        if (!sig.ok) return json({ ok: false, error: sig.error }, 403);
        const body = await parseBody(request);
        const input = body && Array.isArray(body.channels) ? body.channels : body;
        let next;
        try {
          const current = await readChannelConfigs(env);
          const incoming = normalizeChannelConfigs(input);
          next = current.map((c) => {
            const found = incoming.find((x) => x.id === c.id);
            return found || c;
          });
        } catch (e) {
          return json({ ok: false, error: e && e.message ? e.message : '配置无效' }, 400);
        }
        await env.NOTIFICATIONS.put(CHANNELS_KEY, JSON.stringify(next));
        await bumpVersion(env);
        await appendAudit(env, 'channels.update', next.map((c) => c.id + ':' + (c.enabled ? 'on' : 'off')).join(','));
        return json({
          ok: true,
          channels: next.map((c) => ({
            id: c.id, name: c.name, enabled: c.enabled,
            configured: Boolean(c.webhook), webhook: maskWebhook(c.webhook),
          })),
        });
      }

      // 指定渠道测试发送（管理主密钥；与配置保存同级保护：限流 + 可选签名 + 审计）
      if (path === '/api/channels/test' && method === 'POST') {
        if (!hasAdminPermission(request, url, env)) {
          return json({ ok: false, error: 'unauthorized: 需要管理主密钥 SEND_TOKEN' }, 401);
        }
        const limited = await checkSendRateLimit(request, env);
        if (limited) return limited;
        const sig = await verifyInboundSignature(request, env);
        if (!sig.ok) return json({ ok: false, error: sig.error }, 403);
        const body = await parseBody(request);
        const id = String(body.id || body.channel || '').trim();
        if (CHANNEL_IDS.indexOf(id) < 0) return json({ ok: false, error: '不支持的渠道' }, 400);
        const configs = await readChannelConfigs(env);
        const channel = configs.find((c) => c.id === id);
        if (!channel || !channel.webhook) return json({ ok: false, error: '该渠道未配置 Webhook' }, 400);
        const result = await sendChannel(channel, {
          title: '渠道连通性测试 · ' + channel.name,
          content: '看到这条消息即表示 ' + channel.name + ' 配置成功。',
          source: 'test',
          timestamp: Date.now(),
        }, env);
        await appendAudit(env, 'channel.test', 'id=' + id + ' ok=' + (result.ok ? 1 : 0));
        return json(Object.assign({ ok: result.ok }, result), result.ok ? 200 : 502);
      }

      // ============ v2.3 最后一公里触达：直达目标配置 ============
      // 读取（查看权限；密钥脱敏）
      if (path === '/api/reach' && method === 'GET') {
        if (!(await hasReadPermission(request, url, env))) {
          return json({ ok: false, error: 'unauthorized' }, 401);
        }
        const targets = await readReachTargets(env);
        return json({
          ok: true,
          targets: targets.map(maskReachTarget),
          types: REACH_IDS.map((id) => ({ id, name: REACH_NAMES[id] })),
          editable: hasAdminPermission(request, url, env),
        });
      }

      // 保存（管理主密钥；全量替换，空数组表示关闭所有直达）
      if (path === '/api/reach' && method === 'PUT') {
        if (!hasAdminPermission(request, url, env)) {
          return json({ ok: false, error: 'unauthorized: 需要管理主密钥 SEND_TOKEN' }, 401);
        }
        const sig = await verifyInboundSignature(request, env);
        if (!sig.ok) return json({ ok: false, error: sig.error }, 403);
        const body = await parseBody(request);
        const input = body && Array.isArray(body.targets) ? body.targets : (Array.isArray(body) ? body : null);
        let next;
        try { next = normalizeReachTargets(input, await readReachTargets(env)); }
        catch (e) { return json({ ok: false, error: e && e.message ? e.message : '配置无效' }, 400); }
        await env.NOTIFICATIONS.put(REACH_KEY, JSON.stringify({ items: next }));
        await bumpVersion(env);
        await appendAudit(env, 'reach.update', next.map((t) => t.type + ':' + t.id).join(',') || 'none');
        return json({ ok: true, targets: next.map(maskReachTarget) });
      }

      // 测试单个直达目标（管理权限；限流 + 可选签名 + 审计，密钥不回显）
      if (path === '/api/reach/test' && method === 'POST') {
        if (!hasAdminPermission(request, url, env)) {
          return json({ ok: false, error: 'unauthorized: 需要管理主密钥 SEND_TOKEN' }, 401);
        }
        const limited = await checkSendRateLimit(request, env);
        if (limited) return limited;
        const sig = await verifyInboundSignature(request, env);
        if (!sig.ok) return json({ ok: false, error: sig.error }, 403);
        const body = await parseBody(request);
        const id = String(body.id || '').trim().slice(0, 40);
        const target = (await readReachTargets(env)).find((t) => t.id === id);
        if (!target) return json({ ok: false, error: '未知直达目标' }, 404);
        const result = await sendReach(target, {
          title: '直达推送测试 · ' + target.name,
          content: '看到这条消息即表示 ' + (REACH_NAMES[target.type] || target.type) + ' 配置成功。',
          source: 'test', timestamp: Date.now(),
        }, env);
        await appendAudit(env, 'reach.test', 'id=' + id + ' type=' + target.type + ' ok=' + (result.ok ? 1 : 0));
        return json(Object.assign({ ok: result.ok }, result), result.ok ? 200 : 502);
      }

      // 入站来源适配器（读取：查看权限；保存：管理主密钥）
      if (path === '/api/adapters' && method === 'GET') {
        if (!(await hasReadPermission(request, url, env))) {
          return json({ ok: false, error: 'unauthorized' }, 401);
        }
        return json({ ok: true, adapters: await readAdapters(env) });
      }
      if (path === '/api/adapters' && method === 'PUT') {
        if (!hasAdminPermission(request, url, env)) {
          return json({ ok: false, error: 'unauthorized: 需要管理主密钥 SEND_TOKEN' }, 401);
        }
        const sig = await verifyInboundSignature(request, env);
        if (!sig.ok) return json({ ok: false, error: sig.error }, 403);
        const body = await parseBody(request);
        let next;
        try { next = normalizeAdapters(body && body.adapters ? body.adapters : body); }
        catch (e) { return json({ ok: false, error: e && e.message ? e.message : '适配器配置无效' }, 400); }
        await env.NOTIFICATIONS.put(ADAPTERS_KEY, JSON.stringify(next));
        await bumpVersion(env);
        await appendAudit(env, 'adapters.update', Object.keys(next).join(','));
        return json({ ok: true, adapters: next });
      }

      // 通知模板（读取：查看权限；保存：管理主密钥）
      if (path === '/api/templates' && method === 'GET') {
        if (!(await hasReadPermission(request, url, env))) {
          return json({ ok: false, error: 'unauthorized' }, 401);
        }
        return json({ ok: true, templates: await readTemplates(env) });
      }
      if (path === '/api/templates' && method === 'PUT') {
        if (!hasAdminPermission(request, url, env)) {
          return json({ ok: false, error: 'unauthorized: 需要管理主密钥 SEND_TOKEN' }, 401);
        }
        const sig = await verifyInboundSignature(request, env);
        if (!sig.ok) return json({ ok: false, error: sig.error }, 403);
        const body = await parseBody(request);
        let next;
        try { next = normalizeTemplates(body && body.templates ? body.templates : body); }
        catch (e) { return json({ ok: false, error: e && e.message ? e.message : '模板无效' }, 400); }
        await env.NOTIFICATIONS.put(TEMPLATES_KEY, JSON.stringify(next));
        await bumpVersion(env);
        await appendAudit(env, 'templates.update', Object.keys(next).join(','));
        return json({ ok: true, templates: next });
      }

      // 静默时段设置（读取：查看权限；保存：管理主密钥）
      if (path === '/api/settings' && method === 'GET') {
        if (!(await hasReadPermission(request, url, env))) {
          return json({ ok: false, error: 'unauthorized' }, 401);
        }
        return json({ ok: true, settings: await readSettings(env) });
      }
      if (path === '/api/settings' && method === 'PUT') {
        if (!hasAdminPermission(request, url, env)) {
          return json({ ok: false, error: 'unauthorized: 需要管理主密钥 SEND_TOKEN' }, 401);
        }
        const sig = await verifyInboundSignature(request, env);
        if (!sig.ok) return json({ ok: false, error: sig.error }, 403);
        const body = await parseBody(request);
        let next;
        try { next = normalizeSettings(body && body.settings ? body.settings : body); }
        catch (e) { return json({ ok: false, error: e && e.message ? e.message : '设置无效' }, 400); }
        await env.NOTIFICATIONS.put(SETTINGS_KEY, JSON.stringify(next));
        await bumpVersion(env);
        await appendAudit(env, 'settings.update', 'quiet=' + (next.quietEnabled ? next.quietStart + '-' + next.quietEnd : 'off'));
        return json({ ok: true, settings: next });
      }

      // ================= L1 导出 / L4 统计 / L5 文档 / L6 租户 =================

      // 消息导出：JSON / CSV / Markdown，按查看权限，带 BOM 的 CSV 可直接用 Excel 打开
      if (path === '/api/export' && method === 'GET') {
        if (!(await hasReadPermission(request, url, env))) return json({ ok: false, error: 'unauthorized' }, 401);
        const format = String(url.searchParams.get('format') || 'json').toLowerCase();
        if (['json', 'csv', 'md'].indexOf(format) < 0) {
          return json({ ok: false, error: 'format 仅支持 json / csv / md' }, 400);
        }
        const limit = Math.max(1, Math.min(1000, Number(url.searchParams.get('limit') || 500) || 500));
        const items = (await listMessages(env, limit)).map(decorateMessage);
        const log = await readDeliveryLog(env);
        const deliveries = {};
        for (const x of (log.items || [])) {
          if (!x || !x.eventId) continue;
          (deliveries[x.eventId] = deliveries[x.eventId] || []).push({
            channel: x.channel || 'wecom', ok: Boolean(x.ok), error: String(x.error || '').slice(0, 120),
          });
        }
        let text;
        let type;
        if (format === 'json') {
          text = JSON.stringify({
            version: VERSION, exportedAt: new Date().toISOString(), count: items.length,
            messages: items.map((m) => ({
              id: m.id, title: m.title, content: m.content, type: m.type, source: m.source,
              timestamp: m.timestamp, time: new Date(Number(m.timestamp)).toISOString(),
              deliveries: deliveries[m.id] || [],
            })),
          }, null, 2);
          type = 'application/json; charset=utf-8';
        } else if (format === 'csv') {
          // CSV 公式注入防护：Excel 会把 = + - @ 开头的单元格当公式执行。
          const cell = (v) => {
            let s = String(v == null ? '' : v);
            if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
            return '"' + s.replace(/"/g, '""') + '"';
          };
          const lines = ['id,title,content,type,source,timestamp,time,deliveries'];
          for (const m of items) {
            lines.push([m.id, m.title, m.content, m.type, m.source, m.timestamp,
              new Date(Number(m.timestamp)).toISOString(),
              (deliveries[m.id] || []).map((d) => d.channel + ':' + (d.ok ? 'ok' : 'fail')).join('|'),
            ].map(cell).join(','));
          }
          text = '\ufeff' + lines.join('\r\n');
          type = 'text/csv; charset=utf-8';
        } else {
          const lines = ['# 通知导出', '', '导出时间：' + new Date().toISOString(), '数量：' + items.length, ''];
          for (const m of items) {
            lines.push('## ' + (m.title || '（无标题）'), '',
              '- 时间：' + new Date(Number(m.timestamp)).toISOString(),
              '- 来源：' + (m.source || 'api'), '- ID：' + String(m.id), '',
              String(m.content || ''), '');
          }
          text = lines.join('\n');
          type = 'text/markdown; charset=utf-8';
        }
        const stamp = new Date().toISOString().slice(0, 10);
        return new Response(text, {
          status: 200,
          headers: {
            'Content-Type': type,
            'Content-Disposition': 'attachment; filename="notify-' + stamp + '.' + (format === 'md' ? 'md' : format) + '"',
            'Cache-Control': 'no-store',
            ...SECURITY_HEADERS,
          },
        });
      }

      // 统计看板数据：一次 list + 最多 500 次 get，仅在打开看板时请求，不参与轮询
      if (path === '/api/stats' && method === 'GET') {
        if (!(await hasReadPermission(request, url, env))) return json({ ok: false, error: 'unauthorized' }, 401);
        const messages = await listMessages(env, 500);
        const dayKey = (ts) => new Date(Number(ts) + 8 * 3600 * 1000).toISOString().slice(0, 10);
        const days = [];
        for (let i = 13; i >= 0; i--) {
          days.push({ date: new Date(Date.now() - i * 86400000 + 8 * 3600 * 1000).toISOString().slice(0, 10), count: 0 });
        }
        const byDay = Object.fromEntries(days.map((d) => [d.date, d]));
        const sources = {};
        const hours = new Array(24).fill(0);
        for (const m of messages) {
          const k = dayKey(m.timestamp || 0);
          if (byDay[k]) byDay[k].count++;
          const s = String(m.source || 'api');
          sources[s] = (sources[s] || 0) + 1;
          hours[new Date(Number(m.timestamp || 0) + 8 * 3600 * 1000).getUTCHours()]++;
        }
        const channels = {};
        for (const c of (await readChannelConfigs(env)).map((x) => ({ id: x.id, name: x.name }))) {
          channels[c.id] = { id: c.id, name: c.name, ok: 0, fail: 0 };
        }
        const log = await readDeliveryLog(env);
        for (const x of (log.items || [])) {
          const id = String((x && x.channel) || 'wecom');
          if (!channels[id]) channels[id] = { id, name: id, ok: 0, fail: 0 };
          if (x.ok) channels[id].ok++; else channels[id].fail++;
        }
        const channelStats = Object.values(channels).map((c) => Object.assign({}, c, {
          rate: c.ok + c.fail ? Math.round(c.ok * 100 / (c.ok + c.fail)) : null,
        }));
        return json({
          ok: true,
          total: await countMessages(env),
          sampled: messages.length,
          truncated: messages.length >= 500,
          daily: days,
          hourly: hours,
          sources: Object.entries(sources).map(([name, count]) => ({ name, count }))
            .sort((a, b) => b.count - a.count).slice(0, 10),
          channels: channelStats,
        });
      }

      // 开放 API：机器可读的 OpenAPI 3.0 描述 + 服务端内嵌文档页
      // v3.6.7：文档会暴露接入地址，未通过查看验证时一律不给（公开模式不受影响）
      if (path === '/openapi.json' && method === 'GET') {
        if (!(await hasReadPermission(request, url, env))) {
          return json({ ok: false, error: 'unauthorized' }, 401);
        }
        return json(OPENAPI_SPEC);
      }
      if (path === '/docs' && method === 'GET') {
        if (!(await hasReadPermission(request, url, env))) {
          // 直接回登录页，用户验证后可继续访问 /docs（登录脚本会记住来源路径）
          return html(applyTurnstile(LOGIN_HTML, env), 401, {}, env);
        }
        return html(renderDocsHtml(), 200, {}, env);
      }

      // L6：租户自查（租户自己的密钥即可，不需要管理主密钥）
      if (path === '/api/tenant' && method === 'GET') {
        if (!tenantId) return json({ ok: false, error: '未指定租户（X-Tenant-ID 或 ?tenant=）' }, 400);
        return json({ ok: true, tenant: publicTenant(tenant, await tenantQuotaUsage(env, tenantId)) });
      }

      // L6：租户注册表（仅管理主密钥 SEND_TOKEN 可读写，密钥在响应中一律脱敏）
      if (path === '/api/tenants' && method === 'GET') {
        if (!hasAdminPermission(request, url, rawEnv)) return json({ ok: false, error: 'unauthorized: 需要管理主密钥 SEND_TOKEN' }, 401);
        const list = await readTenants(rawEnv);
        const out = [];
        for (const t of list) out.push(publicTenant(t, await tenantQuotaUsage(rawEnv, t.id)));
        return json({ ok: true, tenants: out });
      }
      if (path === '/api/tenants' && method === 'POST') {
        if (!hasAdminPermission(request, url, rawEnv)) return json({ ok: false, error: 'unauthorized: 需要管理主密钥 SEND_TOKEN' }, 401);
        const sig = await verifyInboundSignature(request, rawEnv);
        if (!sig.ok) return json({ ok: false, error: sig.error }, 403);
        const body = await parseBody(request);
        let next;
        try {
          const list = await readTenants(rawEnv);
          const id = String(body.id || '').trim().toLowerCase();
          if (list.some((x) => x.id === id)) return json({ ok: false, error: '租户已存在' }, 409);
          const created = normalizeTenant(body);
          list.push(created);
          next = list;
        } catch (e) {
          return json({ ok: false, error: e && e.message ? e.message : '租户配置无效' }, 400);
        }
        await writeTenants(rawEnv, next);
        await appendAudit(rawEnv, 'tenant.create', String(body.id || '').toLowerCase());
        return json({ ok: true, tenant: publicTenant(next[next.length - 1], 0) });
      }
      const tenantMatch = path.match(/^\/api\/tenants\/([a-z0-9][a-z0-9_-]{1,31})$/);
      if (tenantMatch && (method === 'PUT' || method === 'DELETE')) {
        if (!hasAdminPermission(request, url, rawEnv)) return json({ ok: false, error: 'unauthorized: 需要管理主密钥 SEND_TOKEN' }, 401);
        const sig = await verifyInboundSignature(request, rawEnv);
        if (!sig.ok) return json({ ok: false, error: sig.error }, 403);
        const id = tenantMatch[1];
        const list = await readTenants(rawEnv);
        const idx = list.findIndex((x) => x.id === id);
        if (idx < 0) return json({ ok: false, error: '未知租户' }, 404);
        if (method === 'DELETE') {
          list.splice(idx, 1);
          await writeTenants(rawEnv, list);
          await appendAudit(rawEnv, 'tenant.delete', id);
          return json({ ok: true, deleted: id, note: '仅注销租户，历史数据保留，重新创建后可继续读取' });
        }
        const body = await parseBody(request);
        let updated;
        try {
          updated = normalizeTenant(Object.assign({}, body, { id }), list[idx]);
          list[idx] = updated;
        } catch (e) {
          return json({ ok: false, error: e && e.message ? e.message : '租户配置无效' }, 400);
        }
        await writeTenants(rawEnv, list);
        await appendAudit(rawEnv, 'tenant.update', id + ':' + (updated.enabled ? 'on' : 'off'));
        return json({ ok: true, tenant: publicTenant(updated, await tenantQuotaUsage(rawEnv, id)) });
      }

      // 统计
      if (path === '/api/count' && method === 'GET') {
        if (!(await hasReadPermission(request, url, env))) {
          return json({ ok: false, error: 'unauthorized' }, 401);
        }
        return json({ ok: true, total: await countMessages(env) });
      }

      // 方糖 / Server酱 兼容：/<SEND_TOKEN>.send
      const sendMatch = path.match(/^\/([^/]+)\.send$/);
      if (sendMatch && (method === 'GET' || method === 'POST')) {
        const limited = await checkSendRateLimit(request, env);
        if (limited) return limited;
        const sig = await verifyInboundSignature(request, env);
        if (!sig.ok) return json({ ok: false, code: 1, errno: 1, error: sig.error }, 403);
        let key;
        try { key = decodeURIComponent(sendMatch[1]); }
        catch (_) { return json({ ok: false, code: 1, errno: 1, error: 'invalid key encoding' }, 400); }
        const data = method === 'GET'
          ? Object.assign(Object.fromEntries(url.searchParams.entries()), {
              source: url.searchParams.get('source') || 'serverchan',
            })
          : await parseBody(request);
        return await serverchanSend(env, key, data, {
          idempotencyKey: request.headers.get('X-Idempotency-Key'),
          adapter: url.searchParams.get('adapter'),
          source: url.searchParams.get('source'),
        });
      }

      // ===================== RouterHook 专用接收接口 =====================
      // POST /api/routerhook/{event}?device=XXX
      // RouterHook 的 sender.sh 用 `grep "success"` 判定推送成功，因此响应体必须含 "success"。
      // 普通事件（manuINFO/cronINFO/ifUP/newDHCP）立即落库；rh_* 传感器进入 DO 聚合窗口。
      const rhMatch = path.match(/^\/api\/routerhook\/([^/]+)$/);
      if (rhMatch && method === 'POST') {
        const limited = await checkSendRateLimit(request, env);
        if (limited) return limited;
        const sig = await verifyInboundSignature(request, env);
        if (!sig.ok) return json({ ok: false, error: sig.error, success: 'failed' }, 403);
        let event;
        try { event = decodeURIComponent(rhMatch[1]); } catch (_) { event = rhMatch[1]; }
        // 事件名白名单：字母数字下划线短横线（rh_dev_<mac> 去冒号后符合）
        if (!/^[A-Za-z0-9_-]{1,80}$/.test(event)) {
          return json({ ok: false, error: 'invalid event' }, 400);
        }

        // 严格 JSON 解析：非法 JSON 必须 400（parseBody 会吞错返回 {}，这里不能复用）
        const rawText = await request.text();
        if (!rawText || !rawText.trim()) return json({ ok: false, error: 'empty json body' }, 400);
        let rhBody;
        try { rhBody = JSON.parse(rawText); } catch (_) { return json({ ok: false, error: 'invalid json' }, 400); }
        if (!rhBody || typeof rhBody !== 'object' || Array.isArray(rhBody)) {
          return json({ ok: false, error: 'invalid json object' }, 400);
        }

        // 鉴权：复用现有发送密钥体系（X-Token / Authorization Bearer / body token / query token）
        if (!(await hasSendPermission(request, url, env, rhBody))) {
          return json({ ok: false, error: 'unauthorized' }, 401);
        }

        const device = rhResolveDevice(event, rhBody, url);
        const msgType = rhText(rhBody.msgTYPE);
        let formatted;
        let aggregated = false;

        if (event.indexOf('rh_') === 0 || (!msgType && Object.prototype.hasOwnProperty.call(rhBody, 'state'))) {
          // 传感器：body 无 msgTYPE，靠 URL 路径识别；优先用 msgTYPE 作为事件名（若存在）
          const sensorEvent = event.indexOf('rh_') === 0 ? event : ('rh_' + event);
          const sensor = parseRhSensor(sensorEvent, rhBody);
          sensor.device = device.key;
          const stub = env.ROUTERHOOK_SENSOR;
          if (stub && typeof stub.idFromName === 'function') {
            const id = stub.idFromName(device.key);
            await stub.get(id).fetch(new Request('https://routerhook-do/ingest', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ sensor, device: device.key }),
            }));
            aggregated = true;
            formatted = null; // 由 DO Alarm 到期后生成汇总
          } else {
            // DO 未绑定：降级为立即单条通知，保证数据不丢失
            formatted = formatRhSensorSingle(sensor, device);
          }
        } else if (msgType === 'manuINFO' || event === 'manuINFO') {
          formatted = formatRhStatus(rhBody, device, false);
        } else if (msgType === 'cronINFO' || event === 'cronINFO') {
          formatted = formatRhStatus(rhBody, device, true);
        } else if (msgType === 'ifUP' || event === 'ifUP') {
          formatted = formatRhIfUp(rhBody, device);
        } else if (msgType === 'newDHCP' || event === 'newDHCP') {
          formatted = formatRhNewDhcp(rhBody, device);
        } else {
          // 未知事件：通用接收，不丢弃有效数据
          formatted = formatRhUnknown(event, rhBody, device);
        }

        let wecom = { configured: false, ok: false, skipped: true };
        let data = null;
        if (formatted) {
          const seq = await nextMessageSeq(env);
          const message = await saveMessage(env, {
            title: formatted.title,
            content: formatted.content,
            type: 'text',
            source: formatted.source,
          }, seq);
          wecom = await pushToWecom(env, message); // best-effort
          await dispatchReach(env, message);        // v2.3：直达目标同样 best-effort
          data = { pushid: message.id, timestamp: message.timestamp, source: formatted.source };
        }
        // RouterHook sender.sh 判定成功的唯一依据是响应体包含 "success"
        return json({
          ok: true,
          success: 'success',
          code: 0,
          errno: 0,
          message: 'success',
          aggregated,
          data,
          wecom,
        });
      }

      return json({ ok: false, error: 'not found' }, 404);
    } catch (err) {
      if (err instanceof BodyTooLargeError) {
        return json({ ok: false, error: '请求体过大（上限 256KB）' }, 413);
      }
      // 不向客户端暴露内部异常细节（可能含 KV 结构/配置敏感信息）。
      // 详细堆栈写入 console，可在 Cloudflare Dashboard → Workers → Logs 查看。
      console.error('[notify] unhandled error:', err && err.stack ? err.stack : err);
      return json(
        { ok: false, error: 'internal server error' },
        500
      );
    }
  },
};
