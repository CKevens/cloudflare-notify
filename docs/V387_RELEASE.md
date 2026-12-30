# v3.8.7 · Apple UI 设计语言与弹出式导航菜单

对界面进行整体视觉与交互升级，采用 iOS / macOS 设计语言，原生实现、不引入任何前端框架；动画优先使用 CSS `transition`、`@keyframes` 与 `transform` / `opacity`，避免频繁修改 `width` / `height` / `top` / `left` 触发重排。

## 设计系统（组件化 + 设计令牌）

- **设计令牌**：`:root` 与 `@media (prefers-color-scheme: dark)`、`:root[data-theme]` 统一色板——主色 Apple 系统蓝 `#007AFF`，辅助色系统红 `#FF3B30` / 系统绿 `#34C759` / 系统橙 `#FF9500`；浅色背景 `#F5F5F7`，深色背景 `#000000`、卡片 `#2C2C2E`；圆角 `--radius-card: 22px`，弹簧曲线 `--ease-spring: cubic-bezier(0.22, 1, 0.36, 1)`，按压时长 `--dur-press: 180ms`，入场时长 `--dur-enter: 380ms`。
- **字体与层级**：优先 `SF Pro Display` / `SF Pro Text` / `-apple-system` / `Inter`，标题字重 `700`、正文 `400-500`，留白充足、层级清晰。
- **毛玻璃卡片**：`.section`、`.quick-nav`、`.nav-popover`、`.more-menu`、`.confirm-box` 等采用半透明背景 + `backdrop-filter: saturate(180%) blur(20px)`，低透明度边框与柔和扩散低透明阴影（无重阴影）。
- **物理感动效**：`@keyframes apple-card-in`（上移 14px + 淡入 + 模糊 6px 恢复，380ms 弹簧，卡片 40ms 错峰入场）、`apple-pop-in`（弹出式菜单缩放淡入）、`apple-sheet-in`（弹窗上滑）；Tab / 菜单 / 弹窗切换均带物理感，不再生硬线性。
- **按压反馈与可访问状态**：按钮、标签、芯片、菜单项按下 `transform: scale(.96)` + `opacity` 降低（180ms ease-out），hover / active / disabled 全状态齐备；`:focus-visible` 键盘焦点环与 `prefers-reduced-motion` 减少动效适配。

## 弹出式菜单

- 快捷导航由平铺锚点改为「导航」触发按钮 + 毛玻璃弹出面板（`.nav-popover`）：点击展开/收起，选择分区、点击外部或按 Esc 自动关闭，`aria-haspopup` / `aria-expanded` / `aria-controls` / `role="menu"` 无障碍标签齐备。
- 9 个分区锚点仍位于 `#quickNav` 内的弹出面板中，静默开关仍位于「已连接」状态前，双列骨架、10 个功能卡片与全部业务功能保持不变。

## 验证

- 新增 `tests/ui/_test_apple_ui.mjs`（31/31：设计令牌、毛玻璃、弹簧动画、按压反馈、弹出式菜单 DOM 与交互、深色模式、无障碍、组件化与示例数据）；更新 `_test_ui_cards.mjs` / `_test_ui_responsive.mjs` 圆角断言（16px → 22px）。
- 全量 41 项 MJS 测试与 2 项 Python 一键部署测试通过；渲染语法与 DOM 校验通过（`_test_real_ts.mjs` 为外部 Cloudflare Turnstile 联网验证，沙箱偶发超时，与本次 UI 改动无关）。
- 线上 Worker 已部署，`/api/status` 返回 `3.8.7`，线上验证 30/30 通过（含 Apple UI 特征与 VoHive2 端到端，验证后恢复原配置）。
- 其余 API、鉴权、适配器、渠道配置与线上绑定均保持不变。

**许可**：个人及非营利用途免费（PolyForm Noncommercial 1.0.0）；商业用途详见 `COMMERCIAL_LICENSE.md`。
