// v3.8.44 专项测试：配置自检顶部说明条改为与服务状态同款 Apple UI 汇总卡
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
function makeDom(diagnostics) {
  return new JSDOM(html, {
    runScripts: 'dangerously', url: 'https://example.com/', virtualConsole: vc,
    beforeParse(window) {
      window.XMLHttpRequest = class { open() {} setRequestHeader() {} send() { this.readyState = 4; this.status = 200; this.responseText = '{}'; if (this.onload) this.onload(); } };
      window.fetch = async (u) => ({
        ok: true, status: 200,
        json: async () => String(u).includes('/api/status')
          ? { ok: true, needSendToken: false, wecomConfigured: true, adminMode: true, version: '3.8.44',
              channels: [{ id: 'wecom', configured: true, enabled: true }], diagnostics }
          : { ok: true, messages: [], settings: null },
      });
      window.scrollTo = () => {};
    },
  });
}
const DIAG_OK = {
  kvOk: true, sendTokenSet: true, readTokenSet: true, wecomWebhookSet: true,
  turnstileEnabled: true, turnstileMisconfigured: false, delivery: { consecutiveFailures: 0 },
};
const DIAG_BAD = Object.assign({}, DIAG_OK, { kvOk: false });
const dom = makeDom(DIAG_OK);
await new Promise(r => setTimeout(r, 400));
const d = dom.window.document;
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (extra ? ' → ' + extra : '')); } };

console.log('\n=== 1. 汇总卡结构 ===');
ok('worker.js 与 _worker.js 一致', src === fs.readFileSync(new URL('../../_worker.js', import.meta.url), 'utf8'));
ok('旧说明条已移除', !src.includes('关键配置一览'));
ok('#diagSummary 与 #healthSummary 同款容器',
  !!d.getElementById('diagSummary') && !!d.getElementById('healthSummary'));
ok('两节均位于弹窗内容区',
  !!d.querySelector('#sidePopupBody #sec-diag') && !!d.querySelector('#sidePopupBody #sec-health'));
ok('配置自检汇总卡含勾徽章 + 标题 + 副标题',
  !!d.querySelector('#diagSummary .health-summary-ico svg') &&
  !!d.querySelector('#diagSummary .health-summary-body b') &&
  !!d.querySelector('#diagSummary .health-summary-body p'));

console.log('\n=== 2. 正常态渲染 ===');
ok('汇总卡标题「配置检查正常」', d.querySelector('#diagSummary .health-summary-body b').textContent === '配置检查正常');
ok('汇总卡副标题「6 / 6 项检查通过，关键配置已就绪」',
  d.querySelector('#diagSummary .health-summary-body p').textContent === '6 / 6 项检查通过，关键配置已就绪');
ok('汇总卡为正常态（无 bad 类）', d.getElementById('diagSummary').className === 'health-summary');
ok('6 项双排分组卡保留', d.querySelectorAll('#diagBody .status-row').length === 6);
ok('标题胶囊「全部正常」', d.getElementById('diagBadge').textContent === '全部正常');
ok('异常提示条默认隐藏', d.getElementById('diagWarn').hidden === true);

console.log('\n=== 3. 弹窗交互 ===');
d.getElementById('btnDiag').click();
await new Promise(r => setTimeout(r, 60));
ok('打开配置自检弹窗并同步标题',
  d.getElementById('sidePopup').hidden === false &&
  d.getElementById('popupTitleText').textContent === '配置自检');
ok('胶囊搬移到标题栏', !!d.querySelector('#popupRight #diagBadge'));
d.getElementById('btnCloseSidePopup').click();
ok('关闭后胶囊归还', !!d.querySelector('#sec-diag .tool-head #diagBadge'));
dom.window.close();

console.log('\n=== 4. 异常态渲染 ===');
const domBad = makeDom(DIAG_BAD);
await new Promise(r => setTimeout(r, 400));
const db = domBad.window.document;
ok('汇总卡切为异常态（bad 类）', db.getElementById('diagSummary').className === 'health-summary bad');
ok('异常态标题「部分配置需要关注」', db.querySelector('#diagSummary .health-summary-body b').textContent === '部分配置需要关注');
ok('异常态副标题「5 / 6 项检查通过，请查看标红项并处理」',
  db.querySelector('#diagSummary .health-summary-body p').textContent === '5 / 6 项检查通过，请查看标红项并处理');
ok('异常提示条显示', db.getElementById('diagWarn').hidden === false);
ok('标题胶囊切为「发现异常」', db.getElementById('diagBadge').textContent === '发现异常');
domBad.window.close();

console.log('\n=== 5. 无 JS 错误 ===');
ok('无运行时错误', errors.length === 0, errors.join(' | '));

console.log('\nresult: pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);
