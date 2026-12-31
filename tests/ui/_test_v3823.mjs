// v3.8.31 归档守卫：用户要求移除 Turnstile 边框/美化与底部说明文字，
// 本历史专项针对已删除功能，检测到当前版本后跳过（保留文件以便回退时复用）。
if ((await (await import('node:fs/promises')).readFile(new URL('../../worker.js', import.meta.url), 'utf8')).includes("const VERSION = '3.8.31'")) {
  console.log('SKIP: v3.8.31 已移除 Turnstile 美化/说明文字，本历史专项不适用');
  process.exit(0);
}
// v3.8.43 专项测试：Turnstile 成功态纯白淡边覆盖层（消除 Cloudflare 灰底灰边）。
// 覆盖层底色与登录卡片融合（--lg-ts-bg）、12px 圆角由容器统一裁切；
// callback 成功后加 is-done 显示覆盖层并隐藏 iframe，expired/timeout/error/reset 移除 is-done。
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
  TURNSTILE_SITE_KEY: '1x00000000000000000000AA', TURNSTILE_SECRET_KEY: 'dummy-secret',
};
const loginHtml = await (await mod.default.fetch(new Request('https://example.com/'), envLogin)).text();
const css = (loginHtml.match(/<style[^>]*>([\s\S]*?)<\/style>/) || [])[1] || '';
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (extra ? ' → ' + extra : '')); } };

console.log('=== v3.8.43 成功态纯白淡边覆盖层专项 ===');
ok('版本 3.8.43', loginHtml.includes('3.8.43'));
ok('浅色 --lg-ts-bg 与卡片同色 #FFFFFF', css.includes('--lg-ts-bg: #FFFFFF;'));
ok('深色 --lg-ts-bg 与卡片同色 #2C2C2E', css.includes('--lg-ts-bg: #2C2C2E;'));
ok('容器定高 65px + overflow:hidden + 12px 圆角', /\.login-card \.ts-widget \{[\s\S]{0,200}height: 65px;[\s\S]{0,120}display: block; overflow: hidden;[\s\S]{0,160}background: var\(--lg-ts-bg\);[\s\S]{0,80}border-radius: var\(--lg-radius-ctrl\);/.test(css));
ok('覆盖层底色用 --lg-ts-bg + 极淡边框由容器提供', /\.login-card \.ts-widget \.ts-done \{[\s\S]{0,260}background: var\(--lg-ts-bg\);/.test(css) && /\.login-card \.ts-widget \{[\s\S]{0,320}border: 1px solid var\(--lg-card-border\);/.test(css));
ok('覆盖层含绿色对勾 SVG + 成功！+ Cloudflare 云标', loginHtml.includes('fill="#34C759"') && loginHtml.includes('成功！') && loginHtml.includes('ts-done-brand'));
const src = await (await import('node:fs/promises')).readFile(new URL('../../worker.js', import.meta.url), 'utf8');
ok('业务零改动：flexible 与 render 保留', src.includes('size: "flexible"') && src.includes('window.turnstile.render(box, {'));

// 模拟真实 Cloudflare 成功态灰底灰边 iframe，验证 is-done 覆盖层完全遮住它
const browser = await chromium.launch();
for (const [w, h, dark, success] of [[1280, 900, false, true], [390, 844, false, true], [390, 844, false, false], [1280, 900, true, true], [360, 780, false, true]]) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, colorScheme: dark ? 'dark' : 'light' });
  await page.route('**/*', r => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: loginHtml }));
  await page.goto('https://example.com/');
  await page.waitForTimeout(300);
  await page.evaluate((s) => {
    const w = document.getElementById('tsWidget');
    const ifr = document.createElement('iframe');
    ifr.style.cssText = 'width:100%;height:65px;border:0;background:#F8F8F8;';
    w.insertBefore(ifr, w.firstChild);
    if (s) w.classList.add('is-done');
  }, success);
  const geo = await page.evaluate(() => {
    const r = s => { const e = document.querySelector(s); const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
    const w = document.getElementById('tsWidget');
    const cs = getComputedStyle(w.querySelector('.ts-done'));
    const ifr = w.querySelector('iframe');
    return {
      scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth,
      inp: r('#loginToken'), ts: r('.ts-widget'), done: r('.ts-done'),
      doneDisplay: cs.display, doneBg: cs.backgroundColor,
      ifrVisibility: getComputedStyle(ifr).visibility,
    };
  });
  const tag = `${w}x${h}${dark ? ' dark' : ''}${success ? ' success' : ''}`;
  ok(`${tag} 无横向滚动`, geo.scrollW <= geo.clientW + 1);
  ok(`${tag} 覆盖层${success ? '显示且隐藏 iframe' : '隐藏且 iframe 可见'}`,
    success ? (geo.doneDisplay === 'flex' && geo.ifrVisibility === 'hidden') : (geo.doneDisplay === 'none' && geo.ifrVisibility === 'visible'),
    `display=${geo.doneDisplay} ifr=${geo.ifrVisibility}`);
  if (success) {
    ok(`${tag} 覆盖层铺满容器且与输入框等宽`, Math.abs(geo.done.w - geo.ts.w) <= 2 && Math.abs(geo.done.h - geo.ts.h) <= 2 && Math.abs(geo.ts.w - geo.inp.w) <= 1,
      `done=${geo.done.w.toFixed(1)}x${geo.done.h.toFixed(1)} ts=${geo.ts.w.toFixed(1)}x${geo.ts.h.toFixed(1)} inp=${geo.inp.w.toFixed(1)}`);
    ok(`${tag} 覆盖层底色与卡片一致`, geo.doneBg === (dark ? 'rgb(44, 44, 46)' : 'rgb(255, 255, 255)'), `bg=${geo.doneBg}`);
  }
  await page.close();
}
await browser.close();
console.log(`\n结果：pass=${pass} fail=${fail}`);
if (fail) process.exit(1);
