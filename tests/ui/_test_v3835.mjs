// v3.8.42 专项测试：最近通知 Apple UI 图标卡
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire('file:///C:/Users/Administrator/.workbuddy/binaries/node/workspace/');
const { chromium } = require('playwright');
if (!globalThis.crypto) globalThis.crypto = webcrypto;

const src = readFileSync(new URL('../../worker.js', import.meta.url), 'utf8');
const css = src;
let pass = 0, fail = 0;
function ok(name, cond) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name); }
}
console.log('=== v3.8.42 最近通知 Apple UI ===');
ok('版本 3.8.42', src.includes("const VERSION = '3.8.42';"));
ok('sourceColor 来源配色映射函数', /function sourceColor\(src\) \{/.test(src)
  && src.includes("vohive2: '#007AFF', cron: '#FF9500', serverchan: '#AF52DE', api: '#34C759', feishu: '#5AC8FA'"));
ok('render 给消息卡注入 --mc 变量与 msg-ico 徽章',
  src.includes("var mc = sourceColor(m.source || 'api');")
  && src.includes("\" style=\"--mc:' + mc + '\" data-id=\"'")
  && src.includes('<span class="msg-ico"></span>'));
ok('计数 badge 有数据时高亮 on',
  src.includes("$('count').className = 'count' + (filtered.length ? ' on' : '');"));
ok('图标徽章 26×26 圆角 8px + 白色小方块 + 柔光阴影',
  css.includes('#sec-list .msg-ico {')
  && css.includes('width: 26px; height: 26px; flex: none; border-radius: 8px;')
  && css.includes('#sec-list .msg-ico::after {')
  && css.includes('color-mix(in srgb, var(--mc, var(--primary)) 30%, transparent)'));
ok('来源标签与图标徽章同色（--mc）',
  css.includes('background: color-mix(in srgb, var(--mc, var(--primary)) 12%, transparent);')
  && css.includes('color: var(--mc, var(--primary));'));
ok('消息卡纯色卡底 + 16px 圆角 + 柔和阴影 + hover 上浮',
  css.includes('background: var(--card-solid); border: 1px solid var(--border);')
  && css.includes('border-radius: 16px; box-shadow: 0 2px 10px rgba(0,0,0,.045);')
  && css.includes('box-shadow: 0 6px 20px rgba(0,0,0,.08); transform: translateY(-1px);'));
ok('计数胶囊 + 有数据淡绿高亮',
  css.includes('#sec-list .count {') && css.includes('#sec-list .count.on { background: rgba(52,199,89,.14); color: var(--ok); }'));
ok('操作按钮浅灰胶囊 + danger 红色',
  css.includes('#sec-list .list-actions button {') && css.includes('#sec-list .list-actions button.danger { color: var(--danger); }'));
ok('搜索框圆角浅灰底 + 蓝色聚焦环',
  css.includes('#sec-list .search-box input:focus { background: var(--card-solid); border-color: var(--primary); box-shadow: 0 0 0 3px rgba(0,122,255,.14); }'));
ok('chips 与分页控件浅灰底胶囊化',
  css.includes('#sec-list .chip.active { color: #fff; background: var(--primary); border-color: var(--primary); }')
  && css.includes('#sec-list .pager {') && css.includes('background: var(--fill); border: 0; border-radius: 12px;'));
ok('箭头披露样式 + 展开旋转 90deg',
  css.includes('#sec-list .msg-chevron {') && css.includes('#sec-list .msg.open .msg-chevron { transform: rotate(90deg);'));
ok('隐藏旧 m-hint 文字', css.includes('#sec-list .msg .m-hint { display: none; }'));
ok('移动端标题独占一行 + 来源/时间同一行',
  css.includes('@media (max-width: 600px) {')
  && css.includes('#sec-list .msg .m-title { flex: 1 1 100%; font-size: 13.5px; }')
  && css.includes('#sec-list .msg .m-time { order: 3; margin-left: auto; }'));

// 真实浏览器几何与配色断言
const mod = await import('../../worker.js');
const envMain = {
  APP_NAME: 'Cloudflare Notify',
  NOTIFICATIONS: { get: async () => null, put: async () => {}, list: async () => ({ keys: [], list_complete: true }) },
  SEND_TOKEN: 'test-send-token', READ_TOKEN: '',
};
const html = await (await mod.default.fetch(new Request('https://example.com/'), envMain)).text();
const now = Date.now();
const msgs = [
  { id: 'a1', title: '服务器磁盘告警', source: 'vohive2', timestamp: now - 60000, content: '磁盘告警内容' },
  { id: 'a2', title: '定时备份完成', source: 'cron', timestamp: now - 120000, content: '备份完成内容' },
];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
await page.route('**/*', r => {
  const u = r.request().url();
  if (u === 'https://example.com/' || u === 'https://example.com')
    return r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
  if (u.includes('/api/messages')) return r.fulfill({ status: 200, contentType: 'application/json',
    body: JSON.stringify({ ok: true, messages: msgs, total: 2, version: '3.8.42', settings: null }) });
  return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true,"total":2,"version":"3.8.42"}' });
});
await page.goto('https://example.com/');
await page.waitForTimeout(800);
const geo = await page.evaluate(() => {
  const cards = [...document.querySelectorAll('#list .msg')];
  const first = cards[0];
  const ico = first.querySelector('.msg-ico');
  const srcTag = first.querySelector('.m-source');
  const chevron = first.querySelector('.msg-chevron');
  const cnt = document.getElementById('count');
  return {
    count: cards.length,
    ico: ico ? { w: ico.getBoundingClientRect().width, h: ico.getBoundingClientRect().height,
      bg: getComputedStyle(ico).backgroundColor, radius: getComputedStyle(ico).borderRadius } : null,
    srcColor: srcTag ? getComputedStyle(srcTag).color : null,
    chevronOrder: chevron ? getComputedStyle(chevron).order : null,
    mainOrder: getComputedStyle(first.querySelector('.msg-main')).order,
    cardRadius: getComputedStyle(first).borderRadius,
    mcVar: first.style.getPropertyValue('--mc'),
    countOn: cnt.className.includes('on'),
  };
});
ok('浏览器渲染 2 条消息卡', geo.count === 2);
ok('图标徽章 26×26 且圆角 8px', geo.ico && Math.round(geo.ico.w) === 26 && Math.round(geo.ico.h) === 26 && geo.ico.radius === '8px');
ok('vohive2 图标徽章蓝色 #007AFF', geo.ico && geo.ico.bg === 'rgb(0, 122, 255)');
ok('来源标签与图标徽章同色 #007AFF', geo.srcColor === 'rgb(0, 122, 255)');
ok('消息卡 16px 圆角', geo.cardRadius === '16px');
ok('箭头排在 main 之后（order 3 > 2）', geo.chevronOrder === '3' && geo.mainOrder === '2');
ok('--mc 变量注入正确', geo.mcVar === '#007AFF');
ok('计数 badge 有数据高亮', geo.countOn);
await browser.close();

console.log(`结果：pass=${pass} fail=${fail}`);
if (fail) process.exit(1);
