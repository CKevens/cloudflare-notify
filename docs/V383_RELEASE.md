# v3.8.3 — 修复推送接入示例代码块行号与排版

## 问题
「推送接入」示例代码块左侧行号列出现 `123456` 挤成一行的显示异常，且代码被 `word-break:break-all` 硬拆断（`application/json`、`r.json()` 等被拆成两半），既不美观也影响阅读。

## 根因
- `.code-ln` 未设置 `white-space:pre`，JS 用换行符拼接的行号 `1\n2\n3...` 被浏览器折叠成一行 → 红框里的 `123456`。
- `.code-ln` 行高 1.75、无上内边距，与 `.intg-code` 的 1.65、`padding:10px` 不一致 → 行号与代码逐行错位。
- `.intg-code` 的 `white-space:pre-wrap` + `word-break:break-all` 会把长行与单词任意拆断。

## 修复
- `.code-ln` 加 `white-space:pre`，行号按行换行；改为 `position:sticky; left:0` 且背景不透明（去掉 `opacity:.55`），横向滚动时行号固定并遮住下方代码。
- 滚动容器由 `.intg-code` 上移到 `.code-body`（`overflow:auto; max-height:230px; border-radius:8px; border; background`），行号列与代码共用 `line-height:1.65` 与字体，严格逐行对齐。
- `.intg-code` 改为 `white-space:pre; word-break:normal`，长行横向滚动不再拆词；右侧留白 `34px` 避让复制按钮。移动端滚动容器同步改为 `.code-body`（字号 12px，行号一起继承）。
- 其余 API、鉴权、适配器、渠道配置与线上绑定均保持不变；`/api/status` 版本返回 `3.8.3`。

## 验证
- 新增 `tests/ui/_test_code_block.mjs`（12/12：CSS 修复、行号连续编号、行号数 == 代码可见行数、换行分隔）。
- 全量 39 项 MJS 测试与 2 项 Python 一键部署测试全部通过；渲染语法与 DOM 校验通过。
- 线上 Worker 已部署，`/api/status` 返回 `3.8.3`，线上验证 21/21 PASS（含 CSS 修复特征与 VoHive2 端到端，验证后恢复原配置）。

**许可**：个人及非营利用途免费（PolyForm Noncommercial 1.0.0）；商业用途详见 `COMMERCIAL_LICENSE.md`。
