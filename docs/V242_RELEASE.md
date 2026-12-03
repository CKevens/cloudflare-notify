# v2.4.2 发布说明

## 本次更新

- **顶部栏新增 GitHub 图标**：主界面顶部状态栏在「API 文档」旁加入 GitHub 图标入口，点击在新标签页打开项目主页（`https://github.com/CKevens/cloudflare-notify`）。
- **视觉一致**：图标为内联 SVG（官方 GitHub mark），尺寸 35×35，与相邻按钮同款圆角边框与悬停/聚焦反馈；深浅主题自动适配，中文/英文界面均有对应提示文案。
- **安全外链**：使用 `target="_blank" rel="noopener noreferrer"`，避免新页面反向操作与来源泄漏；内联 SVG 不触发 CSP 资源加载策略。

## 兼容与升级

- 仅新增一个顶部栏图标链接，通知发送/接收、鉴权、渠道、直达、团队版、Turnstile 等既有功能零改动。
- 单文件部署方式不变，不新增任何绑定、Secret 或依赖；重复部署同一 Worker 名仍是升级，不清空历史消息。
- `/api/status` 的 `version` 返回 `2.4.2`。

## 验证

- 20 套测试全绿。
- 真实渲染验证：图标出现在「API 文档」右侧，链接与 `target`/`rel` 属性正确，与相邻文字按钮垂直居中偏差 < 0.01px，无 JS 错误。

## 既有能力

单文件部署、Web 收件箱、密钥分层轮换、服务端鉴权 + HttpOnly 会话 Cookie、可选 Turnstile、富文本白名单消毒、变量模板、9 种推送接入面板、企业微信/钉钉/飞书多渠道、最后一公里直达、团队版开关、RouterHook 全兼容 + Durable Object 聚合、消息导出、双语界面、统计看板、API 文档。

**许可**：个人及非营利用途免费（PolyForm Noncommercial 1.0.0）；商业用途详见 `COMMERCIAL_LICENSE.md`。
