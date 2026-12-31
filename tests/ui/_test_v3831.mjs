// v3.8.32 归档守卫：用户后续要求恢复 Turnstile 圆角 + Apple UI 美化，
// 本历史专项针对 v3.8.31「去美化」状态，检测到当前版本后跳过（保留文件以便回退时复用）。
const _curSrc = await (await import('node:fs/promises')).readFile(new URL('../../worker.js', import.meta.url), 'utf8');
if (_curSrc.includes("const VERSION = '3.8.32'") || _curSrc.includes("const VERSION = '3.8.33'") || _curSrc.includes("const VERSION = '3.8.34'") || _curSrc.includes("const VERSION = '3.8.35'") || _curSrc.includes("const VERSION = '3.8.36'") || _curSrc.includes("const VERSION = '3.8.37'") || _curSrc.includes("const VERSION = '3.8.38'") || _curSrc.includes("const VERSION = '3.8.39'") || _curSrc.includes("const VERSION = '3.8.40'") || _curSrc.includes("const VERSION = '3.8.45'")) {
  console.log('SKIP: v3.8.32 已恢复 Turnstile 圆角 Apple UI 美化，本历史专项不适用');
  process.exit(0);
}
// v3.8.36 专项测试：
// 1) 修复「显示/隐藏」点击错位（按钮固定尺寸 + 稳定居中，移除 inp.focus）
// 2) 去掉底部 HttpOnly 会话 Cookie 说明文字（DOM/CSS/i18n/强调函数全清）
// 3) 去掉 Turnstile 边框与美化（无 border/遮罩/滤镜/成功覆盖层，回归原生），业务回调与校验零改动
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

console.log('=== v3.8.36 显示/隐藏不错位 + 去说明文字 + Turnstile 去美化 ===');
ok('版本 3.8.36', loginHtml.includes('3.8.45') && src.includes("const VERSION = '3.8.45';"));

// 1) 显示/隐藏按钮稳定居中，零位移
ok('eye 固定宽高 + top/bottom:0 margin:auto 稳定居中（无 transform 位移）',
  /\.login-input-wrap \.eye \{[^}]*top: 0; bottom: 0; margin: auto 0;[^}]*width: 48px; height: 32px;/.test(css)
  && !/\.login-input-wrap \.eye \{[^}]*translateY\(-50%\)/.test(css));
ok('eye flex 居中', /\.login-input-wrap \.eye \{[^}]*display: flex; align-items: center; justify-content: center;/.test(css));
ok('点击显示/隐藏不再调用 inp.focus()',
  /\$\('btnEye'\)\.addEventListener\('click'/ .test(loginHtml)
  && !/this\.setAttribute\('title', show \? '隐藏密钥' : '显示密钥'\);\s*inp\.focus\(\);/.test(loginHtml));

// 2) 说明文字彻底移除
ok('DOM 无 login-trust 区块', !loginHtml.includes('login-trust') && !loginHtml.includes('验证通过后签发 HttpOnly'));
ok('无 login.trust i18n 键', !loginHtml.includes('login.trust') && !loginHtml.includes('A HttpOnly session cookie is issued'));
ok('无 emphasizeTrust 关键词强调函数', !loginHtml.includes('emphasizeTrust') && !loginHtml.includes('trust-key'));
ok('CSS 无 .login-trust 样式', !css.includes('.login-trust'));

// 3) Turnstile 无边框无美化
ok('ts-widget 纯容器：无 border/background/radius/overflow/isolation',
  /\.login-card \.ts-widget \{[^}]*position: relative; width: 100%; box-sizing: border-box;[^}]*\}/.test(css)
  && !/\.login-card \.ts-widget \{[^}]*(border:|background:|border-radius:|overflow:|isolation:|z-index:)/.test(css));
ok('无 :hover 边框高亮', !css.includes('.login-card .ts-widget:hover'));
ok('无 ::after 遮罩', !css.includes('.login-card .ts-widget::after'));
ok('无 iframe 扩边负偏移 / brightness 滤镜 / z-index 提权',
  !css.includes('calc(100% + 8px)') && !css.includes('brightness(') && !css.includes('z-index: 1 !important'));
ok('无 .ts-done 成功态覆盖层样式', !css.includes('.ts-done') && !css.includes('is-done'));
ok('tsWidgetBlock 无 .ts-done HTML', !loginHtml.includes('ts-done-check') && !loginHtml.includes('成功！'));
ok('TURNSTILE_CLIENT_JS 无 mark() 与 is-done', !loginHtml.includes('mark(true)') && !loginHtml.includes('classList.remove("is-done")'));
ok('Turnstile 业务回调/校验保留',
  loginHtml.includes('"error-callback"') && loginHtml.includes('"expired-callback"')
  && loginHtml.includes('"timeout-callback"') && loginHtml.includes('fire("ts:token")')
  && loginHtml.includes('/api/login') && loginHtml.includes('window.__TS_CFG__'));

// 真实浏览器几何：点击显示/隐藏前后，按钮与输入框几何零变化
const browser = await chromium.launch();
async function checkEye(vp, dark) {
  const page = await browser.newPage({ viewport: vp, colorScheme: dark ? 'dark' : 'light', deviceScaleFactor: 2 });
  await page.route('**/*', r => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: loginHtml }));
  await page.goto('https://example.com/');
  await page.waitForTimeout(450); // 等 loginRise 280ms 入场动画结束，避免 0.1px 亚像素差
  const g = () => page.evaluate(() => {
    const inp = document.getElementById('loginToken');
    const eye = document.getElementById('btnEye');
    const r = e => { const b = e.getBoundingClientRect(); return [+b.x.toFixed(1), +b.y.toFixed(1), +b.width.toFixed(1), +b.height.toFixed(1)]; };
    return { type: inp.type, text: eye.textContent, inp: r(inp), eye: r(eye), active: document.activeElement && document.activeElement.id };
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
for (const [label, vp, dark] of [['390px 浅色', { width: 390, height: 844 }, false], ['360px 窄屏', { width: 360, height: 780 }, false], ['1280px 深色', { width: 1280, height: 900 }, true]]) {
  const r = await checkEye(vp, dark);
  const stable = JSON.stringify(r.shown.eye) === JSON.stringify(r.hidden.eye)
    && JSON.stringify(r.shown.inp) === JSON.stringify(r.hidden.inp)
    && JSON.stringify(r.shown.inp) === JSON.stringify(r.before.inp);
  ok(`${label}：显示/隐藏切换按钮与输入框几何零变化`, stable, JSON.stringify(r));
  ok(`${label}：切换 type 正确且点击后不强制聚焦输入框`,
    r.shown.type === 'text' && r.shown.text === '隐藏' && r.hidden.type === 'password' && r.hidden.text === '显示'
    && r.shown.active !== 'loginToken' && r.hidden.active !== 'loginToken', JSON.stringify({ shown: r.shown.active, hidden: r.hidden.active }));
}
// 无说明文字后登录卡片高度紧凑、无空白说明段
await browser.close();
console.log(`\nresult: pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
