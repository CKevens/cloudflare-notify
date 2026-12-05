// v3.7.6 回归：手机端内页底部有 fixed 悬浮栏（刷新/展开全部/回到顶部），
// 页脚必须能滚动到悬浮栏上方完整显示，不能被遮挡。
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire('file:///C:/Users/Administrator/.workbuddy/binaries/node/workspace/');
const { chromium } = require('playwright');

const src = readFileSync(new URL('../../worker.js', import.meta.url), 'utf8');
const footer = (src.match(/const SITE_FOOTER_HTML = `([\s\S]*?)`;/) || [])[1] || '';
const css = (src.match(/const UI_CSS = `([\s\S]*?)`;/) || [])[1] || '';

let fail = 0;
const browser = await chromium.launch({ headless: true });

for (const [name, viewport] of [
  ['mobile', { width: 390, height: 844 }],
  ['small', { width: 320, height: 700 }],
]) {
  // 构造真实内页结构：可滚动内容 + 页脚 + fixed 悬浮栏
  const html = '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<style>' + css + '</style></head><body>'
    + '<div class="wrap"><div style="min-height:1100px">content</div></div>'
    + footer
    + '<div class="bottom-bar"><button>刷新</button><button>展开全部</button><button>回到顶部</button></div>'
    + '</body></html>';
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(120);
  const m = await page.evaluate(() => {
    const foot = document.querySelector('.site-foot .foot-card');
    const bar = document.querySelector('.bottom-bar');
    const pills = [...document.querySelectorAll('.site-foot .foot-pill')];
    const rect = el => el.getBoundingClientRect();
    return {
      footBottom: Math.round(rect(foot).bottom),
      barTop: Math.round(rect(bar).top),
      barBottom: Math.round(rect(bar).bottom),
      viewportH: window.innerHeight,
      pillTop: Math.round(rect(pills[0]).top),
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      bodyPadBottom: getComputedStyle(document.body).paddingBottom,
    };
  });
  // 页脚卡片整体必须在悬浮栏上沿之上，且感谢语/授权按钮可见
  const good = m.footBottom <= m.barTop + 1 && m.pillTop < m.barTop
    && m.barBottom >= m.viewportH - 1 && m.overflow === 0;
  if (!good) fail++;
  console.log(`${name}: ${good ? 'PASS' : 'FAIL'} | footBottom=${m.footBottom} barTop=${m.barTop} `
    + `pillTop=${m.pillTop} barBottom=${m.barBottom}/${m.viewportH} overflow=${m.overflow} pad=${m.bodyPadBottom}`);
  await page.screenshot({ path: `_footer_visible_v376_${name}.png`, fullPage: false });
  await page.close();
}

await browser.close();
console.log('footer visible result:', fail === 0 ? 'PASS' : 'FAIL');
process.exit(fail ? 1 : 0);
