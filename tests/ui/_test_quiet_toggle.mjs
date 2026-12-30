// 顶部静默时段快捷开关专项测试：位置、初始态、点击切换保存、语言同步、模块瘦身。
import { webcrypto } from 'node:crypto';
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('file:///C:/Users/Administrator/.workbuddy/binaries/node/workspace/');
const { JSDOM, VirtualConsole } = require('jsdom');
if (!globalThis.crypto) globalThis.crypto = webcrypto;

const src = fs.readFileSync(new URL('../../worker.js', import.meta.url), 'utf8');
const _worker = fs.readFileSync(new URL('../../_worker.js', import.meta.url), 'utf8');
const mod = await import('../../worker.js');
const worker = mod.default;

let pass = 0, fail = 0;
function ok(name, cond, detail = '') {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (detail ? '  → ' + detail : '')); }
}
function section(t) { console.log('\n== ' + t + ' =='); }

section('1. 源码结构');
ok('worker.js 与 _worker.js 一致', src === _worker);
ok('开关按钮位于 nav-status 之前', src.indexOf('id="btnQuiet"') < src.indexOf('class="nav-status"'));
ok('模块内已移除重复的 fQuietEnabled 复选框', !src.includes('id="fQuietEnabled"'));
ok('模块保留起止时间输入', src.includes('id="fQuietStart"') && src.includes('id="fQuietEnd"'));
ok('模块保留模板与适配器输入', src.includes('id="fTemplates"') && src.includes('id="fAdapters"'));
ok('中英文 i18n 均含 nav.quiet / quiet.on / quiet.off',
  src.includes("'nav.quiet': '静默'") && src.includes("'nav.quiet': 'Quiet'") &&
  src.includes("'quiet.on': '开'") && src.includes("'quiet.on': 'On'"));

section('2. 真实渲染 DOM 与交互');
const env = {
  APP_NAME: 'Cloudflare Notify',
  NOTIFICATIONS: { get: async () => null, put: async () => {}, list: async () => ({ keys: [], list_complete: true }) },
  SEND_TOKEN: 'test-send-token',
  READ_TOKEN: '',
};
const html = await (await worker.fetch(new Request('https://example.com/'), env)).text();
const errors = [];
const vc = new VirtualConsole();
vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.message || e)));
vc.on('error', (...a) => errors.push('console.error: ' + a.join(' ')));

const puts = [];
let quietEnabled = false;
class MockXHR {
  constructor() { this.readyState = 0; this.status = 0; this.responseText = ''; this.headers = {}; }
  open(m, u) { this._m = m; this._u = u; }
  setRequestHeader(k, v) { this.headers[k] = v; }
  send() {
    this.readyState = 4; this.status = 200;
    this.responseText = this._u.includes('/api/messages') ? JSON.stringify({ ok: true, messages: [] }) : JSON.stringify({ ok: true });
    if (this.onreadystatechange) this.onreadystatechange();
    if (this.onload) this.onload();
  }
}
const dom = new JSDOM(html, {
  runScripts: 'dangerously', url: 'https://example.com/', virtualConsole: vc,
  beforeParse(window) {
    window.XMLHttpRequest = MockXHR;
    window.fetch = async (u, opts) => {
      const m = (opts && opts.method) || 'GET';
      const url = String(u);
      if (m === 'PUT' && url.includes('/api/settings')) {
        const payload = JSON.parse((opts && opts.body) || '{}');
        const s = payload.settings || payload;
        quietEnabled = Boolean(s.quietEnabled);
        puts.push({ url, settings: s, token: (opts.headers || {})['X-Token'] });
        return { ok: true, status: 200, json: async () => ({ ok: true, settings: s }) };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, messages: [], settings: { quietEnabled, quietStart: '23:00', quietEnd: '07:00' } }) };
    };
  },
});
await new Promise(r => setTimeout(r, 400));
const d = dom.window.document;

const btn = d.querySelector('#btnQuiet');
ok('顶部开关存在', !!btn);
ok('开关在 nav-status 前', !!(btn && btn.compareDocumentPosition(d.querySelector('#quickNav .nav-status')) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING));
ok('开关为 role=switch', btn?.getAttribute('role') === 'switch');
ok('初始为关', btn?.getAttribute('aria-checked') === 'false' && d.querySelector('#quietState')?.textContent === '关');
ok('无主密钥时点击不保存', (() => {
  btn.click();
  return puts.length === 0;
})());

// 填入管理主密钥后点击切换
const master = d.querySelector('#fMasterToken');
if (master) master.value = 'admin-secret';
btn.click();
await new Promise(r => setTimeout(r, 100));
ok('点击后保存一次 /api/settings', puts.length === 1 && puts[0].url.includes('/api/settings'));
ok('保存使用管理主密钥 X-Token', puts[0]?.token === 'admin-secret');
ok('quietEnabled 翻转为 true', puts[0]?.settings?.quietEnabled === true);
ok('开关外观变为开', btn?.getAttribute('aria-checked') === 'true' && btn?.classList.contains('on') && d.querySelector('#quietState')?.textContent === '开');

btn.click();
await new Promise(r => setTimeout(r, 100));
ok('再次点击翻转为关', puts.length === 2 && puts[1].settings.quietEnabled === false && btn?.getAttribute('aria-checked') === 'false');
ok('无 JS 运行时错误', errors.length === 0, errors.join(' | '));

dom.window.close();
console.log(`\nresult: pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
