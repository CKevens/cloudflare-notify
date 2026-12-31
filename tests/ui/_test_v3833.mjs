// v3.8.45 专项测试：功能菜单 Apple UI 图标卡 + 4 个标题改短
// 1) 4 个按钮标题改短：密钥轮换 / 通知测试 / 规则模板 / 使用帮助（独立 menu.* i18n 键，不影响弹窗与正文）
// 2) Apple UI 图标卡：竖向排列、38×38 圆角图标徽章 + ::after 白方块、居中标题/描述、隐藏箭头、单行不换行
// 3) 响应式列数与按压反馈保留
import { webcrypto } from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire('file:///C:/Users/Administrator/.workbuddy/binaries/node/workspace/');
const { chromium } = require('playwright');
if (!globalThis.crypto) globalThis.crypto = webcrypto;
import fs from 'node:fs/promises';
const mod = await import('../../worker.js');
const src = await fs.readFile(new URL('../../worker.js', import.meta.url), 'utf8');
const envMain = {
  APP_NAME: 'Cloudflare Notify',
  NOTIFICATIONS: { get: async () => null, put: async () => {}, list: async () => ({ keys: [], list_complete: true }) },
  SEND_TOKEN: 'test-send-token', READ_TOKEN: '',
};
const html = await (await mod.default.fetch(new Request('https://example.com/'), envMain)).text();
const css = (html.match(/<style[^>]*>([\s\S]*?)<\/style>/) || [])[1] || '';
let pass = 0, fail = 0;
const ok = (name, cond) => { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name); } };

console.log('=== v3.8.45 功能菜单 Apple UI 图标卡 ===');
ok('版本 3.8.45', src.includes("const VERSION = '3.8.45';") && html.includes('3.8.45'));

// 1) 4 个标题改短（菜单专用 i18n 键）
const menuKeys = {
  'menu.keys': '密钥轮换', 'menu.send': '通知测试',
  'menu.rules': '规则模板', 'menu.tips': '使用帮助',
};
Object.keys(menuKeys).forEach(k => {
  ok('中文 i18n ' + k + ' = ' + menuKeys[k], src.includes("'" + k + "': '" + menuKeys[k] + "'"));
});
ok('英文 i18n 键齐全',
  src.includes("'menu.keys': 'Key rotation'") && src.includes("'menu.send': 'Notification test'") &&
  src.includes("'menu.rules': 'Rules'") && src.includes("'menu.tips': 'Help'"));
ok('4 个按钮绑定 menu.* 键',
  /<b data-i18n="menu\.keys">密钥轮换<\/b>/.test(html) &&
  /<b data-i18n="menu\.send">通知测试<\/b>/.test(html) &&
  /<b data-i18n="menu\.rules">规则模板<\/b>/.test(html) &&
  /<b data-i18n="menu\.tips">使用帮助<\/b>/.test(html));
ok('弹窗标题仍用 sec.*/tips.title（不受菜单改名影响）',
  /<h2 data-i18n="sec\.keys">密钥与轮换<\/h2>/.test(html) &&
  /<h2 data-i18n="sec\.send">通知测试<\/h2>/.test(html) &&
  /<h2 data-i18n="sec\.rules">规则与模板<\/h2>/.test(html) &&
  /<h2 data-i18n="tips\.title">使用小贴士<\/h2>/.test(html));
ok('其余 3 个按钮标题不变',
  /<b data-i18n="sec\.integration">推送接入<\/b>/.test(html) &&
  /<b data-i18n="sec\.channels">通知渠道<\/b>/.test(html) &&
  /<b data-i18n="sec\.reach">手机直达<\/b>/.test(html));

// 2) Apple UI 专属图标卡 CSS（v3.8.45 由 38×38 白方块升级为 44×44 专属线性图标徽章）
ok('按钮竖向居中排列 + 18px 圆角 + 纯色卡底 + 柔和阴影',
  /\.side-item \{[^}]*flex-direction: column; align-items: center;[^}]*border-radius: 18px; background: var\(--card-solid\);[^}]*box-shadow: 0 2px 10px rgba\(0,0,0,\.045\);/.test(css));
ok('图标徽章 44×44 圆角 13px + 渐变强调色',
  /\.side-item \.side-dot \{[^}]*width: 44px; height: 44px;[^}]*border-radius: 13px;[^}]*background: linear-gradient\(180deg, color-mix\(in srgb, var\(--accent, var\(--primary\)\) 88%, #fff\)/.test(css));
ok('图标徽章内嵌 SVG 线性图标 + 隐藏旧 ::after 白方块',
  /\.side-item \.side-dot::after \{ display: none; \}/.test(css) &&
  /\.side-item \.side-dot svg \{ display: block; \}/.test(css));
ok('标题 13.5px/600 单行不换行 + 描述 10.5px 单行不换行',
  /\.side-item \.side-txt b \{[^}]*font-size: 13\.5px; font-weight: 600;[^}]*white-space: nowrap;/.test(css) &&
  /\.side-item \.side-txt small \{[^}]*font-size: 10\.5px;[^}]*white-space: nowrap;/.test(css));
ok('隐藏右侧箭头', /\.side-item \.side-arrow \{ display: none; \}/.test(css));
ok('hover 上浮 + 强调色描边抬升，按压 scale(.97)',
  /\.side-item:hover \{[^}]*border-color: color-mix\(in srgb, var\(--accent, var\(--primary\)\) 32%, transparent\);/.test(css) &&
  /transform: translateY\(-3px\);/.test(css) &&
  /\.side-item:active \{ transform: scale\(\.97\); opacity: \.82; \}/.test(css));
ok('响应式列数 7/4/2/1 保留',
  css.includes('grid-template-columns: repeat(7, minmax(0, 1fr))') &&
  css.includes('@media (max-width: 980px) { .side-menu-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); } }') &&
  css.includes('.side-menu-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }') &&
  css.includes('@media (max-width: 360px) { .side-menu-grid { grid-template-columns: 1fr; } }'));

// 3) 真实浏览器几何与样式
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
await page.route('**/*', r => {
  const u = r.request().url();
  if (u === 'https://example.com/' || u === 'https://example.com')
    return r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
  return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true,"messages":[],"total":0}' });
});
await page.goto('https://example.com/');
await page.waitForTimeout(500);
const geo = await page.evaluate(() => {
  const items = Array.from(document.querySelectorAll('#sideMenuGrid .side-item'));
  return items.map(b => {
    const dot = b.querySelector('.side-dot');
    const bold = b.querySelector('.side-txt b');
    const small = b.querySelector('.side-txt small');
    const arrow = b.querySelector('.side-arrow');
    return {
      title: bold.textContent.trim(), desc: small.textContent.trim(),
      flexDir: getComputedStyle(b).flexDirection,
      dotW: Math.round(dot.getBoundingClientRect().width),
      dotH: Math.round(dot.getBoundingClientRect().height),
      arrowDisplay: getComputedStyle(arrow).display,
      boldLines: Math.round(bold.getBoundingClientRect().height / parseFloat(getComputedStyle(bold).lineHeight)),
      smallLines: Math.round(small.getBoundingClientRect().height / parseFloat(getComputedStyle(small).lineHeight)),
      scrollW: b.scrollWidth, clientW: b.clientWidth,
    };
  });
});
ok('浏览器渲染 7 个按钮', geo.length === 7);
ok('7 个标题与预览一致',
  JSON.stringify(geo.map(g => g.title)) ===
  JSON.stringify(['推送接入','密钥轮换','通知渠道','通知测试','手机直达','规则模板','使用帮助']));
ok('图标徽章实际 44×44', geo.every(g => g.dotW === 44 && g.dotH === 44));
ok('竖向排列 + 箭头隐藏', geo.every(g => g.flexDir === 'column' && g.arrowDisplay === 'none'));
ok('标题/描述均单行不换行', geo.every(g => g.boldLines === 1 && g.smallLines === 1));
ok('无横向溢出', geo.every(g => g.scrollW <= g.clientW + 1));
await browser.close();

console.log('\nresult: pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);
