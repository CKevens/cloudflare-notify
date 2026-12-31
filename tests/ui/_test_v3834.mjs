// v3.8.43 专项测试：统计看板 Apple UI 图标卡
// 1) 4 个 KPI 卡片：彩色顶条 + 图标徽章 + 标签 + 30px 大号等宽数字（statCard 辅助函数）
// 2) 来源分布/渠道投递：浅灰分组卡 + 胶囊渐变进度条，修复 .fill 原 inline 无宽高缺陷
// 3) badge 胶囊化、采样脚注居中、真实浏览器几何与进度条渲染
import { webcrypto } from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire('file:///C:/Users/Administrator/.workbuddy/binaries/node/workspace/');
const { chromium } = require('playwright');
if (!globalThis.crypto) globalThis.crypto = webcrypto;
import fs from 'node:fs/promises';
const mod = await import('../../worker.js');
const src = await fs.readFile(new URL('../../worker.js', import.meta.url), 'utf8');
const envMain = {
  APP_NAME: 'Cloudflare Notify',
  NOTIFICATIONS: { get: async () => null, put: async () => {}, list: async () => ({ keys: [], list_complete: true }) },
  SEND_TOKEN: 'test-send-token', READ_TOKEN: '',
};
const html = await (await mod.default.fetch(new Request('https://example.com/'), envMain)).text();
const css = (html.match(/<style[^>]*>([\s\S]*?)<\/style>/) || [])[1] || '';
const now = Date.now();
const stats = {
  ok: true, total: 161, sampled: 161,
  daily: Array.from({ length: 14 }, (_, i) => ({
    date: new Date(now - (13 - i) * 86400000 + 8 * 3600000).toISOString().slice(0, 10),
    count: 3 + ((i * 7) % 20),
  })),
  hourly: Array.from({ length: 24 }, (_, h) => 2 + ((h * 11) % 16)),
  sources: [{ name: 'vohive2', count: 98 }, { name: 'cron', count: 40 }, { name: 'serverchan', count: 23 }],
  channels: [
    { name: '企微', rate: 96, ok: 154, fail: 7 },
    { name: '钉钉', rate: 88, ok: 44, fail: 6 },
    { name: 'Telegram', rate: 100, ok: 23, fail: 0 },
  ],
};
let pass = 0, fail = 0;
const ok = (name, cond) => { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name); } };

console.log('=== v3.8.43 统计看板 Apple UI 图标卡 ===');
ok('版本 3.8.43', src.includes("const VERSION = '3.8.43';") && html.includes('3.8.43'));

// 1) KPI 卡片结构
ok('statCard 辅助函数含彩色顶条变量与图标徽章',
  /var statCard = function \(v, k, color\)/.test(src) &&
  /'<div class="stat-card" style="--sc:' \+ color \+ '"><div class="stat-top">'/.test(src) &&
  src.includes("'<span class=\"stat-ico\"></span><div class=\"k\">' + esc(k) + '</div></div>'"));
ok('4 张卡绑定 Apple 系统色（蓝/绿/橙/紫）',
  src.includes("statCard(s.total, T('stats.total'), '#007AFF')") &&
  src.includes("statCard(s.daily.length ? s.daily[s.daily.length - 1].count : 0, T('stats.today'), '#34C759')") &&
  src.includes("statCard(s.sources.length, T('stats.sources'), '#FF9500')") &&
  src.includes("statCard(s.channels.filter(function (c) { return c.ok + c.fail > 0; }).length, T('stats.channels'), '#AF52DE')"));
ok('CSS：彩色顶条 ::before 用 --sc',
  /#sec-stats \.stat-card:not\(\.sk\)::before \{[^}]*background: var\(--sc, var\(--primary\)\);/.test(css));
ok('CSS：图标徽章 22×22 圆角 7px + ::after 白方块',
  /#sec-stats \.stat-card \.stat-ico \{[^}]*width: 22px; height: 22px;[^}]*border-radius: 7px;/.test(css) &&
  /#sec-stats \.stat-card \.stat-ico::after \{[^}]*width: 8px; height: 8px; border-radius: 2\.5px;/.test(css));
ok('CSS：30px 大号等宽数字 + 11.5px 标签',
  /#sec-stats \.stat-card \.v \{ font-size:30px; font-weight:700;[^}]*font-variant-numeric:tabular-nums;/.test(css) &&
  /#sec-stats \.stat-card \.k \{ font-size:11\.5px; color:var\(--muted\);/.test(css));
ok('CSS：卡片 16px 圆角纯色底 + 柔和阴影',
  /#sec-stats \.stat-card \{[^}]*border-radius: 16px; padding: 14px 15px 13px;[^}]*box-shadow: 0 2px 10px rgba\(0,0,0,\.05\);/.test(css));

// 2) 分组卡 + 进度条
ok('CSS：分组卡浅灰底 14px 圆角 + 标题 12px',
  /#sec-stats \.stat-block \{ margin-top:10px; background: var\(--fill\); border-radius: 14px; padding: 13px 15px 14px; \}/.test(css) &&
  /#sec-stats \.stat-block h3 \{ font-size:12px;/.test(css));
ok('CSS：.fill display:block 修复原 inline 无宽高缺陷',
  /#sec-stats \.stat-row \.fill \{ display:block; height:100%; border-radius:999px;/.test(css));
ok('CSS：来源分布蓝 / 渠道投递绿渐变条',
  /#statsSources \{ --bc: #007AFF; \}/.test(css) && /#statsChannels \{ --bc: #34C759; \}/.test(css) &&
  /linear-gradient\(90deg, var\(--bc, #007AFF\)/.test(css));
ok('CSS：胶囊轨道 + 居中脚注 + badge 胶囊化',
  /#sec-stats \.stat-row \.track \{[^}]*border-radius:999px;/.test(css) &&
  /#sec-stats \.stat-foot \{ font-size:11px; color:var\(--muted\);[^}]*text-align:center; \}/.test(css) &&
  /#sec-stats \.tool-badge \{[^}]*background: var\(--fill\); border: 0;/.test(css));
ok('CSS：移动端 .stat-split 回退单列',
  /#sec-stats \.stat-split \{ grid-template-columns:1fr; gap:12px; \}/.test(css));

// 3) 真实浏览器几何与进度条渲染
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
await page.route('**/*', r => {
  const u = r.request().url();
  if (u === 'https://example.com/' || u === 'https://example.com')
    return r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
  if (u.includes('/api/stats')) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(stats) });
  return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true,"messages":[],"total":0}' });
});
await page.goto('https://example.com/');
await page.waitForTimeout(900);
const geo = await page.evaluate(() => {
  const cards = Array.from(document.querySelectorAll('#statsCards .stat-card'));
  const fills = Array.from(document.querySelectorAll('#sec-stats .stat-row .fill'));
  return {
    cardCount: cards.length,
    icons: cards.map(c => {
      const ico = c.querySelector('.stat-ico');
      return ico ? Math.round(ico.getBoundingClientRect().width) : 0;
    }),
    values: cards.map(c => c.querySelector('.v') && c.querySelector('.v').textContent.trim()),
    fontSize: cards.length ? getComputedStyle(cards[0].querySelector('.v')).fontSize : '',
    fills: fills.map(f => ({ w: Math.round(f.getBoundingClientRect().width), h: Math.round(f.getBoundingClientRect().height), bg: getComputedStyle(f).backgroundImage })),
    badge: document.getElementById('statsBadge').textContent.trim(),
    footAlign: getComputedStyle(document.getElementById('statsNote')).textAlign,
  };
});
ok('浏览器渲染 4 张 KPI 卡', geo.cardCount === 4);
ok('4 个图标徽章均 22×22', geo.icons.length === 4 && geo.icons.every(w => w === 22));
ok('数字字号 30px', geo.fontSize === '30px');
ok('数字为 161 / 今日 / 3 / 3', geo.values[0] === '161' && geo.values[2] === '3' && geo.values[3] === '3');
ok('进度条填充均有宽高与渐变（display:block 生效）',
  geo.fills.length === 6 && geo.fills.every(f => f.w > 10 && f.h === 8 && f.bg.includes('linear-gradient')));
ok('badge 胶囊文案 + 脚注居中', geo.badge === '161 条' && geo.footAlign === 'center');
await browser.close();

console.log('\nresult: pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);
