// v3.8.19 专项测试（v3.8.45 Apple/macOS 重构后适配）：移动端登录页徽标与标题不挤压/不重叠，徽章独占一行保留胶囊宽度。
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
const ok = (name, cond) => { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name); } };

console.log('=== 登录页徽标与标题不挤压专项 ===');
ok('版本 3.8.45', loginHtml.includes('3.8.45'));
ok('品牌区居中纵向排列', /\.login-card \.brand \{[\s\S]{0,160}flex-direction: column; align-items: center;/.test(css));
ok('brand-text 居中', /\.login-card \.brand \.brand-text \{ flex: 0 0 auto; min-width: 0; text-align: center; \}/.test(css));
ok('徽章保留胶囊宽度并独立成行', css.includes('.login-badge {'));

const browser = await chromium.launch();
async function measure(width) {
  const page = await browser.newPage({ viewport: { width, height: 844 } });
  await page.route('**/*', r => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: loginHtml }));
  await page.goto('https://example.com/');
  await page.waitForTimeout(200);
  const info = await page.evaluate(() => {
    const b = el => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom }; };
    const brand = document.querySelector('.login-card .brand');
    const h1 = brand.querySelector('h1');
    const badge = brand.querySelector('.login-badge');
    return { logo: b(brand.querySelector('.logo')), h1: b(h1), h1Scroll: h1.scrollWidth, h1Client: h1.clientWidth, badge: b(badge) };
  });
  await page.close();
  return info;
}
for (const width of [1280, 430, 390, 375, 360]) {
  const m = await measure(width);
  ok(`${width}px 标题完整显示不裁切 (${m.h1Scroll}<=${m.h1Client})`, m.h1Scroll <= m.h1Client + 1);
  ok(`${width}px 徽章与标题分行不重叠`, m.badge.y >= m.h1.bottom);
  ok(`${width}px 徽章保持胶囊宽度 (${Math.round(m.badge.w)}px)`, m.badge.w < 200);
  ok(`${width}px 徽章与 logo 居中对齐`, Math.abs((m.badge.x + m.badge.w / 2) - (m.logo.x + m.logo.w / 2)) <= 1);
}
await browser.close();
console.log(`\n结果：pass=${pass} fail=${fail}`);
if (fail) process.exit(1);
