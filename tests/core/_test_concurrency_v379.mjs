// v3.7.9 专项测试：并发/批量到达的消息不丢失、不乱序、不覆盖、不重复。
// 覆盖：① 并发不同消息 ② 同幂等键并发 ③ 投递日志并发追加 ④ 无 DO 降级。
import fs from 'node:fs';
import { webcrypto } from 'node:crypto';
if (!globalThis.crypto) globalThis.crypto = webcrypto;

const src = fs.readFileSync(new URL('../../worker.js', import.meta.url), 'utf8');
const mod = await import('../../worker.js');
const worker = mod.default;
const SensorDO = mod.RouterHookSensorDO;

let pass = 0, fail = 0;
function ok(name, cond, extra = '') {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra ? ' → ' + extra : '')); }
}
function section(t) { console.log('\n=== ' + t + ' ==='); }

const MASTER = 'master-v379';
const READ = 'read-v379';

class MockKV {
  constructor() { this.map = new Map(); }
  async get(k) { return this.map.has(k) ? this.map.get(k) : null; }
  async put(k, v) { this.map.set(k, String(v)); }
  async delete(k) { this.map.delete(k); }
  async list({ prefix = '', limit = 1000, cursor } = {}) {
    const keys = [...this.map.keys()].filter((k) => k.startsWith(prefix)).sort();
    const start = cursor ? Number(cursor) : 0;
    const slice = keys.slice(start, start + limit);
    const next = start + slice.length;
    return {
      keys: slice.map((name) => ({ name })),
      list_complete: next >= keys.length,
      cursor: next < keys.length ? String(next) : undefined,
    };
  }
}

class MockDOStorage {
  constructor() { this.map = new Map(); }
  async get(k) { return this.map.has(k) ? this.map.get(k) : null; }
  async put(k, v) { this.map.set(k, typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v); }
  async delete(k) { this.map.delete(k); }
}

let ipSeq = 0;
function makeEnv(seed = {}, withDO = true) {
  const kv = new MockKV();
  for (const [k, v] of Object.entries(seed)) kv.map.set(k, String(v));
  const env = {
    NOTIFICATIONS: kv,
    SEND_TOKEN: MASTER,
    READ_TOKEN: READ,
  };
  if (withDO) {
    const instance = new SensorDO(
      { storage: new MockDOStorage(), getAlarm: async () => null, setAlarm: async () => {} },
      env
    );
    env.ROUTERHOOK_SENSOR = {
      idFromName: (n) => n,
      get: () => ({ fetch: (req) => instance.fetch(req) }),
    };
  }
  return { env, kv };
}

async function call(path, opts = {}, env, headers = {}) {
  const h = new Headers({
    'CF-Connecting-IP': '172.40.' + (ipSeq++ % 250) + '.' + (1 + ipSeq % 250),
    ...((opts && opts.headers) || {}),
    ...headers,
  });
  const res = await worker.fetch(new Request('https://notify.example.com' + path, { ...(opts || {}), headers: h }), env);
  const ct = res.headers.get('Content-Type') || '';
  return { status: res.status, res, body: ct.includes('json') ? await res.json() : await res.text() };
}

async function login(env) {
  const r = await call('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: READ }),
  }, env);
  return { headers: { Cookie: (r.res.headers.get('Set-Cookie') || '').split(';')[0] } };
}

section('0. 静态约束');
ok('版本为 3.7.9', src.includes("const VERSION = '3.7.9';"));
ok('消息 key 含全局序号', src.includes("String(order).padStart(12, '0')"));
ok('计数缓存改为失效标记', src.includes("dirty: true") && !src.includes('await writeCountCache(env, cached + delta)'));
ok('DO 提供 sequence/claim/settle/release/delivery',
  ["op === 'sequence'", "op === 'claim'", "op === 'settle'", "op === 'release'", "op === 'delivery'"]
    .every((s) => src.includes(s)));

section('1. 并发 24 条不同消息：全部落库、ID 唯一、时间顺序稳定');
{
  const { env } = makeEnv();
  const H = await login(env);
  const N = 24;
  const results = await Promise.all(Array.from({ length: N }, (_, i) => call(
    '/api/send?token=' + MASTER + '&source=concurrency&title=' + encodeURIComponent('并发-' + i) + '&content=body',
    {}, env
  )));
  ok('全部返回 200', results.every((r) => r.status === 200 && r.body.ok === true),
    results.map((r) => r.status).join(','));
  ok('消息 ID 全部唯一', new Set(results.map((r) => r.body.data && r.body.data.id)).size === N);
  const list = await call('/api/messages?limit=50', {}, env, H.headers);
  ok('列表读出 ' + N + ' 条，无丢失', (list.body.messages || []).length === N, String((list.body.messages || []).length));
  const ts = (list.body.messages || []).map((m) => m.timestamp);
  ok('按时间倒序（无乱序）', ts.every((t, i) => i === 0 || t <= ts[i - 1]), ts.join(','));
  const count = await call('/api/count', {}, env, H.headers);
  ok('总数准确 = ' + N, count.body.total === N, JSON.stringify(count.body));
}

section('2. 同一幂等键并发 12 次：只落 1 条、只成功处理 1 次');
{
  const { env } = makeEnv();
  const H = await login(env);
  const idem = 'idem-concurrent-v379';
  const results = await Promise.all(Array.from({ length: 12 }, () => call(
    '/api/send?token=' + MASTER + '&source=idem&title=同一条&content=body',
    {}, env, { 'X-Idempotency-Key': idem }
  )));
  const okIds = results.filter((r) => r.status === 200 && r.body.ok && r.body.data && r.body.idempotent !== true)
    .map((r) => r.body.data.id);
  const dup = results.filter((r) => r.body && r.body.idempotent === true);
  ok('只有一个原始响应', okIds.length === 1, JSON.stringify(okIds));
  ok('其余请求命中幂等缓存', dup.length >= 10, String(dup.length));
  ok('命中幂等的消息 ID 一致', dup.every((r) => r.body.data && r.body.data.id === okIds[0]));
  const list = await call('/api/messages?limit=50', {}, env, H.headers);
  ok('KV 中只有 1 条消息', (list.body.messages || []).length === 1, String((list.body.messages || []).length));
}

section('3. 并发推送的投递日志：每条渠道结果都保留');
{
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    if (String(url).includes('webhook.test')) {
      return new Response(JSON.stringify({ errcode: 0 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return realFetch(url, opts);
  };
  try {
    const { env } = makeEnv({
      'meta:channels': JSON.stringify([{ id: 'wecom', webhook: 'https://webhook.test/hook', enabled: true }]),
    });
    const N = 10;
    await Promise.all(Array.from({ length: N }, (_, i) => call(
      '/api/send?token=' + MASTER + '&source=push&title=' + encodeURIComponent('推送-' + i) + '&content=body',
      {}, env
    )));
    const raw = env.NOTIFICATIONS.map.get('meta:delivery');
    const log = raw ? JSON.parse(raw) : { items: [] };
    ok('投递日志保留 ' + N + ' 条', (log.items || []).length === N, String((log.items || []).length));
    ok('eventId 无重复（无状态覆盖）',
      new Set((log.items || []).map((x) => x.eventId)).size === N);
  } finally {
    globalThis.fetch = realFetch;
  }
}

section('4. 未绑定 DO 的个人部署：功能降级但消息不丢');
{
  const { env } = makeEnv({}, false);
  const H = await login(env);
  const N = 8;
  await Promise.all(Array.from({ length: N }, (_, i) => call(
    '/api/send?token=' + MASTER + '&source=nodo&title=' + encodeURIComponent('无DO-' + i) + '&content=body',
    {}, env
  )));
  const list = await call('/api/messages?limit=50', {}, env, H.headers);
  ok('无 DO 时消息仍全部落库', (list.body.messages || []).length === N, String((list.body.messages || []).length));
  const cnt = await call('/api/count', {}, env, H.headers);
  ok('无 DO 时计数准确', cnt.body.total === N, JSON.stringify(cnt.body));
}

console.log('\n===== 结果：' + pass + ' 通过 / ' + fail + ' 失败 =====');
if (fail) process.exitCode = 1;
