// v3.8.31 归档守卫：用户要求移除 Turnstile 边框/美化与底部说明文字，
// 本历史专项针对已删除功能，检测到当前版本后跳过（保留文件以便回退时复用）。
if ((await (await import('node:fs/promises')).readFile(new URL('../../worker.js', import.meta.url), 'utf8')).includes("const VERSION = '3.8.31'")) {
  console.log('SKIP: v3.8.31 已移除 Turnstile 美化/说明文字，本历史专项不适用');
  process.exit(0);
}
// v3.8.39 专项测试：按确认设计落地登录页 —— 居中对称、去「访问验证」标题与说明段、
// 占位符「请输入查看密钥（READ_TOKEN）」、头部饱满、Turnstile 自适应、底部栏与登录卡片等宽对齐。
import { webcrypto } from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire('file:///C:/Users/Administrator/.workbuddy/binaries/node/workspace/');
const { chromium } = require('playwright');
if (!globalThis.crypto) globalThis.crypto = webcrypto;
const mod = await import('../../worker.js');
const envLogin = {
  APP_NAME: 'Cloudflare Notify',
  NOTIFICATIONS: { get: async () => null, put: async () => {}, list: async () => ({ keys: [], list_complete: true }) },
  SEND_TOKEN: 'test-send-token', READ_TOKEN: 'read-demo',
};
const loginHtml = await (await mod.default.fetch(new Request('https://example.com/'), envLogin)).text();
const css = (loginHtml.match(/<style[^>]*>([\s\S]*?)<\/style>/) || [])[1] || '';
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (extra ? ' → ' + extra : '')); } };

console.log('=== v3.8.39 登录页确认设计专项 ===');
ok('版本 3.8.39', loginHtml.includes('3.8.39'));
ok('占位符为「请输入查看密钥（READ_TOKEN）」', loginHtml.includes('placeholder="请输入查看密钥（READ_TOKEN）"') && loginHtml.includes("'login.token.ph': '请输入查看密钥（READ_TOKEN）'"));
ok('英文占位符同步', loginHtml.includes("'login.token.ph': 'Enter your read token (READ_TOKEN)'"));
ok('隐藏 access-verification 标题与说明段', /\.login-title \{ display: none; \}/.test(css) && /\.login-lead \{ display: none; \}/.test(css));
ok('DOM 保留标题与说明段文案（业务结构不变）', loginHtml.includes('data-i18n="login.title"') && loginHtml.includes('data-i18n="login.lead"'));
ok('纯色浅灰背景无渐变', css.includes('background: var(--lg-bg);') && !/body\.login-body \{[\s\S]{0,700}linear-gradient/.test(css));
ok('底部栏收窄到与登录卡片等宽 420px', /\.login-card \{[\s\S]{0,120}max-width: 420px;/.test(css) && /body\.login-body \.site-foot \{[\s\S]{0,160}max-width: 420px;/.test(css));
ok('Turnstile 纯白淡边单层圆角框 + 成功覆盖层', css.includes('position: relative; z-index: 0; isolation: isolate;') && css.includes('width: 100%; box-sizing: border-box; height: 65px;') && css.includes('padding: 0;') && css.includes('display: block; overflow: hidden;') && /\.login-card \.ts-widget iframe \{[\s\S]{0,240}width: calc\(100% \+ 8px\) !important;[\s\S]{0,160}margin: -4px 0 0 -4px !important;/.test(css) && css.includes('.login-card .ts-widget.is-done .ts-done { display: flex; }'));

const browser = await chromium.launch();
function injectTurnstile(dark) {
  const fg = dark ? '#F5F5F7' : '#1D1D1F';
  const sub = dark ? '#98989D' : '#6E6E73';
  const box = dark ? '#3A3A3C' : '#FFFFFF';
  const bd = dark ? '#545456' : '#C7C7CC';
  const widget = document.createElement('div');
  widget.className = 'ts-widget';
  widget.innerHTML =
    '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;min-height:44px;padding:0 2px">' +
      '<div style="display:flex;align-items:center;gap:10px;min-width:0">' +
        '<div style="width:24px;height:24px;flex:none;border:2px solid ' + bd + ';border-radius:4px;background:' + box + ';box-sizing:border-box"></div>' +
        '<span style="font-size:13px;color:' + fg + ';white-space:nowrap">验证您是真人</span>' +
      '</div>' +
      '<div style="display:flex;align-items:center;gap:5px;color:' + sub + ';font-size:10px;white-space:nowrap">' +
        '<span>Cloudflare</span>' +
      '</div>' +
    '</div>';
  document.getElementById('loginForm').insertBefore(widget, document.getElementById('btnLogin'));
}
for (const [w, h, dark] of [[1280, 900, false], [430, 900, false], [390, 844, false], [390, 844, true], [360, 780, false]]) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, colorScheme: dark ? 'dark' : 'light' });
  await page.route('**/*', r => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: loginHtml }));
  await page.goto('https://example.com/');
  await page.waitForTimeout(300);
  await page.evaluate(injectTurnstile, dark);
  const geo = await page.evaluate(() => {
    const r = s => { const e = document.querySelector(s); const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, right: b.right, bottom: b.bottom }; };
    const inp = document.getElementById('loginToken');
    return {
      scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth,
      card: r('.login-card'), foot: r('.site-foot .foot-card'), inp: r('#loginToken'),
      ts: r('.ts-widget'), btn: r('#btnLogin'), ph: inp.getAttribute('placeholder'),
      phFull: inp.scrollWidth >= inp.clientWidth,
      titleHidden: getComputedStyle(document.querySelector('.login-title')).display === 'none',
      leadHidden: getComputedStyle(document.querySelector('.login-lead')).display === 'none',
    };
  });
  const tag = `${w}x${h}${dark ? ' dark' : ''}`;
  ok(`${tag} 无横向滚动`, geo.scrollW <= geo.clientW + 1, `scrollW=${geo.scrollW} clientW=${geo.clientW}`);
  ok(`${tag} 标题与说明段隐藏`, geo.titleHidden && geo.leadHidden);
  ok(`${tag} 占位符完整`, geo.ph === '请输入查看密钥（READ_TOKEN）');
  ok(`${tag} 底部栏与卡片等宽`, Math.abs(geo.foot.w - geo.card.w) <= 1, `foot=${geo.foot.w} card=${geo.card.w}`);
  ok(`${tag} Turnstile 与输入框等宽`, Math.abs(geo.ts.w - geo.inp.w) <= 1, `ts=${geo.ts.w} inp=${geo.inp.w}`);
  ok(`${tag} Turnstile 高度自适应不过高`, geo.ts.h > 40 && geo.ts.h < 110, `tsH=${geo.ts.h}`);
  ok(`${tag} 组件纵向顺序 输入框→验证→按钮`, geo.inp.bottom <= geo.ts.y + 1 && geo.ts.bottom <= geo.btn.y + 1);
  await page.close();
}
await browser.close();
console.log(`\n结果：pass=${pass} fail=${fail}`);
if (fail) process.exit(1);
