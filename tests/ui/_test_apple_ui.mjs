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
ok('主色 Apple 系统蓝 #007AFF / 成功 #34C759 / 警告 #FF9500 / 危险 #FF3B30',
  css.includes('--primary: #007AFF') && css.includes('--ok: #34C759') && css.includes('--orange: #FF9500') && css.includes('--danger: #FF3B30'));
ok('浅色背景 #F5F5F7 与输入框浅灰 #F2F2F7', css.includes('--bg: #F5F5F7') && css.includes('--fill: #F2F2F7'));
ok('字体栈严格遵循 Apple 规范',
  css.includes('-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text"') &&
  css.includes('"Helvetica Neue"') && css.includes('"PingFang SC"') && css.includes('"Microsoft YaHei"'));
ok('文字层级令牌 32/18/15/13px 与字重 700/500/400',
  css.includes('--fs-title: 32px') && css.includes('--fs-sub: 18px') && css.includes('--fs-body: 15px') && css.includes('--fs-aux: 13px') &&
  css.includes('font-weight: 700') && css.includes('font-weight: 500') && css.includes('font-weight: 400'));
ok('圆角统一：卡片 20px / 按钮 12px / 输入框 10px / 弹窗 24px',
  css.includes('--radius-card: 20px') && css.includes('--radius-ctrl: 12px') &&
  css.includes('--radius-input: 10px') && css.includes('--radius-modal: 24px') &&
  css.includes('border-radius: var(--radius-card); box-shadow: var(--card-shadow)'));
ok('最大内容宽度 960px + 手机端内边距 20px', css.includes('--max-w: 960px') && css.includes('--page-pad: 20px'));
ok('柔和阴影 0 8px 30px rgba(0,0,0,.08) 与低透明度边框',
  css.includes('--card-shadow: 0 8px 30px rgba(0,0,0,.08)') && css.includes('--border: rgba(0,0,0,.09)'));
ok('克制无花哨渐变：body 纯色背景、logo/登录按钮无渐变、弹窗圆角 24px',
  !/body \{[\s\S]{0,260}background-image:/.test(css) &&
  !/\.brand \.logo \{[\s\S]{0,200}linear-gradient/.test(css) &&
  /\.login-submit \{[\s\S]{0,260}background: var\(--lg-blue\);/.test(css) &&
  css.includes('border-radius: var(--radius-modal);'));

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
ok('按钮按下 scale(.98) + opacity 降低', css.includes('button:active:not(:disabled) { transform: scale(.98); opacity: .8; }'));
ok('按钮过渡 200ms cubic-bezier(0.25, 0.1, 0.25, 1)',
  css.includes('--dur-press: 200ms') && css.includes('--ease-press: cubic-bezier(0.25, 0.1, 0.25, 1)') &&
  css.includes('transform var(--dur-press) var(--ease-press)'));
ok('主按钮蓝色填充/白字/12px/44px，输入框浅灰无边框聚焦蓝色外发光',
  css.includes('button.primary { height: 44px; background: var(--primary); border-color: transparent; color: #fff; font-weight: 600; }') &&
  css.includes('input:focus, textarea:focus {\n    border-color: transparent;\n    box-shadow: 0 0 0 3px rgba(0,122,255,.28);\n  }'));
ok('禁用态 disabled 有专门样式', css.includes('button:disabled { opacity: .45; cursor: not-allowed;'));
ok('hover 态覆盖按钮/标签/快捷胶囊', css.includes('button:hover') && css.includes('.intg-tab:hover') && css.includes('.quick-nav .quick-action:hover'));
ok('无障碍键盘焦点环 :focus-visible', css.includes('a:focus-visible, button:focus-visible, [role="switch"]:focus-visible'));

console.log('\n=== 4. 快捷工具栏（DOM + 交互） ===');
const qActions = Array.from(d.querySelectorAll('#quickNav .quick-action'));
ok('已移除重复的 9 个分区锚点', d.querySelectorAll('#quickNav a[data-nav]').length === 0);
ok('快捷工具栏提供 API 文档/配置自检/服务状态/刷新 4 个入口', qActions.length === 4 &&
  ['btnDiag','btnHealth','btnQuickRefresh'].every(id => !!d.getElementById(id)) &&
  !!d.querySelector('#quickNav a[href="/docs"]'));
ok('已移除「复制接入地址」「顶部」与顶栏「更多」下拉',
  !d.getElementById('btnQuickCopy') && !d.getElementById('btnQuickTop') &&
  !d.getElementById('btnMore') && !d.getElementById('moreMenu'));
ok('「顶部」按钮移至右下角悬浮胶囊', !!(d.getElementById('btnBackTop') &&
  d.querySelector('#btnBackTop span[data-i18n="quick.top"]')));
ok('已移除弹出式导航按钮与面板（点击不再被遮挡）',
  !d.getElementById('btnNavMenu') && !d.getElementById('navPopover') && !d.getElementById('navMenuWrap'));
ok('CSS 工具栏为 flex 横向 + 自动换行', css.includes('display:flex; align-items:center; gap:8px; flex-wrap:wrap'));
ok('快捷按钮胶囊不挤压不换行（flex:none + nowrap）', css.includes('flex:none; white-space:nowrap'));
ok('快捷按钮含 SVG 图标 + 文案', qActions.every(b => b.querySelector('svg') && b.querySelector('span')));
ok('静默开关仍在 nav-status 之前',
  !!(d.getElementById('btnQuiet') && d.querySelector('#quickNav .nav-status') &&
     (d.getElementById('btnQuiet').compareDocumentPosition(d.querySelector('#quickNav .nav-status')) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING)));

console.log('\n=== 5. 深色模式与组件化 ===');
ok('深色系统背景 #000000 / 次级 #1C1C1E / 卡片 #2C2C2E / 文字 #F5F5F7',
  css.includes('--bg: #000000') && css.includes('--fill: #1C1C1E') &&
  css.includes('--card-solid: #2C2C2E') && css.includes('--text: #F5F5F7') && css.includes('background: #2C2C2E'));
ok('顶部 Toast 与接口超时保护', css.includes('.toast {\n    position: fixed; left: 50%; top: 20px;') && css.includes('ctrl.abort(); }, 15000'));
ok('手动主题覆盖同步 Apple 令牌', css.includes(':root[data-theme="light"]') && css.includes(':root[data-theme="dark"]') && css.includes('--primary:#007AFF'));
ok('减少动效适配', css.includes('@media (prefers-reduced-motion: reduce)') && css.includes('animation: none !important'));
ok('组件化分层注释齐全',
  css.includes('Apple UI 设计令牌') && css.includes('Apple UI：弹簧 / 物理感动效') && css.includes('Apple UI：组件化交互层'));
ok('可直接运行的示例数据（11 种接入）齐备', d.querySelectorAll('#intgTabs > *').length === 11);
ok('无 JS 运行时错误', errors.length === 0, errors.join(' | '));

console.log('\nresult: pass=' + pass + ' fail=' + fail);
dom.window.close();
if (fail) process.exit(1);
