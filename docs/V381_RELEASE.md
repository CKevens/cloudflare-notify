# v3.8.1 · 推送接入新增 VoHive2 Webhook

把 VoHive2 Webhook 作为官方接入示例加进面板「推送接入」卡片，用户无需翻文档即可直接照抄 Webhook 地址与入站来源适配器配置。

## 改动

- **新增第 10 种接入方式**：`VoHive2` 标签，展示两段可直接复制的内容——① VoHive2 发端 Webhook 地址（自动填入当前域名与轮换密钥，带 `?adapter=vohive2` 精确指定）；② 对应的入站来源适配器 JSON（`match.fields` 按 `event`/`text`/`meta` 且无 `title` 的特征自动识别，把 `{{text}}` 映射到正文、`[{{meta.device_label}}] {{event}}` 映射到标题）。
- **徽标同步**：接入卡片徽标由「9 种方式 / 9 ways」更新为「10 种方式 / 10 ways」，与实际接入数一致。
- 其余 API、鉴权、适配器逻辑、渠道配置与线上绑定均保持不变；`/api/status` 版本返回 `3.8.1`。

## 使用方式

1. 在面板「规则与模板 → 入站来源适配器」保存示例中第 2 段 JSON。
2. 把示例中第 1 段地址填入 VoHive2 的通知 Webhook 设置，发端格式无需改动。
3. 也可用 `?adapter=vohive2` 或 `?source=vohive2` 精确命中，优先级高于 `match.fields`。

## 验证

- 新增 `tests/integration/_test_integrations.mjs` VoHive2 示例断言；同步 `_test_render_dom.mjs`、`_test_ui_polish.mjs` 的 10 标签与徽标断言。
- 全量 37 项 MJS 测试与 Python 一键部署测试全部通过；渲染语法与 DOM 校验通过。
- 线上 Worker 已部署，`/api/status` 返回 `3.8.1`，VoHive2 真实报文端到端验证 16/16 通过，验证后已恢复原适配器配置。

**许可**：个人及非营利用途免费（PolyForm Noncommercial 1.0.0）；商业用途详见 `COMMERCIAL_LICENSE.md`。
