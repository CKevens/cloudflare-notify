# v3.8.15 发布说明

## 概述

统计看板与最近通知均改为和功能菜单一样独占一行全宽铺开，三张主卡片自上而下统一结构、易读易用；柱状图改为全宽固定高度，不再依赖与通知列等高拉伸。

## 变更

### 布局
- `.panel-main` 由两列 `repeat(2, minmax(0, 1fr))` 改为单列 `minmax(0, 1fr)`、`align-items: start`，统计看板与最近通知各占一整行，与上方功能菜单一致。
- `.panel-cols` / `.panel-main` 保持 16px 间距，页面自然滚动、无内部滚动条。

### 统计看板
- 移除旧的两列等高拉伸规则（`#sec-stats { display:flex; flex-direction:column; }` 与 `.stat-block.grow { flex:1 1 0; min-height:0 }`），避免全宽自动高度时柱状图区块被压成 0 高度。
- 24 小时与近 14 天柱状图改为固定高度 `84px`，在全宽下铺满整行、清晰展示。

## 验证
- 同步更新 8 处测试断言；全量 MJS 与 Python 测试通过，渲染语法与 DOM 校验通过。
- 浏览器截图确认桌面、手机与深色模式下功能菜单、统计看板、最近通知三卡均独占一行、柱状图完整无裁切。
- 线上 Worker 已部署，7 个绑定保留，`/api/status` 返回 `3.8.15`，线上验证通过（含 VoHive2 端到端，验证后恢复原配置）。

**许可**：个人及非营利用途免费（PolyForm Noncommercial 1.0.0）；商业用途详见 `COMMERCIAL_LICENSE.md`。
