// 专项：推送接入代码块自动换行（v3.8.4，移除行号列，pre-wrap 自动折行）
import { webcrypto } from 'node:crypto';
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
const ok = (name, cond, extra) => { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (extra ? ' → ' + extra : '')); } };

const css = (html.match(/<style>([\s\S]*?)<\/style>/) || [])[1] || '';
console.log('== 1. CSS 自动换行 ==');
ok('.intg-code 自动换行（white-space:pre-wrap，保留缩进）',
  /\.intg-code\s*\{[^}]*white-space:pre-wrap/.test(css));
ok('.intg-code 按词边界折行、超长 URL 才断行（word-break:normal + overflow-wrap:anywhere）',
  /\.intg-code\s*\{[^}]*word-break:normal;\s*overflow-wrap:anywhere/.test(css));
ok('不再有强制拆词的 break-all', !/word-break:break-all/.test(css));
ok('去掉行号列 .code-ln 与 #intgLn（避免折行后行号错位）',
  !/\.code-ln\s*\{/.test(css) && !html.includes('id="intgLn"'));
ok('.code-body 为单列垂直滚动容器（长代码折叠滚动，无横向 flex 行号）',
  /\.code-body\s*\{[^}]*overflow:auto[^}]*max-height:280px/.test(css) && !/\.code-body\s*\{[^}]*display:flex/.test(css));
ok('.intg-code 右侧留白避让复制按钮（padding-right 46px）',
  /\.intg-code\s*\{[^}]*padding:12px 46px 12px 14px/.test(css));
ok('移动端滚动容器同步为 .code-body 且字号 12.5px',
  /\.code-body\s*\{\s*max-height:240px;\s*font-size:12\.5px/.test(css));

console.log('== 2. DOM 渲染 ==');
const vc = new VirtualConsole();
const dom = new JSDOM(html, {
  runScripts: 'dangerously', url: 'https://example.com/', virtualConsole: vc,
  beforeParse(w) {
    w.fetch = async () => ({ ok: true, status: 200, json: async () => ({ ok: true, messages: [], settings: null }) });
  },
});
await new Promise(r => setTimeout(r, 400));
const d = dom.window.document;
d.querySelector('#intgTabs .intg-tab[data-intg="node"]')?.click();
await new Promise(r => setTimeout(r, 100));
const codeEl = d.getElementById('intgCode');
ok('存在 #intgCode 代码块、无 #intgLn 行号列', Boolean(codeEl) && !d.getElementById('intgLn'));
ok('Node.js 示例已高亮渲染', (codeEl.innerHTML || '').includes('tok-kw') || (codeEl.innerHTML || '').includes('tok-str'));
ok('代码块保留原始多行文本', (codeEl.textContent || '').split(/\r?\n/).length > 3);
ok('完整代码保存在 dataset（供复制）', (codeEl.dataset.full || '').includes('/api/send'));

console.log('\nresult: pass=' + pass + ' fail=' + fail);
dom.window.close();
process.exit(fail ? 1 : 0);
