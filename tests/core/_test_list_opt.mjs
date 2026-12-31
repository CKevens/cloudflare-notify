// v3.6.6 list 优化专项测试：边界归一 / 总数缓存 / 共享迭代器 / 计数增量同步 / favicon。
// 覆盖正常场景、异常场景（损坏缓存/非法参数/短路）、边界情况（limit/offset 越界、空表、TTL 漂移）。
import fs from 'node:fs';
import { webcrypto } from 'node:crypto';
if (!globalThis.crypto) globalThis.crypto = webcrypto;

const mod = await import('../../worker.js');
const worker = mod.default;
let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra ? ' → ' + extra : '')); }
}

// ---------- 带 list 计数的 Mock KV ----------
class MockKV {
  constructor() { this.map = new Map(); this.listCalls = 0; this.getCalls = 0; }
  async get(k) { this.getCalls++; return this.map.has(k) ? this.map.get(k).value : null; }
  async put(k, v, o) { this.map.set(k, { value: String(v), options: o || {} }); }
  async delete(k) { this.map.delete(k); }
  async list({ prefix = '', limit = 1000, cursor } = {}) {
    this.listCalls++;
    let keys = [...this.map.keys()].filter(k => k.startsWith(prefix)).sort();
    const start = cursor ? Number(cursor) : 0;
    const slice = keys.slice(start, start + limit);
    const next = start + slice.length;
    return { keys: slice.map(name => ({ name })), list_complete: next >= keys.length,
      cursor: next < keys.length ? String(next) : undefined };
  }
  msgCount() { return [...this.map.keys()].filter(k => k.startsWith('msg:')).length; }
  resetCounters() { this.listCalls = 0; this.getCalls = 0; }
}

const MASTER = 'master-secret-123';
const READ = 'read-secret-456';
let kv, env;
function makeEnv() {
  kv = new MockKV();
  return { NOTIFICATIONS: kv, SEND_TOKEN: MASTER, READ_TOKEN: READ, WECOM_WEBHOOK: '' };
}
const req = (p, o = {}) => new Request('https://notify.example.com' + p, o);
async function call(p, o = {}, e = env) {
  const res = await worker.fetch(req(p, o), e);
  const ct = res.headers.get('Content-Type') || '';
  return { status: res.status, res, body: ct.includes('json') ? await res.json() : await res.text() };
}
async function login() {
  const r = await call('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: READ }) });
  const ck = (r.res.headers.get('Set-Cookie') || '').split(';')[0];
  return { headers: { Cookie: ck } };
}
async function send(title, extra = {}) {
  return call('/api/send', { method: 'POST', headers: { 'Content-Type': 'application/json',
    ...(extra.headers || {}) }, body: JSON.stringify({ token: MASTER, title, content: 'body ' + title }) });
}

console.log('\n=== 1. 正常场景：发送 / 分页 / 总数 ===');
{
  env = makeEnv();
  const H = await login();
  for (let i = 1; i <= 25; i++) await send('n-' + i);
  ok('发送 25 条成功', kv.msgCount() === 25, 'msg=' + kv.msgCount());

  const p1 = await call('/api/messages?limit=10&offset=0', H);
  ok('首页 10 条', p1.body.messages.length === 10, String(p1.body.messages.length));
  ok('total=25（缓存命中）', p1.body.total === 25, String(p1.body.total));
  ok('hasMore=true', p1.body.hasMore === true);
  const p2 = await call('/api/messages?limit=10&offset=20', H);
  ok('末页 5 条', p2.body.messages.length === 5, String(p2.body.messages.length));
  ok('末页 hasMore=false', p2.body.hasMore === false);
  const p3 = await call('/api/messages?limit=10&offset=25', H);
  ok('越界 offset 返回空', p3.body.messages.length === 0);
}

console.log('\n=== 2. 总数缓存：命中零 list ===');
{
  // 继承上面 env（已有 25 条 + 缓存）
  const H = await login();
  kv.resetCounters();
  const c2 = await call('/api/count', H);
  ok('/api/count 返回 25', c2.body.total === 25, String(c2.body.total));
  ok('缓存命中时 list 调用为 0', kv.listCalls === 0, 'listCalls=' + kv.listCalls);
  ok('缓存命中时仅 1 次 get（读缓存）', kv.getCalls === 1, 'getCalls=' + kv.getCalls);
}

console.log('\n=== 3. 缓存缺失/损坏：全量重算自愈 ===');
{
  env = makeEnv();
  const H = await login();
  await send('a'); await send('b'); await send('c');
  await call('/api/messages?limit=10&offset=0', H); // 触发首次重算并写缓存
  ok('首次重算写入缓存', kv.map.has('meta:count'));
  // 破坏缓存
  await kv.put('meta:count', '{bad json');
  kv.resetCounters();
  const c = await call('/api/count', H);
  ok('损坏缓存后回退全量 list', c.body.total === 3, String(c.body.total));
  ok('损坏缓存触发了 list', kv.listCalls >= 1, 'listCalls=' + kv.listCalls);
  ok('损坏缓存被重写为合法值', (() => { try { return JSON.parse(kv.map.get('meta:count').value).n === 3; } catch (_) { return false; } })());
}

console.log('\n=== 4. 计数同步：v3.7.9 改为失效标记 + 重算（消除并发丢更新） ===');
{
  env = makeEnv();
  const H = await login();
  await send('x'); await send('y');
  await call('/api/count', H); // 建立缓存基线 = 2
  const before = JSON.parse(kv.map.get('meta:count').value).n;
  ok('缓存基线=2', before === 2, String(before));
  await send('z');
  const markedDirty = JSON.parse(kv.map.get('meta:count').value).dirty === true;
  ok('发送后缓存标记失效（不写 +1 避免并发覆盖）', markedDirty,
    kv.map.get('meta:count').value);
  ok('重算后总数=3', (await call('/api/count', H)).body.total === 3);
  // 删除一条
  const list = await call('/api/messages?limit=10&offset=0', H);
  const delId = list.body.messages[0].id;
  const del = await call('/api/messages/' + delId, { method: 'DELETE', headers: { 'X-Token': MASTER } });
  ok('删除请求成功', del.body.ok === true, JSON.stringify(del.body));
  ok('删除后缓存标记失效', JSON.parse(kv.map.get('meta:count').value).dirty === true);
  ok('重算后总数=2', (await call('/api/count', H)).body.total === 2);
  // 清空
  const clr = await call('/api/clear', { method: 'POST', headers: { 'X-Token': MASTER } });
  ok('清空请求成功', clr.body.ok === true, JSON.stringify(clr.body));
  ok('清空后重算总数=0', (await call('/api/count', H)).body.total === 0);
  ok('清空后 KV 无 msg', kv.msgCount() === 0);
}

console.log('\n=== 5. 边界归一：limit/offset 异常值 ===');
{
  env = makeEnv();
  const H = await login();
  for (let i = 0; i < 5; i++) await send('b' + i);
  // 源码级断言：统一走 clampLimit/clampOffset
  const src = fs.readFileSync(new URL('../../worker.js', import.meta.url), 'utf8');
  ok('存在 clampInt/clampLimit/clampOffset', src.includes('function clampInt(') &&
    src.includes('function clampLimit(') && src.includes('function clampOffset('));
  ok('API 路由使用统一归一', src.includes('const limit = clampLimit(url.searchParams.get(\'limit\'));') &&
    src.includes('const offset = clampOffset(url.searchParams.get(\'offset\'));'));
  ok('listMessages 使用统一归一', src.includes('const safeLimit = clampLimit(limit);') &&
    src.includes('const safeOffset = clampOffset(offset);'));

  const cases = [
    ['', 50], ['limit=', 50],                       // 无参数/空串 → 默认 50（防 Number(null)=0 回归）
    ['limit=abc', 50], ['limit=-5', 1], ['limit=0', 1],
    ['limit=99999', 200], ['limit=3.9', 3], ['limit=Infinity', 50],
  ];
  for (const [qs, expectLimit] of cases) {
    const r = await call('/api/messages?' + qs, H);
    ok(qs + ' → limit=' + expectLimit, r.body.limit === expectLimit, 'got ' + r.body.limit);
  }
  const offCases = [
    ['offset=-1', 0], ['offset=99999', 1000], ['offset=2.8', 2], ['offset=xyz', 0],
  ];
  for (const [qs, expectOffset] of offCases) {
    const r = await call('/api/messages?' + qs, H);
    ok(qs + ' → offset=' + expectOffset, r.body.offset === expectOffset, 'got ' + r.body.offset);
  }
}

console.log('\n=== 6. 共享迭代器与越界防御 ===');
{
  const src = fs.readFileSync(new URL('../../worker.js', import.meta.url), 'utf8');
  ok('存在共享迭代器 iteratePrefix', src.includes('async function iteratePrefix('));
  ok('findMessageKey 复用迭代器', /findMessageKey[\s\S]{0,400}iteratePrefix/.test(src));
  ok('countMessages 复用迭代器', /countMessages[\s\S]{0,500}iteratePrefix/.test(src));
  ok('clearMessages 复用迭代器', /clearMessages[\s\S]{0,500}iteratePrefix/.test(src));
  ok('迭代器有死循环防御', src.includes('const maxPages = 10000') && src.includes('next === cursor'));
  ok('listMessages 对 keys 非数组防御', src.includes("Array.isArray(result && result.keys) ? result.keys : []"));
  ok('scanLimit 受 KV_SCAN_LIMIT 约束', src.includes('Math.min(safeLimit + safeOffset, KV_SCAN_LIMIT)'));
}

console.log('\n=== 7. version 短路回归（核心功能不变）===');
{
  env = makeEnv();
  const H = await login();
  await send('v1'); await send('v2');
  const p1 = await call('/api/messages?limit=20&offset=0', H);
  const ver = p1.body.version;
  const short = await call('/api/messages?limit=20&offset=0&version=' + encodeURIComponent(ver), H);
  ok('首屏同版本短路 unchanged', short.body.unchanged === true);
  const page = await call('/api/messages?limit=10&offset=10&version=' + encodeURIComponent(ver), H);
  ok('翻页忽略 version 短路', page.body.unchanged !== true && page.body.messages.length >= 0);
  const src = fs.readFileSync(new URL('../../worker.js', import.meta.url), 'utf8');
  ok('短路条件未写死 limit', src.includes('offset === 0 && clientVersion && clientVersion === version') &&
    !src.includes('offset === 0 && limit === 50'));
  ok('getVersion 仍返回纯字符串', /async function getVersion\(env\) \{\s*return \(await env\.NOTIFICATIONS\.get\(VERSION_KEY\)\) \|\| '0';/.test(src));
}

console.log('\n=== 8. favicon 注入（三页面）===');
{
  env = makeEnv();
  const main = await call('/');           // 公开模式（READ_TOKEN 在但无 cookie → 登录页）
  const H = await login();
  const authed = await call('/', H);
  const docs = await call('/docs', H);   // v3.6.7：文档需查看权限
  const src = fs.readFileSync(new URL('../../worker.js', import.meta.url), 'utf8');
  ok('定义 FAVICON_LINK 常量', src.includes('const FAVICON_LINK ='));
  ok('favicon 为内联 SVG data URI', src.includes('data:image/svg+xml,') && src.includes('encodeURIComponent('));
  ok('favicon 用 Apple 蓝 #007AFF（与页面 logo 一致）', src.includes('rx="16" fill="#007AFF"') && !src.includes('stop-color="#8b6cf6"'));
  ok('登录页含 favicon', main.body.includes('rel="icon"') && main.body.includes('data:image/svg+xml'));
  ok('主界面含 favicon', authed.body.includes('rel="icon"') && authed.body.includes('data:image/svg+xml'));
  ok('API 文档含 favicon', docs.body.includes('rel="icon"') && docs.body.includes('data:image/svg+xml'));
  ok('favicon 在 <title> 之前', authed.body.indexOf('rel="icon"') < authed.body.indexOf('<title>'));
}

console.log('\nresult: pass=' + pass + ' fail=' + fail);
if (fail) process.exit(1);
