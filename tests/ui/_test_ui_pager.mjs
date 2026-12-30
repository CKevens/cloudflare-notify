// v3.6.x 通知分页专项测试：服务端 offset 接口 + 前端分页控件与切片渲染。
// v3.6.1：新增短路需匹配 limit、切换条数强制拉取、左右等高布局等回归断言。
import fs from 'node:fs';
import { webcrypto } from 'node:crypto';
if (!globalThis.crypto) globalThis.crypto = webcrypto;

const mod = await import('../../worker.js');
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
// v3.6.4：短路不再写死 limit=50，任意条数首屏同版本都只回 unchanged（前端切条数会清 version）
const pverLimit = await call('/api/messages?limit=20&offset=0&version=' + p1.body.version, H);
ok('20 条首屏同版本也短路', pverLimit.body.unchanged === true);
const pverTen = await call('/api/messages?limit=10&offset=0&version=' + p1.body.version, H);
ok('10 条首屏同版本也短路', pverTen.body.unchanged === true);
const pver2 = await call('/api/messages?limit=10&offset=10&version=' + p1.body.version, H);
ok('翻页忽略 version 短路', pver2.body.unchanged !== true && (pver2.body.messages || []).length === 5);
const pall = await call('/api/messages?limit=200&offset=0', H);
ok('全部模式返回 15 条', (pall.body.messages || []).length === 15, String((pall.body.messages || []).length));
const pbad = await call('/api/messages?limit=abc&offset=-5', H);
ok('非法 limit/offset 被归一', pbad.status === 200 && pbad.body.offset === 0 && (pbad.body.messages || []).length === 15);

// v3.6.2：默认每页 20 条的多页回归（补足到 45 条）
for (let i = 16; i <= 45; i++) {
  await call('/api/send', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: 'master-secret-123', title: '分页测试-' + i, content: '内容 ' + i }) }, '10.3.1.' + i);
}
const d1 = await call('/api/messages?limit=20&offset=0', H);
const d2 = await call('/api/messages?limit=20&offset=20', H);
const d3 = await call('/api/messages?limit=20&offset=40', H);
ok('默认 20 条：第一页 20 条', d1.body.messages.length === 20, String(d1.body.messages.length));
ok('默认 20 条：第二页 20 条', d2.body.messages.length === 20, String(d2.body.messages.length));
ok('默认 20 条：第三页 5 条', d3.body.messages.length === 5, String(d3.body.messages.length));
ok('默认 20 条：total=45', d1.body.total === 45, String(d1.body.total));
ok('默认 20 条：前两页 hasMore=true', d1.body.hasMore === true && d2.body.hasMore === true);
ok('默认 20 条：末页 hasMore=false', d3.body.hasMore === false);
ok('默认 20 条：三页无重叠', new Set([...d1.body.messages, ...d2.body.messages, ...d3.body.messages].map(m => m.id)).size === 45);

// ---------- 前端分页 UI ----------
const home = await call('/', H); // 需带登录 Cookie，否则返回登录页，主界面 DOM 不存在
const html = home.body;
const src = fs.readFileSync(new URL('../../worker.js', import.meta.url), 'utf8');
ok('分页控件 DOM 存在', html.includes('id="pager"') && html.includes('id="pageSize"') &&
  html.includes('id="pagePrev"') && html.includes('id="pageNext"') && html.includes('id="pageNow"'));
ok('每页条数选项齐全', ['value="8"', 'value="10"', 'value="20"', 'value="50"', 'value="0"'].every(v => html.includes(v)));
ok('默认每页 8 条（与统计看板等高对齐）', src.includes('pageSize: 8') && src.includes('page: 1'));
ok('下拉默认选中 8 条', html.includes('<option value="8" selected>8 条</option>'));
ok('render 不重复本地切片', src.includes('var list = filtered;') && !src.includes('filtered.slice((state.page - 1) * state.pageSize'));
ok('总页数用服务端 total 计算', src.includes('var pageCount = filtering ? filtered.length : (state.total || filtered.length);') &&
  src.includes('Math.ceil(pageCount / state.pageSize)'));
ok('翻页按钮按总页数启用', src.includes('if (next) next.disabled = state.page >= totalPages;') &&
  src.includes('if (prev) prev.disabled = state.page <= 1;'));
ok('renderPager 函数存在', src.includes('function renderPager('));
ok('loadMessages 带 offset', src.includes("&offset=' + offset"));
ok('搜索/过滤重置页码', (src.match(/state\.page = 1;/g) || []).length >= 3);
ok('服务端返回 total/hasMore', src.includes('hasMore: offset + messages.length < total') && src.includes('total,'));
ok('分页样式存在', src.includes('.pager {') && src.includes('.pager-nav button:disabled'));
const VERSION = (src.match(/const VERSION\s*=\s*'([^']+)'/) || [])[1] || '';
ok('版本号与源码一致', !!VERSION && html.includes(VERSION), VERSION);
// v3.6.4 回归：短路不再写死 limit=50，切换每页条数仍清 version 强制拉取
ok('服务端短路不依赖 limit', src.includes('offset === 0 && clientVersion && clientVersion === version')
  && !src.includes('offset === 0 && limit === 50'));
ok('切换每页条数清 version', src.includes("state.version = '';") && src.includes('render();'));
// v3.6.3 回归：页面自然滚动、两列等高、无内部滚动条、末卡填充、消息均匀铺开
ok('两列 grid 等高', src.includes('align-items: stretch') && !src.includes('height: calc(100vh - 240px)'));
ok('去除两列内部滚动条', !/\.panel-side, \.panel-main \{[\s\S]{0,160}overflow-y: auto/.test(src));
ok('主区两卡 stretch 等高齐平', src.includes('.panel-main {\n    display: grid; grid-template-columns: repeat(2, minmax(0, 1fr));\n    gap: 16px; align-items: stretch;'));
ok('消息从卡片顶部开始排列', src.includes('#list { flex: 1 1 auto; display: flex; flex-direction: column; justify-content: flex-start; }'));
// v3.7.0：左列顺序改为 接入/密钥/渠道/发送测试/直达/规则/贴士，发送测试仍在左列（panel-main 之前）
ok('发送测试与使用贴士在左列', /id="sec-send"[\s\S]{0,9000}class="panel-main"/.test(html)
  && html.indexOf('id="sec-send"') < html.indexOf('class="panel-main"'));
ok('窄屏回退单列', src.includes('.panel-cols { grid-template-columns: 1fr; align-items: start; }'));

console.log('\nresult: pass=' + pass + ' fail=' + fail);
if (fail) process.exit(1);
