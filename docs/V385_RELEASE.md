# v3.8.5 — 修复桌面端页脚横条与上方内容自适应对齐

## 问题
电脑端底部白色圆角页脚横条（Power By ...）比上方内容区窄，左右边界缩进，未随窗口宽度自适应对齐。

## 根因
页脚 `.site-foot` 单独限宽 `max-width: 1220px`、左右 padding 固定 `20px`（600px 以下 `8px`），而主内容 `.wrap` 实际限宽 `min(1440px, 100%)`、左右 padding 随断点变化（`20/18/12/10px`）。在 1220–1440px 桌面宽度或窄屏下，两者宽度与左右边距不一致，导致错位。

## 修复
- 引入 `--page-pad` 变量驱动左右内边距：基础 `20px`，≤1180px `18px`，≤760px `12px`，≤380px `10px`；`.wrap` 与 `.site-foot` 的所有左右 padding 均引用该变量，断点只改变量值。
- 页脚限宽由 `1220px` 改为与 `.wrap` 一致的 `min(1440px, 100%)`，超宽屏同为 `1440px`。
- 内页与登录页共用同一 `UI_CSS`，页脚对齐一并生效；其余 API、鉴权、适配器、渠道配置与线上绑定均保持不变；`/api/status` 版本返回 `3.8.5`。

## 验证
- 新增 `tests/ui/_test_footer_align.mjs`（14/14：共用变量、限宽一致、各断点 padding 同步、DOM 与变量解析），更新 `tests/core/_test_v370.mjs` 页脚限宽断言。
- 全量 40 项 MJS 测试与 2 项 Python 一键部署测试全部通过；渲染语法与 DOM 校验通过。
- 线上 Worker 已部署，`/api/status` 返回 `3.8.5`，线上验证 22/22 PASS（含页脚对齐特征与 VoHive2 端到端，验证后恢复原配置）。

**许可**：个人及非营利用途免费（PolyForm Noncommercial 1.0.0）；商业用途详见 `COMMERCIAL_LICENSE.md`。
