import path from 'node:path';
import { fileURLToPath } from 'node:url';
const TMP_DIR = fileURLToPath(new URL('../tmp/', import.meta.url));

// v3.8.31 归档守卫：用户要求移除 Turnstile 边框/美化与底部说明文字，
// 本历史专项针对已删除功能，检测到当前版本后跳过（保留文件以便回退时复用）。
if ((await (await import('node:fs/promises')).readFile(new URL('../../worker.js', import.meta.url), 'utf8')).includes("const VERSION = '3.8.31'")) {
  console.log('SKIP: v3.8.31 已移除 Turnstile 美化/说明文字，本历史专项不适用');
  process.exit(0);
}
// v3.8.45 专项测试：验证前后底色完全一致（对齐用户给的成功态参考图）。
// 成功态参考图量色：内部纯白 #FFFFFF(255)，边框淡蓝 --lg-focus-ring(hover)，外围卡片近白 (254,254,255)。
// 验证前真实 Turnstile 灰底为 #F8F8F8(248)，含 244/247/248/249 多档抖动；
// brightness(1.04) 对 244 只提到 254（残留灰阶），1.05 让 244×1.05=256.2>=255，
// 所有灰底抖动全部到纯白，与成功态 .ts-done 覆盖层底色（--lg-ts-bg:#FFFFFF）完全一致。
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
const round255 = v => Math.min(255, Math.round(v * 1.05));

console.log('=== v3.8.45 验证前后底色一致专项 ===');
ok('版本 3.8.45', loginHtml.includes('3.8.45'));
ok('浅色模式内 iframe filter: brightness(1.05)', /@media \(prefers-color-scheme: light\) \{[\s\S]{0,80}\.login-card \.ts-widget iframe \{ filter: brightness\(1\.05\); \}/.test(css));
ok('无旧 1.04 滤镜', !css.includes('brightness(1.04)'));
ok('深色模式未套用亮度滤镜', !/@media \(prefers-color-scheme: dark\)[\s\S]{0,400}filter: brightness/.test(css));
ok('浅色容器底色纯白 #FFFFFF', /--lg-ts-bg: #FFFFFF;/.test(css));
ok('成功态 .ts-done 底色同为 var(--lg-ts-bg)', /\.login-card \.ts-widget \.ts-done \{[\s\S]{0,160}background: var\(--lg-ts-bg\);/.test(css));
ok('验证前与成功态共用同一 .ts-widget 边框', /\.login-card \.ts-widget \{[\s\S]{0,260}border: 1px solid var\(--lg-card-border\);/.test(css));
ok('9px 同色遮罩保持', /\.login-card \.ts-widget::after \{[\s\S]{0,120}border: 9px solid var\(--lg-ts-bg\);/.test(css));
ok('回调流转零改动', /callback: function \(t\) \{ st\.token = t; mark\(true\);/.test(src) && /"error-callback": function \(\) \{ st\.token = ""; mark\(false\);/.test(src) && src.includes('b.classList.remove("is-done")'));
ok('灰底全部抖动档经 brightness(1.05) 均到纯白 255', [244, 245, 246, 247, 248, 249].every(v => round255(v) === 255));
ok('深色文字(10) 经 brightness(1.05) 几乎不变', round255(10) <= 11);

// 真实渲染对比：验证前（复现真实灰底 widget）与成功态（.ts-done）在中心背景带上底色一致
const browser = await chromium.launch();
async function render(dark, done, viewport) {
  const page = await browser.newPage({ viewport, colorScheme: dark ? 'dark' : 'light', deviceScaleFactor: 1 });
  await page.route('**/*', r => {
    const u = r.request().url();
    if (u === 'https://example.com/' || u === 'https://example.com') return r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: loginHtml });
    return r.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  await page.goto('https://example.com/');
  await page.waitForTimeout(250);
  const rect = await page.evaluate((done) => {
    const box = document.getElementById('tsWidget');
    if (done) {
      box.classList.add('is-done');
      return null; // 成功态由 .ts-done 覆盖层接管
    }
    // 复现真实 Turnstile widget：横向撑满、高 52px、#F8F8F8 灰底含 244/247/248/249 抖动、1px #D9D9D9 边
    const srcdoc = '<!doctype html><html style="height:100%;margin:0"><body style="margin:0;height:100%;display:flex;align-items:center;justify-content:center;background:#FFFFFF">' +
      '<div style="width:100%;height:52px;box-sizing:border-box;border:1px solid #D9D9D9;border-radius:3px;background:#F8F8F8;display:flex;align-items:center;padding:0 14px;font:13px system-ui;color:#1D1D1F">' +
      '<span style="width:24px;height:24px;border:2px solid #C7C7CC;border-radius:4px"></span>' +
      '<span style="margin-left:10px">请验证您是真人</span>' +
      '<span style="margin-left:auto;font-size:10px;font-weight:700;color:#F6821F">CLOUDFLARE</span></div></body></html>';
    const f = document.createElement('iframe');
    f.setAttribute('srcdoc', srcdoc);
    const wrap = document.createElement('div');
    wrap.appendChild(f);
    box.insertBefore(wrap, box.firstChild);
    return null;
  }, done);
  await page.waitForTimeout(250);
  const r = await page.locator('#tsWidget').boundingBox();
  const box = { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
  const buf = await page.screenshot();
  await page.close();
  return { box, buf };
}

// PIL 取中心背景空白带（避开文字/复选框/云标：取上下各 8px 内边距区域的中段空白）底色中位数
const PY_BG = [
  'import sys',
  'from PIL import Image',
  'from collections import Counter',
  'img, x, y, w, h = sys.argv[1], *[int(v) for v in sys.argv[2:6]]',
  'im = Image.open(img).convert("RGB"); px = im.load()',
  'c = Counter()',
  'for yy in range(y+10, y+h-10):',
  '  for xx in range(x+10, x+w-10):',
  '    cc = px[xx,yy]',
  '    if cc[0]==cc[1]==cc[2] and cc[0]>=235: c[cc[0]] += 1',
  'top = c.most_common(1)[0][0] if c else -1',
  'gray = sum(n for v,n in c.items() if v < 255)',
  'print(top, gray)',
].join('\n');

async function bgOf(buf, box) {
  const tmpPng = path.join(TMP_DIR, '_tmp_v3829_bg.png');
  await fs.writeFile(tmpPng, buf);
  const out = execFileSync('python', ['-c', PY_BG, tmpPng,
    String(box.x), String(box.y), String(box.w), String(box.h)], { encoding: 'utf8' });
  const [top, gray] = out.trim().split(/\s+/).map(Number);
  return { top, gray };
}

for (const [label, vp] of [
  ['390px', { width: 390, height: 844 }],
  ['360px', { width: 360, height: 780 }],
  ['1280px', { width: 1280, height: 900 }],
]) {
  const b = await render(false, false, vp);
  const d = await render(false, true, vp);
  const before = await bgOf(b.buf, b.box);
  const done = await bgOf(d.buf, d.box);
  ok(`${label} 浅色：验证前底色=${before.top} 成功态底色=${done.top} 完全一致`, before.top === 255 && done.top === 255 && before.top === done.top, JSON.stringify({ before, done }));
}
await browser.close();
try { await fs.unlink(path.join(TMP_DIR, '_tmp_v3829_bg.png')); } catch {}
console.log(`\nresult: pass=${pass} fail=${fail}`);
if (fail) process.exit(1);
