# v2.4.1 — 登录页 Turnstile 对齐修复

紧接 v2.4.0 的补丁版本，专治强迫症：登录页所有元素严格对齐、间距统一。功能、字段、鉴权逻辑完全不变。

## 本次修复

- **Turnstile 与输入框严格同宽**：人机验证组件由固定 300px 的 `normal` 模式改为官方 `flexible` 自适应模式，宽度跟随容器，与密码输入框左右边缘严丝合缝（桌面差 52px、移动差 12px 的参差已消除）。该样式仅作用于登录卡片，主界面重新验证弹层不受影响。
- **垂直节奏统一**：修正 Turnstile 上下间距不一致的问题（原上 16px、下 38px），现输入框 → 验证 → 按钮 → 信任提示统一为 16px 等距。
- **全面对齐审计**：桌面 1280px 与移动 390px 两端逐一测量 11 个块级元素的左右边界，全部 Δ=0；错误提示出现后仍严格对齐、间距不乱。审计结果 0 问题。
- **截图更新**：`docs/screenshot-login-desktop.png` 与 `screenshot-login-mobile.png` 重新生成，展示含人机验证的最新对齐界面。

## 兼容与升级

- 登录流程、字段（READ_TOKEN 单项）、`POST /api/login`、HttpOnly 会话 Cookie、Turnstile 服务端校验全部不变。
- 无新增配置、无 KV / Secret 变更，旧实例直接覆盖升级即可。
- Turnstile 未启用时页面完全不加载外部资源的行为保持不变。

**许可**：个人及非营利用途免费（PolyForm Noncommercial 1.0.0）；商业用途详见 `COMMERCIAL_LICENSE.md`。
