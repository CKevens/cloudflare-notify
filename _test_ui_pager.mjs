// v3.6.x 通知分页专项测试：服务端 offset 接口 + 前端分页控件与切片渲染。
// v3.6.1：新增短路需匹配 limit、切换条数强制拉取、左右等高布局等回归断言。
import fs from 'node:fs';
import { webcrypto } from 'node:crypto';
if (!globalThis.crypto) globalThis.crypto = webcrypto;

const mod = await import('./worker.js');
const worker = mod.default;
let pass = 0, fail = 0;
function ok(name, cond, extra) { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (extra ? ' → ' + extra : '')); } }

// ---------- 服务端：KV 模拟 + 鉴权 ----------
class MockKV {
  constructor() { this.map = new Map(); }
  async get(k) { return this.map.has(k) ? this.map.get(k).value : null; }
  async put(k, v) { this.map.set(k, { value: String(v) }); }
  async delete(k) { this.map.delete(k); }
  async list({ prefix = '', limit = 1000, cursor } = {}) {
    let keys = [...this.map.keys()].filter(k => k.startsWith(prefix)).sort();
    const start = cursor ? Number(cursor) : 0;
    const slice = keys.slice(start, start + limit);
    const next = start + slice.length;
    return { keys: slice.map(name => ({ name })), list_complete: next >= keys.length,
      cursor: next < keys.length ? String(next) : undefined };
  }
}
const env = {
  NOTIFICATIONS: new MockKV(), SEND_TOKEN: 'master-secret-123', READ_TOKEN: 'read-secret-456', WECOM_WEBHOOK: '',
};
const req = (p, o = {}) => new Request('https://cloudflare-notify.com' + p, o);
async function call(p, o = {}, ip = '10.3.0.1') {
  const headers = new Headers(o.headers || {});
  headers.set('CF-Connecting-IP', ip);
  const res = await worker.fetch(req(p, { ...o, headers }), env);
  const ct = res.headers.get('Content-Type') || '';
  return { status: res.status, res, body: ct.includes('json') ? await res.json() : await res.text() };
}
const login = await call('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ token: 'read-secret-456' }) });
const setCookie = login.res.headers.get('Set-Cookie') || '';
const CK = setCookie.split(';')[0];
const H = { headers: { Cookie: CK } };

// 发送 15 条通知
for (let i = 1; i <= 15; i++) {
  const r = await call('/api/send', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: 'master-secret-123', title: '分页测试-' + i, content: '内容 ' + i }) }, '10.3.1.' + i);
  ok('发送第 ' + i + ' 条', r.status === 200, 'got ' + r.status);
}

// ---------- 服务端分页接口 ----------
const p1 = await call('/api/messages?limit=10&offset=0', H);
ok('第一页 200', p1.status === 200, 'got ' + p1.status);
ok('第一页返回 10 条', (p1.body.messages || []).length === 10, String((p1.body.messages || []).length));
ok('第一页 total=15', p1.body.total === 15, String(p1.body.total));
ok('第一页 hasMore=true', p1.body.hasMore === true);
ok('第一页 offset/limit 回显', p1.body.offset === 0 && p1.body.limit === 10);
const p2 = await call('/api/messages?limit=10&offset=10', H);
ok('第二页返回 5 条', (p2.body.messages || []).length === 5, String((p2.body.messages || []).length));
ok('第二页 hasMore=false', p2.body.hasMore === false);
const id1 = p1.body.messages[0].id, id2 = p2.body.messages[0].id;
ok('两页消息不重叠', id1 !== id2, id1 + ' vs ' + id2);
const p3 = await call('/api/messages?limit=10&offset=20', H);
ok('越界 offset 返回空数组', (p3.body.messages || []).length === 0);
const pver = await call('/api/messages?limit=50&offset=0&version=' + p1.body.version, H);
ok('默认 50 条首屏 version 短路生效', pver.body.unchanged === true);
// v3.6.1：limit≠50 时即便 version 相同也不能短路（否则切换每页条数看起来没变化）
const pverLimit = await call('/api/messages?limit=20&offset=0&version=' + p1.body.version, H);
ok('自定义条数不走 version 短路', pverLimit.body.unchanged !== true && (pverLimit.body.messages || []).length === 15);
const pverTen = await call('/api/messages?limit=10&offset=0&version=' + p1.body.version, H);
ok('10 条带 version 也返回完整数据', pverTen.body.unchanged !== true && (pverTen.body.messages || []).length === 10);
const pver2 = await call('/api/messages?limit=10&offset=10&version=' + p1.body.version, H);
ok('翻页忽略 version 短路', pver2.body.unchanged !== true && (pver2.body.messages || []).length === 5);
const pall = await call('/api/messages?limit=200&offset=0', H);
ok('全部模式返回 15 条', (pall.body.messages || []).length === 15, String((pall.body.messages || []).length));
const pbad = await call('/api/messages?limit=abc&offset=-5', H);
ok('非法 limit/offset 被归一', pbad.status === 200 && pbad.body.offset === 0 && (pbad.body.messages || []).length === 15);

// ---------- 前端分页 UI ----------
const home = await call('/', H); // 需带登录 Cookie，否则返回登录页，主界面 DOM 不存在
const html = home.body;
const src = fs.readFileSync('worker.js', 'utf8');
ok('分页控件 DOM 存在', html.includes('id="pager"') && html.includes('id="pageSize"') &&
  html.includes('id="pagePrev"') && html.includes('id="pageNext"') && html.includes('id="pageNow"'));
ok('每页条数选项齐全', ['value="10"', 'value="20"', 'value="50"', 'value="0"'].every(v => html.includes(v)));
ok('默认每页 10 条', src.includes('pageSize: 10') && src.includes('page: 1'));
ok('render 按页切片', src.includes('filtered.slice((state.page - 1) * state.pageSize, state.page * state.pageSize)'));
ok('renderPager 函数存在', src.includes('function renderPager('));
ok('loadMessages 带 offset', src.includes("&offset=' + offset"));
ok('搜索/过滤重置页码', (src.match(/state\.page = 1;/g) || []).length >= 3);
ok('服务端返回 total/hasMore', src.includes('hasMore: offset + messages.length < total') && src.includes('total,'));
ok('分页样式存在', src.includes('.pager {') && src.includes('.pager-nav button:disabled'));
const VERSION = (src.match(/const VERSION\s*=\s*'([^']+)'/) || [])[1] || '';
ok('版本号与源码一致', !!VERSION && html.includes(VERSION), VERSION);
// v3.6.1 回归：短路必须匹配 limit，切换每页条数必须清 version 强制拉取
ok('服务端短路匹配 limit=50', src.includes('offset === 0 && limit === 50 && clientVersion'));
ok('切换每页条数清 version', src.includes("state.version = '';") && src.includes('render();'));
// v3.6.1 回归：左右等高布局
ok('两列 stretch 等高', src.includes('align-items: stretch') && src.includes('display: flex; flex-direction: column; gap: 18px'));
ok('末卡 flex 填充', /\.panel-side > \.section:last-child, \.panel-main > \.section:last-child \{ flex: 1 1 auto; \}/.test(src));

console.log('\nresult: pass=' + pass + ' fail=' + fail);
if (fail) process.exit(1);
