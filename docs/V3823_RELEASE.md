# v3.8.23 发布说明

## 修复真实 Turnstile 内部留白导致未铺满背景框

v3.8.22 的预览用模拟组件验证，未反映真实 Cloudflare Turnstile iframe 内部约 8px 的内边距与细边框，导致线上成功态/验证态白色卡片四周仍露出浅灰留白、未真正铺满背景框。本版从真实 DOM 与 iframe 尺寸规律出发修复，业务结构与接口逻辑完全不变。

### 根因
- 真实 Turnstile `size:"flexible"` 会给 iframe 内联 `width:100% / min-width:300px / height:65px`，iframe 内部 Cloudflare 渲染的白色卡片自带约 8px 留白，透出的是容器浅灰背景 `--lg-fill`，形成红框中的灰边。
- 预览模拟组件缺少这层内部留白，故 v3.8.22 未能暴露问题。

### 修复
- **底色融合**：新增令牌 `--lg-ts-bg`（浅色 `#FFFFFF`、深色 `#2C2C2E`），与 Turnstile 卡片底色一致，容器 `.ts-widget` 背景改用它，任何亚像素缝隙都与卡片同色、不再露灰边。
- **定高裁切**：容器固定 `height:65px`、`padding:0`、`display:block`、`overflow:hidden`，保留 `--lg-radius-ctrl`（12px）圆弧统一裁四角。
- **挤出留白**：iframe 改为 `width:calc(100% + 16px)`、`height:calc(65px + 16px)`、`margin:-8px 0 0 -8px`、`min-width:0`、`border:0`、`border-radius:0`，四向各扩 8px 并负偏移，把 Cloudflare 内部留白挤出容器可视区，卡片真正铺满、四角圆弧由容器统一裁切。
- **不变项**：`size:"flexible"`、主题 `auto`、回调、表单字段、文案、`/api/login` 与 Cookie 校验、错误处理与 `/docs` 跳转全部保留；无外部资源。

## 验证
- 新增 v3.8.23 专项测试（23 项，含底色令牌/定高裁切/扩 16px 负偏移 8px 断言，及桌面、移动、深色、成功态、360px 窄屏的真实内部留白几何断言）；同步更新 v3.8.20/v3.8.21/v3.8.22 的 Turnstile 断言与版本断言。全量 MJS（51/51）与 Python（2/2）测试通过，渲染语法与 DOM 校验通过。
- 带真实 8px 内边距的模拟 Turnstile 截图确认桌面、移动、深色下卡片铺满无留白、四角圆弧一致、内容不被裁切；README 登录配图脚本版本同步。
- 线上 Worker 已部署，7 个绑定保留，`/api/status` 返回 `3.8.23`，线上验证 55/55 通过（含 VoHive2 端到端，验证后恢复原配置）。

**许可**：个人及非营利用途免费（PolyForm Noncommercial 1.0.0）；商业用途详见 `COMMERCIAL_LICENSE.md`。
