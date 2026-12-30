# v3.8.8 · 导航恢复横向平铺

修复 v3.8.7 弹出式导航菜单在部分场景点击被遮挡的问题，将分区导航恢复为横向平铺的锚点胶囊，保留 Apple UI 设计语言与全部交互动效。

## 变更

- **横向平铺导航**：`#quickNav` 内直接平铺 9 个分区锚点（接入 / 渠道 / 直达 / 规则 / 密钥 / 发送 / 团队 / 通知 / 统计），`flex-wrap: wrap` 自动换行，窄屏自然折行，不再需要点开弹出面板，避免菜单被卡片或滚动容器遮挡。
- **移除弹出式导航**：删除 `#btnNavMenu`、`#navPopover`、`#navMenuWrap` 及 `toggleNavMenu` / `closeNavMenu` / `bindNavMenu`，点击锚点直接平滑滚动到对应分区并高亮当前项。
- **保留 Apple 视觉与动效**：毛玻璃导航卡片、胶囊锚点、按压 `transform: scale(.96)` 反馈、弹簧入场与深色模式令牌均不变；`.quick-nav a` 增加 `flex:none; white-space:nowrap` 保证标签不被挤压变形。
- **顺手修复**：点击「团队」锚点改用 `classList.toggle('active', ...)`，不再覆盖 `team-only` 类名。
- 静默开关仍位于「已连接」状态前，双列骨架、10 个功能卡片与全部业务功能保持不变。

## 验证

- 更新 `tests/ui/_test_apple_ui.mjs` 第 4 节为横向平铺导航断言（9 锚点、无弹出面板、flex 换行、点击高亮并保留 team-only、静默开关位置）。
- 全量 41 项 MJS 测试与 2 项 Python 一键部署测试通过；渲染语法与 DOM 校验通过（`_test_real_ts.mjs` 为外部 Cloudflare Turnstile 联网验证，沙箱偶发超时，与本次 UI 改动无关）。
- 线上 Worker 已部署，`/api/status` 返回 `3.8.8`；其余 API、鉴权、适配器、渠道配置与线上绑定均保持不变。

**许可**：个人及非营利用途免费（PolyForm Noncommercial 1.0.0）；商业用途详见 `COMMERCIAL_LICENSE.md`。
