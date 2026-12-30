# v3.8.4 — 推送接入示例代码改为自动换行

## 改动
「推送接入」示例代码块由横向滚动改为容器内自动换行，窄屏与手机阅读更舒适：
- `.intg-code` 改为 `white-space:pre-wrap; word-break:normal; overflow-wrap:anywhere`：保留缩进与原有换行，按词边界折行，仅超长 token（如 URL）才断行，不产生横向滚动条。
- 移除独立行号列（`.code-ln` / `#intgLn`）及对应 JS 渲染：自动换行后物理行数多于逻辑行数，静态行号必然错位，故一并去掉，代码区更简洁。
- `.code-body` 收敛为单列垂直滚动容器（长代码折叠展开后纵向滚动），右侧留白避让复制按钮；移动端同步调整（字号 12px）。
- 其余 API、鉴权、适配器、渠道配置与线上绑定均保持不变；`/api/status` 版本返回 `3.8.4`。

## 验证
- 更新 `tests/ui/_test_code_block.mjs`（11/11：自动换行 CSS、无行号列、DOM 高亮与多行保留）、`tests/ui/_test_ui_v21.mjs` 行号断言改为自动换行断言。
- 全量 39 项 MJS 测试与 2 项 Python 一键部署测试全部通过；渲染语法与 DOM 校验通过。
- 线上 Worker 已部署，`/api/status` 返回 `3.8.4`，线上验证 21/21 PASS（含自动换行特征与 VoHive2 端到端，验证后恢复原配置）。

**许可**：个人及非营利用途免费（PolyForm Noncommercial 1.0.0）；商业用途详见 `COMMERCIAL_LICENSE.md`。
