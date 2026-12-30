// v3.8.17 专项测试：手机版底部空隙与顶部对称、隐藏右下角「顶部」按钮、顶部操作按钮一行显示。
import { webcrypto } from 'node:crypto';
if (!globalThis.crypto) globalThis.crypto = webcrypto;
const mod = await import('../../worker.js');
const env = {
  APP_NAME: 'Cloudflare Notify',
  NOTIFICATIONS: { get: async () => null, put: async () => {}, list: async () => ({ keys: [], list_complete: true }) },
  SEND_TOKEN: 'test-send-token', READ_TOKEN: '',
};
const html = await (await mod.default.fetch(new Request('https://example.com/'), env)).text();
const extract = s => (html.match(s) || [])[1] || '';
const css = extract(/<style[^>]*>([\s\S]*?)<\/style>/);
let pass = 0, fail = 0;
const ok = (name, cond) => { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name); } };

console.log('=== v3.8.17 移动端专项 ===');
ok('版本 3.8.17', html.includes("const VERSION = '3.8.17';") || html.includes('3.8.17'));
// 1. 底部空隙与顶部对称
ok('移动端 .wrap 上下 padding 对称（16px）', css.includes('.wrap { padding:16px var(--page-pad) 16px; }'));
ok('手机断点 .wrap 上下 padding 对称（12px）', css.includes('.wrap { padding:12px var(--page-pad) 12px; }'));
ok('页脚底部不再叠加多余空白', css.includes('.site-foot { padding: 0 var(--page-pad) 0; }') && css.includes('body:not(.login-body) { padding-bottom: calc(63px + env(safe-area-inset-bottom)); }'));
// 2. 手机版隐藏右下角「顶部」按钮
ok('手机版隐藏 back-to-top（与底部栏回到顶部不重叠）', css.includes('@media (max-width: 600px) { .back-to-top { display:none !important; } }'));
ok('桌面版仍保留右下角「顶部」按钮', css.includes('.back-to-top {') && html.includes('id="btnBackTop"'));
ok('底部栏仍含「回到顶部」', html.includes('id="btnMobileTop">回到顶部</button>'));
// 3. 顶部操作按钮一行显示
ok('手机版 .status 不换行', css.includes('.status { width:100%; justify-content:flex-start; flex-wrap:nowrap; gap:7px; }'));
ok('手机版 .status-actions 不独占一行且不换行', css.includes('.status-actions { flex:0 1 auto; display:flex; flex-wrap:nowrap; gap:6px; justify-content:flex-start; }'));
ok('顶部 5 个操作按钮齐备', ['id="editionToggle"','id="btnTheme"','id="btnLang"','id="btnLogout"'].every(s => html.includes(s)) && html.includes('class="icon-link"'));

console.log('\nresult: pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);
