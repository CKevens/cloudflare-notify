// v3.8.16 分页交互端到端测试：用 jsdom 跑真实前端脚本，验证默认 10 条与上一页/下一页。
import { webcrypto } from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire('file:///C:/Users/Administrator/.workbuddy/binaries/node/workspace/');
const { JSDOM, VirtualConsole } = require('jsdom');
if (!globalThis.crypto) globalThis.crypto = webcrypto;

const mod = await import('../../worker.js');
const worker = mod.default;
const env = {
  APP_NAME: 'Cloudflare Notify',
  NOTIFICATIONS: { get: async () => null, put: async () => {}, list: async () => ({ keys: [], list_complete: true }) },
  SEND_TOKEN: 'test-send-token',
  READ_TOKEN: '',
};
const html = await (await worker.fetch(new Request('https://example.com/'), env)).text();

// 45 条消息，默认每页 10 条 → 共 5 页（10×4 + 5）
const all = Array.from({ length: 45 }, (_, i) => ({
  id: 'm' + (i + 1), title: '分页消息 ' + (i + 1), content: '内容 ' + (i + 1),
  type: 'text', source: 'cron', timestamp: Date.now() - i * 60000,
}));
const requests = [];
function pageResponse(u) {
  const url = new URL(String(u), 'https://example.com/');
  if (url.pathname === '/api/messages') {
    const limit = Number(url.searchParams.get('limit') || 50);
    const offset = Number(url.searchParams.get('offset') || 0);
    const slice = all.slice(offset, offset + limit);
    return { ok: true, messages: slice, total: all.length, limit, offset,
      hasMore: offset + slice.length < all.length, version: 'v-test' };
  }
  if (url.pathname === '/api/status') return { ok: true, version: '2.0.0', rotatingKeyReady: false };
  if (url.pathname === '/api/stats') return { ok: true, total: 45, daily: [], sources: [], channels: [] };
  return { ok: true };
}

const errors = [];
const vc = new VirtualConsole();
vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.message || e)));
vc.on('error', (...a) => errors.push('console.error: ' + a.join(' ')));

const dom = new JSDOM(html, {
  runScripts: 'dangerously', url: 'https://example.com/', virtualConsole: vc,
  beforeParse(window) {
    window.fetch = async (u) => {
      requests.push(String(u));
      const data = pageResponse(u);
      return { ok: true, status: 200, json: async () => data };
    };
    window.scrollTo = () => {};
  },
});

const sleep = ms => new Promise(r => setTimeout(r, ms));
await sleep(500);
const d = dom.window.document;
let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra ? ' → ' + extra : '')); }
}
const txt = s => (d.querySelector(s) || {}).textContent || '';
const disabled = s => !!(d.querySelector(s) || {}).disabled;
const rows = () => d.querySelectorAll('#list > .msg').length;

ok('首屏请求 limit=10', requests.some(u => u.includes('/api/messages?limit=10&offset=0')));
ok('首屏页码 1 / 5', txt('#pageNow') === '1 / 5', txt('#pageNow'));
ok('首屏上一页禁用', disabled('#pagePrev'));
ok('首屏下一页可点击', !disabled('#pageNext'));
ok('首屏显示 1–10 条', txt('#pagerInfo').includes('显示 1–10 条 / 共 45 条'), txt('#pagerInfo'));
ok('首屏渲染 10 条', rows() === 10, String(rows()));

// 点击下一页
d.querySelector('#pageNext').click();
await sleep(400);
ok('第二页请求 offset=10', requests.some(u => u.includes('/api/messages?limit=10&offset=10')));
ok('第二页页码 2 / 5', txt('#pageNow') === '2 / 5', txt('#pageNow'));
ok('第二页显示 11–20 条', txt('#pagerInfo').includes('显示 11–20 条 / 共 45 条'), txt('#pagerInfo'));
ok('第二页渲染 10 条', rows() === 10, String(rows()));

// 连续翻到末页（第 5 页）
for (let i = 0; i < 3; i++) { d.querySelector('#pageNext').click(); await sleep(250); }
ok('末页页码 5 / 5', txt('#pageNow') === '5 / 5', txt('#pageNow'));
ok('末页显示 41–45 条', txt('#pagerInfo').includes('显示 41–45 条 / 共 45 条'), txt('#pagerInfo'));
ok('末页渲染 5 条', rows() === 5, String(rows()));
ok('末页下一页禁用', disabled('#pageNext'));
ok('末页上一页可点击', !disabled('#pagePrev'));

// 点击上一页返回
d.querySelector('#pagePrev').click();
await sleep(400);
ok('返回第 4 页', txt('#pageNow') === '4 / 5', txt('#pageNow'));
ok('返回后上一页可点击', !disabled('#pagePrev'));

// 切换每页 50 条，应回到第一页且只有 1 页
const sel = d.querySelector('#pageSize');
sel.value = '50';
sel.dispatchEvent(new dom.window.Event('change'));
await sleep(400);
ok('切换 50 条后页码 1 / 1', txt('#pageNow') === '1 / 1', txt('#pageNow'));
ok('切换 50 条后显示 1–45 条', txt('#pagerInfo').includes('显示 1–45 条 / 共 45 条'), txt('#pagerInfo'));

ok('无 JS 运行时错误', errors.length === 0, errors.join(' | '));

console.log('\nresult: pass=' + pass + ' fail=' + fail);
dom.window.close();
process.exit(fail ? 1 : 0);
