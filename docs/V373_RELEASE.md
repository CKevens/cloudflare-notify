# v3.7.3 发布说明

站点页脚补充项目仓库入口：作者与项目同时展示，各自带 GitHub 图标与链接。

## 界面改动
- **项目地址上脚**：在 `Power By CKevens` 后追加 `Cloudflare Notify`，使用同款内联 GitHub 图标，链接到 `https://github.com/CKevens/cloudflare-notify`。
- **两类链接并存**：作者主页与项目仓库均可见，商用授权 / 个人搭建入口保持不变，统一指向 `COMMERCIAL_LICENSE.md`。
- **自适应保持**：桌面端整行居中；手机与窄屏仍为两行，额外收紧间距、图标与字号，320px 宽屏也无横向溢出。
- 登录页与内页共用同一份页脚。

## 验证
- 新增 `_test_footer_v373.mjs`：覆盖作者链接、项目链接、两个 GitHub 图标、双授权入口、渲染 HTML 与 DOM、响应式 CSS。
- 更新 `_test_footer_v372.mjs` 与 `_test_v370.mjs` 断言以匹配当前版本。
- Playwright 实测 1440×900 / 390×844 / 320×700：页脚首屏可见、横向溢出 0，桌面单行、手机与窄屏两行。

## 兼容与升级
- 无需新增绑定或 Secret；消息、鉴权、渠道与 API 行为不变。
- `/api/status` 版本返回 `3.7.3`。

**许可**：个人及非营利用途免费（PolyForm Noncommercial 1.0.0）；商业用途详见 `COMMERCIAL_LICENSE.md`。
