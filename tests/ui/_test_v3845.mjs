// v3.8.45 专项测试：手机端弹窗关闭键防裁切 + 「通知测试」文案统一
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
const dom = new JSDOM(html, {
  runScripts: 'dangerously', url: 'https://example.com/', virtualConsole: vc,
  beforeParse(window) {
    window.XMLHttpRequest = class { open() {} setRequestHeader() {} send() { this.readyState = 4; this.status = 200; this.responseText = '{}'; if (this.onload) this.onload(); } };
    window.fetch = async (u) => ({
      ok: true, status: 200,
      json: async () => String(u).includes('/api/status')
        ? { ok: true, needSendToken: false, wecomConfigured: true, adminMode: true, version: '3.8.45',
            channels: [{ id: 'wecom', configured: true, enabled: true }],
            diagnostics: { kvOk: true, sendTokenSet: true, readTokenSet: true, wecomWebhookSet: true,
              turnstileEnabled: true, turnstileMisconfigured: false, delivery: { consecutiveFailures: 0 } } }
        : { ok: true, messages: [], settings: null },
    });
    window.scrollTo = () => {};
  },
});
await new Promise(r => setTimeout(r, 400));
const d = dom.window.document;
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (extra ? ' → ' + extra : '')); } };

console.log('=== 1. 版本与文案 ===');
ok('版本号 3.8.45', src.includes("const VERSION = '3.8.45'"));
ok('弹窗标题「通知测试」', /<h2 data-i18n="sec\.send">通知测试<\/h2>/.test(html));
ok('中文 i18n sec.send「通知测试」', src.includes("'sec.send': '通知测试'"));
ok('中文 i18n menu.send「通知测试」', src.includes("'menu.send': '通知测试'"));
ok('功能菜单按钮「通知测试」', /<b data-i18n="menu\.send">通知测试<\/b>/.test(html));
ok('英文 i18n sec.send「Notification test」', src.includes("'sec.send': 'Notification test'"));
ok('无「发送测试通知」残留', !src.includes('发送测试通知'));
ok('无「测试通知」旧菜单名残留', !/<b data-i18n="menu\.send">测试通知<\/b>/.test(html));

console.log('\n=== 2. 标题栏防裁切 CSS ===');
ok('标题栏 position:relative 锚定关闭键', /\.side-popup-head\s*\{[\s\S]{0,140}position: relative;/.test(src));
ok('标题栏右侧预留 56px 关闭键空间', /\.side-popup-head\s*\{[\s\S]{0,260}padding: 18px 56px 18px 22px;/.test(src));
ok('标题 h3 可收缩且 min-width:0', /\.side-popup-head h3\s*\{[\s\S]{0,160}flex: 1 1 auto; min-width: 0;/.test(src));
ok('标题文本溢出省略', src.includes('#popupTitleText { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }'));
ok('popup-right 可收缩换行', /\.side-popup-head \.popup-right\s*\{[^}]*flex: 0 1 auto; min-width: 0; flex-wrap: wrap;/.test(src));
ok('关闭键绝对定位脱离 flex 流', /\.side-popup-close\s*\{[\s\S]{0,120}position: absolute; right: 14px; top: 50%; transform: translateY\(-50%\);/.test(src));
ok('关闭键按下态保留垂直居中', src.includes('.side-popup-close:active { transform: translateY(-50%) scale(.9); opacity: .7; }'));
ok('窄屏标题栏换行 + 右侧预留 50px', /\.side-popup-head \{ flex-wrap: wrap; gap: 8px 10px; padding: 13px 50px 13px 16px; \}/.test(src));
ok('窄屏标题独占一行', /\.side-popup-head h3 \{ flex: 1 1 100%; font-size: 16px; padding-right: 2px; \}/.test(src));
ok('胶囊不换行', /\.side-popup-head \.tool-badge \{[^}]*white-space: nowrap;/.test(src));

console.log('\n=== 3. 弹窗交互 ===');
const btn = d.querySelector('#sideMenuGrid .side-item[data-popup="sec-send"]');
btn.click();
await new Promise(r => setTimeout(r, 80));
ok('点击通知测试打开弹窗', d.getElementById('sidePopup').hidden === false);
ok('弹窗标题显示通知测试', d.getElementById('popupTitleText').textContent === '通知测试');
ok('关闭键存在且在 popupRight 内', !!d.querySelector('#popupRight #btnCloseSidePopup'));
d.getElementById('btnCloseSidePopup').click();
await new Promise(r => setTimeout(r, 50));
ok('关闭键可正常关闭弹窗', d.getElementById('sidePopup').hidden === true);
ok('POPUP_SECTIONS 仍含 sec-send', src.includes("'sec-send'"));

console.log('\n=== 4. 无 JS 错误 ===');
ok('无运行时错误', errors.length === 0, errors.join(' | '));

dom.window.close();
console.log('\nresult: pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);
