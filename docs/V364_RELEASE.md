# v3.6.4 发布说明

## 本次更新

修复面板轮询导致 Cloudflare Workers KV 每日额度被快速消耗的问题。

- **根因**：v3.6 起默认每页 20 条，但 `/api/messages` 的 `version` 增量短路条件在 v3.6.1 被写死为 `limit === 50`。前端轮询（5 秒起、自适应降到 30 秒）带上的 `version` 因此永远无法命中短路，每次刷新都执行 `countMessages()` 的 KV list、`listMessages()` 的 KV list + 20 次 KV get，以及投递日志读取。面板长时间开着时，单日会额外产生数万次 KV 读和数千次 list，触发 Cloudflare 的 50% 用量告警。
- **修复**：短路判定改为只看第一页 `offset === 0 && clientVersion === version`，不再限制 `limit`。前端切换每页条数时本来就会清空 `state.version` 强制拉取，因此不会出现“改了条数却拿到旧数据”的误判。命中短路后接口只返回 `{ ok:true, unchanged:true, version }`，不再访问通知列表。
- **效果**：轮询期间每次只做 1 次版本读取；无新通知时不再全量 list + N 次 get。通知量、分页、搜索、统计、导出、投递明细等行为完全不变。

## 兼容与升级

- `/api/messages` 接口协议不变，仍支持 `limit`、`offset`、`version` 与返回的 `total`/`hasMore`/`unchanged`。
- 仅当 `offset === 0` 且客户端带上的 `version` 与服务端一致时才短路；翻页请求（`offset > 0`）永远返回完整页数据。
- 双列面板、方片卡片、默认 20 条、翻页、团队版、Turnstile、模板、静默时段、幂等、限流、审计、导出、统计、双语与全设备响应式均不变。
- `/api/status` 的 `version` 返回 `3.6.4`；完整说明见本文档。

## 验证

- 分页专项 `_test_ui_pager.mjs`：更新首屏短路回归（10/20/50 条同版本均返回 `unchanged:true`，翻页仍返回完整数据），全量通过。
- 全量 MJS 测试全部通过，渲染语法与 DOM 无运行时错误。
- 线上验证 `_cf_verify_v364.py` 核对 VERSION 3.6.4、短路条件、既有 UI 与分页特征串全部 PASS。
- 一键部署脚本重内嵌 v3.6.4 并与客户包字节一致，空目录单文件端到端解码验证通过。

**许可**：个人及非营利用途免费（PolyForm Noncommercial 1.0.0）；商业用途详见 `COMMERCIAL_LICENSE.md`。
