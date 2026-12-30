// v3.8.11 左侧功能菜单 + DUX 风格点击弹出窗专项测试（DOM + 交互 + i18n）。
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
  SEND_TOKEN: 'test-send-token',
  READ_TOKEN: '',
};
const html = await (await mod.default.fetch(new Request('https://example.com/'), env)).text();
const css = html;
const src = fs.readFileSync(new URL('../../worker.js', import.meta.url), 'utf8');

const errors = [];
const vc = new VirtualConsole();
vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.message || e)));
vc.on('error', (...a) => errors.push('console.error: ' + a.join(' ')));

const dom = new JSDOM(html, {
  runScripts: 'dangerously', url: 'https://example.com/', virtualConsole: vc,
  beforeParse(window) {
    window.XMLHttpRequest = class { open() {} setRequestHeader() {} send() { this.readyState = 4; this.status = 200; this.responseText = '{}'; if (this.onload) this.onload(); } };
    window.fetch = async () => ({ ok: true, status: 200, json: async () => ({ ok: true, messages: [], settings: null }) });
    window.scrollTo = () => {};
  },
});
await new Promise(r => setTimeout(r, 400));
const d = dom.window.document;
let pass = 0, fail = 0;
function ok(name, cond, extra) { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (extra ? ' → ' + extra : '')); } }

const POPUPS = ['sec-integration','sec-key','sec-channels','sec-send','sec-reach','sec-rules','sec-tips'];

console.log('\n=== 1. 左侧功能入口菜单 ===');
const menu = d.getElementById('sideMenuCard');
const items = Array.from(d.querySelectorAll('#sideMenuGrid .side-item'));
ok('左侧功能菜单卡存在', !!menu && menu.classList.contains('section'));
ok('7 个功能入口按钮齐全', items.length === 7, String(items.length));
ok('入口与 7 个功能 section 一一对应', POPUPS.every(id => items.some(b => b.getAttribute('data-popup') === id)));
ok('每个入口带强调色点 / 标题 / 说明 / 箭头', items.every(b =>
  b.querySelector('.side-dot') && b.querySelector('.side-txt b') && b.querySelector('.side-txt small') && b.querySelector('.side-arrow')));
ok('入口卡严格一行 7 列 + 窄屏阶梯回退', css.includes('.side-menu-grid {') && css.includes('grid-template-columns: repeat(7, minmax(0, 1fr))') && css.includes('@media (max-width: 980px) { .side-menu-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); } }') && css.includes('@media (max-width: 600px) { .side-menu-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }'));

console.log('\n=== 2. DUX 风格弹出窗结构 ===');
const pop = d.getElementById('sidePopup');
const mask = d.getElementById('sidePopupMask');
const card = pop && pop.querySelector('.side-popup-card');
const title = d.getElementById('sidePopupTitle');
const closeBtn = d.getElementById('btnCloseSidePopup');
ok('弹出窗容器默认隐藏', pop && pop.hidden === true && pop.getAttribute('role') === 'dialog' && pop.getAttribute('aria-modal') === 'true');
ok('含半透明遮罩 + 居中圆角卡片 + 标题栏 + 关闭按钮', !!mask && !!card && !!title && !!closeBtn);
ok('7 个功能 section 位于弹窗内容区内', POPUPS.every(id => {
  const s = d.getElementById(id);
  return s && s.closest('#sidePopupBody') && s.classList.contains('section');
}));
ok('弹窗内 section 默认全部收起', POPUPS.every(id => !d.getElementById(id).classList.contains('active')));
ok('遮罩半透明 + 毛玻璃 + 圆角大卡片', css.includes('background: rgba(0,0,0,.48)') && css.includes('backdrop-filter: blur(4px)') && css.includes('border-radius: var(--radius-card)'));
ok('弹窗入场仅用 transform/opacity（apple-sheet-in / apple-pop-in）',
  css.includes('animation: apple-sheet-in .3s var(--ease-spring) both') &&
  css.includes('.side-popup-body .section.active { display: block; animation: apple-pop-in .26s var(--ease-spring) both; }'));
ok('入口按钮有按压反馈 scale(.97)', css.includes('.side-item:active { transform: scale(.97); opacity: .78; }'));

console.log('\n=== 3. 打开 / 切换 / 关闭交互 ===');
items[0].dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
ok('点击入口弹出窗显示且标题正确', pop.hidden === false && title.textContent === '推送接入' && d.getElementById('sec-integration').classList.contains('active') && items[0].classList.contains('active'));
ok('打开时锁定页面滚动', dom.window.document.body.style.overflow === 'hidden');
items[1].dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
ok('切换入口互斥显示对应 section', title.textContent === '密钥与轮换' &&
  d.getElementById('sec-key').classList.contains('active') && !d.getElementById('sec-integration').classList.contains('active'));
ok('弹窗内 #sec-tips 默认隐藏（避免 id 级 display:flex 覆盖）',
  css.includes('.side-popup-body #sec-tips { display: none; }') && css.includes('.side-popup-body #sec-tips.active { display: flex; flex-direction: column; }'));
items[6].dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
ok('点击「使用小贴士」仅显示贴士', title.textContent === '使用小贴士' &&
  d.getElementById('sec-tips').classList.contains('active') && !d.getElementById('sec-key').classList.contains('active'));
items[1].dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
closeBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
ok('点击关闭按钮收起弹窗', pop.hidden === true && POPUPS.every(id => !d.getElementById(id).classList.contains('active')) && dom.window.document.body.style.overflow === '');
items[2].dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
mask.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
ok('点击遮罩关闭弹窗', pop.hidden === true);
items[3].dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
d.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
ok('Esc 关闭弹窗', pop.hidden === true);

console.log('\n=== 4. 顶部导航联动 ===');
const navLink = d.querySelector('#quickNav a[data-nav="sec-reach"]');
navLink.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
ok('点顶部导航左侧模块打开对应弹窗并高亮', pop.hidden === false && title.textContent === '手机直达' &&
  d.getElementById('sec-reach').classList.contains('active') && navLink.classList.contains('active'));
closeBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
const navTeam = d.querySelector('#quickNav a[data-nav="sec-team"]');
navTeam.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
ok('点顶部导航右侧模块不弹窗且保留 team-only', pop.hidden === true && navTeam.classList.contains('active') && navTeam.classList.contains('team-only'));

console.log('\n=== 5. i18n 与业务完整性 ===');
ok('新增 i18n 中英键齐全', ['side.menu','side.hint','side.close','side.d.integration','side.d.keys','side.d.channels','side.d.send','side.d.reach','side.d.rules','side.d.tips']
  .every(k => css.includes("'" + k + "':") && (src.match(new RegExp("'" + k + "':", 'g')) || []).length >= 2));
ok('全部业务表单仍在 DOM 中', ['fTitle','fContent','fAdapters','fTemplates','fMasterToken','channelList','reachList','intgTabs','sidePopupBody']
  .every(id => !!d.getElementById(id)));
ok('快捷导航 9 个锚点 + 静默开关仍在 nav-status 前',
  d.querySelectorAll('#quickNav a[data-nav]').length === 9 &&
  !!(d.getElementById('btnQuiet') && d.querySelector('#quickNav .nav-status') &&
     (d.getElementById('btnQuiet').compareDocumentPosition(d.querySelector('#quickNav .nav-status')) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING)));
ok('版本号 3.8.11', src.includes("const VERSION = '3.8.11';"));
ok('无 JS 运行时错误', errors.length === 0, errors.join(' | '));

console.log('\nresult: pass=' + pass + ' fail=' + fail);
dom.window.close();
if (fail) process.exit(1);
