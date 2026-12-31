// v3.8.45 团队版 Apple UI 专项测试
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire('file:///C:/Users/Administrator/.workbuddy/binaries/node/workspace/');
const { chromium } = require('playwright');
if (!globalThis.crypto) globalThis.crypto = webcrypto;

const src = readFileSync(new URL('../../worker.js', import.meta.url), 'utf8');
let pass = 0, fail = 0;
function ok(name, cond) {
  if (cond) { pass++; console.log('✓', name); }
  else { fail++; console.log('✗', name); }
}

ok('版本 3.8.45', src.includes("const VERSION = '3.8.45';"));
ok('团队版强调色 #5856D6 保留', src.includes('#sec-team { --accent: #5856D6; }'));
ok('标题图标徽章 h2::before 26px 圆角 8px + order -1',
  /#sec-team \.tool-head h2::before \{[\s\S]{0,220}width: 26px; height: 26px; flex: none; border-radius: 8px; order: -1;[\s\S]{0,160}background: var\(--accent\);/.test(src));
ok('标题图标徽章内嵌白方块 h2::after 9px',
  /#sec-team \.tool-head h2::after \{[\s\S]{0,160}width: 9px; height: 9px; border-radius: 2\.5px; background: rgba\(255,255,255,\.94\);/.test(src));
ok('标题 20px/700 字距 -.4px',
  src.includes('#sec-team .tool-head h2 {') &&
  src.includes('font-size: 20px; font-weight: 700; letter-spacing: -.4px; color: var(--text); gap: 11px;'));
ok('计数胶囊 badge 浅灰底 + 有成员淡绿 on',
  src.includes('#sec-team .tool-badge {') &&
  src.includes('background: var(--fill); border: 0; color: var(--muted-strong);') &&
  src.includes('#sec-team .tool-badge.on { background: rgba(52,199,89,.14); color: var(--ok); }'));
ok('说明文字 12.5px 次级灰',
  src.includes('#sec-team .tool-note { font-size: 12.5px; color: var(--muted); margin: 0 0 16px; line-height: 1.65; }'));
ok('表单分组卡 --fill 底 16px 圆角',
  src.includes('#sec-team .member-form {') &&
  src.includes('border: 0; background: var(--fill); border-radius: 16px;'));
ok('表单 2×2 网格 + 末行独占',
  src.includes('#sec-team .member-form .row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 0; }') &&
  src.includes('#sec-team .member-form .row:last-child { display: block; }'));
ok('输入框纯白 13px 圆角 10px + 蓝色聚焦环',
  src.includes('#sec-team .member-form input {') &&
  src.includes('font-size: 13px; padding: 10px 12px; border-radius: 10px;') &&
  src.includes('box-shadow: 0 0 0 3px rgba(0,122,255,.14);'));
ok('保存成员 Apple 蓝按钮 38px + 柔光投影 + 按压反馈',
  src.includes('#sec-team button.primary {') &&
  src.includes('height: 38px; font-size: 13px; font-weight: 600; padding: 0 18px;') &&
  src.includes('box-shadow: 0 2px 8px color-mix(in srgb, var(--primary) 28%, transparent);') &&
  src.includes('#sec-team button.primary:active { transform: scale(.97); }'));
ok('成员行纯色卡 14px 圆角 + 柔和阴影',
  src.includes('#sec-team .member-row {') &&
  src.includes('background: var(--card-solid); border: 1px solid var(--border);') &&
  src.includes('border-radius: 14px; padding: 12px 14px; margin-bottom: 9px;'));
ok('成员行左侧紫色图标徽章 ::before 26px',
  /#sec-team \.member-row::before \{[\s\S]{0,160}width: 26px; height: 26px; flex: none; border-radius: 8px;/.test(src));
ok('成员行操作按钮胶囊化 + 删除红色',
  src.includes('#sec-team .member-row .msg-actions button {') &&
  src.includes('font-size: 11px; padding: 5px 11px; border-radius: 8px;') &&
  src.includes('#sec-team .member-row .msg-actions button.danger { color: var(--danger); }'));
ok('底部提示分组卡 --fill 底 12px 圆角',
  src.includes('#sec-team #memberList .hint, #sec-team > .hint {') &&
  src.includes('background: var(--fill); border-radius: 12px; padding: 13px 15px;'));
ok('移动端单列 + 输入框 16px 防 iOS 缩放 + 按钮全宽',
  /@media \(max-width: 600px\) \{[\s\S]{0,400}#sec-team \.member-form \.row \{ grid-template-columns: 1fr; \}[\s\S]{0,120}#sec-team \.member-form input \{ font-size: 16px; \}[\s\S]{0,120}#sec-team button\.primary \{ width: 100%; \}/.test(src));
ok('业务逻辑保留：/api/tenants 与保存成员校验',
  src.includes("api('/api/tenants', { headers: headers })") &&
  src.includes('/^[a-z0-9][a-z0-9_-]{1,31}$/.test(id)') &&
  src.includes("badge.className = 'tool-badge' + (items.length ? ' on' : '');"));

// 真实浏览器几何与计算样式断言
const mod = await import('../../worker.js');
const env = {
  APP_NAME: 'Cloudflare Notify',
  NOTIFICATIONS: { get: async () => null, put: async () => {}, list: async () => ({ keys: [], list_complete: true }) },
  SEND_TOKEN: 'test-send-token', READ_TOKEN: '',
};
const html = await (await mod.default.fetch(new Request('https://example.com/'), env)).text();
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, colorScheme: 'light', deviceScaleFactor: 2 });
await page.route('**/*', r => {
  const u = r.request().url();
  if (u === 'https://example.com/' || u === 'https://example.com')
    return r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
  if (u.includes('/api/tenants')) return r.fulfill({ status: 200, contentType: 'application/json',
    body: JSON.stringify({ ok: true, tenants: [
      { id: 'zhangsan', name: '张三', dailyQuota: 200, usedToday: 34, sendKeySet: true, enabled: true },
    ] }) });
  return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
});
await page.goto('https://example.com/');
await page.waitForTimeout(500);
const geo = await page.evaluate(() => {
  // 固定浅色口径，避免本地夜间自动主题切换影响配色断言
  document.documentElement.setAttribute('data-theme', 'light');
  document.body.classList.add('team-mode');
  const sec = document.getElementById('sec-team');
  sec.style.display = 'block';
  const get = (sel, prop) => getComputedStyle(document.querySelector(sel))[prop];
  const rows = document.querySelectorAll('#sec-team .member-form .row');
  const inputs = document.querySelectorAll('#sec-team .member-form input');
  const badge = document.getElementById('teamBadge');
  const h2 = document.querySelector('#sec-team .tool-head h2');
  const btn = document.getElementById('btnSaveMember');
  return {
    h2size: getComputedStyle(h2).fontSize,
    h2weight: getComputedStyle(h2).fontWeight,
    badgeBg: getComputedStyle(badge).backgroundColor,
    badgeRadius: getComputedStyle(badge).borderRadius,
    formBg: getComputedStyle(document.querySelector('#sec-team .member-form')).backgroundColor,
    formRadius: getComputedStyle(document.querySelector('#sec-team .member-form')).borderRadius,
    rowDisplay: getComputedStyle(rows[0]).display,
    rowCols: getComputedStyle(rows[0]).gridTemplateColumns.split(' ').length,
    inputRadius: getComputedStyle(inputs[0]).borderRadius,
    btnBg: getComputedStyle(btn).backgroundColor,
    btnRadius: getComputedStyle(btn).borderRadius,
    btnH: Math.round(btn.getBoundingClientRect().height),
    badgeOnBg: (() => { badge.classList.add('on'); const b = getComputedStyle(badge).backgroundColor; badge.classList.remove('on'); return b; })(),
  };
});
await browser.close();
console.log('GEO', JSON.stringify(geo));
ok('浏览器：标题 20px/700', geo.h2size === '20px' && geo.h2weight === '700');
ok('浏览器：计数胶囊 999px 圆角 + 有成员淡绿高亮', geo.badgeRadius === '999px' && geo.badgeOnBg === 'rgba(52, 199, 89, 0.14)');
ok('浏览器：表单分组卡 16px 圆角', geo.formRadius === '16px');
ok('浏览器：表单 2 列网格', geo.rowDisplay === 'grid' && geo.rowCols === 2);
ok('浏览器：输入框 10px 圆角', geo.inputRadius === '10px');
ok('浏览器：保存按钮 Apple 蓝 38px 圆角 10px', geo.btnBg === 'rgb(0, 122, 255)' && geo.btnRadius === '10px' && geo.btnH === 38);

console.log(`\n结果：pass=${pass} fail=${fail}`);
assert.equal(fail, 0);
