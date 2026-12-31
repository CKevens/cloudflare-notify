# v3.8.22 发布说明

## Turnstile 铺满背景框 + 同圆弧角

在 v3.8.21 登录页定稿基础上，优化人机验证区域：让 Turnstile 组件完全铺满预设浅灰背景框（去除四周留白），并将组件四角裁成与背景框一致的圆弧角。业务结构、文案、表单字段、Turnstile 渲染参数与接口逻辑完全不变。

### 视觉与布局
- **铺满无留白**：`.login-card .ts-widget` 去掉内边距（`padding: 0`），由 `display:flex` 改为 `display:block` 并加 `overflow:hidden`，让内部组件完全贴合背景框，不再有四周留白。
- **同圆弧角**：容器保持 `--lg-radius-ctrl`（12px）圆角 + `overflow:hidden` 裁切，内部 iframe 设 `width:100% !important`、`max-width:100% !important`、`height:65px`、`border:0 !important`、`margin:0 !important`、`border-radius: var(--lg-radius-ctrl) !important`，四角圆弧与背景框完全贴合。
- **真实组件约束**：真实 Cloudflare Turnstile 为跨域 iframe，通过容器 `overflow:hidden` + `border-radius` 裁切四角并去内边距实现铺满；渲染参数 `size:"flexible"`、主题 `auto` 与回调逻辑均不变。

### 不变项
- 表单字段、文案与 i18n 键、`/api/login` 请求与 Cookie 校验、Turnstile 刷新、错误处理与 `/docs` 返回跳转逻辑完全保留；无外部 CSS/JS/字体/图片资源。

## 验证
- 新增 v3.8.22 专项测试（32 项，含容器零内边距 / overflow:hidden / 圆弧角一致 / 组件铺满 / 与输入框等宽的桌面、移动、错误态、深色真实几何断言）；同步更新 v3.8.20 与 v3.8.21 的 Turnstile 断言。全量 MJS（50/50）与 Python（2/2）测试通过，渲染语法与 DOM 校验通过。
- 浏览器截图确认常规态、错误态与深色下 Turnstile 铺满、圆角一致、无溢出无重叠；README 登录配图脚本版本同步。
- 线上 Worker 已部署，7 个绑定保留，`/api/status` 返回 `3.8.22`，线上验证 55/55 通过（含 VoHive2 端到端，验证后恢复原配置）。

**许可**：个人及非营利用途免费（PolyForm Noncommercial 1.0.0）；商业用途详见 `COMMERCIAL_LICENSE.md`。
