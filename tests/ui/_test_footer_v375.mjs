// v3.7.5 页脚专项：作者链接 + "本项目基于 Cloudflare Notify 搭建"、单授权入口、居中与两行自适应。
import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

if (!globalThis.crypto) globalThis.crypto = webcrypto;
const require = createRequire('file:///C:/Users/Administrator/.workbuddy/binaries/node/workspace/');
const { JSDOM } = require('jsdom');

let pass = 0, fail = 0;
function ok(name, cond, extra = '') {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra ? ' — ' + extra : '')); }
}

const src = readFileSync(new URL('../../worker.js', import.meta.url), 'utf8');
const footerMatch = src.match(/const SITE_FOOTER_HTML = `([\s\S]*?)`;/);
const footer = footerMatch ? footerMatch[1] : '';
const licenseUrl = 'https://github.com/CKevens/cloudflare-notify/blob/main/COMMERCIAL_LICENSE.md';

console.log('=== 源码静态检查 ===');
ok('页脚模板存在', !!footer);
ok('Power By CKevens', footer.includes('Power By') && footer.includes('<span>CKevens</span>'));
ok('作者链接指向 GitHub 主页', footer.includes('href="https://github.com/CKevens"'));
ok('项目仓库链接存在', footer.includes('href="https://github.com/CKevens/cloudflare-notify"')
  && footer.includes('<span>Cloudflare Notify</span>'));
ok('项目说明文案存在', footer.includes('<span class="foot-based">本项目基于</span>')
  && footer.includes('<span class="foot-based">搭建</span>'));
ok('项目说明包裹项目链接', /foot-project-wrap[\s\S]*?foot-project[\s\S]*?foot-based">搭建/.test(footer));
ok('版本为 3.7.9', src.includes("const VERSION = '3.7.9';"));
ok('两个 GitHub 图标', (footer.match(/class="foot-gh"/g) || []).length === 2);
ok('项目链接使用 foot-project 类', footer.includes('class="foot-brand foot-project"'));
ok('授权入口文案保留', footer.includes('商用授权') && footer.includes('个人搭建'));
ok('授权入口合并为单个按钮', (footer.match(/class="foot-pill"/g) || []).length === 1);
ok('授权入口指向 COMMERCIAL_LICENSE.md',
  (footer.match(new RegExp(licenseUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length === 1);
ok('不再指向旧 LICENSE 页脚链接', !footer.includes('blob/main/LICENSE"'));
ok('内联 GitHub 图标保留', footer.includes('class="foot-gh"'));
ok('感谢文案保留', footer.includes('>Cloudflare</a>') && footer.includes('>GitHub</a>'));

console.log('\n=== 响应式 CSS ===');
ok('卡片水平居中', src.includes('display: flex; align-items: center; justify-content: center;'));
ok('作者与入口不换行', src.includes('.site-foot .foot-main { flex-wrap: nowrap; white-space: nowrap; }'));
ok('卡片内各组也居中', src.includes('.site-foot .foot-group { display: inline-flex; align-items: center; justify-content: center;'));
ok('移动断点两行自适应', src.includes('@media (max-width: 600px)')
  && src.includes('.site-foot .foot-main { flex: 1 1 100%;'));
ok('小屏字号自适应', src.includes('font-size: clamp(8.8px, 2.85vw, 10.5px)'));
ok('移动端入口收紧', src.includes('.site-foot .foot-pill { padding: 2px 5px; }'));
ok('v3.7.9 内页为悬浮栏留白', src.includes('body:not(.login-body) { padding-bottom: calc(64px + env(safe-area-inset-bottom)); }'));

console.log('\n=== 服务端渲染与 DOM ===');
const mod = await import('../../worker.js');
const env = {
  APP_NAME: 'Cloudflare Notify',
  NOTIFICATIONS: { get: async () => null, put: async () => {}, list: async () => ({ keys: [], list_complete: true }) },
  SEND_TOKEN: 'test-send-token',
  READ_TOKEN: '',
};
const resp = await mod.default.fetch(new Request('https://example.com/'), env);
const html = await resp.text();
ok('登录页渲染新页脚', html.includes('Power By') && html.includes('CKevens')
  && html.includes('Cloudflare Notify') && html.includes('商用授权') && html.includes('个人搭建'));
ok('登录页含单个授权链接', (html.match(new RegExp(licenseUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length === 1);

const doc = new JSDOM(html, { url: 'https://example.com/' }).window.document;
const brand = doc.querySelector('.site-foot .foot-brand');
const project = doc.querySelector('.site-foot .foot-project');
const pills = [...doc.querySelectorAll('.site-foot .foot-pill')];
ok('DOM 作者品牌链接', brand?.getAttribute('href') === 'https://github.com/CKevens');
ok('DOM 品牌文本为 CKevens', brand?.textContent.trim() === 'CKevens');
ok('DOM 项目仓库链接', project?.getAttribute('href') === 'https://github.com/CKevens/cloudflare-notify');
ok('DOM 项目文本为 Cloudflare Notify', project?.textContent.trim() === 'Cloudflare Notify');
ok('DOM 项目说明为“本项目基于 Cloudflare Notify 搭建”',
  doc.querySelector('.site-foot .foot-project-wrap')?.textContent.replace(/\s+/g, '') === '本项目基于CloudflareNotify搭建');
ok('DOM 两个 GitHub 图标', doc.querySelectorAll('.site-foot .foot-gh').length === 2);
ok('DOM 授权入口文案完整', pills.length === 1 && pills[0].textContent.trim() === '商用授权 / 个人搭建');
ok('DOM 授权入口链接正确', pills.length === 1 && pills[0].getAttribute('href') === licenseUrl);
ok('DOM 页脚卡片存在', !!doc.querySelector('.site-foot .foot-card'));

console.log(`\nresult: pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
