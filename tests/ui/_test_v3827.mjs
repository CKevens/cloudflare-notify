import path from 'node:path';
import { fileURLToPath } from 'node:url';
const TMP_DIR = fileURLToPath(new URL('../tmp/', import.meta.url));

// v3.8.31 归档守卫：用户要求移除 Turnstile 边框/美化与底部说明文字，
// 本历史专项针对已删除功能，检测到当前版本后跳过（保留文件以便回退时复用）。
if ((await (await import('node:fs/promises')).readFile(new URL('../../worker.js', import.meta.url), 'utf8')).includes("const VERSION = '3.8.31'")) {
  console.log('SKIP: v3.8.31 已移除 Turnstile 美化/说明文字，本历史专项不适用');
  process.exit(0);
}
// v3.8.45 专项测试：验证前后视觉一致 —— 9px 同色遮罩 + 锁定层叠上下文彻底盖住 Turnstile 灰边。
// 真实 widget 形状：横向撑满容器、高 52px、在 65px 容器中垂直居中（上下各留 6.5px）、
// 1px #D9D9D9 边 + #F8F8F8 灰底。负偏移恒等式 (65+2N-52)/2 - N ≡ 6.5px 决定了上下灰边
// 无法靠负偏移推出，故遮罩须 >6.5px（取 9px）并锁定 z-index 层叠顺序。
import { webcrypto } from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire('file:///C:/Users/Administrator/.workbuddy/binaries/node/workspace/');
const { chromium } = require('playwright');
if (!globalThis.crypto) globalThis.crypto = webcrypto;
import fs from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
const mod = await import('../../worker.js');
const src = await fs.readFile(new URL('../../worker.js', import.meta.url), 'utf8');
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

console.log('=== v3.8.45 验证前后视觉一致专项 ===');
ok('版本 3.8.45', loginHtml.includes('3.8.45'));
ok('源码不存在 border: 1px solid #d9d9d9', !/border:\s*1px solid #d9d9d9/i.test(src));
ok('容器 isolation:isolate + z-index:0 锁定独立层叠上下文', /\.login-card \.ts-widget \{[\s\S]{0,120}position: relative; z-index: 0; isolation: isolate;/.test(css));
ok('iframe z-index:1 !important 防内联层级覆盖', /\.login-card \.ts-widget iframe \{[\s\S]{0,120}display: block; position: relative; z-index: 1 !important;/.test(css));
ok('::after 9px 同色遮罩 z-index:3（> 真实灰边 6.5px）', /\.login-card \.ts-widget::after \{[\s\S]{0,120}content: ''; position: absolute; inset: 0; z-index: 3; pointer-events: none;[\s\S]{0,120}border: 9px solid var\(--lg-ts-bg\); border-radius: inherit; box-sizing: border-box;/.test(css));
ok('成功态 .ts-done z-index:4 位于遮罩之上', css.includes('.login-card .ts-widget .ts-done {\n    display: none; position: absolute; inset: 0; z-index: 4;'));
ok('回调流转零改动', /callback: function \(t\) \{ st\.token = t; mark\(true\);/.test(src) && /"error-callback": function \(\) \{ st\.token = ""; mark\(false\);/.test(src) && src.includes('b.classList.remove("is-done")'));

// 真实 widget 形状 + 像素级断言：容器边缘往内 9px 边框带内不得出现 #D9D9D9 / #4A4A4C 灰边
const browser = await chromium.launch();
async function check(dark, state, viewport) {
  const page = await browser.newPage({ viewport, colorScheme: dark ? 'dark' : 'light', deviceScaleFactor: 1 });
  await page.route('**/*', r => {
    const u = r.request().url();
    if (u === 'https://example.com/' || u === 'https://example.com') return r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: loginHtml });
    return r.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  await page.goto('https://example.com/');
  await page.waitForTimeout(250);
  const rect = await page.evaluate(([dark, state]) => {
    const box = document.getElementById('tsWidget');
    const bd = dark ? '#4A4A4C' : '#D9D9D9';
    const bg = dark ? '#2C2C2E' : '#F8F8F8';
    const iframeBg = dark ? '#1C1C1E' : '#FFFFFF';
    const srcdoc = '<!doctype html><html style="height:100%;margin:0"><body style="margin:0;height:100%;display:flex;align-items:center;justify-content:center;background:' + iframeBg + '">' +
      '<div style="width:100%;height:52px;box-sizing:border-box;border:1px solid ' + bd + ';border-radius:3px;background:' + bg + ';display:flex;align-items:center;padding:0 14px;font:13px system-ui;color:' + (dark ? '#F5F5F7' : '#1D1D1F') + '">' +
      (state === 'pending' ? '<span style="width:24px;height:24px;border:2px solid ' + (dark ? '#636366' : '#C7C7CC') + ';border-radius:4px"></span><span style="margin-left:10px">请验证您是真人</span>' : '<span>正在验证...</span>') +
      '</div></body></html>';
    const f = document.createElement('iframe');
    f.setAttribute('srcdoc', srcdoc);
    const wrap = document.createElement('div');
    wrap.appendChild(f);
    box.insertBefore(wrap, box.firstChild);
    const r = box.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
  }, [dark, state]);
  await page.waitForTimeout(250);
  const buf = await page.screenshot();
  await page.close();
  return { rect, buf };
}

const PY_COUNT = [
  'import sys',
  'from PIL import Image',
  'img, x, y, w, h, dark = sys.argv[1], *[int(v) for v in sys.argv[2:6]], sys.argv[6]=="1"',
  'im = Image.open(img).convert("RGB"); px = im.load()',
  't = (74,74,76) if dark else (217,217,217)',
  'hits = 0',
  'for yy in range(y, y+h):',
  '  for xx in range(x, x+w):',
  '    if 9 <= xx-x < w-9 and 9 <= yy-y < h-9: continue',
  '    c = px[xx,yy]',
  '    if all(abs(c[i]-t[i])<=8 for i in range(3)): hits += 1',
  'print(hits)',
].join('\n');

async function countGrayEdge(buf, rect, dark) {
  const tmpPng = path.join(TMP_DIR, '_tmp_v3827_edge.png');
  await fs.writeFile(tmpPng, buf);
  const out = execFileSync('python', ['-c', PY_COUNT, tmpPng,
    String(rect.x), String(rect.y), String(rect.w), String(rect.h), dark ? '1' : '0'], { encoding: 'utf8' });
  return parseInt(out.trim(), 10);
}

for (const [label, dark, state, vp] of [
  ['390px 待验证态浅色', false, 'pending', { width: 390, height: 844 }],
  ['390px 加载态浅色', false, 'loading', { width: 390, height: 844 }],
  ['390px 待验证态深色', true, 'pending', { width: 390, height: 844 }],
  ['360px 窄屏待验证态', false, 'pending', { width: 360, height: 780 }],
  ['1280px 桌面待验证态', false, 'pending', { width: 1280, height: 900 }],
]) {
  const { rect, buf } = await check(dark, state, vp);
  const hits = await countGrayEdge(buf, rect, dark);
  ok(`${label}：四边 9px 带内无灰边像素（命中 ${hits}）`, hits === 0, JSON.stringify(rect));
}
await browser.close();
try { await fs.unlink(path.join(TMP_DIR, '_tmp_v3827_edge.png')); } catch {}
console.log(`\nresult: pass=${pass} fail=${fail}`);
if (fail) process.exit(1);
