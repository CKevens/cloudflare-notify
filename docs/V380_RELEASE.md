# v3.8.0 · 入站来源适配器

面向 VoHive2 等「报文格式固定、发端无法修改」的 Webhook：新增可配置的入站来源适配器，按来源把原始报文字段自定义映射到标题与正文，解决正文全部落进标题、推送时被标题长度限制截断导致内容不完整的问题。

## 问题背景

VoHive2 的 Webhook 报文为固定结构，正文全在 `text` 字段，没有 `title` / `content` 之分：

```json
{
  "event": "sms_received",
  "timestamp": "2026-12-30T13:00:00+08:00",
  "text": "完整短信正文……",
  "meta": { "device_label": "客厅网关", "device_id": "wwan0", "event": "sms_received" }
}
```

旧逻辑取 `title || text` 作标题、`content || desp || body` 作正文，因此 `text` 全部进入标题；标题在落库时被截断到 200 字符，群机器人推送侧标题更短，长正文因此丢失。

## 改动

- **可配置适配器**：新增 KV 配置 `meta:adapters` 与 `/api/adapters`（GET 查看权限 / PUT 管理主密钥），在「规则与模板」面板增加「入站来源适配器（JSON）」输入框，随「保存规则」一并保存。
- **字段映射**：映射模板支持 `{{字段路径}}`（点号嵌套路径如 `{{text}}`、`{{meta.device_label}}`，兼容 GET query 的扁平点号键）与现有 `{内置变量}` 混用，单次替换、控制字符清洗、防原型链路径、限长。
- **来源匹配**：支持三种方式——`match.fields` 按报文特征自动识别（无需改发端）、`match.source` 按来源标识精确匹配、发送时 URL 加 `?adapter=名称` 显式指定（优先级最高）。
- **三条入站链路统一生效**：`GET /send`、`POST /api/send`、方糖兼容 `/<key>.send`；命中适配器后清除 `text`/`desp`/`body` 别名，避免映射标题为空时回退把长正文重新塞进标题。
- **安全与兼容**：配置数量、字段路径、模板长度均有校验；未配置适配器时行为与旧版完全一致；不新增绑定、Secret 或迁移。

## 推荐配置（VoHive2）

在「规则与模板 → 入站来源适配器」填入以下 JSON 并保存即可，无需改动 VoHive2 发端：

```json
{
  "vohive2": {
    "name": "VoHive2",
    "match": { "fields": ["event", "text", "meta"], "hasNoTitle": true },
    "map": {
      "title": "[{{meta.device_label}}] {{event}}",
      "content": "{{text}}",
      "type": "text",
      "source": "vohive2"
    }
  }
}
```

效果：标题为 `[客厅网关] sms_received`（简短），正文为完整 `text`（上限 20000 字符），来源标记为 `vohive2`。若其它来源也可能含 `event`/`text`/`meta`，可改用 `match: { "source": "vohive2" }` 并在 VoHive2 Webhook URL 追加 `?source=vohive2` 精确命中。

## 验证

- 新增 `tests/core/_test_adapters.mjs`：VoHive2 长正文拆分、三种匹配方式、模板与内置变量混用、原型链防护、三入口一致、接口鉴权与校验、向后兼容（21/21）。
- 全量 38 项 MJS 测试与 Python 一键部署测试全部通过；线上 Worker 已部署，`/api/status` 返回 `3.8.0`，VoHive2 真实报文端到端验证 14/14 通过，验证后已恢复原适配器配置。

**许可**：个人及非营利用途免费（PolyForm Noncommercial 1.0.0）；商业用途详见 `COMMERCIAL_LICENSE.md`。
