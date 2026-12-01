// v3.3 设置中心已废弃：验证 8 个配置模块通过主标签二级标签可达，表单事件保留。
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
const tabs = () => [...d.querySelectorAll('#mainTabs .top-tab')];
const subs = () => [...d.querySelectorAll('#subTabs .sub-tab')];
const activeSec = () => d.querySelector('.section.active-view');

ok('主标签栏存在', !!d.querySelector('#mainTabs') && !!d.querySelector('#subTabs'));
ok('四个主标签', tabs().length === 4, String(tabs().length));
ok('初始激活首页', activeSec() && activeSec().id === 'sec-home');

// 配置组 5 + 系统组 3 = 8 个配置模块，逐一通过二级标签可达
const cfgSeq = ['sec-integration','sec-channels','sec-reach','sec-rules','sec-api'];
const sysSeq = ['sec-key','sec-tips','sec-team'];
d.body.classList.add('team-mode');

tabs().find(t => t.dataset.group === 'config').click();
await new Promise(r => setTimeout(r, 20));
let cfgOk = true;
for (const id of cfgSeq) {
  const sub = subs().find(s => s.dataset.view === id);
  if (!sub) { cfgOk = false; continue; }
  sub.click();
  await new Promise(r => setTimeout(r, 10));
  if (!d.querySelector('#' + id).classList.contains('active-view')) cfgOk = false;
}
ok('配置组 5 模块逐一可达', cfgOk);

tabs().find(t => t.dataset.group === 'system').click();
await new Promise(r => setTimeout(r, 20));
let sysOk = true;
for (const id of sysSeq) {
  const sub = subs().find(s => s.dataset.view === id);
  if (!sub) { sysOk = false; continue; }
  sub.click();
  await new Promise(r => setTimeout(r, 10));
  if (!d.querySelector('#' + id).classList.contains('active-view')) sysOk = false;
}
ok('系统组 3 模块逐一可达（团队版）', sysOk);
ok('同一时刻仅一个激活视图', d.querySelectorAll('.section.active-view').length === 1);

// 表单元素完整保留在 section（不移动 DOM）
ok('密钥表单字段保留', !!d.querySelector('#sec-key #fMasterToken'));
ok('规则表单字段保留', !!d.querySelector('#sec-rules #fTemplates'));
ok('团队表单字段保留', !!d.querySelector('#sec-team #fMemberId'));
ok('接入区块仍在原分组', !!d.querySelector('.panel-side #sec-integration'));
ok('密钥区块仍在原分组', !!d.querySelector('.panel-side #sec-key'));

// 团队版联动：切团队自动到团队视图
d.body.classList.remove('team-mode');
W.CFN_RAIL.show('sec-home', true);
await new Promise(r => setTimeout(r, 10));
const teamSwitch = d.querySelector('#chkTeamMode');
teamSwitch.checked = true;
teamSwitch.dispatchEvent(new W.Event('change', { bubbles: true }));
await new Promise(r => setTimeout(r, 30));
ok('切团队版自动进入团队视图', d.querySelector('#sec-team').classList.contains('active-view'));
ok('团队版放开团队二级标签', !!(subs().find(s => s.dataset.view === 'sec-team')));
// 切回个人版回到首页
teamSwitch.checked = false;
teamSwitch.dispatchEvent(new W.Event('change', { bubbles: true }));
await new Promise(r => setTimeout(r, 30));
ok('切回个人版离开团队视图', !d.querySelector('#sec-team').classList.contains('active-view'));

ok('无 JS 运行时错误', errors.length === 0, errors.join(' | '));
console.log('\nresult: pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);
