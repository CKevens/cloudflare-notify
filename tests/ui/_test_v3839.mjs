// v3.8.45 专项测试：功能菜单 7 个专属 Apple UI 图标 + 弹窗重复大标题去重
// 1) 7 个功能按钮各嵌专属 SVG 线性图标（纸飞机/钥匙/铃铛/闪电/手机/滑块/问号）
// 2) 弹窗顶部标题栏承载图标徽章 + 功能名 + 状态胶囊，内容区 .tool-head 去重隐藏
// 3) 状态胶囊搬移到顶部后仍可被动态更新与 i18n 找到，关闭/切换时归还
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
  SEND_TOKEN: 'test-send-token', READ_TOKEN: '',
};
const html = await (await mod.default.fetch(new Request('https://example.com/'), env)).text();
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
const ok = (name, cond, extra) => { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (extra ? ' → ' + extra : '')); } };

console.log('\n=== 1. 7 个专属图标 ===');
const POPUPS = ['sec-integration','sec-key','sec-channels','sec-send','sec-reach','sec-rules','sec-tips'];
const items = Array.from(d.querySelectorAll('#sideMenuGrid .side-item'));
ok('版本 3.8.45', src.includes("const VERSION = '3.8.45';"));
ok('7 个入口按钮齐全', items.length === 7);
ok('每个 .side-dot 内嵌专属 SVG 图标', items.every(b => {
  const svg = b.querySelector('.side-dot svg');
  return svg && svg.getAttribute('viewBox') === '0 0 24 24' && svg.querySelectorAll('path,circle,rect').length > 0;
}));
const svgPaths = items.map(b => b.querySelector('.side-dot svg').innerHTML);
ok('7 个图标各不相同（非千篇一律白方块）', new Set(svgPaths).size === 7);
ok('图标徽章 ::after 白方块已禁用', html.includes('.side-item .side-dot::after { display: none; }'));
ok('JS 中 POPUP_ICONS 与按钮一一对应', POPUPS.every(id => src.includes("'" + id + "': '<svg")));

console.log('\n=== 2. 弹窗顶部标题栏承载图标 + 标题 + 胶囊 ===');
const head = d.getElementById('sidePopupHead');
const ico = d.getElementById('popupIco');
const right = d.getElementById('popupRight');
const titleText = d.getElementById('popupTitleText');
const close = d.getElementById('btnCloseSidePopup');
ok('弹窗标题栏包含图标容器/标题文本/胶囊容器/关闭按钮', !!head && !!ico && !!titleText && !!right && !!close);
ok('内容区重复 .tool-head 去重隐藏规则存在', html.includes('.side-popup-body .section.active .tool-head { display: none !important; }'));

items[0].dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
ok('打开推送接入：标题正确 + 顶部图标注入 + 强调色设置',
  titleText.textContent === '推送接入' && !!ico.querySelector('svg') &&
  head.style.getPropertyValue('--popup-accent') === '#007AFF',
  titleText.textContent + ' | accent=' + head.style.getPropertyValue('--popup-accent'));
ok('推送接入状态胶囊搬移到顶部标题栏（不再留在内容区 .tool-head）',
  right.querySelectorAll('.tool-badge').length === 1 &&
  right.querySelector('.tool-badge').getAttribute('data-i18n') === 'badge.ways' &&
  !d.querySelector('#sec-integration .tool-head .tool-badge'));

items[1].dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
ok('切换到密钥轮换：图标/标题/强调色/胶囊同步切换',
  titleText.textContent === '密钥与轮换' && head.style.getPropertyValue('--popup-accent') === '#FF3B30' &&
  right.querySelector('.tool-badge') === d.getElementById('keyBadge') &&
  ico.querySelector('svg').innerHTML.includes('circle'),
  titleText.textContent + ' | accent=' + head.style.getPropertyValue('--popup-accent'));
ok('上一个弹窗的胶囊已归还其 .tool-head',
  !!d.querySelector('#sec-integration .tool-head .tool-badge') &&
  right.querySelectorAll('.tool-badge').length === 1);

// 动态更新已搬移的胶囊（模拟 loadKeys 更新 keyBadge）
const kb = d.getElementById('keyBadge');
kb.textContent = '已生成';
kb.className = 'tool-badge on';
ok('搬移后的状态胶囊仍可按 id 动态更新', right.querySelector('#keyBadge') === kb && kb.textContent === '已生成' && kb.classList.contains('on'));

items[3].dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
ok('测试通知有两个状态胶囊均搬移到顶部', right.querySelectorAll('.tool-badge').length === 2 &&
  !!d.getElementById('wecomBadge') && !!d.getElementById('sendChannelsBadge'));

close.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
ok('关闭弹窗后所有胶囊归还各自 .tool-head',
  right.querySelectorAll('.tool-badge').length === 0 &&
  !!d.querySelector('#sec-send .tool-head #wecomBadge') &&
  !!d.querySelector('#sec-key .tool-head #keyBadge'));

console.log('\n=== 3. 业务完整性 ===');
ok('无 JS 运行时错误', errors.length === 0, errors.join(' | '));
console.log('\nresult: pass=' + pass + ' fail=' + fail);
dom.window.close();
if (fail) process.exit(1);
