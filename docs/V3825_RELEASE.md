# v3.8.25 发布说明

## Turnstile 全状态 Apple 美化，消除待验证态 1px 黑边

v3.8.24 用 `.ts-done` 覆盖层美化了「成功态」，但待验证 / 加载 / 失败 / 过期 / 超时等状态仍露出真实 Turnstile iframe，其跨域 iframe 内部（DevTools 中 `#_5e0dca…`）由 Cloudflare 画了一圈 `1px #D9D9D9` 灰黑边框 + `#F8F8F8` 灰底，形成用户所见「黑边」。本版通过「iframe 四向扩 2px 负偏移 + 容器 `overflow:hidden` 12px 圆角统一裁切」将那圈 1px 边框物理裁出可视区，并把错误提示条统一为 Apple 风格，使所有状态均为干净的单层圆角框，业务与 token 校验完全不变。

### 根因
- 像素量色：真实待验证态 iframe 内边框 `rgb(217,217,217)` = `#D9D9D9`，内部 `#F8F8F8`；成功态已由覆盖层接管为纯白淡边。
- 该 1px 边框画在跨域 iframe 内部，父页面 CSS 无法穿透改色；用户实测在 DevTools 中把该元素 `border: 1px` 改为 `0` 即无黑边，但无法固化到代码，故改用裁切方案物理消除。

### 改动
- **消除黑边（双保险）**：
  - 新增 `.login-card .ts-widget > div:not(.ts-done)` 及其子元素、iframe 的 `border: 0 !important; outline: 0 !important; box-shadow: none !important;`，清除 Turnstile 插入的 wrapper / iframe 自身可能携带的边框。
  - iframe 由 `width:100% / height:65px / margin:0` 改为 `width:calc(100% + 4px) / height:calc(65px + 4px) / margin:-2px 0 0 -2px`，四向各扩 2px 并负偏移，把 iframe 内部那圈 1px 边框挤出容器可视区；容器 `overflow:hidden` + 12px 圆角统一裁出 Apple 圆弧，并由 `1px solid var(--lg-card-border)` 提供极淡边框。
- **全状态 Apple 提示条**：`body.login-body .ts-msg` 统一为 12px 圆角、`var(--lg-err-bg)` / `var(--lg-err-text)` 浅红提示条并带 200ms 淡入，覆盖验证失败 / 过期 / 超时 / 加载错误各态；`.ts-msg.info` 用 Apple 蓝（不与成功绿混淆）。
- **不变项**：成功态 `.ts-done` 覆盖层与 `callback` / `error-callback` / `expired-callback` / `timeout-callback` / `reset()` 的 `is-done` 切换、`size:"flexible"`、主题 `auto`、token 签发与 `/api/login` 校验、Cookie 鉴权、表单字段与文案、错误处理与 `/docs` 跳转全部保留；无外部资源，图标全内联 SVG。

## 验证
- 新增 v3.8.25 专项测试（25 项，含黑边消除规则、全状态 Apple 提示条、回调流转零改动，及带真实 1px `#D9D9D9` 边框模拟 iframe 的 390px 待验证/成功/失败、深色、1280px 桌面、360px 窄屏真实几何断言）；同步更新 v3.8.20–v3.8.22 的 iframe 断言与 11 处历史测试版本断言。全量 MJS（53/53）与 Python（2/2）通过，渲染语法与 DOM 校验通过。
- 待验证态、成功态、失败态、深色、桌面、加载态截图确认：待验证态内部 1px 黑边被完全裁掉、呈现干净单层圆角框，内容与输入框等宽对齐、无溢出裁切。
- 线上 Worker 已部署，7 个绑定保留，`/api/status` 返回 `3.8.25`，线上验证 55/55 通过（含 VoHive2 端到端，验证后恢复原配置）。

**许可**：个人及非营利用途免费（PolyForm Noncommercial 1.0.0）；商业用途详见 `COMMERCIAL_LICENSE.md`。
