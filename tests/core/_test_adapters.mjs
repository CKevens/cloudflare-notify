// 入站来源适配器专项测试：
//   A VoHive2 真实报文（正文全在 text 字段）不再进标题，按映射拆为短标题 + 完整正文
//   B 匹配方式：source 精确匹配 / fields 特征自动识别 / ?adapter= 显式指定
//   C 模板语法：{{点号路径}} + {内置变量} 混用、安全化、防原型污染
//   D 三条入站链路一致（GET /send、POST /api/send、/<key>.send）
//   E 配置接口鉴权与校验、未配置时零影响（向后兼容）
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';

if (!globalThis.crypto) globalThis.crypto = webcrypto;

const mod = await import('../../worker.js');
const worker = mod.default;

let pass = 0, fail = 0;
const failures = [];
function ok(name, cond, extra = '') {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; failures.push(name + (extra ? ' → ' + extra : '')); console.log('  ✗ ' + name + (extra ? ' → ' + extra : '')); }
}
function section(t) { console.log('\n=== ' + t + ' ==='); }

class MockKV {
  constructor() { this.map = new Map(); }
  async get(k) { return this.map.has(k) ? this.map.get(k).value : null; }
  async put(k, v, opt) { this.map.set(k, { value: String(v), metadata: opt && opt.metadata }); }
  async delete(k) { this.map.delete(k); }
  async list({ prefix = '', limit = 1000, cursor } = {}) {
    let keys = [...this.map.keys()].filter((k) => k.startsWith(prefix)).sort();
    const start = cursor ? Number(cursor) : 0;
    const slice = keys.slice(start, start + limit);
    const next = start + slice.length;
    return { keys: slice.map((name) => ({ name })),
      list_complete: next >= keys.length,
      cursor: next < keys.length ? String(next) : undefined };
  }
}

function makeEnv() {
  return {
    APP_NAME: 'Cloudflare Notify',
    NOTIFICATIONS: new MockKV(),
    SEND_TOKEN: 'master-key',
    READ_TOKEN: '',
    WECOM_WEBHOOK: '',
  };
}

function setAdapters(env, adapters) {
  env.NOTIFICATIONS.map.set('meta:adapters', { value: JSON.stringify(adapters) });
}

async function call(env, url, init) {
  const resp = await worker.fetch(new Request(url, init), env);
  const body = await resp.json();
  return { status: resp.status, body };
}

function lastMessage(env) {
  const keys = [...env.NOTIFICATIONS.map.keys()].filter((k) => k.startsWith('msg:')).sort();
  return keys.length ? JSON.parse(env.NOTIFICATIONS.map.get(keys[keys.length - 1]).value) : null;
}

const BASE = 'https://notify.example.com';
const KEY = 'master-key';

// VoHive2 真实报文结构（来自 windloom/vohive-open internal/notify/webhook.go）
const LONG_TEXT = '【短信正文】' + '验证码与通知内容重复段落，用于验证标题长度限制不会截断正文。'.repeat(12);
function vohivePayload(overrides = {}) {
  return {
    event: 'sms_received',
    timestamp: '2026-12-30T13:00:00+08:00',
    text: LONG_TEXT,
    meta: {
      device_id: 'wwan0',
      device_name: 'VoHive-DEVICE',
      device_label: '客厅网关',
      event: 'sms_received',
      timestamp: '2026-12-30T13:00:00+08:00',
    },
    ...overrides,
  };
}

const VOHIVE2_ADAPTER = {
  vohive2: {
    name: 'VoHive2',
    match: { source: 'vohive2' },
    map: {
      title: '[{{meta.device_label}}] {{event}}',
      content: '{{text}}',
      type: 'text',
      source: 'vohive2',
    },
  },
};

// ---------- A VoHive2 核心问题 ----------
section('A. VoHive2 正文不再进标题');
{
  const env = makeEnv();
  const { body } = await call(env, `${BASE}/send?token=${KEY}&source=vohive2`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(vohivePayload()),
  });
  ok('未配置适配器时复现问题：正文全进标题且被截断到 200',
    body.ok === true && body.data.title.length === 200 && body.data.content === '',
    `title=${body.data.title.length} content=${body.data.content.length}`);
}
{
  const env = makeEnv();
  setAdapters(env, VOHIVE2_ADAPTER);
  const { body } = await call(env, `${BASE}/send?token=${KEY}&source=vohive2`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(vohivePayload()),
  });
  const m = lastMessage(env);
  ok('发送成功', body.ok === true);
  ok('标题为简短摘要', m.title === '[客厅网关] sms_received', m.title);
  ok('正文承载完整长文本（无截断）', m.content === LONG_TEXT, `${m.content.length} vs ${LONG_TEXT.length}`);
  ok('type 与 source 按映射覆盖', m.type === 'text' && m.source === 'vohive2', `${m.type}/${m.source}`);
  ok('落库消息与返回一致', body.data.id === m.id && body.data.content === LONG_TEXT);
}

// ---------- B 匹配方式 ----------
section('B. 匹配方式');
{
  // fields 特征自动识别：URL 不带任何参数（发端 URL 完全改不了也能生效）
  const env = makeEnv();
  setAdapters(env, {
    vohive2: {
      match: { fields: ['event', 'text', 'meta'], hasNoTitle: true },
      map: { title: '{{event}}', content: '{{text}}', source: 'vohive2' },
    },
  });
  await call(env, `${BASE}/send?token=${KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(vohivePayload()),
  });
  const m = lastMessage(env);
  ok('按报文特征自动命中（无需 URL 参数）', m.title === 'sms_received' && m.content === LONG_TEXT, m.title);
  ok('自动命中覆盖 source', m.source === 'vohive2', m.source);
}
{
  // ?adapter= 显式指定，优先级最高
  const env = makeEnv();
  setAdapters(env, {
    vohive2: VOHIVE2_ADAPTER.vohive2,
    other: { match: { source: 'other' }, map: { title: '其它', content: '{{text}}' } },
  });
  await call(env, `${BASE}/send?token=${KEY}&adapter=vohive2&source=other`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(vohivePayload()),
  });
  const m = lastMessage(env);
  ok('?adapter= 显式指定优先于 source', m.title === '[客厅网关] sms_received', m.title);
}
{
  // 未命中任何来源：保持原行为
  const env = makeEnv();
  setAdapters(env, VOHIVE2_ADAPTER);
  await call(env, `${BASE}/send?token=${KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: '正常消息', content: '正文', source: 'ci' }),
  });
  const m = lastMessage(env);
  ok('其它来源不受影响', m.title === '正常消息' && m.content === '正文' && m.source === 'ci');
}

// ---------- C 模板语法与安全 ----------
section('C. 模板语法与安全');
{
  const env = makeEnv();
  setAdapters(env, {
    vohive2: {
      match: { source: 'vohive2' },
      map: {
        title: '{date} [{{meta.device_label}}] {{event}}',
        content: '{{text}}',
      },
    },
  });
  await call(env, `${BASE}/send?token=${KEY}&source=vohive2`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(vohivePayload()),
  });
  const m = lastMessage(env);
  ok('{{路径}} 与 {内置变量} 可混用', /^\d{4}-\d{2}-\d{2} \[客厅网关\] sms_received$/.test(m.title), m.title);
}
{
  // 原型污染路径被拦截，不泄露 Object.prototype 内容
  const env = makeEnv();
  setAdapters(env, {
    probe: {
      match: { source: 'probe' },
      map: { title: '{{__proto__.polluted}}', content: '{{text}}' },
    },
  });
  await call(env, `${BASE}/send?token=${KEY}&source=probe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: '正文', source: 'probe' }),
  });
  const m = lastMessage(env);
  ok('禁止原型链路径取值（不泄露原型内容）',
    m.title.indexOf('polluted') === -1 && m.content.indexOf('polluted') === -1,
    JSON.stringify(m.title));
}
{
  // normalizeAdapters 拒绝非法路径
  const env = makeEnv();
  const { status } = await call(env, `${BASE}/api/adapters`, {
    method: 'PUT',
    headers: { 'X-Token': KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ adapters: { x: { match: { fields: ['__proto__.x'] }, map: { title: '{{text}}' } } } }),
  });
  ok('校验拒绝原型链字段路径', status === 400, String(status));
}

// ---------- D 三条入站链路 ----------
section('D. 三条入站链路一致');
{
  const env = makeEnv();
  setAdapters(env, VOHIVE2_ADAPTER);
  // GET /send
  const q = new URLSearchParams({ token: KEY, source: 'vohive2', text: LONG_TEXT, event: 'sms_received' });
  q.append('meta.device_label', '卧室网关');
  await call(env, `${BASE}/send?${q.toString()}`);
  const m1 = lastMessage(env);
  ok('GET /send 生效', m1.title === '[卧室网关] undefined'.replace('undefined', '') || m1.title.includes('卧室网关'), m1.title);
}
{
  const env = makeEnv();
  setAdapters(env, VOHIVE2_ADAPTER);
  // POST /api/send
  await call(env, `${BASE}/api/send?token=${KEY}&source=vohive2`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(vohivePayload()),
  });
  const m = lastMessage(env);
  ok('POST /api/send 生效', m.title === '[客厅网关] sms_received' && m.content === LONG_TEXT);
}
{
  const env = makeEnv();
  setAdapters(env, VOHIVE2_ADAPTER);
  // 方糖 /<key>.send
  await call(env, `${BASE}/${KEY}.send?source=vohive2`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(vohivePayload()),
  });
  const m = lastMessage(env);
  ok('/<key>.send 生效', m.title === '[客厅网关] sms_received' && m.content === LONG_TEXT, m.title + '/' + m.content.length);
}

// ---------- E 配置接口 ----------
section('E. 配置接口与鉴权');
{
  const env = makeEnv();
  const r1 = await call(env, `${BASE}/api/adapters`);
  ok('GET 无需鉴权时返回空表', r1.status === 200 && Object.keys(r1.body.adapters).length === 0);
  const r2 = await call(env, `${BASE}/api/adapters`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(VOHIVE2_ADAPTER),
  });
  ok('PUT 缺少管理密钥被拒', r2.status === 401);
  const r3 = await call(env, `${BASE}/api/adapters`, {
    method: 'PUT', headers: { 'X-Token': KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ adapters: VOHIVE2_ADAPTER }),
  });
  ok('PUT 保存成功并回读', r3.status === 200 && r3.body.adapters.vohive2.map.content === '{{text}}');
  const r4 = await call(env, `${BASE}/api/adapters`);
  ok('GET 回读已保存配置', r4.body.adapters.vohive2.name === 'VoHive2');
  const r5 = await call(env, `${BASE}/api/adapters`, {
    method: 'PUT', headers: { 'X-Token': KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ adapters: { vohive2: { match: {}, map: { title: 'x' } } } }),
  });
  ok('校验拒绝无匹配条件的适配器', r5.status === 400, String(r5.status));
}

// ---------- F 通用 JSON报文适配器（GitHub / Grafana / NAS 固定报文） ----------
section('F. 通用 JSON报文适配器：多来源固定报文零改代码接入');
{
  const GENERIC = {
    github: { name: 'GitHub', match: { source: 'github' },
      map: { title: '[GitHub] {{repository.full_name}} {{action}}', content: '{{issue.title}} · {{issue.body}}', source: 'github' } },
    grafana: { name: 'Grafana', match: { fields: ['title', 'state', 'alerts'] },
      map: { title: '[Grafana {{state}}] {{title}}', content: '{{message}}', type: 'markdown', source: 'grafana' } },
    nas: { name: 'NAS', match: { fields: ['hostname', 'event', 'message'], hasNoTitle: true },
      map: { title: '[{{hostname}}] {{event}}', content: '{{message}}', source: 'nas' } },
  };
  const env = makeEnv();
  setAdapters(env, GENERIC);

  // GitHub Webhook：无 title/content，靠 ?adapter=github 精确指定
  const rGh = await call(env, `${BASE}/api/send?token=${KEY}&adapter=github`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'opened', repository: { full_name: 'CKevens/cloudflare-notify' },
      issue: { title: 'Issue #1', body: '希望增加通用 JSON 报文适配器' } }),
  });
  const mGh = rGh.body.data || {};
  ok('GitHub 报文映射为标题 + 正文',
    rGh.status === 200 && mGh.title === '[GitHub] CKevens/cloudflare-notify opened' &&
    mGh.content === 'Issue #1 · 希望增加通用 JSON 报文适配器' && mGh.source === 'github',
    mGh.title + '/' + mGh.content);

  // Grafana Alert：靠 match.fields 自动识别，无需改发端
  const rGr = await call(env, `${BASE}/api/send?token=${KEY}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'CPU 高负载', state: 'alerting', message: 'CPU 92% 持续 5 分钟',
      alerts: [{ labels: { instance: 'node-1' } }] }),
  });
  const mGr = rGr.body.data || {};
  ok('Grafana 报文按 fields 自动识别并映射',
    rGr.status === 200 && mGr.title === '[Grafana alerting] CPU 高负载' &&
    mGr.content === 'CPU 92% 持续 5 分钟' && mGr.type === 'markdown' && mGr.source === 'grafana',
    mGr.title + '/' + mGr.content);

  // NAS 设备固定报文：有 message 但无 title，靠 match.fields + hasNoTitle
  const rNas = await call(env, `${BASE}/api/send?token=${KEY}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ hostname: 'NAS-01', event: 'disk_warning', message: '卷 1 剩余空间低于 10%' }),
  });
  const mNas = rNas.body.data || {};
  ok('NAS 设备报文按 fields + hasNoTitle 映射',
    rNas.status === 200 && mNas.title === '[NAS-01] disk_warning' &&
    mNas.content === '卷 1 剩余空间低于 10%' && mNas.source === 'nas',
    mNas.title + '/' + mNas.content);

  // 未命中任何规则时保持默认行为（向后兼容）
  const rPlain = await call(env, `${BASE}/api/send?token=${KEY}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: '普通通知', content: '不触发任何适配器' }),
  });
  const mPlain = rPlain.body.data || {};
  ok('未命中规则时保持默认行为（向后兼容）',
    rPlain.status === 200 && mPlain.title === '普通通知' && mPlain.content === '不触发任何适配器',
    mPlain.title + '/' + mPlain.content);
}

console.log('\n========================================');
console.log(`结果：pass=${pass} fail=${fail}`);
if (failures.length) { console.log('失败项：'); for (const f of failures) console.log('  - ' + f); process.exitCode = 1; }
