# v3.6.6 发布说明

## 本次更新

第二档中等改造，聚焦消息列表（list）逻辑；并为三个页面补齐品牌 favicon。全程保持对外接口协议、分页交互、鉴权与存储结构不变。

### 1. list 逻辑与结构优化

- **共享 KV 迭代器 `iteratePrefix`**：把 `findMessageKey`、`countMessages`、`clearMessages` 中三份重复的 cursor 分页循环合并为一个函数，统一处理 `keys` 非数组、`cursor` 缺失/不前进等异常，并设 10000 页防御上限杜绝死循环。
- **统一边界归一 `clampInt` / `clampLimit` / `clampOffset`**：把 limit/offset 的 NaN、Infinity、负数、小数、空串、超限字符串收敛为确定整数。修复了 `Number(null)=0` 导致无 `limit` 参数时错误返回 1 条的隐患（现回退默认 50）。API 路由与 `listMessages` 共用同一套口径。
- **`scanLimit` 受 `KV_SCAN_LIMIT` 约束**：`offset=1000&limit=200` 这类边界请求安全截断，不越界、不抛错。

### 2. 总数缓存（第二档核心：减少 KV list）

- 新增 `meta:count` 缓存键，`countMessages` 命中且未过期（6h）时**零 list**、仅 1 次 get 直接返回总数；缺失/过期/损坏时回退全量 list 重算并写回，自愈 TTL 漂移。
- `bumpVersion` 支持可选计数参数：发送 `+1`、删除 `-1`、清空置 `0`，增量同步缓存；其余配置变更调用点不传参，行为与旧版完全一致。
- 版本键 `VERSION_KEY` 仍存纯时间戳、对外返回字符串，前端 `version` 比较与旧数据零改动、无需迁移。

### 3. favicon

- 主界面、登录页、API 文档三处 `<head>` 注入与品牌一致的内联 SVG favicon（紫色渐变圆角方块 + 白色四角星，用 data URI 编码）。
- 无额外文件、无额外网络请求、无新增 KV 绑定；CSP `img-src 'self' data:` 已放行。

## 兼容与升级

- 对外 API 协议不变：`/api/messages` 仍支持 `limit`、`offset`、`version`，返回 `total`/`hasMore`/`unchanged`；`/api/count` 返回结构不变。
- 分页交互、方片卡片、双列布局、团队版、Turnstile、模板、静默时段、幂等、限流、审计、导出、统计、双语与全设备响应式均不变。
- 单文件部署方式不变，不新增任何绑定、Secret 或依赖；旧部署升级无需数据迁移。
- `/api/status` 的 `version` 返回 `3.6.6`；完整说明见本文档。

## 测试与验证

完整测试覆盖正常场景、异常场景与边界情况：

- 新增 `_test_list_opt.mjs` **54/54**：正常发送/分页/总数、缓存命中零 list、缓存损坏自愈、发送+1/删除-1/清空置0、limit/offset 各类非法值、共享迭代器与死循环防御、version 短路回归、三页面 favicon。
- 全量 MJS 测试 **27 个脚本全部通过**（含 `_test_v14` 无 limit 参数回归、`_test_v21` 租户隔离），渲染语法 `_test_render_syntax.mjs` 5 个 script 块全部有效，DOM `_test_render_dom.mjs` 6/6 无运行时错误。
- 响应式审计 `_audit_responsive.mjs` 11/11：11 种视口横向溢出 0 / 超界 0 / 小触控 0 / 小字 0。

**许可**：个人及非营利用途免费（PolyForm Noncommercial 1.0.0）；商业用途详见 `COMMERCIAL_LICENSE.md`。
