// v3.8.41 专项测试：
// 1) 占位符「请输入查看密钥（READ_TOKEN）」字号再收小一号（桌面 14px、移动 13px）
// 2) 显示/隐藏改为 Apple 风格胶囊按钮（有底色/边框/圆角/蓝字，仍零位移）
// 3) Turnstile 恢复圆角 + Apple UI 风格，与网站主题一致（12px 圆角、纯白/深色底、9px 遮罩去黑边、成功态覆盖层）
import { webcrypto } from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire('file:///C:/Users/Administrator/.workbuddy/binaries/node/workspace/');
const { chromium } = require('playwright');
if (!globalThis.crypto) globalThis.crypto = webcrypto;
import fs from 'node:fs/promises';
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
const ok = (name, cond) => { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name); } };

console.log('=== v3.8.41 占位符字号 + 显示/隐藏按钮 + Turnstile 圆角 Apple UI ===');
ok('版本 3.8.41', loginHtml.includes('3.8.41') && src.includes("const VERSION = '3.8.41';"));

// 1) 占位符字号再收小一号
ok('占位符基础字号 14px（桌面 16→14）',
  /\.login-input-wrap input::placeholder \{ color: var\(--lg-placeholder\); opacity: 1; font-size: 14px; \}/.test(css));
ok('移动端占位符字号 13px（14→13）',
  /@media \(max-width: 520px\) \{[\s\S]{0,1200}\.login-input-wrap input::placeholder \{ font-size: 13px; \}/.test(css));
ok('键入文字字号仍为 16px/14px（避免 iOS 聚焦缩放）',
  /\.login-input-wrap input \{[^}]*font-size: 16px;/.test(css)
  && /@media \(max-width: 520px\) \{[\s\S]{0,400}\.login-input-wrap input \{ font-size: 14px;/.test(css));

// 2) 显示/隐藏改为 Apple 风格按钮
ok('eye 按钮化：有边框/底色/蓝字/圆角',
  /\.login-input-wrap \.eye \{[^}]*border: 1px solid var\(--lg-card-border\); background: var\(--lg-fill-hover\);[^}]*color: var\(--lg-blue\);[^}]*border-radius: 8px;/.test(css));
ok('eye 有 hover/active 反馈',
  /\.login-input-wrap \.eye:hover \{[^}]*border-color: var\(--lg-focus-border\);/.test(css)
  && /\.login-input-wrap \.eye:active \{ background: rgba\(0,122,255,\.16\); \}/.test(css));
ok('eye 固定宽高 + top/bottom:0 margin:auto 稳定居中（无 transform 位移）',
  /\.login-input-wrap \.eye \{[^}]*top: 0; bottom: 0; margin: auto 0;[^}]*width: 52px; height: 32px;/.test(css)
  && !/\.login-input-wrap \.eye \{[^}]*translateY\(-50%\)/.test(css));
ok('eye 仍是 <button> 且点击不调用 inp.focus()',
  /<button class="eye" id="btnEye" type="button"/.test(loginHtml)
  && !/this\.setAttribute\('title', show \? '隐藏密钥' : '显示密钥'\);\s*inp\.focus\(\);/.test(loginHtml));
ok('说明文字仍移除（无 login-trust）', !loginHtml.includes('login-trust') && !css.includes('.login-trust'));

// 3) Turnstile 圆角 + Apple UI 风格
ok('主题变量 --lg-ts-bg 浅/深色', /--lg-ts-bg: #FFFFFF;/.test(css) && /--lg-ts-bg: #2C2C2E;/.test(css));
ok('ts-widget 12px 圆角 + 淡边 + overflow:hidden + isolation',
  /\.login-card \.ts-widget \{[^}]*isolation: isolate;[^}]*overflow: hidden;[^}]*border: 1px solid var\(--lg-card-border\);[\s\S]{0,120}border-radius: var\(--lg-radius-ctrl\);/.test(css)
  && /--lg-radius-ctrl: 12px;/.test(css));
ok('iframe 扩边负偏移 + 9px 同色遮罩去黑边',
  /\.login-card \.ts-widget iframe \{[^}]*width: calc\(100% \+ 8px\) !important;/.test(css)
  && /\.login-card \.ts-widget::after \{[\s\S]{0,160}border: 9px solid var\(--lg-ts-bg\);/.test(css));
ok('浅色 brightness(1.05) 提亮灰底、深色保留原生',
  /@media \(prefers-color-scheme: light\) \{\s*\.login-card \.ts-widget iframe \{ filter: brightness\(1\.05\); \}/.test(css)
  && !/@media \(prefers-color-scheme: dark\)[\s\S]{0,400}filter: brightness/.test(css));
ok('成功态 .ts-done 覆盖层 + is-done 切换',
  /\.login-card \.ts-widget \.ts-done \{[\s\S]{0,160}background: var\(--lg-ts-bg\);/.test(css)
  && /\.login-card \.ts-widget\.is-done \.ts-done \{ display: flex; \}/.test(css)
  && loginHtml.includes('ts-done-check') && loginHtml.includes('成功！'));
ok('回调 mark() / reset 清除 is-done 与业务校验保留',
  /function mark\(done\) \{ box\.classList\.toggle\("is-done", !!done\); \}/.test(src)
  && /callback: function \(t\) \{ st\.token = t; mark\(true\);/.test(src)
  && src.includes('b.classList.remove("is-done")')
  && loginHtml.includes('"error-callback"') && loginHtml.includes('"expired-callback"')
  && loginHtml.includes('"timeout-callback"') && loginHtml.includes('fire("ts:token")')
  && loginHtml.includes('/api/login') && loginHtml.includes('window.__TS_CFG__'));

// 真实浏览器：显示/隐藏切换几何零变化 + 占位符字号 + 按钮外观
const browser = await chromium.launch();
async function check(vp, dark) {
  const page = await browser.newPage({ viewport: vp, colorScheme: dark ? 'dark' : 'light', deviceScaleFactor: 2 });
  await page.route('**/*', r => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: loginHtml }));
  await page.goto('https://example.com/');
  await page.waitForTimeout(450);
  const g = () => page.evaluate(() => {
    const inp = document.getElementById('loginToken');
    const eye = document.getElementById('btnEye');
    const r = e => { const b = e.getBoundingClientRect(); return [+b.x.toFixed(1), +b.y.toFixed(1), +b.width.toFixed(1), +b.height.toFixed(1)]; };
    const cs = getComputedStyle(eye);
    const ph = getComputedStyle(inp, '::placeholder');
    return { type: inp.type, text: eye.textContent, inp: r(inp), eye: r(eye),
      eyeBg: cs.backgroundColor, eyeBorder: cs.borderTopWidth, eyeRadius: cs.borderTopLeftRadius,
      phSize: ph.fontSize, active: document.activeElement && document.activeElement.id };
  });
  const before = await g();
  await page.fill('#loginToken', 'demo-read-token-abcdef');
  await page.click('#btnEye');
  await page.waitForTimeout(150);
  const shown = await g();
  await page.click('#btnEye');
  await page.waitForTimeout(150);
  const hidden = await g();
  await page.close();
  return { before, shown, hidden };
}
for (const [label, vp, dark, phExpect] of [
  ['390px 浅色', { width: 390, height: 844 }, false, '13px'],
  ['360px 窄屏', { width: 360, height: 780 }, false, '13px'],
  ['1280px 深色', { width: 1280, height: 900 }, true, '14px'],
]) {
  const r = await check(vp, dark);
  const stable = JSON.stringify(r.shown.eye) === JSON.stringify(r.hidden.eye)
    && JSON.stringify(r.shown.inp) === JSON.stringify(r.hidden.inp)
    && JSON.stringify(r.shown.inp) === JSON.stringify(r.before.inp);
  ok(`${label}：显示/隐藏切换按钮与输入框几何零变化`, stable);
  ok(`${label}：占位符字号 ${phExpect} 且 eye 为按钮样式（有底色/边框/圆角）`,
    r.before.phSize === phExpect && r.before.eyeBorder !== '0px' && r.before.eyeRadius === '8px',
    JSON.stringify({ ph: r.before.phSize, border: r.before.eyeBorder, radius: r.before.eyeRadius, bg: r.before.eyeBg }));
  ok(`${label}：切换 type 正确且点击后不强制聚焦输入框`,
    r.shown.type === 'text' && r.shown.text === '隐藏' && r.hidden.type === 'password' && r.hidden.text === '显示'
    && r.shown.active !== 'loginToken' && r.hidden.active !== 'loginToken');
}
await browser.close();
console.log(`\nresult: pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
