// v2.7.0 UI 专项测试：连接状态移导航行 / 顶栏更多菜单 / 骨架屏 / i18n。
import { webcrypto } from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire('file:///C:/Users/Administrator/.workbuddy/binaries/node/workspace/');
const { JSDOM, VirtualConsole } = require('jsdom');

if (!globalThis.crypto) globalThis.crypto = webcrypto;

const mod = await import('../../worker.js');
const worker = mod.default;
const env = {
  APP_NAME: 'Cloudflare Notify',
  NOTIFICATIONS: { get: async () => null, put: async () => {}, list: async () => ({ keys: [], list_complete: true }) },
  SEND_TOKEN: 'test-send-token',
  READ_TOKEN: '',
};
const resp = await worker.fetch(new Request('https://example.com/'), env);
const html = await resp.text();

const errors = [];
const vc = new VirtualConsole();
vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.message || e)));
vc.on('error', (...a) => errors.push('console.error: ' + a.join(' ')));

class MockXHR {
  constructor() { this.readyState = 0; this.status = 0; this.responseText = ''; this.headers = {}; }
  open(m, u) { this._m = m; this._u = u; }
  setRequestHeader(k, v) { this.headers[k] = v; }
  send() {
    this.readyState = 4; this.status = 200;
    if (this._u.includes('/api/messages')) this.responseText = JSON.stringify({ ok: true, messages: [] });
    else if (this._u.includes('/api/status')) this.responseText = JSON.stringify({ ok: true, version: '2.7.0', rotatingKeyReady: false });
    else this.responseText = JSON.stringify({ ok: true });
    if (this.onreadystatechange) this.onreadystatechange();
    if (this.onload) this.onload();
  }
}

const dom = new JSDOM(html, {
  runScripts: 'dangerously', url: 'https://example.com/', virtualConsole: vc,
  beforeParse(window) {
    window.XMLHttpRequest = MockXHR;
    window.fetch = async () => ({ ok: true, status: 200, json: async () => ({ ok: true, messages: [], version: '2.7.0' }) });
    window.scrollTo = () => {};
  },
});

await new Promise(r => setTimeout(r, 400));
const d = dom.window.document;
let pass = 0, fail = 0;
function ok(name, cond, extra) { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (extra ? ' → ' + extra : '')); } }

// 1. 连接状态在导航行，且不在顶栏
const navStatus = d.querySelector('#quickNav .nav-status');
ok('连接状态在导航行内', !!navStatus);
ok('dot 在导航行状态内', !!navStatus?.querySelector('#dot'));
ok('statusText 在导航行状态内', !!navStatus?.querySelector('#statusText'));
ok('状态文本已更新为已连接', (navStatus?.querySelector('#statusText')?.textContent || '').includes('已连接'), navStatus?.querySelector('#statusText')?.textContent);
ok('顶栏 status 内无连接状态', !d.querySelector('header.top .status .nav-status'));

// 2. 导航行无 API 文档链接
const navLinks = [...d.querySelectorAll('#quickNav a')].map(a => (a.getAttribute('href') || ''));
ok('导航行无 /docs 链接', !navLinks.includes('/docs'), navLinks.join(','));
ok('导航行改为全局快捷按钮（不再有重复分区锚点）', navLinks.filter(h => h.startsWith('#sec-')).length === 0 && d.querySelectorAll('#quickNav .quick-action').length === 3);

// 3. API 文档在顶栏「更多」下拉内
const moreMenu = d.querySelector('#moreMenu');
ok('更多菜单存在', !!moreMenu);
ok('API 文档在更多菜单内', !!moreMenu?.querySelector('a[href="/docs"]'));
ok('更多菜单默认隐藏', moreMenu?.hidden === true);
ok('配置自检在更多菜单内', !!moreMenu?.querySelector('#btnDiag'));
ok('服务状态在更多菜单内', !!moreMenu?.querySelector('#btnHealth'));

// 4. 更多菜单开合交互
const btnMore = d.querySelector('#btnMore');
btnMore.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
ok('点击更多后菜单展开', moreMenu.hidden === false);
ok('aria-expanded 同步为 true', btnMore.getAttribute('aria-expanded') === 'true');
btnMore.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
ok('再次点击更多后菜单收起', moreMenu.hidden === true);

// 5. 骨架屏占位（统计卡片加载较慢仍可见；消息列表骨架在原始 HTML，加载后被替换）
ok('统计卡片骨架存在', !!d.querySelector('#statsCards .sk'));
ok('消息列表骨架存在于原始 HTML', html.includes('id="list"') && html.includes('通知加载中'));
ok('统计骨架存在于原始 HTML', html.includes('统计加载中'));
ok('无裸「加载中…」文案', !html.includes('<p>加载中…</p>'));

// 6. 无运行时错误
ok('无 JS 运行时错误', errors.length === 0, errors.join(' | '));

console.log(`\nresult: pass=${pass} fail=${fail}`);
dom.window.close();
process.exit(fail ? 1 : 0);
