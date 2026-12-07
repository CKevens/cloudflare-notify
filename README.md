# Cloudflare Notify

> Cloudflare Notify 消息推送中心 · 开源 · 免费 · 免服务器的消息通知服务。单个 Worker 文件配合一个 KV 命名空间即可运行，消息数据存放在部署者的 Cloudflare 账号中，不经过第三方平台。

---

## 一、产品定位

Cloudflare Notify 是一个部署在 Cloudflare Workers 上的通知收集中转站。外部软件在事件发生时向指定地址发送一条 HTTP 请求，通知服务负责接收、存储并分发到网页收件箱和企业微信、钉钉、飞书等渠道。

项目面向希望掌握通知数据主权、又没有服务器运维条件的个人开发者与小型团队。部署完成后得到一个专属域名与一组密钥，已有脚本通常只需替换发送地址即可接入。

### 1.1 解决的问题

| 常见痛点 | 解决方式 |
| --- | --- |
| 通知依赖第三方平台，消息内容经过第三方服务器 | 部署在自有 Cloudflare 账号，数据存放在自有 KV |
| 平台要求实名注册、按条数收费或限制免费额度 | 部署即用，无需实名；免费额度内不产生费用 |
| 平台通道受微信政策变动影响 | 网页收件箱为主，群机器人与手机 App 为辅，不绑定单一通道 |
| 缺少服务器与运维能力 | 无服务器架构，单个文件部署，无需维护主机 |
| 接入方语言各异，接口难以统一 | 提供 HTTP 接口，任意可发起网络请求的语言均可接入 |

### 1.2 与托管通知平台的区别

| 对比项 | Cloudflare Notify | 托管通知平台 |
| --- | --- | --- |
| 数据存放位置 | 部署者自有 KV | 平台服务器 |
| 注册与实名 | 无需注册、无需实名 | 账号登录，部分平台强制实名 |
| 发送条数 | 不按条数计费，受 Cloudflare 免费额度约束 | 按条数或会员等级限制 |
| 部署形态 | 自建实例，各自独立 | 多用户共用平台 |
| 接入端点 | 兼容方糖 `/<key>.send?text=&desp=` 写法 | 各平台私有协议 |

项目为完全自研实现，并非方糖或 Server 酱的分支与二次开发；兼容端点属于主动提供的接入方式。

![通知中心主界面](docs/screenshot-notifications.png)

> 图 1：Cloudflare Notify 消息推送中心首页。顶部是快捷导航，接入、渠道、统计、通知等功能各自独立成卡片，带柔和阴影与专属强调色，一眼就能分清每个区域的作用。

![全部功能卡片总览](docs/screenshot-cards-full.png)

> 图 2：全部功能卡片总览。左侧为接入配置、发送测试与使用贴士，右侧为统计看板与最近通知；页面自然滚动、两列自适应等高，顶部与底部严格对齐，不出现单边空白，也没有各自的内部滚动条。通知默认每页 20 条、在卡片内铺满，可翻页查看更多，窄屏自动改为单列。

![多设备自适应](docs/screenshot-responsive.png)

> 图 3：多设备自适应。桌面、iPad 竖屏、手机竖屏与横屏共用同一套界面，断点、弹性栅格、触控目标与安全区统一适配。

---

## 二、核心功能

### 2.1 功能总览

```mermaid
graph TD
    ROOT[Cloudflare Notify 通知中心] --> SEND[消息发送]
    ROOT --> VIEW[消息查看与管理]
    ROOT --> PUSH[渠道分发]
    ROOT --> DIRECT[手机直达]
    ROOT --> TEAM[团队协作]
    ROOT --> SEC[安全与运维]

    SEND --> S1[URL 直发]
    SEND --> S2[JSON 与表单提交]
    SEND --> S3[方糖兼容端点]

    VIEW --> V1[自动刷新收件箱]
    VIEW --> V2[搜索与来源过滤]
    VIEW --> V3[按天分组与导出]

    PUSH --> P1[企业微信群机器人]
    PUSH --> P2[钉钉群机器人]
    PUSH --> P3[飞书群机器人]

    DIRECT --> D1[Bark]
    DIRECT --> D2[PushDeer]
    DIRECT --> D3[Telegram]
    DIRECT --> D4[企业微信应用]
    DIRECT --> D5[自定义 Webhook]

    TEAM --> T1[成员与独立密钥]
    TEAM --> T2[每日配额]
    TEAM --> T3[数据隔离]

    SEC --> C1[双密钥与轮换]
    SEC --> C2[HMAC 签名与限流]
    SEC --> C3[审计日志]
    SEC --> C4[可选 Turnstile 验证]
```

> 图 2：功能示意图。发送、查看、分发、直达、协作与安全六个方向相互独立，可按需要启用。

### 2.2 消息发送与接收

- 支持 URL 查询参数、JSON 请求体和表单三种提交方式，任意语言通过一条 HTTP 请求即可发送。
- 网页收件箱自动刷新，支持折叠摘要、展开全文、深浅色主题与移动端适配。
- 提供增量检查机制：没有新消息时只读取一个版本号，减少 KV 读取次数。
- 富文本经过白名单消毒，变量占位符可在发送时替换为动态内容。
- 静默时段可暂停推送，24 小时幂等机制避免重复事件刷屏。

### 2.3 多渠道分发

企业微信、钉钉、飞书群机器人可并行推送，各渠道独立记录投递结果。渠道地址在页面配置，密钥在展示时自动脱敏。投递失败时保留网页收件箱记录，并触发连续失败告警。

### 2.4 手机直达

除群机器人外，还提供面向个人设备的直达通道：Bark、PushDeer、Telegram、企业微信应用与自定义 Webhook。每个目标可单独测试、启停与删除，发送时并行分发，静默时段自动跳过。

### 2.5 团队协作与安全

个人版与团队版通过页面开关切换，默认使用个人版。团队版可添加成员、分配独立密钥、设置每日配额，成员数据与个人数据按前缀隔离。安全能力包含双密钥分层、一键轮换、服务端鉴权、HttpOnly 会话 Cookie、限流、HMAC 签名、审计日志与可选 Turnstile 人机验证。

---

## 三、适用场景

| 场景 | 典型用法 | 适配能力 |
| --- | --- | --- |
| 个人项目与家庭自动化 | NAS 备份结果、智能家居事件提醒 | 群机器人或 Bark 直达 |
| 开发运维 | 构建结果、部署状态、错误告警 | CI 流水线调用 HTTP 接口 |
| 自建监控告警 | 站点不可用、磁盘空间不足 | 独立部署实例，配额与静默控制 |
| 路由器事件通知 | RouterHook 事件与虚拟传感器聚合 | Durable Object 按设备聚合防刷屏 |
| 小团队协作 | 多人共享通知入口，按成员分发 | 团队版成员、独立密钥与配额 |
| 已有方糖脚本迁移 | 原有脚本仅修改一行 URL | 兼容 `/<key>.send` 端点 |

---

## 四、运行方式

运行流程图展示一次通知从事件触发到最终查看的完整链路，可直接嵌入 Markdown 文档渲染。

```mermaid
flowchart TD
    A["事件源<br/>脚本 / CI / 路由器 / 监控"] -->|"HTTP 请求"| B["Cloudflare Worker<br/>统一入口"]
    B --> C{"鉴权校验<br/>SEND_TOKEN"}
    C -->|"不通过"| D["返回 401"]
    C -->|"通过"| E["写入 KV 收件箱"]
    E --> F["并行分发"]
    F --> G["网页收件箱"]
    F --> H["群机器人<br/>企微 / 钉钉 / 飞书"]
    F --> I["手机直达<br/>Bark / Telegram / 自定义"]
    G --> J["浏览器打开<br/>READ_TOKEN 登录后查看"]
```

> 图 3：运行方式流程图。事件源只需发起一次 HTTP 请求；存储与分发由 Worker 完成，查看端通过独立密钥登录。

流程说明：

1. 外部软件在事件发生时向发送地址发起请求，携带发送密钥。
2. Worker 校验密钥，校验通过后把消息写入 KV 收件箱。
3. 已配置的渠道并行分发；网页收件箱始终保留记录。
4. 使用者打开网页地址，通过查看密钥登录后阅读消息。

---

## 五、技术结构

### 5.1 架构说明

```mermaid
flowchart LR
    BROWSER["浏览器"] -->|"HTTPS"| WORKER
    APPS["外部软件 / CI / 路由器"] -->|"HTTP 请求"| WORKER
    WORKER["Worker 单文件<br/>路由 + 鉴权 + 页面"] --> KV[("KV 命名空间<br/>消息与配置")]
    WORKER --> DO["Durable Object<br/>设备事件聚合"]
    WORKER --> CHANNELS["群机器人与手机直达通道"]
```

> 图 4：结构示意图。全部逻辑集中在 Worker 单文件中，KV 负责持久化，Durable Object 负责有状态聚合。

### 5.2 部署形态

- **Worker 单文件**：路由、鉴权、内嵌网页与接口集合在同一个 `worker.js` 中，无服务器、无数据库、无构建步骤。
- **KV 命名空间**：保存消息、配置与版本号，查询走增量读取以节省额度。
- **Durable Object**：用于 RouterHook 设备事件的聚合与防刷屏。
- **可选验证**：Turnstile 在启用时才加载外部脚本，未启用时页面不引用任何外部资源。

### 5.3 仓库文件说明

```
cloudflare-notify/
├── worker.js               # 部署主体：单文件 Worker
├── _worker.js              # 与 worker.js 字节一致的部署副本
├── wrangler.toml           # Wrangler 部署配置
├── LICENSE                 # PolyForm Noncommercial 1.0.0
├── COMMERCIAL_LICENSE.md   # 商业授权说明与邮件模板
├── GITHUB_DEPLOY.md        # 详细部署文档
├── TROUBLESHOOTING.md      # 常见问题排查
├── examples/
│   ├── notify.py           # 零依赖 Python 发送脚本
│   └── routerhook-test.sh  # 路由器事件测试脚本
└── docs/                   # 补充文档与界面截图
```

基础概念说明：

- **Worker**：Cloudflare 提供的边缘运行环境，上传一份 JavaScript 文件即可提供 HTTP 服务，无需购买或维护服务器。
- **KV**：Cloudflare 提供的键值存储，用于保存消息与配置，适合读取频繁、写入较少的场景。
- **Webhook**：软件在事件发生时自动向指定地址发送的一条 HTTP 请求，是接入通知服务的常用方式。

---

## 六、界面预览

### 6.1 收件箱

![展开的消息详情](docs/screenshot-expanded.png)

> 图 5：收件箱展开视图。展示消息全文、投递渠道记录与时间分组。

### 6.2 登录页

![桌面端登录界面](docs/screenshot-login-desktop.png)

> 图 6：桌面端登录界面。未配置查看密钥时为公开模式；配置后显示密钥输入框，布局与提示保持一致。

![移动端登录界面](docs/screenshot-login-mobile.png)

> 图 7：移动端登录界面。窄屏下自动收紧内边距，表单与按钮保持完整可用。

---

## 七、快速开始

### 7.1 部署步骤

1. 注册 Cloudflare 账号，创建一个 KV 命名空间。
2. 将 `wrangler.toml` 中的 KV 编号替换为自有命名空间的编号。
3. 执行 `npx wrangler secret put SEND_TOKEN` 设置发送密钥。
4. 执行 `npm run deploy` 完成部署。

详细图文步骤参见 [GITHUB_DEPLOY.md](GITHUB_DEPLOY.md)。

### 7.2 发送第一条通知

```bash
curl "https://notify.example.com/send?token=<SEND_TOKEN>&title=构建完成&content=耗时23秒"
```

密钥在网页「密钥与轮换」中生成。打开部署后的域名，通过查看密钥登录即可阅读消息。

### 7.3 接入现有软件

- 软件支持 Webhook：把发送地址填入通知设置。
- 软件支持脚本：调用 `examples/notify.py`，零依赖 Python 标准库实现。
- CI/CD 流水线：在任务末尾增加一条 HTTP 请求，密钥通过平台 Secret 注入。

完整接入示例参见 [examples/README.md](examples/README.md)，路由器场景参见 [docs/ROUTERHOOK.md](docs/ROUTERHOOK.md)，自定义推送地址参见 [docs/WEBHOOK.md](docs/WEBHOOK.md)。

---

## 八、实际使用效果

- **数据归属清晰**：消息保存在自有 KV 中，查看端与发送端使用不同密钥，密钥不会写入浏览器本地存储。
- **成本可控**：免费额度内无需付费；增量读取降低 KV 消耗，高频事件建议先聚合再发送。
- **接入成本低**：已有脚本通常只需替换发送地址；无需修改 Worker 代码即可完成迁移。
- **故障可回溯**：网页收件箱始终保留原始消息，群机器人推送失败时可在页面补看。
- **维护有边界**：功能更新集中在单文件中，版本变更记录统一发布在 Releases。

---

## 九、许可、授权与维护

- 个人及非营利用途免费，采用 PolyForm Noncommercial 1.0.0 许可，详见 [LICENSE](LICENSE)。
- 公司、团体及商业用途须事先取得书面授权；授权范围、价格与邮件模板详见 [COMMERCIAL_LICENSE.md](COMMERCIAL_LICENSE.md)。
- 维护计划：除非出现能够完全替代本项目的更优产品，或本项目已完全落后于实际需求，否则持续维护更新。
- 版本变更记录统一发布在 [GitHub Releases](https://github.com/CKevens/cloudflare-notify/releases)。

---

## 十、相关文档

- 部署：[GITHUB_DEPLOY.md](GITHUB_DEPLOY.md) · 排错：[TROUBLESHOOTING.md](TROUBLESHOOTING.md)
- RouterHook：[docs/ROUTERHOOK.md](docs/ROUTERHOOK.md) · Webhook：[docs/WEBHOOK.md](docs/WEBHOOK.md)
- 路线图：[docs/ROADMAP.md](docs/ROADMAP.md) · 版本发布：[GitHub Releases](https://github.com/CKevens/cloudflare-notify/releases)

## 十一、集成 Cloudflare Notify 插件的项目

以下项目已集成 Cloudflare Notify，把运行事件与状态变化推送到自有通知中心。

- **Cloudflare Tunnels for Asuswrt-Merlin（[Cloudflare_Tunnels_Merlin](https://github.com/CKevens/Cloudflare_Tunnels_Merlin)）**
  - **主要功能**：面向梅林固件路由器的 Cloudflare Tunnel 内网穿透插件，遵循 ASUSGO / koolshare 软件中心规范，可通过插件中心本地安装。内置 `cloudflared` 静态二进制，无需 Entware / opkg；通过 Cloudflare Zero Trust 隧道 Token 远程管理隧道，无公网 IP 也能把局域网服务安全暴露到公网。附带看门狗每分钟自检、进程掉线自动重启（带冷却退避）、连通性状态徽标与日志轮转。
  - **与插件相关的使用场景**：插件的状态通知模块对接 Cloudflare Notify——在 Web 页填入本项目的 `SEND_TOKEN` 后，隧道上线、离线、未知、异常、连接中等状态发生翻转时自动推送，状态不变则不重复发送；发送采用 HTTP 状态码与响应体 `ok:true` 双重校验，避免"假成功"，并提供"测试通知"按钮验证送达。Token 留空即不推送；排错时可依据 `invalid token` 与 `HTTP 000` 分别检查密钥与网络链路。
  - **仓库链接**：[https://github.com/CKevens/Cloudflare_Tunnels_Merlin](https://github.com/CKevens/Cloudflare_Tunnels_Merlin)

## 十二、友情链接

- [LINUX DO](https://linux.do/)
