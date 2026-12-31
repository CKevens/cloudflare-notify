// v3.8.18 专项测试：统计看板「来源分布」与「渠道投递」左右两列并排，窄屏回退单列。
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

console.log('=== v3.8.18 统计看板左右并排专项 ===');
ok('版本 3.8.18', html.includes("const VERSION = '3.8.18';") || html.includes('3.8.18'));
// 1. DOM：来源分布与渠道投递同处 .stat-split 容器
const split = (html.match(/<div class="stat-split">([\s\S]*?)<\/div>\s*<div class="stat-foot"/) || [])[1] || '';
ok('存在 .stat-split 容器', html.includes('<div class="stat-split">'));
ok('来源分布与渠道投递包在 .stat-split 内',
  split.includes('id="statsSources"') && split.includes('id="statsChannels"') &&
  split.includes('data-i18n="stats.sources"') && split.includes('data-i18n="stats.channels"'));
ok('采样脚注仍在 .stat-split 之外', html.includes('<div class="stat-foot" id="statsNote"></div>'));
// 2. CSS：桌面两列、窄屏单列
ok('.stat-split 两列并排', css.includes('#sec-stats .stat-split { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px; margin-top:0; }'));
ok('.stat-split 子块不再叠加 margin-top 且可收缩', css.includes('.stat-split .stat-block { margin-top:0; min-width:0; }'));
ok('600px 以下回退单列', css.includes('#sec-stats .stat-split { grid-template-columns:1fr; gap:12px; }'));
console.log(`\n结果：pass=${pass} fail=${fail}`);
if (fail) process.exit(1);
