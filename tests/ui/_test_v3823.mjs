// v3.8.23 专项测试：修复真实 Turnstile iframe 内部约 8px 留白导致未铺满背景框的问题。
// 容器底色与卡片融合（--lg-ts-bg）+ 定高 65px + overflow:hidden 裁角；
// iframe 四向扩 16px、负偏移 -8px 挤出 Cloudflare 内部留白，四角由容器 12px 圆弧统一裁切。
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

console.log('=== v3.8.23 真实 Turnstile 留白消除专项 ===');
ok('版本 3.8.23', loginHtml.includes('3.8.23'));
ok('浅色 --lg-ts-bg 与卡片同色 #FFFFFF', css.includes('--lg-ts-bg: #FFFFFF;'));
ok('深色 --lg-ts-bg 与卡片同色 #2C2C2E', css.includes('--lg-ts-bg: #2C2C2E;'));
ok('容器定高 65px + overflow:hidden + 12px 圆角', /\.login-card \.ts-widget \{[\s\S]{0,200}height: 65px;[\s\S]{0,120}display: block; overflow: hidden;[\s\S]{0,160}background: var\(--lg-ts-bg\);[\s\S]{0,80}border-radius: var\(--lg-radius-ctrl\);/.test(css));
ok('iframe 宽/高各扩 16px 抵消内部 8px 留白', /\.login-card \.ts-widget iframe \{[\s\S]{0,140}width: calc\(100% \+ 16px\) !important;[\s\S]{0,160}height: calc\(65px \+ 16px\) !important;/.test(css));
ok('iframe 负偏移 -8px 挤出留白', /\.login-card \.ts-widget iframe \{[\s\S]{0,240}margin: -8px 0 0 -8px !important;/.test(css));
ok('iframe 去边框去圆角由容器统一裁切', /\.login-card \.ts-widget iframe \{[\s\S]{0,280}border: 0 !important; border-radius: 0 !important;/.test(css));
const src = await (await import('node:fs/promises')).readFile(new URL('../../worker.js', import.meta.url), 'utf8');
ok('业务零改动：flexible 与 render 保留', src.includes('size: "flexible"') && src.includes('window.turnstile.render(box, {'));

// 模拟真实 Cloudflare Turnstile 内部 8px 留白，验证放大负偏移后卡片铺满容器
function injectTurnstile(dark, success) {
  const fg = dark ? '#F5F5F7' : '#1D1D1F';
  const sub = dark ? '#98989D' : '#6E6E73';
  const card = dark ? '#2C2C2E' : '#FFFFFF';
  const bd = dark ? '#545456' : '#C7C7CC';
  const widget = document.createElement('div');
  widget.className = 'ts-widget';
  widget.id = 'tsWidget';
  const sim = document.createElement('div');
  sim.className = 'ts-inner';
  sim.innerHTML =
    '<div style="width:100%;height:100%;padding:8px;box-sizing:border-box;background:transparent">' +
      '<div class="ts-card" style="display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;height:100%;padding:0 14px;background:' + card + ';border:1px solid ' + bd + ';box-sizing:border-box;border-radius:10px">' +
        '<div style="display:flex;align-items:center;gap:12px;min-width:0">' +
          (success
            ? '<div style="width:28px;height:28px;flex:none;border-radius:50%;background:#34C759;display:flex;align-items:center;justify-content:center"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13l4 4L19 7"/></svg></div><span style="font-size:14px;font-weight:600;color:' + fg + ';white-space:nowrap">成功！</span>'
            : '<div style="width:24px;height:24px;flex:none;border:2px solid ' + bd + ';border-radius:3px;background:' + card + ';box-sizing:border-box"></div><span style="font-size:13.5px;color:' + fg + ';white-space:nowrap">请验证您是真人</span>') +
        '</div>' +
        '<div style="display:flex;flex-direction:column;align-items:center;gap:1px;color:' + sub + ';white-space:nowrap">' +
          '<svg width="34" height="22" viewBox="0 0 64 40" aria-hidden="true"><path d="M18 32h28a9 9 0 0 0 1.2-17.9A13 13 0 0 0 22.5 12 9.5 9.5 0 0 0 18 32z" fill="#F6821F"/><path d="M15 26h14a6 6 0 0 0 .6-12 8.5 8.5 0 0 0-16.2 2.3A6 6 0 0 0 15 26z" fill="#FBBF24"/></svg>' +
          '<span style="font-size:7.5px;font-weight:700;letter-spacing:.6px;color:' + sub + '">CLOUDFLARE</span>' +
          '<span style="font-size:6.5px;color:' + sub + '">隐私 · 条款</span>' +
        '</div>' +
      '</div>' +
    '</div>';
  widget.appendChild(sim);
  document.getElementById('loginForm').insertBefore(widget, document.getElementById('btnLogin'));
}

const syncCss = `<style>.login-card .ts-widget .ts-inner {` +
  `display:block;width:calc(100% + 16px) !important;min-width:0 !important;max-width:none !important;` +
  `height:calc(65px + 16px) !important;min-height:0 !important;margin:-8px 0 0 -8px !important;` +
  `border:0 !important;border-radius:0 !important;box-sizing:border-box;}</style>`;
const pageHtml = loginHtml.replace('</head>', syncCss + '\n</head>');

const browser = await chromium.launch();
for (const [w, h, dark, success] of [[1280, 900, false, true], [390, 844, false, true], [390, 844, false, false], [1280, 900, true, false], [360, 780, false, true]]) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, colorScheme: dark ? 'dark' : 'light' });
  await page.route('**/*', r => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: pageHtml }));
  await page.goto('https://example.com/');
  await page.waitForTimeout(300);
  await page.evaluate(injectTurnstile, [dark, success]);
  const geo = await page.evaluate(() => {
    const r = s => { const e = document.querySelector(s); const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
    return {
      scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth,
      inp: r('#loginToken'), ts: r('.ts-widget'), card: r('.ts-card'),
    };
  });
  const tag = `${w}x${h}${dark ? ' dark' : ''}${success ? ' success' : ''}`;
  ok(`${tag} 无横向滚动`, geo.scrollW <= geo.clientW + 1);
  ok(`${tag} 卡片铺满容器（留白已消除）`, Math.abs(geo.card.w - geo.ts.w) <= 2 && Math.abs(geo.card.h - geo.ts.h) <= 2,
    `card=${geo.card.w.toFixed(1)}x${geo.card.h.toFixed(1)} ts=${geo.ts.w.toFixed(1)}x${geo.ts.h.toFixed(1)}`);
  ok(`${tag} 与输入框等宽对齐`, Math.abs(geo.ts.w - geo.inp.w) <= 1);
  await page.close();
}
await browser.close();
console.log(`\n结果：pass=${pass} fail=${fail}`);
if (fail) process.exit(1);
