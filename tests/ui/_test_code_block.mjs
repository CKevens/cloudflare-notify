// 专项：推送接入代码块行号对齐与不拆词（修复红框「123456」行号挤成一行 + 代码被拆断）
import { webcrypto } from 'node:crypto';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

if (!globalThis.crypto) globalThis.crypto = webcrypto;
const require = createRequire('file:///C:/Users/Administrator/.workbuddy/binaries/node/workspace/');
const { JSDOM, VirtualConsole } = require('jsdom');

const mod = await import('../../worker.js');
const env = {
  APP_NAME: 'Cloudflare Notify',
  NOTIFICATIONS: { get: async () => null, put: async () => {}, list: async () => ({ keys: [], list_complete: true }) },
  SEND_TOKEN: 'test-send-token',
  READ_TOKEN: '',
};
const resp = await mod.default.fetch(new Request('https://example.com/'), env);
const html = await resp.text();
console.log('render status:', resp.status, 'html bytes:', html.length);

let pass = 0, fail = 0;
const ok = (name, cond) => { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name); } };

const css = (html.match(/<style>([\s\S]*?)<\/style>/) || [])[1] || '';
console.log('== 1. CSS 修复 ==');
ok('.code-ln 设 white-space:pre（行号按行换行，不再挤成 123456）',
  /\.code-ln\s*\{[^}]*white-space:pre/.test(css));
ok('.code-ln 为 sticky 且背景不透明（横向滚动时行号固定并遮住代码）',
  /\.code-ln\s*\{[^}]*position:sticky[^}]*background:var\(--bg\)/.test(css));
ok('.code-ln 与代码共用行高 1.65（不再 1.75 vs 1.65 错位）',
  /\.code-body\s*\{[^}]*line-height:1\.65/.test(css) && !/\.code-ln\s*\{[^}]*line-height:1\.75/.test(css));
ok('.code-body 成为滚动容器并带 border/radius/背景',
  /\.code-body\s*\{[^}]*overflow:auto[^}]*max-height:230px[^}]*border-radius:8px/.test(css));
ok('.intg-code 不拆词（white-space:pre + word-break:normal，去掉 break-all）',
  /\.intg-code\s*\{[^}]*white-space:pre;\s*word-break:normal/.test(css) && !/word-break:break-all/.test(css));
ok('.intg-code 右侧留白避让复制按钮（padding-right 34px）',
  /\.intg-code\s*\{[^}]*padding:10px 34px 10px 11px/.test(css));
ok('移动端滚动容器同步改为 .code-body 且字号 12px',
  /\.code-body\s*\{\s*max-height:200px;\s*font-size:12px/.test(css));

console.log('== 2. 行号渲染与代码行数一致 ==');
const vc = new VirtualConsole();
const dom = new JSDOM(html, {
  runScripts: 'dangerously', url: 'https://example.com/', virtualConsole: vc,
  beforeParse(w) {
    w.fetch = async (u) => ({ ok: true, status: 200, json: async () => ({ ok: true, messages: [], settings: null }) });
  },
});
await new Promise(r => setTimeout(r, 400));
const d = dom.window.document;
// 切到多行代码的 Node.js 标签，验证多行行号与代码对齐
d.querySelector('#intgTabs .intg-tab[data-intg="node"]')?.click();
await new Promise(r => setTimeout(r, 100));
const lnEl = d.getElementById('intgLn');
const codeEl = d.getElementById('intgCode');
ok('存在 #intgLn 行号列与 #intgCode 代码列', Boolean(lnEl) && Boolean(codeEl));
ok('行号列在代码列之前（DOM 顺序先左后右）',
  Boolean(lnEl && codeEl && (lnEl.compareDocumentPosition(codeEl) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING)));

const lnLines = (lnEl.textContent || '').trim().split(/\r?\n/).filter(Boolean);
const codeLines = (codeEl.textContent || '').split(/\r?\n/);
ok('行号从 1 开始连续编号', lnLines[0] === '1' && lnLines.every((v, i) => v === String(i + 1)),
  `got ${lnLines.slice(0, 5).join(',')}...`);
ok('行号数量 == 代码块可见行数（对齐无错位）', lnLines.length === codeLines.length,
  `行号 ${lnLines.length} vs 代码 ${codeLines.length}`);
ok('行号列为换行分隔而非连成一串', (lnEl.textContent || '').includes('\n'));

console.log('\nresult: pass=' + pass + ' fail=' + fail);
dom.window.close();
process.exit(fail ? 1 : 0);
