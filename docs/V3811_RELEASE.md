# v3.8.11 · 菜单一行 7 按钮、通知 8 条与统计看板对齐、底部间距收紧

在 v3.8.10 全宽横向平铺的基础上，进一步打磨对齐与留白：功能菜单严格一行 7 个等宽按钮，最近通知默认每页 8 条并与统计看板左右等高、内部结构对齐，底部卡片与页脚的间距收紧到与顶部导航对称。

## 变更

- **功能菜单一行 7 个按钮**：`.side-menu-grid` 改为 `repeat(7, minmax(0, 1fr))` 等宽 7 列，桌面端严格一行平铺；窄屏阶梯回退（≤980px 4 列 / ≤600px 2 列 / ≤360px 单列）。
- **最近通知默认 8 条**：分页下拉新增并默认选中「8 条」（`pageSize: 8`），保留 10 / 20 / 50 / 全部选项，使通知卡片高度与统计看板接近、左右平衡。
- **统计看板与最近通知左右对齐**：两卡片延续 `.panel-main` 两列 `align-items: stretch` 等高齐平；`#sec-list > .list-head:first-child` 补齐与统计看板 `.tool-head` 一致的 `padding-bottom: 12px` / `margin-bottom: 14px` / `border-bottom`，标题栏与分隔线水平对齐，内容起始齐平；≤980px 回退单列。
- **底部间距与顶部对应**：`.wrap` 底部 padding 由 56px 收紧至 18px、`.site-foot` 顶部 margin 归零，卡片底到页脚间距由 70px 降至 18px，与顶部导航到卡片的 18px 对称；移动端为悬浮栏预留的底部空间保持不变。
- Apple 毛玻璃/弹簧动效、深色模式、弹出窗与全部业务功能不变。

## 验证

- 同步更新 `_test_footer_align.mjs` / `_test_pager_dom.mjs` / `_test_side_popup.mjs` / `_test_ui_pager.mjs` 中默认条数与布局断言。
- 全量 42 项 MJS 测试与 2 项 Python 一键部署测试通过；渲染语法与 DOM 校验通过（`_test_real_ts.mjs` 为外部 Cloudflare Turnstile 联网验证，沙箱偶发超时，与本次 UI 改动无关）；浏览器截图确认一行 7 按钮、8 条对齐与底部间距。
- 线上 Worker 已部署，`/api/status` 返回 `3.8.11`；其余 API、鉴权、适配器、渠道配置与线上绑定均保持不变。

**许可**：个人及非营利用途免费（PolyForm Noncommercial 1.0.0）；商业用途详见 `COMMERCIAL_LICENSE.md`。
