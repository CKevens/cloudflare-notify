# v3.8.17 发布说明

## 概述

优化手机版布局：底部空隙收紧到与顶部对称，隐藏与底部菜单功能重叠的右下角「顶部」悬浮按钮，顶部栏操作按钮收敛到一行显示。

## 变更

### 底部空隙
- `.wrap` 移动端上下 padding 对称：`<600px` 由 `16px / 78px` 改为 `16px / 16px`，手机断点由 `12px / (78px + safe-area)` 改为 `12px / 12px`。
- `.site-foot` 底部 padding 由 `calc(10px + env(safe-area-inset-bottom))` 改为 `0`，`body:not(.login-body)` 底部预留由 `64px` 精确调整到 `63px + safe-area`，仅覆盖固定底部栏高度并留出与顶部对称的间距，消除页脚下方与内容区底部的大块空白。

### 右下角「顶部」按钮
- 手机版隐藏 `.back-to-top`（`display:none !important`），避免与底部固定栏 `.bottom-bar` 中的「回到顶部」功能重叠；桌面版仍保留右下角「↑ 顶部」胶囊。

### 顶部操作按钮一行显示
- `.status` 改为 `flex-wrap:nowrap`，`.status-actions` 由 `flex:1 1 100%` 改为 `flex:0 1 auto; flex-wrap:nowrap`，按钮内边距由 `0 9px` 收紧到 `0 8px`；「个人版」开关与「主题 / EN / GitHub / 退出」在同一行显示，不再换行。

## 验证
- 新增 v3.8.17 移动端专项测试（10 项）并更新受影响断言；全量 MJS 与 Python 测试通过，渲染语法与 DOM 校验通过。
- 浏览器截图与坐标测量确认手机端顶部 5 个操作按钮同处一行、右下角「顶部」隐藏、底部空隙与顶部对称；桌面版与团队版无回归。
- 线上 Worker 已部署，7 个绑定保留，`/api/status` 返回 `3.8.17`，线上验证 53/53 通过（含 VoHive2 端到端，验证后恢复原配置）。

**许可**：个人及非营利用途免费（PolyForm Noncommercial 1.0.0）；商业用途详见 `COMMERCIAL_LICENSE.md`。
