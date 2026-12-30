// 专项：桌面端页脚白色横条与上方内容区自适应左右对齐（v3.8.5）
// 根因：旧 .site-foot 限宽 1220px、左右固定 20px，而 .wrap 实际 min(1440px,100%) + 断点 20/18/12/10px，
// 在 1220~1440px 桌面宽度下页脚比内容窄且左右缩进。修复：共用 --page-pad 与 min(1440px,100%) 限宽。
import { webcrypto } from 'node:crypto';
import { createRequire } from 'node:module';

if (!globalThis.crypto) globalThis.crypto = webcrypto;
const require = createRequire('file:///C:/Users/Administrator/.workbuddy/binaries/node/workspace/');
const { JSDOM, VirtualConsole } = require('jsdom');

const mod = await import('../../worker.js');
const env = {
  APP_NAME: 'Cloudflare Notify',
  NOTIFICATIONS: { get: async () => null, put: async () => {}, list: async () => ({ keys: [], list_complete: true }) },
  SEND_TOKEN: 'test-send-token', READ_TOKEN: '',
};
const html = await (await mod.default.fetch(new Request('https://example.com/'), env)).text();
const css = (html.match(/<style>([\s\S]*?)<\/style>/) || [])[1] || '';

let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (extra ? ' → ' + extra : '')); } };

console.log('== 1. 共用变量与限宽 ==');
ok('定义 --page-pad 基础 20px', /--page-pad:\s*20px/.test(css));
ok('.wrap 左右内边距走 var(--page-pad)，底部收紧至 18px 与顶部对应', /\.wrap\s*\{[^}]*padding:\s*28px var\(--page-pad\) 18px/.test(css));
ok('.site-foot 左右内边距走 var(--page-pad)', /\.site-foot\s*\{[^}]*padding:\s*0 var\(--page-pad\)/.test(css));
const wrapMax = (css.match(/\.wrap\s*\{[^}]*max-width:\s*min\(1440px, 100%\)/) || []).length;
const footMax = (css.match(/\.site-foot\s*\{[^}]*max-width:\s*min\(1440px, 100%\)/) || []).length;
ok('.wrap 与 .site-foot 限宽一致（均为 min(1440px, 100%)）', wrapMax === 1 && footMax === 1, `wrap=${wrapMax} foot=${footMax}`);
ok('不再有页脚写死 1220px 限宽', !/max-width:\s*1220px/.test(css));

console.log('== 2. 各断点左右 padding 变量同步 ==');
const bp1180 = css.match(/@media \(max-width: 1180px\)\s*\{[^}]*:root\s*\{[^}]*--page-pad:\s*18px/);
const bp760 = css.match(/@media \(max-width: 760px\)\s*\{[^}]*:root\s*\{[^}]*--page-pad:\s*12px/);
const bp380 = css.match(/@media \(max-width: 380px\)\s*\{[^}]*:root\s*\{[^}]*--page-pad:\s*10px/);
ok('≤1180px 断点 --page-pad=18px（同步 .wrap 原 padding-left/right 18px）', Boolean(bp1180));
ok('≤760px 断点 --page-pad=12px（同步 .wrap 原 padding 12px）', Boolean(bp760));
ok('≤380px 断点 --page-pad=10px（同步 .wrap 原 padding-left/right 10px）', Boolean(bp380));
ok('移动端 .site-foot 断点 padding 也走 var(--page-pad)',
  /\.site-foot\s*\{\s*padding:\s*0 var\(--page-pad\) calc\(10px/.test(css));
ok('各断点 .wrap padding 简写左右均用 var(--page-pad)（无写死左右值）',
  !/\.wrap\s*\{\s*padding:\s*\d+px\s+\d+px/.test(css));

console.log('== 3. DOM 结构 ==');
const vc = new VirtualConsole();
const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'https://example.com/', virtualConsole: vc,
  beforeParse(w) { w.fetch = async () => ({ ok: true, status: 200, json: async () => ({ ok: true, messages: [], settings: null }) }); } });
await new Promise(r => setTimeout(r, 300));
const d = dom.window.document;
ok('页脚 .site-foot > .foot-card 存在', Boolean(d.querySelector('.site-foot .foot-card')));
ok('主内容 .wrap 存在', Boolean(d.querySelector('.wrap')));
const computedPad = dom.window.getComputedStyle(d.documentElement).getPropertyValue('--page-pad').trim();
// jsdom 默认视口 1024px，命中 ≤1180px 断点 → 18px；同时 .wrap 与 .site-foot 左右 padding 必相等
ok('根元素 --page-pad 按视口解析为 18px（1024px 命中 ≤1180px 断点）', computedPad === '18px', computedPad);
ok('.wrap 与 .site-foot 左右 padding 均引用同一变量（源码级对齐保证）',
  /\.wrap\s*\{[^}]*padding:\s*28px var\(--page-pad\)/.test(css) && /\.site-foot\s*\{[^}]*padding:\s*0 var\(--page-pad\)/.test(css));

console.log('\nresult: pass=' + pass + ' fail=' + fail);
dom.window.close();
process.exit(fail ? 1 : 0);
