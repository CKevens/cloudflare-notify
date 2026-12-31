// v3.8.22 专项测试：Turnstile 铺满预设浅灰背景框、四角与背景框同圆弧角。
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

console.log('=== v3.8.22 Turnstile 铺满 + 同圆弧角专项 ===');
ok('版本 3.8.22', loginHtml.includes('3.8.22'));
ok('容器去内边距', /\.login-card \.ts-widget \{[\s\S]{0,180}padding: 0;/.test(css));
ok('容器 overflow:hidden 裁角', /\.login-card \.ts-widget \{[\s\S]{0,220}display: block; overflow: hidden;/.test(css));
ok('容器圆角使用 --lg-radius-ctrl', /\.login-card \.ts-widget \{[\s\S]{0,320}border-radius: var\(--lg-radius-ctrl\);/.test(css));
ok('iframe 铺满容器宽度', /\.login-card \.ts-widget iframe \{[\s\S]{0,140}width: 100% !important; max-width: 100% !important;/.test(css));
ok('iframe 高度 65px 无边框无外边距', /\.login-card \.ts-widget iframe \{[\s\S]{0,220}min-height: 65px; height: 65px; border: 0 !important; margin: 0 !important;/.test(css));
ok('iframe 圆角与背景框一致', /\.login-card \.ts-widget iframe \{[\s\S]{0,280}border-radius: var\(--lg-radius-ctrl\) !important;/.test(css));
const src = await (await import('node:fs/promises')).readFile(new URL('../../worker.js', import.meta.url), 'utf8');
ok('Turnstile 渲染参数保持 flexible 不变（业务零改动）', src.includes('size: "flexible"') && src.includes('window.turnstile.render(box, {'));

// 模拟真实 Cloudflare Turnstile flexible iframe（铺满且带同圆弧角）
function injectTurnstile(dark) {
  const fg = dark ? '#F5F5F7' : '#1D1D1F';
  const sub = dark ? '#98989D' : '#6E6E73';
  const box = dark ? '#3A3A3C' : '#FFFFFF';
  const bd = dark ? '#545456' : '#C7C7CC';
  const widget = document.createElement('div');
  widget.className = 'ts-widget';
  widget.id = 'tsWidget';
  widget.innerHTML =
    '<div class="ts-inner" style="display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;height:65px;padding:0 14px;background:' + box + ';border:1px solid ' + bd + ';box-sizing:border-box;border-radius:12px">' +
      '<div style="display:flex;align-items:center;gap:12px;min-width:0">' +
        '<div style="width:24px;height:24px;flex:none;border:2px solid ' + bd + ';border-radius:3px;background:' + box + ';box-sizing:border-box"></div>' +
        '<span style="font-size:13.5px;color:' + fg + ';white-space:nowrap">请验证您是真人</span>' +
      '</div>' +
      '<div style="display:flex;flex-direction:column;align-items:center;gap:1px;color:' + sub + ';white-space:nowrap">' +
        '<span style="font-size:7.5px;font-weight:700;letter-spacing:.6px;color:' + sub + '">CLOUDFLARE</span>' +
        '<span style="font-size:6.5px;color:' + sub + '">隐私 · 条款</span>' +
      '</div>' +
    '</div>';
  document.getElementById('loginForm').insertBefore(widget, document.getElementById('btnLogin'));
}

const browser = await chromium.launch();
for (const [w, h, dark, withErr] of [[1280, 900, false, false], [390, 844, false, false], [390, 844, false, true], [1280, 900, true, false]]) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, colorScheme: dark ? 'dark' : 'light' });
  await page.route('**/*', r => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: loginHtml }));
  await page.goto('https://example.com/');
  await page.waitForTimeout(300);
  await page.evaluate(injectTurnstile, dark);
  if (withErr) await page.evaluate(() => {
    const box = document.getElementById('loginErr');
    box.querySelector('.msg').textContent = '验证超时，请重新验证';
    box.classList.add('show');
  });
  const geo = await page.evaluate(() => {
    const r = s => { const e = document.querySelector(s); const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, right: b.right, bottom: b.bottom }; };
    const cs = getComputedStyle(document.querySelector('.ts-widget'));
    const inp = document.getElementById('loginToken');
    return {
      scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth,
      inp: r('#loginToken'), ts: r('.ts-widget'), inner: r('.ts-inner'), btn: r('#btnLogin'),
      pad: cs.padding, overflow: cs.overflow, radius: cs.borderRadius,
      innerRadius: getComputedStyle(document.querySelector('.ts-inner')).borderRadius,
    };
  });
  const tag = `${w}x${h}${dark ? ' dark' : ''}${withErr ? ' err' : ''}`;
  ok(`${tag} 无横向滚动`, geo.scrollW <= geo.clientW + 1, `scrollW=${geo.scrollW} clientW=${geo.clientW}`);
  ok(`${tag} 容器零内边距 + overflow:hidden`, geo.pad === '0px' && geo.overflow === 'hidden', `pad=${geo.pad} overflow=${geo.overflow}`);
  ok(`${tag} 容器与内部组件圆弧角一致`, geo.radius === geo.innerRadius, `ts=${geo.radius} inner=${geo.innerRadius}`);
  ok(`${tag} 内部组件铺满容器（无四周留白）`, Math.abs(geo.inner.w - geo.ts.w) <= 2 && Math.abs(geo.inner.h - geo.ts.h) <= 2, `inner=${geo.inner.w}x${geo.inner.h} ts=${geo.ts.w}x${geo.ts.h}`);
  ok(`${tag} 验证框与输入框等宽`, Math.abs(geo.ts.w - geo.inp.w) <= 1, `ts=${geo.ts.w} inp=${geo.inp.w}`);
  ok(`${tag} 纵向顺序 输入框→验证→按钮`, geo.inp.bottom <= geo.ts.y + 1 && geo.ts.bottom <= geo.btn.y + 1);
  await page.close();
}
await browser.close();
console.log(`\n结果：pass=${pass} fail=${fail}`);
if (fail) process.exit(1);
