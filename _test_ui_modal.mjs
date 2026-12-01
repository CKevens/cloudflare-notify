// v3.1 控制台首页 + 弹窗式工作台专项测试。
import { webcrypto } from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire('file:///C:/Users/Administrator/.workbuddy/binaries/node/workspace/');
const { JSDOM, VirtualConsole } = require('jsdom');
if (!globalThis.crypto) globalThis.crypto = webcrypto;

const mod = await import('./worker.js');
const worker = mod.default;
const env = {
  APP_NAME: 'Cloudflare Notify',
  NOTIFICATIONS: { get: async () => null, put: async () => {}, list: async () => ({ keys: [], list_complete: true }) },
  SEND_TOKEN: 'test-send-token', READ_TOKEN: '',
};
const html = await (await worker.fetch(new Request('https://example.com/'), env)).text();

class MockXHR {
  constructor() { this.readyState = 0; this.status = 0; this.responseText = ''; }
  open() {} setRequestHeader() {}
  send() { this.readyState = 4; this.status = 200; this.responseText = JSON.stringify({ ok: true, messages: [] }); if (this.onreadystatechange) this.onreadystatechange(); if (this.onload) this.onload(); }
}
const errors = []; const vc = new VirtualConsole();
vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.message || e)));
vc.on('error', (...a) => errors.push('console.error: ' + a.join(' ')));
const dom = new JSDOM(html, {
  runScripts: 'dangerously', url: 'https://example.com/', virtualConsole: vc, pretendToBeVisual: true,
  beforeParse(w) {
    w.XMLHttpRequest = MockXHR;
    w.fetch = async () => ({ ok: true, status: 200, json: async () => ({ ok: true, messages: [] }) });
  },
});
const d = dom.window.document;
const W = dom.window;
await new Promise(r => setTimeout(r, 450));

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra ? ' — ' + extra : '')); }
}
const overlay = d.querySelector('#modalOverlay');
const body = d.body;
const home = d.querySelector('#sec-home');
const railItem = view => [...d.querySelectorAll('.rail-item')].find(i => i.dataset.view === view);
const homeAction = view => [...d.querySelectorAll('.home-action')].find(b => b.dataset.modal === view);

ok('默认首页为激活视图', home && home.classList.contains('active-view'));
ok('统计看板位于首页', !!d.querySelector('#homeGrid #sec-stats'));
ok('最近通知位于首页', !!d.querySelector('#homeGrid #sec-list'));
ok('首页有五个功能入口', d.querySelectorAll('.home-action').length === 5, String(d.querySelectorAll('.home-action').length));
ok('弹窗容器初始隐藏', overlay && overlay.classList.contains('hidden'));

const sendBtn = homeAction('sec-send');
sendBtn.click();
await new Promise(r => setTimeout(r, 30));
ok('点击发送消息后弹窗显示', !overlay.classList.contains('hidden'));
ok('弹窗承载发送区块', !!d.querySelector('#modalBody #sec-send'));
ok('弹窗打开时锁定页面滚动', body.classList.contains('modal-open'));
ok('弹窗标题正确', d.querySelector('#modalTitle').textContent === '发送测试');
ok('弹窗打开不改变首页激活状态', home.classList.contains('active-view'));
ok('发送区块仍在 DOM 中', !!d.querySelector('#sec-send'));

d.querySelector('#btnModalClose').click();
await new Promise(r => setTimeout(r, 30));
ok('关闭按钮生效', overlay.classList.contains('hidden'));
ok('关闭后解除滚动锁定', !body.classList.contains('modal-open'));
ok('关闭后发送区块归位', !!d.querySelector('.panel-side #sec-send'));
ok('关闭后焦点回到入口按钮', d.activeElement === sendBtn);

const apiItem = railItem('sec-api');
apiItem.click();
await new Promise(r => setTimeout(r, 30));
ok('图标栏 API 入口打开弹窗', !!d.querySelector('#modalBody #sec-api'));
ok('API 弹窗标题正确', d.querySelector('#modalTitle').textContent === 'API 文档');
W.CFN_RAIL.closeModal();
await new Promise(r => setTimeout(r, 20));

homeAction('sec-key').click();
await new Promise(r => setTimeout(r, 20));
W.document.dispatchEvent(new W.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
await new Promise(r => setTimeout(r, 20));
ok('Esc 关闭弹窗', overlay.classList.contains('hidden'));

homeAction('sec-rules').click();
await new Promise(r => setTimeout(r, 20));
overlay.click();
await new Promise(r => setTimeout(r, 20));
ok('点击遮罩关闭弹窗', overlay.classList.contains('hidden'));

const teamItem = railItem('sec-team');
teamItem.click();
await new Promise(r => setTimeout(r, 20));
ok('个人版团队入口被忽略', overlay.classList.contains('hidden'));
body.classList.add('team-mode');
teamItem.click();
await new Promise(r => setTimeout(r, 20));
ok('团队版团队入口打开弹窗', !!d.querySelector('#modalBody #sec-team'));
W.CFN_RAIL.closeModal();

ok('弹窗宽度适配移动端', /@media \(max-width:720px\)/.test(html) && /\.modal-drawer \{ width:100%/.test(html));
ok('无 JS 运行时错误', errors.length === 0, errors.join(' | '));
console.log('\nresult: pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);
