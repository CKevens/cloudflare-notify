# v3.8.6 · 通用 JSON报文适配器 + VoHive2 接入优化

对应 GitHub Issue #1：把 v3.8.0 引入的「入站来源适配器」正式升级为通用的「JSON报文适配器」，并依据议题原文优化 VoHive2 接入示例，让 GitHub / Grafana / NAS / 各类设备那些「格式固定、发端改不了字段」的 Webhook 都能零改代码接入。

## 议题背景（Issue #1）

VoHive2 的 Webhook 只出不进、固定 `POST application/json`，报文结构固定为 `event`/`timestamp`/`text`/`meta`，上游只能配置 `urls` 与 `text_template`（占位符仅 `text`/`event`/`timestamp`/`device_id`/`device_name`/`device_label`），不会发出 `title`/`content`/`desp`。旧逻辑 `title || text` 把整段短信（含换行）当标题，正文为空，标题还会被 200 字符截断，长短信有丢内容风险。

议题的期望不是加一个 VoHive2 特判，而是提供通用的「JSON报文适配器」：不同消息来源可自定义字段映射与标题模板，与项目「已有脚本通常只需替换发送地址」的定位一致。

## 改动

- **命名与定位升级**：将「入站来源适配器」统一升级呈现为「JSON报文适配器」——面板标签、说明、`/api/adapters` 接口描述、推送接入示例一致，服务端引擎（v3.8.0 已支持任意 `{{字段路径}}`、多来源、多匹配方式）保持不变，完全向后兼容。
- **新增第 11 种接入方式 `JSON报文适配器`**：在「推送接入」提供开箱即用的多来源模板（GitHub / Grafana / NAS），展示 `match.fields` 自动识别、`match.source` 精确匹配、`?adapter=规则名` 显式指定三种命中方式，以及 `{{字段路径}}` 与 `{内置变量}` 混用；接入徽标由「10 种方式」更新为「11 种方式」。
- **优化 VoHive2 接入示例**：补全 6 种事件类型（`sms_received`/`incoming_call`/`ip_rotated`/`notification`/`raw`/`webhook_test`）、`text_template` 占位符限制、上游链路（VoHive2 → `/send` → 企微群机器人/自建应用）说明；保留推荐映射 `[{{meta.device_label}}] {{event}}` + `{{text}}`，并说明「标题为简短摘要、正文为完整 text（上限 20000 字符）」。
- **「规则与模板」提示通用化**：说明面向 VoHive2 / GitHub / Grafana / NAS 等固定报文 Webhook，并指向「推送接入 → JSON报文适配器」查看模板；`fAdapters` 输入框与 `meta:adapters` 存储格式不变。
- 其余 API、鉴权、渠道配置与线上绑定均保持不变；`/api/status` 版本返回 `3.8.6`。

## 通用适配器示例（可直接照抄）

在「规则与模板 → JSON报文适配器」保存：

```json
{
  "github": { "name": "GitHub", "match": { "source": "github" }, "map": { "title": "[GitHub] {{repository.full_name}} {{action}}", "content": "{{issue.title}} · {{issue.body}}", "source": "github" } },
  "grafana": { "name": "Grafana", "match": { "fields": ["title", "state", "alerts"] }, "map": { "title": "[Grafana {{state}}] {{title}}", "content": "{{message}}", "type": "markdown", "source": "grafana" } },
  "nas": { "name": "NAS", "match": { "fields": ["hostname", "event", "message"], "hasNoTitle": true }, "map": { "title": "[{{hostname}}] {{event}}", "content": "{{message}}", "source": "nas" } }
}
```

发端把 Webhook 指向 `/api/send?token=<密钥>&adapter=github`（或 `grafana` / `nas`），也可省略 `?adapter=` 靠 `match.fields` 自动识别；未命中任何规则时保持默认行为，零影响。

## 验证

- 更新 `tests/integration/_test_integrations.mjs`（11 种接入、VoHive2 事件与 `text_template` 断言、通用适配器多来源断言）、`tests/ui/_test_render_dom.mjs`、`tests/ui/_test_ui_polish.mjs`。
- 在 `tests/core/_test_adapters.mjs` 新增 F 段（25/25）：GitHub / Grafana / NAS 三类真实固定报文端到端映射、未命中规则时向后兼容。
- 全量 40 项 MJS 测试与 2 项 Python 一键部署测试全部通过；渲染语法与 DOM 校验通过。
- 线上 Worker 已部署，`/api/status` 返回 `3.8.6`，线上验证 25/25 通过（含通用适配器示例、VoHive2 优化内容与端到端，验证后恢复原配置）。

**许可**：个人及非营利用途免费（PolyForm Noncommercial 1.0.0）；商业用途详见 `COMMERCIAL_LICENSE.md`。
