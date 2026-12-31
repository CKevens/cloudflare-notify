// v3.8.41 专项测试：配置自检 / 服务状态 Apple UI 弹窗化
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
  ok: true, needSendToken: false, wecomConfigured: true, adminMode: true, version: '3.8.41',
  channels: [{ id: 'wecom', configured: true, enabled: true }],
  diagnostics: {
    kvOk: true, sendTokenSet: true, readTokenSet: true, wecomWebhookSet: true,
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

console.log('\n=== 1. 弹窗化结构 ===');
ok('worker.js 与 _worker.js 一致', src === fs.readFileSync(new URL('../../_worker.js', import.meta.url), 'utf8'));
ok('旧横条已移除', !d.getElementById('diagStrip') && !d.getElementById('healthStrip'));
ok('#sec-diag / #sec-health 位于弹窗内容区内',
  !!d.querySelector('#sidePopupBody #sec-diag') && !!d.querySelector('#sidePopupBody #sec-health'));
ok('POPUP_SECTIONS 含 sec-diag / sec-health',
  src.includes("'sec-tips','sec-diag','sec-health'"));
ok('POPUP_ICONS 含两枚专属图标',
  src.includes("'sec-diag': '<svg") && src.includes("'sec-health': '<svg"));
ok('POPUP_ACCENTS 配色（蓝/绿）',
  src.includes("'sec-diag': '#007AFF'") && src.includes("'sec-health': '#34C759'"));
ok('按钮点击已绑定 openSidePopup',
  src.includes("openSidePopup('sec-diag')") && src.includes("openSidePopup('sec-health')"));
ok('两节均保留 .tool-head 供标题栏去重与胶囊搬移',
  !!d.querySelector('#sec-diag .tool-head h2[data-i18n="header.diag"]') &&
  !!d.querySelector('#sec-health .tool-head h2[data-i18n="header.health"]'));

console.log('\n=== 2. 渲染内容 ===');
const diagRows = d.querySelectorAll('#diagBody .status-row');
ok('配置自检 6 项 Apple 分组卡', diagRows.length === 6, String(diagRows.length));
ok('每项含绿色勾徽章 + 正常胶囊',
  diagRows.length === 6 && Array.from(diagRows).every(r =>
    r.querySelector('.status-row-ico svg') && r.querySelector('.status-pill') &&
    r.querySelector('.status-row-body b') && r.querySelector('.status-row-body p')));
ok('配置自检状态胶囊「全部正常」', d.getElementById('diagBadge').textContent === '全部正常');
ok('异常提示默认隐藏', d.getElementById('diagWarn').hidden === true);
const healthItems = d.querySelectorAll('#healthGrid .health-item');
ok('服务状态 6 项两列网格', healthItems.length === 6, String(healthItems.length));
ok('每项含勾徽章 + 名称 + 状态字',
  healthItems.length === 6 && Array.from(healthItems).every(r =>
    r.querySelector('.flag') && r.querySelector('.h-name') && r.querySelector('.h-state')));
ok('服务状态汇总卡「服务运行正常」',
  d.getElementById('healthSummary').textContent.includes('服务运行正常'));
ok('服务状态胶囊 6/6 正常', d.getElementById('healthBadge').textContent === '6/6 正常');

console.log('\n=== 3. 弹窗交互 ===');
d.getElementById('btnDiag').click();
await new Promise(r => setTimeout(r, 60));
let pop = d.getElementById('sidePopup');
ok('点击配置自检打开弹窗', pop.hidden === false);
ok('配置自检节激活且标题同步',
  d.getElementById('sec-diag').classList.contains('active') &&
  d.getElementById('popupTitleText').textContent === '配置自检');
ok('状态胶囊搬移到弹窗标题栏',
  !!d.querySelector('#popupRight #diagBadge') &&
  d.getElementById('popupRight').textContent.includes('全部正常'));
ok('body 滚动锁定', d.body.style.overflow === 'hidden');
d.getElementById('btnCloseSidePopup').click();
ok('关闭后弹窗隐藏 + 胶囊归还',
  pop.hidden === true && !!d.querySelector('#sec-diag .tool-head #diagBadge') &&
  d.body.style.overflow === '');

d.getElementById('btnHealth').click();
await new Promise(r => setTimeout(r, 60));
ok('点击服务状态打开弹窗并激活对应节',
  pop.hidden === false && d.getElementById('sec-health').classList.contains('active') &&
  d.getElementById('popupTitleText').textContent === '服务状态');
ok('服务状态胶囊搬移到标题栏',
  !!d.querySelector('#popupRight #healthBadge') &&
  d.getElementById('popupRight').textContent.includes('6/6 正常'));
d.getElementById('sidePopupMask').click();
ok('点遮罩关闭', pop.hidden === true);

console.log('\n=== 4. 无 JS 错误 ===');
ok('无运行时错误', errors.length === 0, errors.join(' | '));

console.log('\nresult: pass=' + pass + ' fail=' + fail);
dom.window.close();
process.exit(fail ? 1 : 0);
