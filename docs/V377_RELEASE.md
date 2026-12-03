# v3.7.7 发布说明

GitHub 用户名从 `P4x1s` 改为 `CKevens`，全项目链接与署名同步更新；旧用户名现已 404，所有旧链接均为坏链。

## 改动
- **Worker 脚本**：页脚作者主页、项目仓库、授权链接、顶部 GitHub 图标、正文 GitHub 入口共 8 处，全部指向 `github.com/CKevens/...`；页脚署名由 `Power By P4x1s` 改为 `Power By CKevens`。
- **仓库与文档**：README、GITHUB_DEPLOY.md、LICENSE 版权声明、COMMERCIAL_LICENSE.md 的 GitHub 链接、GitHub Actions 部署守卫 `github.repository_owner`、上传/发布脚本 `REPO` 全部改为 CKevens。
- **联系邮箱**：改名时曾沿用旧邮箱；该邮箱现已停用，统一使用 `ZHNlY0BxcS5jb20=`。

## 兼容与升级
- 无需新增绑定或 Secret；消息读写、分页、鉴权、渠道配置与 API 行为均不变。
- v3.7.1 ~ v3.7.6 的安全加固、页脚样式与文案、最近通知顶部对齐、手机端悬浮栏留白全部保留。
- `/api/status` 版本返回 `3.7.7`。

## 验证
- 全量 MJS 测试与响应式审计通过；模板渲染语法与 DOM 测试通过。
- 线上 Worker 脚本与登录页均无残留旧用户名；GitHub 仓库与 Cloudflare 配置扫描确认无旧链接。
- 一键部署脚本与 `cloudflare-notify-deploy-kit` 内嵌 worker 字节一致，均为 v3.7.7。

**许可**：个人及非营利用途免费（PolyForm Noncommercial 1.0.0）；商业用途详见 `COMMERCIAL_LICENSE.md`。
