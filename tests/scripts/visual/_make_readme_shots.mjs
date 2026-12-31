// 生成 README 用的正式截图（v3.0.0）：主界面折叠/展开、登录页桌面/手机。
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire('file:///C:/Users/Administrator/.workbuddy/binaries/node/workspace/');
const { chromium } = require('playwright');

const DIR = path.dirname(new URL(import.meta.url).pathname.replace(/^\//, ''));
const OUT = path.join(DIR, 'docs');
const VERSION = (fs.readFileSync(path.join(DIR, 'worker.js'), 'utf8').match(/const VERSION\s*=\s*'([^']+)'/) || [])[1] || '2.7.0';

// 脱敏自检：README 公开可见，快照不得含真实域名 / 邮箱 / 长伪密钥。
const SECRETS = [
  /588816\.xyz/,
  /P4x1s@proton\.me/i,
  /CKevens@proton\.me/i,
  /a3f9c2e18b7d4051/,
];
for (const f of ['_shot_latest_collapsed.html', '_shot_latest_expanded.html', '_shot_login_v30.html']) {
  const text = fs.readFileSync(path.join(DIR, f), 'utf8');
  const hit = SECRETS.find((re) => re.test(text));
  if (hit) {
    console.error('[脱敏失败] ' + f + ' 含敏感信息: ' + hit);
    process.exit(1);
  }
}
console.log('[脱敏自检] 通过：快照无真实域名 / 邮箱 / 伪密钥');

async function shot(page, src, name, w, h, focusSelector) {
  const abs = path.join(DIR, src).replace(/\\/g, '/');
  await page.setViewportSize({ width: w, height: h });
  await page.goto('file:///' + abs, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts && document.fonts.ready);
  if (focusSelector) {
    // 消息列表在折叠卡片下方，需滚动到目标元素才能截到展开/列表内容
    await page.locator(focusSelector).first().scrollIntoViewIfNeeded();
    await page.evaluate((sel) => {
      const el = document.querySelector(sel);
      if (el) window.scrollBy(0, -60); // 顶部留白，避免贴边
    }, focusSelector);
  }
  await page.waitForTimeout(300);
  const out = path.join(OUT, name);
  await page.screenshot({ path: out });
  console.log('  ' + name + '  ' + w + 'x' + h + '  ' + fs.statSync(out).size + ' bytes');
}

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ deviceScaleFactor: 2 });
const page = await ctx.newPage();

// 主界面：首屏卡片、完整卡片总览、展开态（消息详情）
await shot(page, '_shot_latest_collapsed.html', 'screenshot-notifications.png', 1280, 980);
await shot(page, '_shot_latest_collapsed.html', 'screenshot-cards-full.png', 1280, 1600);
await shot(page, '_shot_latest_expanded.html', 'screenshot-expanded.png', 1280, 980, '.msg.open');
// 登录页：桌面 / 手机
await shot(page, '_shot_login_v30.html', 'screenshot-login-desktop.png', 900, 900);
await shot(page, '_shot_login_v30.html', 'screenshot-login-mobile.png', 390, 844);

await browser.close();
console.log('README 截图已更新为 v' + VERSION + ' 真实界面');
