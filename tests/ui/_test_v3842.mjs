// v3.8.44 专项测试：配置自检改为与服务状态一致的左右双排紧凑卡
import fs from 'node:fs';
import { webcrypto } from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire('file:///C:/Users/Administrator/.workbuddy/binaries/node/workspace/');
const { JSDOM, VirtualConsole } = require('jsdom');
if (!globalThis.crypto) globalThis.crypto = webcrypto;
const mod = await import('../../worker.js');
const env = {
  APP_NAME: 'Cloudflare Notify',
  NOTIFICATIONS: { get: async () => null, put: async () => {}, list: async () => ({ keys: [], list_complete: true }) },
  SEND_TOKEN: 'test-send-token', READ_TOKEN: '',
};
const html = await (await mod.default.fetch(new Request('https://example.com/'), env)).text();
const src = fs.readFileSync(new URL('../../worker.js', import.meta.url), 'utf8');
const errors = [];
const vc = new VirtualConsole();
vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.message || e)));
vc.on('error', (...a) => errors.push('console.error: ' + a.join(' ')));
const STATUS = {
  ok: true, needSendToken: false, wecomConfigured: true, adminMode: true, version: '3.8.44',
  channels: [{ id: 'wecom', configured: true, enabled: true }],
  diagnostics: {
    kvOk: false, sendTokenSet: true, readTokenSet: true, wecomWebhookSet: true,
    turnstileEnabled: true, turnstileMisconfigured: false, delivery: { consecutiveFailures: 0 },
  },
};
const dom = new JSDOM(html, {
  runScripts: 'dangerously', url: 'https://example.com/', virtualConsole: vc,
  beforeParse(window) {
    window.XMLHttpRequest = class { open() {} setRequestHeader() {} send() { this.readyState = 4; this.status = 200; this.responseText = '{}'; if (this.onload) this.onload(); } };
    window.fetch = async (u) => ({
      ok: true, status: 200,
      json: async () => String(u).includes('/api/status') ? STATUS : { ok: true, messages: [], settings: null },
    });
    window.scrollTo = () => {};
  },
});
await new Promise(r => setTimeout(r, 400));
const d = dom.window.document;
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (extra ? ' → ' + extra : '')); } };

console.log('\n=== 1. 双排样式定义 ===');
ok('worker.js 与 _worker.js 一致', src === fs.readFileSync(new URL('../../_worker.js', import.meta.url), 'utf8'));
ok('配置自检列表为两列网格', src.includes('.status-list { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; min-width: 0; }'));
ok('服务状态列表同为两列网格（保持一致）', src.includes('.health-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; min-width: 0; }'));
ok('状态卡改为紧凑 grid 布局（24px 徽章 + 名称 + 状态字）',
  src.includes('.status-row {\n    display: grid; grid-template-columns: 24px minmax(0,1fr) auto;'));
ok('说明与名称通过 display:contents 分行', src.includes('.status-row-body { display: contents; }'));
ok('徽章 24px 圆角 8，与服务状态 .flag 一致',
  src.includes('.status-row-ico {\n    grid-column: 1; grid-row: 1; width: 24px; height: 24px; border-radius: 8px;'));
ok('暗色覆盖含 .status-row（不发白）',
  src.includes('.tips-item, .status-row, .health-item') && src.includes(':root[data-theme="dark"] .status-row,'));
ok('窄屏不拆断英文标识', src.includes('.status-row-body b { font-size: 11px; word-break: normal; overflow-wrap: normal; }'));

console.log('\n=== 2. 渲染与异常态 ===');
const rows = d.querySelectorAll('#diagBody .status-row');
ok('配置自检仍为 6 项', rows.length === 6, String(rows.length));
ok('每项保留图标/名称/说明/状态字四要素',
  rows.length === 6 && Array.from(rows).every(r =>
    r.querySelector('.status-row-ico svg') && r.querySelector('.status-row-body b') &&
    r.querySelector('.status-row-body p') && r.querySelector('.status-pill')));
const bad = d.querySelectorAll('#diagBody .status-row.bad');
ok('KV 异常项标红为「异常」', bad.length === 1 && bad[0].querySelector('.status-pill').textContent === '异常');
ok('异常提示条显示', d.getElementById('diagWarn').hidden === false);
ok('标题胶囊切为「发现异常」', d.getElementById('diagBadge').textContent === '发现异常');

console.log('\n=== 3. 弹窗交互 ===');
d.getElementById('btnDiag').click();
await new Promise(r => setTimeout(r, 60));
ok('打开配置自检弹窗并同步标题',
  d.getElementById('sidePopup').hidden === false &&
  d.getElementById('popupTitleText').textContent === '配置自检');
ok('异常胶囊搬移到标题栏', !!d.querySelector('#popupRight #diagBadge'));
d.getElementById('btnCloseSidePopup').click();
ok('关闭后胶囊归还', !!d.querySelector('#sec-diag .tool-head #diagBadge'));

console.log('\n=== 4. 无 JS 错误 ===');
ok('无运行时错误', errors.length === 0, errors.join(' | '));

console.log('\nresult: pass=' + pass + ' fail=' + fail);
dom.window.close();
process.exit(fail ? 1 : 0);
