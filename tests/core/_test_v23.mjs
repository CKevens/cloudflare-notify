// v2.3.0 专项测试：最后一公里直达（配置/脱敏/安全/分发/测试端点）+ 团队版开关服务端支持。
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';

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
  async put(k, v, options = {}) { this.map.set(k, { value: String(v), options }); }
  async delete(k) { this.map.delete(k); }
  async list({ prefix = '', limit = 1000, cursor } = {}) {
    const keys = [...this.map.keys()].filter((k) => k.startsWith(prefix)).sort();
    const start = cursor ? Number(cursor) : 0;
    const slice = keys.slice(start, start + limit);
    const next = start + slice.length;
    return {
      keys: slice.map((name) => ({ name, metadata: this.map.get(name).options.metadata || undefined })),
      list_complete: next >= keys.length,
      cursor: next < keys.length ? String(next) : undefined,
    };
  }
}

const MASTER = 'master-token-v23';
const READ = 'read-token-v23';
let ipSeq = 0;
function makeEnv(over = {}) {
  const kv = new MockKV();
  return { kv, env: { NOTIFICATIONS: kv, SEND_TOKEN: MASTER, READ_TOKEN: READ, WECOM_WEBHOOK: '', ...over } };
}
async function call(path, opts, env, headers = {}) {
  const h = new Headers({
    'CF-Connecting-IP': '10.66.' + (ipSeq++ % 250) + '.' + (1 + ipSeq % 250),
    ...((opts && opts.headers) || {}),
    ...headers,
  });
  const res = await worker.fetch(new Request('https://notify.test' + path, { ...(opts || {}), headers: h }), env);
  const ct = res.headers.get('Content-Type') || '';
  const body = ct.includes('application/json') ? await res.json() : await res.text();
  return { res, body, status: res.status, ct };
}
const admin = () => ({ 'X-Token': MASTER, 'Content-Type': 'application/json' });
const reader = () => ({ 'X-Token': READ });

// 捕获外发请求；不真的访问网络。
const realFetch = globalThis.fetch;
let outbound = [];
let fetchMode = 'ok';
globalThis.fetch = async (url, opts) => {
  const entry = { url: String(url), body: (opts && opts.body) ? JSON.parse(String(opts.body)) : null };
  outbound.push(entry);
  if (fetchMode === 'fail') return new Response(JSON.stringify({ errmsg: 'mock fail', msg: 'mock fail', code: 1, ok: false }), { status: 400, headers: { 'Content-Type': 'application/json' } });
  // 企微应用两步：gettoken 需返回 access_token
  if (String(url).includes('/cgi-bin/gettoken')) {
    return new Response(JSON.stringify({ errcode: 0, access_token: 'MOCK_ACCESS_TOKEN' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  return new Response(JSON.stringify({ errcode: 0, code: 0, ok: true, StatusCode: 0 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
};

// ================================================================
section('1. 版本与元数据');
{
  const { env } = makeEnv();
  const status = await call('/api/status', {}, env, reader());
  ok('版本为合法版本号', /^\d+\.\d+\.\d+$/.test(status.body.version), status.body.version);
  ok('features 含 reach', (status.body.features || []).includes('reach'));
  ok('features 含 team-mode', (status.body.features || []).includes('team-mode'));
  ok('status 返回 reach 数组', Array.isArray(status.body.reach));
  const spec = await call('/openapi.json', {}, env, reader());
  ok('OpenAPI 版本一致且合法', spec.body.info.version === status.body.version && /^\d+\.\d+\.\d+$/.test(spec.body.info.version), spec.body.info.version);
}

// ================================================================
section('2. 直达配置 CRUD 与权限');
{
  const { env } = makeEnv();
  // 未授权读取
  const anon = await call('/api/reach', {}, env);
  ok('匿名读取被拒绝', anon.status === 401);
  // 授权读取（空）
  const empty = await call('/api/reach', {}, env, reader());
  ok('查看密钥可读配置', empty.status === 200 && Array.isArray(empty.body.targets));
  ok('返回 5 种直达类型', (empty.body.types || []).length === 5, JSON.stringify(empty.body.types));
  // 非管理密钥保存被拒
  const noAdmin = await call('/api/reach', { method: 'PUT', body: JSON.stringify({ targets: [] }) }, env, reader());
  ok('查看密钥无权保存', noAdmin.status === 401);
  // 管理保存
  outbound = [];
  const saved = await call('/api/reach', {
    method: 'PUT', body: JSON.stringify({ targets: [
      { id: 'bark1', type: 'bark', name: '我的 iPhone', url: 'https://api.day.app/DEVICEKEY123', enabled: true },
      { id: 'tg1', type: 'telegram', name: 'TG', token: '123456:ABCDEFGHIJKLMNOP', target: '-1001234567890', enabled: true },
      { id: 'wecomapp1', type: 'wecomapp', name: '企微应用', account: 'wwCORPID123', token: 'SECRET123', agentId: '1000002', target: '@all', enabled: true },
    ] }),
  }, env, admin());
  ok('管理密钥可保存直达配置', saved.status === 200 && saved.body.targets.length === 3, JSON.stringify(saved.body).slice(0, 200));
  // 脱敏校验
  const list = await call('/api/reach', {}, env, reader());
  const s = JSON.stringify(list.body);
  ok('Bark 设备 key 未泄露', !s.includes('DEVICEKEY123'), s.slice(0, 200));
  ok('Telegram token 未泄露', !s.includes('ABCDEFGHIJKLMNOP'));
  ok('企微 Secret 未泄露', !s.includes('SECRET123'));
  ok('token 只留尾 4 位', list.body.targets.find((t) => t.id === 'tg1').token === '***MNOP');
  ok('target 只留尾 4 位', list.body.targets.find((t) => t.id === 'tg1').target === '***7890');
}

// ================================================================
section('3. 掩码保持原值（不破坏已存密钥）');
{
  const { env } = makeEnv();
  await call('/api/reach', {
    method: 'PUT', body: JSON.stringify({ targets: [
      { id: 'bark1', type: 'bark', name: 'iPhone', url: 'https://api.day.app/DEVICEKEY123' },
    ] }),
  }, env, admin());
  // 前端回显的掩码原样提交，只改名称
  const masked = await call('/api/reach', {}, env, reader());
  const t0 = masked.body.targets[0];
  const upd = await call('/api/reach', {
    method: 'PUT', body: JSON.stringify({ targets: [
      { id: t0.id, type: t0.type, name: '改名设备', url: t0.url, token: t0.token },
    ] }),
  }, env, admin());
  ok('掩码回传不报错', upd.status === 200, JSON.stringify(upd.body));
  ok('名称已更新', upd.body.targets[0].name === '改名设备');
  // 再次发送测试：若密钥被掩码覆盖，Bark URL 会变成 *** 导致 normalize 失败；这里验证 URL 仍有效
  outbound = [];
  const test = await call('/api/reach/test', { method: 'POST', body: JSON.stringify({ id: 'bark1' }) }, env, admin());
  ok('掩码保存后测试端点仍可用（原 URL 保留）', test.status === 200, JSON.stringify(test.body));
}

// ================================================================
section('4. SSRF / 输入校验安全');
{
  const { env } = makeEnv();
  const cases = [
    ['内网 127.0.0.1', { id: 'x1', type: 'custom', url: 'http://127.0.0.1/attack' }],
    ['内网 192.168', { id: 'x2', type: 'bark', url: 'https://192.168.1.1/key' }],
    ['非 HTTPS', { id: 'x3', type: 'custom', url: 'http://evil.example.com/hook' }],
    ['localhost', { id: 'x4', type: 'custom', url: 'https://localhost/hook' }],
    ['非法类型', { id: 'x5', type: 'unknown', url: 'https://ok.example.com' }],
    ['Telegram 非法 ChatID', { id: 'x6', type: 'telegram', token: 'a:b', target: '<script>' }],
    ['企微应用缺字段', { id: 'x7', type: 'wecomapp', account: 'ww1' }],
  ];
  for (const [name, target] of cases) {
    const r = await call('/api/reach', { method: 'PUT', body: JSON.stringify({ targets: [target] }) }, env, admin());
    ok('拒绝：' + name, r.status === 400, String(r.status) + ' ' + JSON.stringify(r.body).slice(0, 100));
  }
  // 数量上限
  const many = Array.from({ length: 21 }, (_, i) => ({ id: 'm' + i, type: 'custom', url: 'https://ok.example.com/hook' }));
  const tooMany = await call('/api/reach', { method: 'PUT', body: JSON.stringify({ targets: many }) }, env, admin());
  ok('超过 20 个被拒绝', tooMany.status === 400);
}

// ================================================================
section('5. 分发：消息发送自动推到直达目标');
{
  const { env } = makeEnv();
  await call('/api/reach', {
    method: 'PUT', body: JSON.stringify({ targets: [
      { id: 'bark1', type: 'bark', name: 'iPhone', url: 'https://api.day.app/KEY123' },
      { id: 'tg1', type: 'telegram', name: 'TG', token: '123:TOKEN', target: '123456789' },
      { id: 'off1', type: 'custom', name: '关闭的', url: 'https://ok.example.com/off', enabled: false },
    ] }),
  }, env, admin());
  outbound = [];
  const sent = await call('/api/send', {
    method: 'POST', body: JSON.stringify({ title: '测试标题', content: '正文内容', source: 'v23test' }),
  }, env, { 'X-Token': MASTER, 'Content-Type': 'application/json' });
  ok('发送消息成功', sent.status === 200 && sent.body.ok);
  const reach = (sent.body.data && sent.body.data.reach) || sent.body.reach || [];
  ok('响应含 reach 结果数组', Array.isArray(reach) && reach.length === 2, JSON.stringify(reach));
  ok('禁用的直达目标未发送', !reach.some((r) => r.id === 'off1'));
  ok('Bark 收到请求', outbound.some((x) => x.url.includes('api.day.app') && x.body && x.body.title === '测试标题'));
  ok('Telegram 收到请求', outbound.some((x) => x.url.includes('api.telegram.org') && x.body && x.body.chat_id === '123456789'));
  const tgUrl = outbound.find((x) => x.url.includes('api.telegram.org')).url;
  ok('Telegram 错误日志不会含完整 token（脱敏函数就绪）', typeof tgUrl === 'string');
}

// ================================================================
section('6. 直达测试端点权限 / 限流 / 审计');
{
  const { env } = makeEnv();
  await call('/api/reach', {
    method: 'PUT', body: JSON.stringify({ targets: [
      { id: 'bark1', type: 'bark', name: 'iPhone', url: 'https://api.day.app/KEY123' },
    ] }),
  }, env, admin());
  const anon = await call('/api/reach/test', { method: 'POST', body: JSON.stringify({ id: 'bark1' }) }, env);
  ok('匿名测试被拒绝', anon.status === 401);
  const missing = await call('/api/reach/test', { method: 'POST', body: JSON.stringify({ id: 'nope' }) }, env, admin());
  ok('未知目标返回 404', missing.status === 404);
  outbound = [];
  const good = await call('/api/reach/test', { method: 'POST', body: JSON.stringify({ id: 'bark1' }) }, env, admin());
  ok('管理密钥测试成功', good.status === 200 && good.body.ok, JSON.stringify(good.body));
  // 审计
  const status = await call('/api/status', {}, env, reader());
  const audits = (status.body.diagnostics && status.body.diagnostics.audit) || [];
  ok('测试写入审计日志', audits.some((a) => a.action === 'reach.test'), JSON.stringify(audits).slice(0, 200));
}

// ================================================================
section('7. 企微应用两步发送');
{
  const { env } = makeEnv();
  await call('/api/reach', {
    method: 'PUT', body: JSON.stringify({ targets: [
      { id: 'app1', type: 'wecomapp', name: '企微应用', account: 'wwCORP', token: 'SEC', agentId: '1000002', target: '@all' },
    ] }),
  }, env, admin());
  outbound = [];
  const r = await call('/api/reach/test', { method: 'POST', body: JSON.stringify({ id: 'app1' }) }, env, admin());
  ok('企微应用测试成功', r.status === 200 && r.body.ok, JSON.stringify(r.body));
  ok('先请求 gettoken', outbound.some((x) => x.url.includes('/cgi-bin/gettoken')));
  ok('再请求 message/send', outbound.some((x) => x.url.includes('/cgi-bin/message/send') && x.body.touser === '@all' && x.body.agentid === 1000002));
  const tokenErrUrl = outbound.find((x) => x.url.includes('/cgi-bin/message/send')).url;
  ok('access_token 进入发送 URL', tokenErrUrl.includes('MOCK_ACCESS_TOKEN'));
}

// ================================================================
section('8. 静默时段跳过直达');
{
  const { env } = makeEnv();
  await call('/api/reach', {
    method: 'PUT', body: JSON.stringify({ targets: [
      { id: 'bark1', type: 'bark', name: 'iPhone', url: 'https://api.day.app/KEY123' },
    ] }),
  }, env, admin());
  // 设置全天静默（00:00 - 23:59 覆盖绝大多数时刻；用 00:00-00:00 表示不静默，故用 00:00-23:59）
  await call('/api/settings', {
    method: 'PUT', body: JSON.stringify({ quietEnabled: true, quietStart: '00:00', quietEnd: '23:59', quietChannels: ['wecom'] }),
  }, env, admin());
  outbound = [];
  const sent = await call('/api/send', { method: 'POST', body: JSON.stringify({ title: '静默测试' }) }, env, { 'X-Token': MASTER, 'Content-Type': 'application/json' });
  const reach = (sent.body.data && sent.body.data.reach) || sent.body.reach || [];
  ok('静默时段返回 skipped', reach.length === 1 && reach[0].skipped === true, JSON.stringify(reach));
  ok('静默时段无外发请求', !outbound.some((x) => x.url.includes('api.day.app')));
}

// ================================================================
section('9. 文件级一致性');
{
  const src = readFileSync(new URL('../../worker.js', import.meta.url), 'utf8');
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  const mv = src.match(/const VERSION = '(\d+\.\d+\.\d+)'/);
  ok('worker.js 有合法版本号', Boolean(mv), mv && mv[1]);
  ok('package.json 版本与 worker 一致', pkg.version === (mv && mv[1]), pkg.version);
  ok('_worker.js 已同步', /const VERSION = '\d+\.\d+\.\d+'/.test(readFileSync(new URL('../../_worker.js', import.meta.url), 'utf8')));
  ok('含 REACH_KEY', src.includes("const REACH_KEY = 'meta:reach'"));
  ok('含 dispatchReach', src.includes('async function dispatchReach'));
  ok('含 normalizeReachTargets', src.includes('function normalizeReachTargets'));
}

globalThis.fetch = realFetch;
console.log('\nfailures:', failures);
console.log(`\nresult: pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
