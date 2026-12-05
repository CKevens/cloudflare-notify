// v3.7.1 安全加固专项测试：SSRF 绕过向量 / 重定向 / Turnstile 幂等键 / 非法路径编码 / 版本碰撞。
import { webcrypto } from 'node:crypto';
import fs from 'fs';

if (!globalThis.crypto) globalThis.crypto = webcrypto;
const mod = await import('../../worker.js');
const worker = mod.default;
const src = fs.readFileSync(new URL('../../worker.js', import.meta.url), 'utf8');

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
const MASTER = 'master-token-v371';
const READ = 'read-token-v371';
let ipSeq = 0;
function makeEnv(over = {}) {
  const kv = new MockKV();
  return { kv, env: { NOTIFICATIONS: kv, SEND_TOKEN: MASTER, READ_TOKEN: READ, ...over } };
}
async function call(path, opts, env, headers = {}) {
  const h = new Headers({
    'CF-Connecting-IP': '10.55.' + (ipSeq++ % 250) + '.' + (1 + ipSeq % 250),
    ...((opts && opts.headers) || {}),
    ...headers,
  });
  const res = await worker.fetch(new Request('https://notify.test' + path, { ...(opts || {}), headers: h }), env);
  const ct = res.headers.get('Content-Type') || '';
  const body = ct.includes('application/json') ? await res.json() : await res.text();
  return { res, body, status: res.status, ct };
}
const admin = () => ({ 'X-Token': MASTER, 'Content-Type': 'application/json' });

// ================================================================
section('1. SSRF：内网/环回/保留地址必须被拒绝（含 IPv6 与 DNS 尾点绕过）');
{
  const bad = [
    'https://127.0.0.1/hook',
    'https://10.0.0.1/hook',
    'https://192.168.1.1/hook',
    'https://172.16.0.1/hook',
    'https://169.254.169.254/latest/meta-data',
    'https://localhost/hook',
    'https://localhost./hook',
    'https://[::1]/hook',
    'https://[::ffff:127.0.0.1]/hook',
    'https://[::ffff:169.254.169.254]/hook',
    'https://foo.local/hook',
    'https://100.64.0.1/hook',
  ];
  for (const url of bad) {
    const { env } = makeEnv();
    const r = await call('/api/channels', {
      method: 'PUT', body: JSON.stringify({ channels: [{ id: 'wecom', webhook: url }] }),
    }, env, admin());
    ok('拒绝 ' + url, r.status === 400 && String(r.body.error || '').includes('内网'), 'status=' + r.status + ' body=' + JSON.stringify(r.body));
  }
  const { env } = makeEnv();
  const good = await call('/api/channels', {
    method: 'PUT', body: JSON.stringify({ channels: [{ id: 'wecom', webhook: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abc123' }] }),
  }, env, admin());
  ok('放行公网 Webhook', good.status === 200, 'status=' + good.status);
}

section('2. SSRF：直达渠道 /api/reach 同样拒绝内网地址');
{
  const bad = [
    'https://[::1]/key',
    'https://localhost./key',
    'https://169.254.169.254/key',
    'https://192.168.1.1/key',
  ];
  for (const url of bad) {
    const { env } = makeEnv();
    const r = await call('/api/reach', {
      method: 'PUT', body: JSON.stringify({ targets: [{ id: 'x', name: 'Bark', type: 'bark', url }] }),
    }, env, admin());
    ok('拒绝 reach ' + url, r.status === 400, 'status=' + r.status + ' body=' + JSON.stringify(r.body));
  }
}

section('3. 出站请求禁止跟随重定向');
{
  ok('webhook/reach fetch 均带 redirect: manual（6 处）',
    (src.match(/signal: AbortSignal\.timeout\(8000\), redirect: 'manual',/g) || []).length === 6);
  // 唯一例外：tokenUrl fetch 走写死的 qyapi.weixin.qq.com 域名，不需要 redirect 防护
  ok('仅剩 1 处裸 8000ms fetch 且为写死腾讯域名',
    (src.match(/signal: AbortSignal\.timeout\(8000\) \}\)/g) || []).length === 1 &&
    src.includes("const tokenUrl = 'https://qyapi.weixin.qq.com/cgi-bin/gettoken?"));
}

section('4. Turnstile 幂等键改为随机生成（防 token 重放）');
{
  ok('使用 crypto.randomUUID 作为幂等键', src.includes('payload.idempotency_key = crypto.randomUUID();'));
  ok('不再用 token 派生幂等键', !src.includes('payload.idempotency_key = await uuidFromText(response)'));
  ok('已移除 uuidFromText 函数', !src.includes('async function uuidFromText('));
}

section('5. 非法路径编码返回 400 而非 500');
{
  const { env } = makeEnv();
  const r = await call('/%E0%A4%A.send', { method: 'POST', body: JSON.stringify({ title: 'x', content: 'y' }) }, env, { 'Content-Type': 'application/json' });
  ok('非法百分号编码 → 400', r.status === 400, 'status=' + r.status + ' body=' + JSON.stringify(r.body).slice(0, 120));
}

section('6. 版本号带随机后缀（防同毫秒碰撞）');
{
  ok('bumpVersion 使用 Date.now()+随机后缀', src.includes("Date.now() + '-' + Math.random().toString(36).slice(2, 8)"));
}

console.log('\n通过 ' + pass + ' / 失败 ' + fail);
if (fail) { console.log('失败项：\n - ' + failures.join('\n - ')); process.exit(1); }
