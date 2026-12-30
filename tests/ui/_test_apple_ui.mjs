// Apple UI 设计系统专项测试：设计令牌、毛玻璃、弹簧动画、横向平铺导航、按压反馈、深色模式、无障碍。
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

console.log('\n=== 1. Apple 设计令牌 ===');
ok('主色 Apple 系统蓝 #007AFF', css.includes('--primary: #007AFF'));
ok('浅色背景 #F5F5F7', css.includes('--bg: #F5F5F7'));
ok('辅助色系统红/绿/橙', css.includes('--danger: #FF3B30') && css.includes('--ok: #34C759') && css.includes('--orange: #FF9500'));
ok('字体优先 SF Pro Display / -apple-system / Inter',
  css.includes('"SF Pro Display"') && css.includes('-apple-system') && css.includes('"Inter"'));
ok('标题字重 700 / 正文 400-500', css.includes('font-weight: 700') && css.includes('font-weight: 400') && css.includes('font-weight: 500'));
ok('卡片圆角 22px（20-28px 区间）', css.includes('--radius-card: 22px') && css.includes('border-radius: 22px; box-shadow: var(--card-shadow)'));
ok('低透明度边框与柔和扩散阴影', css.includes('--border: rgba(0,0,0,.09)') && css.includes('0 18px 48px rgba(0,0,0,.055)'));

console.log('\n=== 2. 毛玻璃与弹簧动画 ===');
ok('毛玻璃 backdrop-filter 与 blur', css.includes('backdrop-filter: var(--blur-glass)') && css.includes('saturate(180%) blur(20px)'));
ok('卡片入场 keyframes（上移+淡入+模糊恢复）',
  css.includes('@keyframes apple-card-in') && css.includes('translate3d(0, 14px, 0)') && css.includes('filter: blur(6px)'));
ok('弹出式 keyframes（apple-pop-in / apple-sheet-in）',
  css.includes('@keyframes apple-pop-in') && css.includes('@keyframes apple-sheet-in'));
ok('弹簧曲线 cubic-bezier(0.22, 1, 0.36, 1)', css.includes('--ease-spring: cubic-bezier(0.22, 1, 0.36, 1)'));
ok('动画时长 300-450ms 区间', css.includes('--dur-enter: 380ms') && css.includes('apple-sheet-in .32s'));
ok('卡片入场仅用 transform/opacity/filter（避免重排）', (() => {
  const m = css.match(/@keyframes apple-card-in\s*\{\s*from\s*\{([^}]*)\}/);
  return !!m && ['transform:', 'opacity:', 'filter:'].every(k => m[1].includes(k)) &&
    !/width:|height:|top:|left:/.test(m[1]);
})());

console.log('\n=== 3. 按压反馈与交互状态 ===');
ok('按钮按下 scale(.96) + opacity 降低', css.includes('button:active:not(:disabled) { transform: scale(.96); opacity: .72; }'));
ok('按钮过渡 180ms ease-out', css.includes('--dur-press: 180ms') && css.includes('transform var(--dur-press) ease-out'));
ok('禁用态 disabled 有专门样式', css.includes('button:disabled { opacity: .45; cursor: not-allowed;'));
ok('hover 态覆盖按钮/标签/菜单项', css.includes('button:hover') && css.includes('.intg-tab:hover') && css.includes('.more-menu .more-item:hover'));
ok('无障碍键盘焦点环 :focus-visible', css.includes('a:focus-visible, button:focus-visible, [role="switch"]:focus-visible'));

console.log('\n=== 4. 横向平铺导航（DOM + 交互） ===');
const navLinks = Array.from(d.querySelectorAll('#quickNav a[data-nav]'));
ok('9 个分区锚点横向平铺在 #quickNav 中', navLinks.length === 9);
ok('已移除弹出式导航按钮与面板（点击不再被遮挡）',
  !d.getElementById('btnNavMenu') && !d.getElementById('navPopover') && !d.getElementById('navMenuWrap'));
ok('CSS 导航为 flex 横向 + 自动换行', css.includes('display:flex; align-items:center; gap:8px; flex-wrap:wrap'));
ok('锚点胶囊不挤压不换行（flex:none + nowrap）', css.includes('flex:none; white-space:nowrap'));
ok('点击锚点高亮当前项且保留 team-only 类', (() => {
  const a = navLinks.find(n => n.getAttribute('data-nav') === 'sec-team');
  a.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  return a.classList.contains('active') && a.classList.contains('team-only') &&
    navLinks.filter(n => n.classList.contains('active')).length === 1;
})());
ok('静默开关仍在 nav-status 之前',
  !!(d.getElementById('btnQuiet') && d.querySelector('#quickNav .nav-status') &&
     (d.getElementById('btnQuiet').compareDocumentPosition(d.querySelector('#quickNav .nav-status')) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING)));

console.log('\n=== 5. 深色模式与组件化 ===');
ok('深色系统背景 #000000 / 卡片 #2C2C2E', css.includes('--bg: #000000') && css.includes('--card-solid: #2C2C2E') && css.includes('background: #2C2C2E'));
ok('手动主题覆盖同步 Apple 令牌', css.includes(':root[data-theme="light"]') && css.includes(':root[data-theme="dark"]') && css.includes('--primary:#007AFF'));
ok('减少动效适配', css.includes('@media (prefers-reduced-motion: reduce)') && css.includes('animation: none !important'));
ok('组件化分层注释齐全',
  css.includes('Apple UI 设计令牌') && css.includes('Apple UI：弹簧 / 物理感动效') && css.includes('Apple UI：组件化交互层'));
ok('可直接运行的示例数据（11 种接入）齐备', d.querySelectorAll('#intgTabs > *').length === 11);
ok('无 JS 运行时错误', errors.length === 0, errors.join(' | '));

console.log('\nresult: pass=' + pass + ' fail=' + fail);
dom.window.close();
if (fail) process.exit(1);
