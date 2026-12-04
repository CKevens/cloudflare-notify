# v3.7.8 发布说明

把 RouterHook 接入的「来源」标识统一为 `RouterHook`，去掉示例里的具体路由器型号（如 RAX50）。RouterHook 是 ASUSGO 软件中心的通用事件回调插件，适用于任何安装了它的路由器，并非仅针对某一具体型号。

## 改动
- **来源标识**：RouterHook 普通事件与传感器汇总消息的「来源」字段统一为 `RouterHook`（此前为 `RouterHook/<设备标识>` 与 `RouterHook/<设备标识>/Sensors`）。来源分布统计与按来源清空仍按 `RouterHook` 归类。
- **多设备区分不变**：不同路由器仍通过标题里的设备名（如 `MyRouter · 手动状态报告`）和 `?device=` 参数区分，Durable Object 传感器聚合仍按设备标识隔离，互不干扰。
- **文档与示例**：`docs/ROUTERHOOK.md` 顶部补充插件介绍链接 `https://www.koolcenter.com/t/topic/29344` 与「通用插件、非特定型号」说明；正文、UI 接入面板 curl 示例、`examples/routerhook-test.sh`、`TROUBLESHOOTING.md`、`docs/preview-integrations.html` 中的具体型号示例改为通用设备名 `MyRouter` / `LivingRoom`。

## 兼容与升级
- 无需新增绑定或 Secret；消息读写、分页、鉴权、渠道配置与 API 行为均不变。
- 仅改变新收到 RouterHook 消息的「来源」显示值；历史消息不受影响。
- v3.7.1 ~ v3.7.7 的安全加固、页脚样式与文案、最近通知顶部对齐、手机端悬浮栏留白、GitHub 用户名改名全部保留。
- `/api/status` 版本返回 `3.7.8`。

## 验证
- 全量 35 个 MJS 测试通过；RouterHook 专项 79/79、接入面板专项 47/47、模板渲染语法与 DOM 测试通过。
- 一键部署脚本与 `cloudflare-notify-deploy-kit` 内嵌 worker 字节一致，均为 v3.7.8。
- 项目内对外展示的 RouterHook 文案无残留具体型号。

**许可**：个人及非营利用途免费（PolyForm Noncommercial 1.0.0）；商业用途详见 `COMMERCIAL_LICENSE.md`。
