// v3.2 设置中心专项：8 标签切换 / 三种关闭 / 团队联动 / 表单事件保留。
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
const overlay = d.querySelector('#settingsOverlay');
const tabs = () => [...d.querySelectorAll('#settingsTabs .settings-tab')];
const activeSec = () => d.querySelector('#settingsBody .section.active-setting');

ok('设置中心容器存在', !!overlay && !!d.querySelector('#settingsTabs') && !!d.querySelector('#settingsBody'));
ok('八个标签齐全', tabs().map(t => t.dataset.tab).join(',') === 'sec-integration,sec-channels,sec-reach,sec-rules,sec-key,sec-api,sec-tips,sec-team',
  tabs().map(t => t.dataset.tab).join(','));
ok('团队标签默认隐藏（CSS team-only）', tabs().find(t => t.dataset.tab === 'sec-team').classList.contains('team-only'));
ok('初始无激活设置项', !activeSec());

// 打开 + 全 8 标签切换（团队版放开团队标签）
d.body.classList.add('team-mode');
W.CFN_RAIL.openSettings('sec-channels');
await new Promise(r => setTimeout(r, 30));
ok('打开后显示抽屉', !overlay.classList.contains('hidden'));
ok('打开时锁定滚动', d.body.classList.contains('modal-open'));
const seq = ['sec-integration','sec-channels','sec-reach','sec-rules','sec-key','sec-api','sec-tips','sec-team'];
let allOk = true;
for (const id of seq) {
  W.CFN_RAIL.switchSetting(id);
  const sec = d.getElementById(id);
  const tab = tabs().find(t => t.dataset.tab === id);
  if (!sec.classList.contains('active-setting') || !tab.classList.contains('active')) allOk = false;
}
ok('八标签逐一切换正确', allOk);
ok('同一时刻仅一个激活项', d.querySelectorAll('#settingsBody .section.active-setting').length === 1);
ok('切换不改变正文首页激活', d.querySelector('#sec-home').classList.contains('active-view'));

// 表单元素随 DOM 移动完整保留
ok('密钥表单字段保留', !!d.querySelector('#settingsBody #sec-key #fMasterToken'));
ok('规则表单字段保留', !!d.querySelector('#settingsBody #sec-rules #fTemplates'));
ok('团队表单字段保留', !!d.querySelector('#settingsBody #sec-team #fMemberId'));

// 关闭按钮 + 归位
d.querySelector('#btnSettingsClose').click();
await new Promise(r => setTimeout(r, 20));
ok('关闭按钮关闭抽屉', overlay.classList.contains('hidden'));
ok('关闭后解除滚动锁定', !d.body.classList.contains('modal-open'));
ok('关闭后全部 section 归位', seq.every(id => !d.querySelector('#settingsBody #' + id)));
ok('归位后原分组结构恢复', !!d.querySelector('.panel-side #sec-key'));

// 遮罩点击关闭
W.CFN_RAIL.openSettings('sec-key');
await new Promise(r => setTimeout(r, 20));
overlay.click();
await new Promise(r => setTimeout(r, 20));
ok('点击遮罩关闭抽屉', overlay.classList.contains('hidden'));

// Esc 关闭
W.CFN_RAIL.openSettings('sec-api');
await new Promise(r => setTimeout(r, 20));
W.document.dispatchEvent(new W.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
await new Promise(r => setTimeout(r, 20));
ok('Esc 关闭抽屉', overlay.classList.contains('hidden'));

// 焦点返回入口按钮
const trigger = d.querySelector('.home-action[data-settings="sec-key"]');
trigger.click();
await new Promise(r => setTimeout(r, 20));
W.CFN_RAIL.closeSettings();
await new Promise(r => setTimeout(r, 20));
ok('关闭后焦点回到入口', d.activeElement === trigger);

d.body.classList.remove('team-mode');
ok('无 JS 运行时错误', errors.length === 0, errors.join(' | '));
console.log('\nresult: pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);
