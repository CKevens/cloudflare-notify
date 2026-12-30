# v3.8.10 · 功能菜单与统计/通知全宽横向平铺

将主面板由「左窄右宽」改为全宽横向平铺：功能菜单的 7 个入口按钮横向一行铺开，统计看板与最近通知左右并排展示，消除左侧大片留白，让宽屏空间得到充分利用。

## 变更

- **功能菜单横向平铺**：`.side-menu-grid` 由 2 列网格改为 `flex-wrap` 横向平铺，7 个入口按钮 `flex: 1 1 150px` 等宽自动撑满整行，窄屏（≤420px）自动转为满宽单列，保留强调色圆点、标题、说明、箭头与按压动效。
- **全宽单列主骨架**：`.panel-cols` 收为 `minmax(0, 1fr)` 单列全宽；`#sideMenuCard` 独占整行横跨页面，不再挤在 380px 左列。
- **统计看板与最近通知并排**：`.panel-main` 改为 `repeat(2, minmax(0, 1fr))` 两列网格、`align-items: stretch` 等高齐平，`#sec-stats` 与 `#sec-list` 左右平铺；团队模块 `#sec-team` 以 `grid-column: 1 / -1` 跨整行；≤980px 自动回退单列。
- **响应式同步**：1180px 断点统计卡片收窄为两列避免拥挤，其余断点、Apple 毛玻璃/弹簧动效、深色模式与全部业务功能不变。

## 验证

- 同步更新 `_test_side_popup.mjs` / `_test_ui_cards.mjs` / `_test_ui_pager.mjs` / `_test_ui_responsive.mjs` 中布局骨架断言为横向平铺断言。
- 全量 42 项 MJS 测试与 2 项 Python 一键部署测试通过；渲染语法与 DOM 校验通过（`_test_real_ts.mjs` 为外部 Cloudflare Turnstile 联网验证，沙箱偶发超时，与本次 UI 改动无关）；浏览器截图确认桌面与弹窗视觉效果。
- 线上 Worker 已部署，`/api/status` 返回 `3.8.10`；其余 API、鉴权、适配器、渠道配置与线上绑定均保持不变。

**许可**：个人及非营利用途免费（PolyForm Noncommercial 1.0.0）；商业用途详见 `COMMERCIAL_LICENSE.md`。
