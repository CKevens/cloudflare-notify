// v3.2 独立弹窗（发送消息）+ 设置中心标签切换专项测试。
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
const body = d.body;
const home = d.querySelector('#sec-home');
const homeAction = sel => d.querySelector('.home-action[' + sel + ']');

ok('默认首页为激活视图', home && home.classList.contains('active-view'));
ok('统计看板位于首页', !!d.querySelector('#homeGrid #sec-stats'));
ok('最近通知位于首页', !!d.querySelector('#homeGrid #sec-list'));
ok('首页有五个功能入口', d.querySelectorAll('.home-action').length === 5, String(d.querySelectorAll('.home-action').length));
ok('弹窗容器初始隐藏', overlay && overlay.classList.contains('hidden'));
ok('设置中心初始隐藏', settingsOverlay && settingsOverlay.classList.contains('hidden'));

// 发送消息：独立弹窗
const sendBtn = homeAction('data-modal="sec-send"');
sendBtn.click();
await new Promise(r => setTimeout(r, 30));
ok('点击发送消息后弹窗显示', !overlay.classList.contains('hidden'));
ok('弹窗承载发送区块', !!d.querySelector('#modalBody #sec-send'));
ok('弹窗打开时锁定页面滚动', body.classList.contains('modal-open'));
ok('弹窗标题正确', d.querySelector('#modalTitle').textContent === '发送测试');
ok('弹窗打开不改变首页激活状态', home.classList.contains('active-view'));
d.querySelector('#btnModalClose').click();
await new Promise(r => setTimeout(r, 30));
ok('关闭按钮生效', overlay.classList.contains('hidden'));
ok('关闭后解除滚动锁定', !body.classList.contains('modal-open'));
ok('关闭后发送区块归位', !!d.querySelector('.panel-side #sec-send'));
ok('关闭后焦点回到入口按钮', d.activeElement === sendBtn);

// 首页「全部设置」入口打开设置中心
const allBtn = homeAction('data-settings="sec-integration"');
allBtn.click();
await new Promise(r => setTimeout(r, 30));
ok('设置中心打开', !settingsOverlay.classList.contains('hidden'));
ok('设置中心锁定页面滚动', body.classList.contains('modal-open'));
ok('默认定位接入标签', d.querySelector('#settingsBody #sec-integration').classList.contains('active-setting'));
ok('接入标签高亮', d.querySelector('#settingsTabs [data-tab="sec-integration"]').classList.contains('active'));

// 标签切换：密钥
d.querySelector('#settingsTabs [data-tab="sec-key"]').click();
await new Promise(r => setTimeout(r, 20));
ok('切到密钥标签', d.querySelector('#settingsBody #sec-key').classList.contains('active-setting'));
ok('接入标签取消高亮', !d.querySelector('#settingsBody #sec-integration').classList.contains('active-setting'));
ok('密钥标签高亮', d.querySelector('#settingsTabs [data-tab="sec-key"]').classList.contains('active'));

// Esc 关闭设置中心并归位
W.document.dispatchEvent(new W.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
await new Promise(r => setTimeout(r, 20));
ok('Esc 关闭设置中心', settingsOverlay.classList.contains('hidden'));
ok('关闭后解除滚动锁定', !body.classList.contains('modal-open'));
ok('关闭后密钥区块归位', !!d.querySelector('.panel-side #sec-key'));

// 首页模板 / 密钥 / 团队入口直达对应标签
homeAction('data-settings="sec-rules"').click();
await new Promise(r => setTimeout(r, 20));
ok('模板入口定位规则标签', d.querySelector('#settingsBody #sec-rules').classList.contains('active-setting'));
W.CFN_RAIL.closeSettings();
await new Promise(r => setTimeout(r, 20));
homeAction('data-settings="sec-key"').click();
await new Promise(r => setTimeout(r, 20));
ok('密钥入口定位密钥标签', d.querySelector('#settingsBody #sec-key').classList.contains('active-setting'));
W.CFN_RAIL.closeSettings();
await new Promise(r => setTimeout(r, 20));

// 个人版团队入口被忽略；团队版直达团队标签
const teamBtn = homeAction('data-settings="sec-team"');
teamBtn.click();
await new Promise(r => setTimeout(r, 20));
ok('个人版团队入口被忽略', settingsOverlay.classList.contains('hidden'));
body.classList.add('team-mode');
teamBtn.click();
await new Promise(r => setTimeout(r, 20));
ok('团队版团队入口定位团队标签', d.querySelector('#settingsBody #sec-team').classList.contains('active-setting'));
W.CFN_RAIL.closeSettings();

// 设置中心与独立弹窗互斥
body.classList.remove('team-mode');
W.CFN_RAIL.openSettings('sec-api');
await new Promise(r => setTimeout(r, 20));
W.CFN_RAIL.openModal('sec-send');
await new Promise(r => setTimeout(r, 20));
ok('打开独立弹窗会收起设置中心', settingsOverlay.classList.contains('hidden'));
ok('独立弹窗正常显示', !overlay.classList.contains('hidden'));
W.CFN_RAIL.closeModal();

ok('抽屉宽度适配移动端', /@media \(max-width:720px\)/.test(html) && /\.modal-drawer \{ width:100%/.test(html));
ok('无 JS 运行时错误', errors.length === 0, errors.join(' | '));
console.log('\nresult: pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);
