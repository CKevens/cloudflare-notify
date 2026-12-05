// v3.7.9 专项：最近通知从卡片顶部开始，且服务端仍按最新在前返回。
import fs from 'node:fs';
import { webcrypto } from 'node:crypto';
if (!globalThis.crypto) globalThis.crypto = webcrypto;

const src = fs.readFileSync(new URL('../../worker.js', import.meta.url), 'utf8');
let pass = 0, fail = 0;
function ok(name, cond, extra = '') {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra ? ' → ' + extra : '')); }
}

console.log('=== 静态检查 ===');
ok('版本号 3.7.9', src.includes("const VERSION = '3.7.9';"));
ok('消息列表顶部对齐', src.includes(
  '#list { flex: 1 1 auto; display: flex; flex-direction: column; justify-content: flex-start; }'));
ok('移除垂直均匀分布', !src.includes('justify-content: space-evenly'));
ok('移动端仍退化为块布局', src.includes('@media (max-width: 980px)') && src.includes('#list { display: block; }'));

class MockKV {
  constructor() { this.map = new Map(); }
  async get(k) { return this.map.has(k) ? this.map.get(k).value : null; }
  async put(k, v) { this.map.set(k, { value: String(v) }); }
  async delete(k) { this.map.delete(k); }
  async list({ prefix = '', limit = 1000, cursor } = {}) {
    const keys = [...this.map.keys()].filter(k => k.startsWith(prefix)).sort();
    const start = cursor ? Number(cursor) : 0;
    const slice = keys.slice(start, start + limit);
    const next = start + slice.length;
    return { keys: slice.map(name => ({ name })), list_complete: next >= keys.length,
      cursor: next < keys.length ? String(next) : undefined };
  }
}

const kv = new MockKV();
const now = Date.now();
for (let i = 1; i <= 3; i++) {
  const ts = now - (3 - i) * 1000;
  const key = `msg:${String(Number.MAX_SAFE_INTEGER - ts).padStart(16, '0')}-m${i}`;
  kv.map.set(key, { value: JSON.stringify({
    id: 'm' + i, title: '消息-' + i, content: '内容-' + i, source: 'api', timestamp: ts,
  }) });
}

console.log('\n=== 服务端顺序 ===');
const mod = await import('../../worker.js');
const env = { NOTIFICATIONS: kv, SEND_TOKEN: 'test-send', READ_TOKEN: '' };
const res = await mod.default.fetch(new Request('https://example.com/api/messages?limit=20&offset=0'), env);
const data = await res.json();
const titles = (data.messages || []).map(m => m.title);
ok('接口 200', res.status === 200, String(res.status));
ok('最新通知在前', titles.join('|') === '消息-3|消息-2|消息-1', titles.join('|'));
ok('总数正确', data.total === 3, String(data.total));

console.log(`\nresult: pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
