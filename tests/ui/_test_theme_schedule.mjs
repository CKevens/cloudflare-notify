// v3.8.38 主题按系统时间自动切换 + 手动三模式专项（可控假时钟，不依赖真实时间）
import { webcrypto } from 'node:crypto';
import { createRequire } from 'node:module';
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
function ok(cond, label, extra = '') {
  if (cond) { pass++; console.log('  PASS', label); }
  else { fail++; console.log('  FAIL', label, extra); }
}

// 源码级：不调用任何定位/时区查询 API
ok(!/navigator\.geolocation|getCurrentPosition|watchPosition|getTimezoneOffset|Intl\.DateTimeFormat|resolvedOptions/i.test(html),
  '不调用地理位置/经纬度/时区定位 API');

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
await page.addInitScript(() => {
  const RealDate = Date;
  let now = new RealDate(2026, 11, 31, 10, 0, 0).getTime(); // 默认加载于白天 10:00
  const timers = [];
  let seq = 1;
  class FakeDate extends RealDate {
    constructor(...a) { if (!a.length) super(now); else super(...a); }
    static now() { return now; }
  }
  window.Date = FakeDate;
  window.__setNow = (h, m, s = 0, ms = 0) => { now = new RealDate(2026, 11, 31, h, m, s, ms).getTime(); };
  window.__now = () => now;
  window.__timers = timers;
  window.setTimeout = (fn, delay, ...args) => {
    const d = delay || 0;
    const id = seq++;
    timers.push({ id, at: now + d, delay: d, fn, args });
    return id;
  };
  window.clearTimeout = (id) => { const i = timers.findIndex(t => t.id === id); if (i >= 0) timers.splice(i, 1); };
  window.__fireDue = () => {
    let fired = 0;
    for (;;) {
      const due = timers.filter(t => t.at <= now).sort((a, b) => a.at - b.at);
      if (!due.length) break;
      const t = due[0];
      const i = timers.indexOf(t);
      if (i >= 0) timers.splice(i, 1);
      t.fn(...t.args);
      fired++;
    }
    return fired;
  };
  window.__longTimers = () => timers.filter(t => t.delay > 3600000).map(t => t.delay);
});
await page.route('**/*', r => {
  const u = r.request().url();
  if (u === 'https://example.com/' || u === 'https://example.com')
    return r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
  return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true,"messages":[],"total":0,"settings":null,"version":"3.8.38","adminMode":false}' });
});
await page.goto('https://example.com/');
await page.waitForTimeout(300);

const cfg = await page.evaluate(() => window.__CFN_THEME_CFG__);
ok(cfg && cfg.dayStart === '06:30' && cfg.dayEnd === '18:30' && cfg.storageKey === 'cfn_theme'
  && typeof cfg.minCheckIntervalMs === 'number' && typeof cfg.settleMs === 'number',
  '时间区间/检查间隔/存储键名已提取为配置项', JSON.stringify(cfg));

// 1) 页面加载即判断一次（10:00 白天 → light），且只预约一个长延迟 timer（非每分钟轮询）
let theme = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
ok(theme === 'light', '加载即判断：白天 10:00 使用明亮主题', String(theme));
let longs = await page.evaluate(() => window.__longTimers());
ok(longs.length === 1, '自动模式仅预约 1 个切换 timer，不做每分钟轮询', JSON.stringify(longs));
// 10:00 → 18:30 = 8.5h = 30600000ms + settleMs(50)
ok(Math.abs(longs[0] - (8.5 * 3600000 + cfg.settleMs)) < 100,
  'timer 延迟等于距下一切换点(18:30)的毫秒数', String(longs[0]));

// 2) 到点执行一次并重新计算下一次：推进到 18:30:01
await page.evaluate(() => { window.__setNow(18, 30, 1); window.__fireDue(); });
theme = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
ok(theme === 'dark', '到点(18:30)执行一次切换为暗色主题', String(theme));
longs = await page.evaluate(() => window.__longTimers());
ok(longs.length === 1 && Math.abs(longs[0] - (12 * 3600000 - 1000 + cfg.settleMs)) < 100,
  '切换完成后重新计算下一次(次日 06:30)切换点', JSON.stringify(longs));

// 3) visibilitychange 从后台恢复时立即重判（推进到次日 06:31，模拟后台定时器被节流错过）
await page.evaluate(() => {
  window.__setNow(6, 31, 0);
  document.dispatchEvent(new Event('visibilitychange'));
});
theme = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
ok(theme === 'light', '后台恢复立即重判：次日 06:31 切回明亮主题', String(theme));

// 边界（单调递增，避免假时钟回跳触发节流）：00:00 暗、06:29 暗、06:30 亮、18:29 亮、18:30 暗、23:00 暗
await page.reload(); // 重置 _lastThemeCheck，且假时钟回到 10:00
await page.waitForTimeout(200);
for (const [h, m, want] of [[0, 0, 'dark'], [6, 29, 'dark'], [6, 30, 'light'], [18, 29, 'light'], [18, 30, 'dark'], [23, 0, 'dark']]) {
  await page.evaluate(([hh, mm]) => {
    window.__setNow(hh, mm, 0);
    document.dispatchEvent(new Event('visibilitychange'));
  }, [h, m]);
  const got = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
  ok(got === want, `时间边界 ${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')} → ${want}`, String(got));
}

// 4) 手动三模式循环 + 取消自动调度 + localStorage 持久化
await page.evaluate(() => { localStorage.setItem('cfn_theme', 'auto'); });
await page.reload();
await page.waitForTimeout(200);
const clickTheme = () => page.evaluate(() => document.querySelector('#btnTheme').click());
const state = () => page.evaluate(() => ({
  theme: document.documentElement.getAttribute('data-theme'),
  mode: localStorage.getItem('cfn_theme'),
  label: document.querySelector('#btnTheme').textContent,
  longs: window.__longTimers(),
}));

await clickTheme(); // auto → light
let st = await state();
ok(st.mode === 'light' && st.theme === 'light' && st.label === '明亮', '手动选择「明亮」写入 localStorage 并应用', JSON.stringify(st));
ok(st.longs.length === 0, '手动选择后取消自动调度', JSON.stringify(st.longs));

// 手动明亮后推进到夜晚 + visibilitychange，不应自动切换
await page.evaluate(() => { window.__setNow(22, 0, 0); document.dispatchEvent(new Event('visibilitychange')); });
st = await state();
ok(st.theme === 'light', '手动明亮后当天(夜晚)不再自动切换', String(st.theme));

await clickTheme(); // light → dark
st = await state();
ok(st.mode === 'dark' && st.theme === 'dark' && st.label === '暗色', '手动选择「暗色」写入 localStorage 并应用', JSON.stringify(st));

// 刷新后手动状态仍生效（此时假时钟重置为白天 10:00，但手动暗色应覆盖）
await page.reload();
await page.waitForTimeout(200);
st = await state();
ok(st.theme === 'dark' && st.mode === 'dark' && st.longs.length === 0, '刷新后手动暗色仍生效且无自动调度', JSON.stringify(st));

await clickTheme(); // dark → auto
st = await state();
ok(st.mode === 'auto' && st.label === '自动', '重新选择「自动」恢复自动模式', JSON.stringify(st));
ok(st.longs.length === 1, '重新选择自动后重新计算调度', JSON.stringify(st.longs));
ok(st.theme === 'light', '自动模式按当前(白天10:00)时间判断为明亮', String(st.theme));

await browser.close();
console.log(`\nresult: pass=${pass} fail=${fail}`);
if (fail) process.exit(1);
