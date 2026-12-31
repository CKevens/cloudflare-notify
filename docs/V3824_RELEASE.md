# v3.8.24 发布说明

## 登录页 Turnstile 成功态改纯白淡边单层框，与未验证态视觉统一

v3.8.23 用「iframe 四向扩 8px 负偏移」试图挤出 Cloudflare 内部留白，但真实 Turnstile 成功态的浅灰底 `#F8F8F8` + 灰边 `#D9D9D9` 来自跨域 iframe 内部渲染的整块背景（不是边缘留白），外部 CSS 无法改色，负偏移对成功态无效，成功态仍呈「灰框」观感。本版改为成功回调后用同款纯白淡边覆盖层接管成功态视觉，使各态均为干净的单层圆角框，业务与 token 校验完全不变。

### 根因
- 对比真实截图量色：未验证态为纯白底 `#FFFFFF` + 极淡边 `#F1F1F3`（干净、单层圆角），成功态为灰底 `#F8F8F8` + 灰边 `#D9D9D9`（双层灰框）。
- 成功态灰底灰边是 Cloudflare 在跨域 iframe 内部绘制的，父页面 CSS 无法穿透修改内部颜色，因此负偏移方案无法根治。

### 改动
- **回归纯白淡边单层框**：`.ts-widget` 保留 `position:relative`、`height:65px`、`padding:0`、`display:block`、`overflow:hidden`、12px 圆角、`--lg-ts-bg` 底色与极淡边框；iframe 恢复 `width:100% / height:65px / margin:0`，去掉负偏移。
- **成功态覆盖层**：`#tsWidget` 内新增 `.ts-done` 覆盖层（绝对定位铺满、底色 `--lg-ts-bg` 与卡片融合），含绿色对勾内联 SVG +「成功！」+ Cloudflare 云标与「隐私 · 条款」合规标识；默认 `display:none`，`.is-done` 时 `display:flex` 并 `visibility:hidden` 掉 iframe。
- **回调切换**：`callback` 成功 `mark(true)` 显示覆盖层；`error-callback`/`expired-callback`/`timeout-callback` 与 `reset()` 清除 `.is-done` 恢复真实组件交互。主界面「会话已失效」弹层作用域不同，不受影响。
- **不变项**：`size:"flexible"`、主题 `auto`、token 签发与 `/api/login` 校验、Cookie 鉴权、表单字段与文案、错误处理与 `/docs` 跳转全部保留；无外部资源，图标全内联 SVG。

## 验证
- 新增 v3.8.24 专项测试（13 项，含覆盖层结构/令牌/回调切换/XSS 安全断言，及待验证态→成功态→重置态流转真实几何校验）；重写 v3.8.22/v3.8.23 专项断言并同步 9 处历史测试的版本断言。全量 MJS（52/52）与 Python（2/2）通过，渲染语法与 DOM 校验通过。
- 桌面、移动（390px）、深色、待验证态截图确认成功态与未验证态同为纯白淡边单层圆角框，与输入框等宽、无溢出裁切，覆盖层完全遮住模拟的灰底灰边 iframe。
- 线上 Worker 已部署，7 个绑定保留，`/api/status` 返回 `3.8.24`，线上验证 55/55 通过（含 VoHive2 端到端，验证后恢复原配置）。

**许可**：个人及非营利用途免费（PolyForm Noncommercial 1.0.0）；商业用途详见 `COMMERCIAL_LICENSE.md`。
