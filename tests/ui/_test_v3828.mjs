import path from 'node:path';
import { fileURLToPath } from 'node:url';
const TMP_DIR = fileURLToPath(new URL('../tmp/', import.meta.url));

// v3.8.31 归档守卫：用户要求移除 Turnstile 边框/美化与底部说明文字，
// 本历史专项针对已删除功能，检测到当前版本后跳过（保留文件以便回退时复用）。
if ((await (await import('node:fs/promises')).readFile(new URL('../../worker.js', import.meta.url), 'utf8')).includes("const VERSION = '3.8.31'")) {
  console.log('SKIP: v3.8.31 已移除 Turnstile 美化/说明文字，本历史专项不适用');
  process.exit(0);
}
// v3.8.45 专项测试：把 Turnstile 跨域 iframe 内部的 #F8F8F8 浅灰底提亮为纯白。
// 真实 Turnstile widget 内部由 Cloudflare 画了 #F8F8F8(248) 灰底，父页面受同源策略
// 无法改其内部样式；CSS filter 作用于 iframe 元素本身、与跨域无关，故在浅色模式用
// brightness(1.05) 把 248 提亮到 255（与 --lg-ts-bg:#FFFFFF 融为一体），深色文字(≈10)
// 几乎不变，不改变点击命中与 token 校验。深色模式保留原生深灰底，不套用滤镜。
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

console.log('=== v3.8.45 Turnstile 灰底提亮专项 ===');
ok('版本 3.8.45', loginHtml.includes('3.8.45'));
ok('浅色模式内 iframe filter: brightness(1.05)', /@media \(prefers-color-scheme: light\) \{[\s\S]{0,80}\.login-card \.ts-widget iframe \{ filter: brightness\(1\.05\); \}/.test(css));
ok('深色模式未套用亮度滤镜', !/@media \(prefers-color-scheme: dark\)[\s\S]{0,400}filter: brightness/.test(css));
ok('浅色容器底色为纯白 #FFFFFF', /--lg-ts-bg: #FFFFFF;/.test(css));
ok('深色容器底色为 #2C2C2E', /--lg-ts-bg: #2C2C2E;/.test(css));
ok('9px 同色遮罩保持', /\.login-card \.ts-widget::after \{[\s\S]{0,120}border: 9px solid var\(--lg-ts-bg\);/.test(css));
ok('成功态 .ts-done 保持 z-index:4', css.includes('.login-card .ts-widget .ts-done {\n    display: none; position: absolute; inset: 0; z-index: 4;'));
ok('回调流转零改动', /callback: function \(t\) \{ st\.token = t; mark\(true\);/.test(src) && /"error-callback": function \(\) \{ st\.token = ""; mark\(false\);/.test(src) && src.includes('b.classList.remove("is-done")'));

// 像素级断言：复现真实 widget 形状（#F8F8F8 灰底 + #D9D9D9 边 + 深字 + 橙标），
// 浅色下 iframe 经 brightness(1.05) 后中心背景带应无 248 灰底、以纯白为主；深色下不套滤镜。
const browser = await chromium.launch();
async function check(dark, viewport) {
  const page = await browser.newPage({ viewport, colorScheme: dark ? 'dark' : 'light', deviceScaleFactor: 1 });
  await page.route('**/*', r => {
    const u = r.request().url();
    if (u === 'https://example.com/' || u === 'https://example.com') return r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: loginHtml });
    return r.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  await page.goto('https://example.com/');
  await page.waitForTimeout(250);
  const rect = await page.evaluate((dark) => {
    const box = document.getElementById('tsWidget');
    const bd = dark ? '#4A4A4C' : '#D9D9D9';
    const bg = dark ? '#2C2C2E' : '#F8F8F8';
    const fg = dark ? '#F5F5F7' : '#1D1D1F';
    const srcdoc = '<!doctype html><html style="height:100%;margin:0"><body style="margin:0;height:100%;display:flex;align-items:center;justify-content:center;background:' + (dark ? '#1C1C1E' : '#FFFFFF') + '">' +
      '<div style="width:100%;height:52px;box-sizing:border-box;border:1px solid ' + bd + ';border-radius:3px;background:' + bg + ';display:flex;align-items:center;padding:0 14px;font:13px system-ui;color:' + fg + '">' +
      '<span style="width:24px;height:24px;border:2px solid ' + (dark ? '#636366' : '#C7C7CC') + ';border-radius:4px"></span>' +
      '<span style="margin-left:10px">请验证您是真人</span>' +
      '<span style="margin-left:auto;font-size:10px;font-weight:700;color:#F6821F">CLOUDFLARE</span></div></body></html>';
    const f = document.createElement('iframe');
    f.setAttribute('srcdoc', srcdoc);
    const wrap = document.createElement('div');
    wrap.appendChild(f);
    box.insertBefore(wrap, box.firstChild);
    const r = box.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
  }, dark);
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
  'gray = 0; white = 0; total = 0',
  'for yy in range(y+10, y+h-10):',
  '  for xx in range(x+10, x+w-10):',
  '    c = px[xx,yy]; total += 1',
  '    if c[0]==c[1]==c[2] and 244 <= c[0] <= 251: gray += 1',
  '    if c[0]>=253 and c[1]>=253 and c[2]>=253: white += 1',
  'print(gray, white, total)',
].join('\n');

async function centerStats(buf, rect, dark) {
  const tmpPng = path.join(TMP_DIR, '_tmp_v3828_center.png');
  await fs.writeFile(tmpPng, buf);
  const out = execFileSync('python', ['-c', PY_COUNT, tmpPng,
    String(rect.x), String(rect.y), String(rect.w), String(rect.h), dark ? '1' : '0'], { encoding: 'utf8' });
  const [gray, white, total] = out.trim().split(/\s+/).map(Number);
  return { gray, white, total };
}

for (const [label, dark, vp] of [
  ['390px 浅色待验证', false, { width: 390, height: 844 }],
  ['360px 窄屏浅色', false, { width: 360, height: 780 }],
  ['1280px 桌面浅色', false, { width: 1280, height: 900 }],
]) {
  const { rect, buf } = await check(dark, vp);
  const st = await centerStats(buf, rect, dark);
  ok(`${label}：中心 #F8F8F8 灰底已提亮（残留灰占比=${(st.gray / st.total * 100).toFixed(2)}% <1%，白占比=${(st.white / st.total * 100).toFixed(1)}%）`, st.gray / st.total < 0.01 && st.white / st.total > 0.85, JSON.stringify(st));
}
await browser.close();
try { await fs.unlink(path.join(TMP_DIR, '_tmp_v3828_center.png')); } catch {}
console.log(`\nresult: pass=${pass} fail=${fail}`);
if (fail) process.exit(1);
