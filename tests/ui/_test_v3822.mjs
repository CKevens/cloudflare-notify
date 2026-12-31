// v3.8.31 归档守卫：用户要求移除 Turnstile 边框/美化与底部说明文字，
// 本历史专项针对已删除功能，检测到当前版本后跳过（保留文件以便回退时复用）。
if ((await (await import('node:fs/promises')).readFile(new URL('../../worker.js', import.meta.url), 'utf8')).includes("const VERSION = '3.8.31'")) {
  console.log('SKIP: v3.8.31 已移除 Turnstile 美化/说明文字，本历史专项不适用');
  process.exit(0);
}
// v3.8.22/v3.8.31 专项测试：Turnstile 纯白淡边单层圆角框 + 成功覆盖层。
// v3.8.31：回归纯白淡边单层框（去负偏移），成功回调后用同款纯白淡边覆盖层接管成功态视觉，
// 消除 Cloudflare 成功态 iframe 内部灰底灰边（跨域无法改色）。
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

console.log('=== v3.8.31 Turnstile 纯白淡边单层框 + 成功覆盖层专项 ===');
ok('版本 3.8.31', loginHtml.includes('3.8.31'));
ok('容器去内边距', /\.login-card \.ts-widget \{[\s\S]{0,180}padding: 0;/.test(css));
ok('容器 overflow:hidden 裁角', /\.login-card \.ts-widget \{[\s\S]{0,220}display: block; overflow: hidden;/.test(css));
ok('容器定高 65px', /\.login-card \.ts-widget \{[\s\S]{0,140}height: 65px;/.test(css));
ok('容器圆角使用 --lg-radius-ctrl', /\.login-card \.ts-widget \{[\s\S]{0,320}border-radius: var\(--lg-radius-ctrl\);/.test(css));
ok('容器底色与卡片融合令牌', css.includes('--lg-ts-bg: #FFFFFF;') && /\.login-card \.ts-widget \{[\s\S]{0,320}background: var\(--lg-ts-bg\);/.test(css));
ok('iframe 四向扩 4px 负偏移裁掉内部 1px 黑边', /\.login-card \.ts-widget iframe \{[\s\S]{0,140}width: calc\(100% \+ 8px\) !important;[\s\S]{0,160}height: calc\(65px \+ 8px\) !important;[\s\S]{0,120}margin: -4px 0 0 -4px !important;/.test(css));
ok('覆盖层默认 display:none + 绝对定位铺满', /\.login-card \.ts-widget \.ts-done \{[\s\S]{0,200}display: none; position: absolute; inset: 0;/.test(css));
ok('is-done 时显示覆盖层并隐藏 iframe', css.includes('.login-card .ts-widget.is-done .ts-done { display: flex; }') && css.includes('.login-card .ts-widget.is-done iframe { visibility: hidden; }'));
ok('覆盖层含「成功！」与 Cloudflare 标识', loginHtml.includes('成功！') && loginHtml.includes('CLOUDFLARE<br>隐私 · 条款') && loginHtml.includes('ts-done-check'));
const src = await (await import('node:fs/promises')).readFile(new URL('../../worker.js', import.meta.url), 'utf8');
ok('Turnstile 渲染参数保持 flexible 不变（业务零改动）', src.includes('size: "flexible"') && src.includes('window.turnstile.render(box, {'));
ok('回调切换 is-done + reset 清除 is-done', src.includes('mark(true)') && src.includes('mark(false)') && src.includes('b.classList.remove("is-done")'));

// 真实几何校验：桌面/移动/深色，覆盖层铺满与输入框等宽
const browser = await chromium.launch();
for (const [w, h, dark, withErr] of [[1280, 900, false, false], [390, 844, false, false], [390, 844, false, true], [1280, 900, true, false]]) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, colorScheme: dark ? 'dark' : 'light' });
  await page.route('**/*', r => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: loginHtml }));
  await page.goto('https://example.com/');
  await page.waitForTimeout(300);
  await page.evaluate(() => document.getElementById('tsWidget').classList.add('is-done'));
  const geo = await page.evaluate(() => {
    const r = s => { const e = document.querySelector(s); const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, right: b.right, bottom: b.bottom }; };
    const cs = getComputedStyle(document.querySelector('.ts-widget'));
    return {
      scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth,
      inp: r('#loginToken'), ts: r('.ts-widget'), done: r('.ts-done'), btn: r('#btnLogin'),
      pad: cs.padding, overflow: cs.overflow, radius: cs.borderRadius,
    };
  });
  const tag = `${w}x${h}${dark ? ' dark' : ''}${withErr ? ' err' : ''}`;
  ok(`${tag} 无横向滚动`, geo.scrollW <= geo.clientW + 1, `scrollW=${geo.scrollW} clientW=${geo.clientW}`);
  ok(`${tag} 容器零内边距 + overflow:hidden + 12px 圆弧`, geo.pad === '0px' && geo.overflow === 'hidden' && geo.radius === '12px');
  ok(`${tag} 覆盖层铺满容器`, Math.abs(geo.done.w - geo.ts.w) <= 2 && Math.abs(geo.done.h - geo.ts.h) <= 2, `done=${geo.done.w.toFixed(1)}x${geo.done.h.toFixed(1)} ts=${geo.ts.w.toFixed(1)}x${geo.ts.h.toFixed(1)}`);
  ok(`${tag} 验证框与输入框等宽`, Math.abs(geo.ts.w - geo.inp.w) <= 1, `ts=${geo.ts.w} inp=${geo.inp.w}`);
  ok(`${tag} 纵向顺序 输入框→验证→按钮`, geo.inp.bottom <= geo.ts.y + 1 && geo.ts.bottom <= geo.btn.y + 1);
  await page.close();
}
await browser.close();
console.log(`\n结果：pass=${pass} fail=${fail}`);
if (fail) process.exit(1);
