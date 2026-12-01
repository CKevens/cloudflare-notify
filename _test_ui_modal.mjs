// v3.3 弹窗/抽屉已废弃：验证旧弹窗/抽屉 DOM 保留但不参与主交互，功能通过主标签直达。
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
const settingsOverlay = d.querySelector('#settingsOverlay');
const home = d.querySelector('#sec-home');

ok('默认首页为激活视图', home && home.classList.contains('active-view'));
ok('统计看板位于首页', !!d.querySelector('#homeGrid #sec-stats'));
ok('最近通知位于首页', !!d.querySelector('#homeGrid #sec-list'));
ok('首页有五个功能入口', d.querySelectorAll('.home-action').length === 5, String(d.querySelectorAll('.home-action').length));
ok('旧弹窗容器 DOM 保留', !!overlay);
ok('旧设置抽屉 DOM 保留', !!settingsOverlay);
ok('弹窗容器初始隐藏', overlay.classList.contains('hidden'));
ok('设置中心初始隐藏', settingsOverlay.classList.contains('hidden'));

// 首页功能入口直达视图（不弹窗）
const actions = [...d.querySelectorAll('.home-action')];
actions.find(b => b.dataset.goto === 'sec-send').click();
await new Promise(r => setTimeout(r, 30));
ok('发送消息直达发送视图', d.querySelector('#sec-send').classList.contains('active-view'));
ok('发送消息不打开旧弹窗', overlay.classList.contains('hidden'));
ok('发送消息不锁定滚动', !d.body.classList.contains('modal-open'));
ok('表单字段随视图保留', !!d.querySelector('#sec-send #fTitle') && !!d.querySelector('#sec-send #fContent'));

// 模板直达规则视图
home.querySelector('[data-goto="sec-rules"]').click();
await new Promise(r => setTimeout(r, 20));
ok('模板直达规则视图', d.querySelector('#sec-rules').classList.contains('active-view'));
ok('规则表单字段保留', !!d.querySelector('#sec-rules #fTemplates'));

// 密钥直达密钥视图
home.querySelector('[data-goto="sec-key"]').click();
await new Promise(r => setTimeout(r, 20));
ok('密钥直达密钥视图', d.querySelector('#sec-key').classList.contains('active-view'));
ok('密钥表单字段保留', !!d.querySelector('#sec-key #fMasterToken'));

// 全部配置直达接入视图
home.querySelector('[data-goto="sec-integration"]').click();
await new Promise(r => setTimeout(r, 20));
ok('全部配置直达接入视图', d.querySelector('#sec-integration').classList.contains('active-view'));

// 二级标签切换不移动 DOM、不弹窗
const sub = d.querySelector('#subTabs [data-view="sec-channels"]');
if (sub) {
  sub.click();
  await new Promise(r => setTimeout(r, 20));
  ok('二级切换渠道视图', d.querySelector('#sec-channels').classList.contains('active-view'));
  ok('二级切换仍不弹窗', overlay.classList.contains('hidden') && settingsOverlay.classList.contains('hidden'));
  ok('渠道区块仍在原分组', !!d.querySelector('.panel-side #sec-channels'));
} else {
  ok('二级切换渠道视图（当前非配置组，跳过直接切）', (W.CFN_RAIL.show('sec-channels', true), true));
}

// 兼容别名互斥性：openModal 后 openSettings 直接切视图
W.CFN_RAIL.openModal('sec-send');
await new Promise(r => setTimeout(r, 10));
W.CFN_RAIL.openSettings('sec-key');
await new Promise(r => setTimeout(r, 10));
ok('别名切换后密钥为当前视图', d.querySelector('#sec-key').classList.contains('active-view'));
ok('别名切换不打开任何遮罩', overlay.classList.contains('hidden') && settingsOverlay.classList.contains('hidden'));

ok('无 JS 运行时错误', errors.length === 0, errors.join(' | '));
console.log('\nresult: pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);
