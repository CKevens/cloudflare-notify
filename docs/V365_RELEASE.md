# v3.6.5 发布说明

## 本次更新

统一产品品牌识别，三处页面（主界面、登录页、API 文档）的品牌区一次性对齐。

- **新 logo**：左侧图标改为紫色渐变圆角方块 + 白色四角星，使用内联 SVG 绘制，不再依赖 `✦` 字符字体，桌面与手机显示一致。
- **新名字**：品牌标题由「通知中心」改为 **Cloudflare Notify**，中文与英文界面统一。
- **新介绍**：副标题改为「Cloudflare Notify 消息推送中心 · 开源 · 免费 · 免服务器的消息通知服务」，一句话说清产品定位。
- **页面 title**：主界面、登录页与 API 文档页的浏览器标题统一为 **Cloudflare Notify**。
- **README 同步**：首行标题与简介采用新品牌表述，全部 README 截图按 v3.6.5 真实界面重新生成并脱敏为 `notify.example.com`。

## 兼容与升级

- 仅修改品牌展示（HTML 文本、SVG、CSS 与 `title`），交互、接口、鉴权、存储结构零改动。
- 分页、双列面板、方片卡片、团队版、Turnstile、模板、静默时段、幂等、限流、审计、导出、统计、双语与全设备响应式均不变。
- `/api/messages` 的 version 短路修复（v3.6.4）保留；单文件部署方式不变，不新增任何绑定、Secret 或依赖。
- `/api/status` 的 `version` 返回 `3.6.5`；完整说明见本文档。

## 验证

- 新增品牌专项 `_test_brand.mjs` 16/16：三处页面 title、名字、介绍整句、紫色渐变、四角星 SVG、无旧 `✦` 与旧「通知中心」品牌文本。
- 渲染语法 `_test_render_syntax.mjs` 与 DOM `_test_render_dom.mjs` 全部通过，5 个 script 块语法有效、无 JS 运行时错误。
- 全量 MJS 测试 26 个脚本与响应式审计全部通过。
- 一键部署脚本重内嵌 v3.6.5 并与客户包字节一致；README 截图由真实渲染重新生成并脱敏。

**许可**：个人及非营利用途免费（PolyForm Noncommercial 1.0.0）；商业用途详见 `COMMERCIAL_LICENSE.md`。
