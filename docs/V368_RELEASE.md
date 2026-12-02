# v3.6.8 发布说明

**v3.6.8 — 移除 `WECOM_WEBHOOK`，通知渠道统一由网页配置**

企业微信等渠道的 Webhook 已全部由网页「通知渠道」面板保存到 KV `meta:channels`。本版本删除 Worker 里最后的环境变量兜底读取，渠道配置来源从此只有一处，行为更好预测。

## 本次更新

- **删除 env 兜底**：`defaultChannelConfigs()` 不再读取 `env.WECOM_WEBHOOK`；未配置渠道时返回空 Webhook，不再隐式继承环境变量。
- **状态改为派生**：`/api/status` 的 `wecomConfigured` 与 `diagnostics.wecomWebhookSet` 改由 `channels` 中企业微信的 `configured` 计算，不再是「Worker 里有没有 Secret」。
- **错误脱敏简化**：`sanitizePushError(err)` 不再依赖 env，通用 URL / query 脱敏照常生效，Webhook key 不会进日志或 KV。
- **文案统一**：诊断项改名「企业微信推送渠道」，未配置提示与告警正文改为引导到网页「通知渠道」面板，不再出现 `WECOM_WEBHOOK` 字样。
- **一键部署脚本**：移除 `--wecom` 参数与 `WECOM_WEBHOOK` Secret 绑定；企微 / 钉钉 / 飞书 Webhook 部署后在网页填写并保存。客户包内嵌 worker 已重生成至 v3.6.8。
- **文档同步**：`GITHUB_DEPLOY.md`、`TROUBLESHOOTING.md`、部署包说明与交付模板改为网页配置渠道；历史文档标注「历史设计」。

## 兼容与升级

- 已保存到网页「通知渠道」的 Webhook 完全不受影响，推送继续正常。
- 旧部署 Dashboard 里残留的 `WECOM_WEBHOOK` Secret 不再被读取，**可以安全删除**；删除前请确保企业微信 Webhook 已保存在网页渠道面板。
- 不新增任何绑定、Secret 或依赖；消息读写、分页、鉴权、Turnstile、团队版、模板、静默时段、幂等、限流、审计、导出、统计、双语与响应式布局均不变。
- `/api/status` 的 `version` 返回 `3.6.8`。

## 验证

- 新增 `_test_no_wecom_env.mjs` 专项 26/26：源码与内嵌脚本零残留、无 env 时状态来自 KV、残留环境变量不生效、渠道写入读取正常。
- 全量 30 个 MJS 测试 / 审计脚本 0 失败；`_test_delivery.mjs`、`_test_rich.mjs`、`_test_routerhook.mjs` 测试桩已改为从 KV `meta:channels` 提供 Webhook。
- 一键部署脚本与 `cloudflare-notify-deploy-kit` 内嵌 worker 字节一致，均为 v3.6.8。
