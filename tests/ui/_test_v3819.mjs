// v3.8.19 专项测试：移动端登录页徽标与标题不挤压/不重叠，徽章独占一行保留胶囊宽度。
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

console.log('=== v3.8.19 移动端登录页徽标与标题专项 ===');
ok('版本 3.8.19', loginHtml.includes('3.8.19'));
ok('窄屏品牌行改为 flex-wrap', css.includes('.login-card .brand { gap: 9px; flex-wrap: wrap; margin-bottom: 24px; }'));
ok('窄屏 brand-text 占满 logo 右侧', css.includes('.login-card .brand .brand-text { flex: 1 1 calc(100% - 49px); }'));
ok('窄屏徽章保留胶囊宽度', css.includes('.login-badge { flex: 0 0 auto; margin: 3px 0 0; font-size: 11px; padding: 3px 8px; }'));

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
for (const width of [430, 390, 375, 360]) {
  const m = await measure(width);
  ok(`${width}px 标题完整显示不裁切 (${m.h1Scroll}<=${m.h1Client})`, m.h1Scroll <= m.h1Client + 1);
  ok(`${width}px 徽章与标题分行不重叠`, m.badge.y >= m.h1.bottom);
  ok(`${width}px 徽章保持胶囊宽度 (${Math.round(m.badge.w)}px)`, m.badge.w < 200);
  ok(`${width}px 徽章与 logo 左对齐`, Math.abs(m.badge.x - m.logo.x) <= 1);
}
// 桌面端保持原样：徽章与标题同处一行、位于右侧
const desk = await measure(1280);
ok('1280px 徽章仍在标题右侧同一行', desk.badge.y < desk.h1.bottom && desk.badge.x >= desk.h1.right + 8);
await browser.close();
console.log(`\n结果：pass=${pass} fail=${fail}`);
if (fail) process.exit(1);
