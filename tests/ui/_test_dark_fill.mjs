// 手动切换暗色主题（data-theme="dark"，系统仍为浅色）时 --fill 相关卡片是否跟随变暗
import { webcrypto } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire('file:///C:/Users/Administrator/.workbuddy/binaries/node/workspace/');
const { chromium } = require('playwright');
if (!globalThis.crypto) globalThis.crypto = webcrypto;
const mod = await import('../../worker.js');
const envMain = {
  APP_NAME: 'Cloudflare Notify',
  NOTIFICATIONS: { get: async () => null, put: async () => {}, list: async () => ({ keys: [], list_complete: true }) },
  SEND_TOKEN: 'test-send-token', READ_TOKEN: '',
};
const html = await (await mod.default.fetch(new Request('https://example.com/'), envMain)).text();

let pass = 0, fail = 0;
function ok(cond, label) { if (cond) { pass++; console.log('  PASS', label); } else { fail++; console.log('  FAIL', label); } }

// 解析 rgb() 字符串的亮度，判断是否达到暗色阈值
function isDarkBg(css) {
  const m = css.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  if (!m) return false;
  const [r, g, b] = [ +m[1], +m[2], +m[3] ];
  return (r * 0.299 + g * 0.587 + b * 0.114) < 80;
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, colorScheme: 'light', deviceScaleFactor: 2 });
await page.route('**/*', r => {
  const u = r.request().url();
  if (u === 'https://example.com/' || u === 'https://example.com')
    return r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
  return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true,"messages":[],"total":0,"settings":null,"version":"3.8.45","adminMode":false}' });
});
await page.goto('https://example.com/');
await page.waitForTimeout(400);
// 关键：系统浅色，仅手动切到暗色主题（复现用户场景）
await page.evaluate(() => {
  document.documentElement.setAttribute('data-theme', 'dark');
  // 初始 chips 只有 active 的「全部」，注入一个非 active 标签覆盖其样式
  const c = document.querySelector('#sec-list .chips');
  if (c) { const b = document.createElement('button'); b.className = 'chip'; b.textContent = 'vohive2'; c.appendChild(b); }
});
await page.waitForTimeout(500); // 等待 background transition 完成

const fillVar = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--fill').trim());
console.log('手动暗色 --fill =', fillVar);
ok(fillVar === '#1C1C1E', '暗色 --fill 令牌为 #1C1C1E');

const targets = [
  ['#sec-team .member-form', '团队成员表单卡'],
  ['#sec-team > .hint', '团队成员提示条'],
  ['#sec-stats .stat-block', '统计看板来源/渠道块'],
  ['#sec-list .search-box input', '最近通知搜索框'],
  ['#sec-list .list-actions button', '最近通知操作按钮'],
  ['#sec-list .chip:not(.active)', '最近通知筛选标签'],
  ['#sec-list .pager', '最近通知分页条'],
];
for (const [sel, label] of targets) {
  const bg = await page.evaluate(s => {
    const el = document.querySelector(s);
    return el ? getComputedStyle(el).backgroundColor : 'NONE';
  }, sel);
  console.log(' ', label, sel, '=>', bg);
  ok(bg !== 'NONE' && isDarkBg(bg), label + ' 暗色背景');
}

// 反向场景：系统暗色，手动强制浅色，--fill 也应为浅色
await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
const fillLight = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--fill').trim());
console.log('手动浅色 --fill =', fillLight);
ok(fillLight === '#F2F2F7', '手动浅色 --fill 令牌为 #F2F2F7');

// 出图：三处板块在手动暗色下的效果
await page.evaluate(() => {
  document.documentElement.setAttribute('data-theme', 'dark');
  document.body.classList.add('team-mode');
  for (const s of ['#sec-team', '#sec-stats', '#sec-list']) {
    const el = document.querySelector(s);
    if (el) el.style.display = 'block';
  }
  const bar = document.querySelector('.bottom-bar');
  if (bar) bar.style.display = 'none';
});
await page.waitForTimeout(400);
const shotDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'screenshots');
for (const [sec, file] of [['#sec-team', '_dark_fill_team.png'], ['#sec-stats', '_dark_fill_stats.png'], ['#sec-list', '_dark_fill_list.png']]) {
  await page.locator(sec).first().screenshot({ path: path.join(shotDir, file) });
}
await browser.close();
console.log(`\n结果: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
