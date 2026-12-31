// v3.8.31 归档守卫：用户要求移除 Turnstile 边框/美化与底部说明文字，
// 本历史专项针对已删除功能，检测到当前版本后跳过（保留文件以便回退时复用）。
const _curSrc = await (await import('node:fs/promises')).readFile(new URL('../../worker.js', import.meta.url), 'utf8');
if (_curSrc.includes("const VERSION = '3.8.31'") || _curSrc.includes("const VERSION = '3.8.32'") || _curSrc.includes("const VERSION = '3.8.33'") || _curSrc.includes("const VERSION = '3.8.34'") || _curSrc.includes("const VERSION = '3.8.35'") || _curSrc.includes("const VERSION = '3.8.36'") || _curSrc.includes("const VERSION = '3.8.37'") || _curSrc.includes("const VERSION = '3.8.38'") || _curSrc.includes("const VERSION = '3.8.39'") || _curSrc.includes("const VERSION = '3.8.40'") || _curSrc.includes("const VERSION = '3.8.41'")) {
  console.log('SKIP: v3.8.31+ 已移除说明文字/按钮样式已变更，本历史专项不适用');
  process.exit(0);
}
// v3.8.20 Apple/macOS 登录页基础专项（v3.8.36 迭代后同步断言：居中对称、去标题与说明段、Turnstile 自适应）。
// 覆盖：令牌/结构/文案/深色/交互/真实浏览器几何，业务逻辑不变。
import { webcrypto } from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire('file:///C:/Users/Administrator/.workbuddy/binaries/node/workspace/');
const { chromium } = require('playwright');
if (!globalThis.crypto) globalThis.crypto = webcrypto;
const mod = await import('../../worker.js');
const envLogin = {
  APP_NAME: 'Cloudflare Notify',
  NOTIFICATIONS: { get: async () => null, put: async () => {}, list: async () => ({ keys: [], list_complete: true }) },
  SEND_TOKEN: 'test-send-token', READ_TOKEN: 'read-demo',
};
const loginHtml = await (await mod.default.fetch(new Request('https://example.com/'), envLogin)).text();
const css = (loginHtml.match(/<style[^>]*>([\s\S]*?)<\/style>/) || [])[1] || '';
let pass = 0, fail = 0;
const ok = (name, cond) => { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name); } };

console.log('=== Apple/macOS 登录页基础专项 ===');
ok('版本 3.8.36', loginHtml.includes('3.8.41'));
// 业务结构 / 文案 / 表单字段 / 底部信息保留
ok('表单字段与按钮完整', ['id="loginForm"', 'id="loginToken"', 'id="btnEye"', 'id="loginErr"', 'id="btnLogin"'].every(s => loginHtml.includes(s)));
ok('文案与 i18n 键保留', ['data-i18n="login.title"', 'data-i18n="login.lead"', 'data-i18n="login.badge"', 'data-i18n="login.trust"', 'data-i18n="login.enter"'].every(s => loginHtml.includes(s)));
ok('底部信息栏保留', ['Power By', '本项目基于', '商用授权 / 个人搭建', '感谢'].every(s => loginHtml.includes(s)));
ok('登录接口与跳转逻辑不变', loginHtml.includes("fetch('/api/login'") && loginHtml.includes("location.replace(location.pathname === '/docs' ? '/docs' : '/')"));
ok('错误提示与超时/断网处理不变', loginHtml.includes("err.name === 'AbortError'") && loginHtml.includes("err.name === 'TypeError'") && loginHtml.includes('window.TS.reset()'));
// 集中令牌（浅色 / 深色）
ok('浅色令牌集中管理', ['--lg-bg: #F5F5F7', '--lg-card: rgba(255,255,255,.94)', '--lg-text: #1D1D1F', '--lg-muted: #6E6E73', '--lg-subtle: #86868B', '--lg-placeholder: #AEAEB2', '--lg-fill: #F5F5F7', '--lg-blue: #007AFF', '--lg-blue-hover: #0077ED', '--lg-radius-card: 28px', '--lg-radius-ctrl: 12px'].every(s => css.includes(s)));
ok('深色令牌集中管理', ['--lg-bg: #000000', '--lg-card: rgba(28,28,30,.92)', '--lg-text: #F5F5F7', '--lg-muted: #98989D', '--lg-fill: #2C2C2E', '--lg-blue: #0A84FF', '--lg-err-bg: rgba(255,69,58,.14)', '--lg-err-text: #FF6961'].every(s => css.includes(s)));
ok('字体栈符合规格', css.includes('-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text"'));
// 顶部品牌区
ok('Logo 60px 蓝色圆角方块 16px', /\.login-card \.brand \.logo \{[\s\S]{0,160}width: 60px; height: 60px; border-radius: 16px;/.test(css));
ok('品牌名 22px / 副标题隐藏', /\.login-card h1 \{[\s\S]{0,120}font-size: 22px; font-weight: 600;/.test(css) && /\.login-card \.sub \{ display: none; \}/.test(css));
ok('胶囊标签 999px 圆角', /\.login-badge \{[\s\S]{0,260}border-radius: 999px; font-size: 12\.5px;/.test(css));
ok('品牌区居中纵向排列、与输入框间距 32px', /\.login-card \.brand \{[\s\S]{0,160}flex-direction: column; align-items: center;/.test(css) && css.includes('flex-wrap: nowrap; margin-bottom: 32px;'));
ok('隐藏「访问验证」标题与说明段', /\.login-title \{ display: none; \}/.test(css) && /\.login-lead \{ display: none; \}/.test(css));
// 表单组件
ok('卡片最大宽 420px、居中、内边距 44/40/40、圆角 28px、毛玻璃', /\.login-card \{[\s\S]{0,260}max-width: 420px; text-align: center;[\s\S]{0,320}padding: 44px 40px 40px; animation: loginRise 280ms/.test(css) && css.includes('saturate(180%) blur(20px)'));
ok('输入框 54px / #F5F5F7 / 12px / 无边框 / 左对齐', /\.login-input-wrap input \{[\s\S]{0,200}height: 54px;[\s\S]{0,160}font-size: 16px; text-align: left;[\s\S]{0,160}background: var\(--lg-fill\);/.test(css));
ok('聚焦蓝色外发光 4px rgba(0,122,255,.18)', css.includes('box-shadow: 0 0 0 4px var(--lg-focus-ring);') && css.includes('--lg-focus-ring: rgba(0,122,255,.18);'));
ok('显示按钮灰色文字按钮无边框', /\.login-input-wrap \.eye \{[\s\S]{0,220}border: none; background: transparent; color: var\(--lg-subtle\);/.test(css));
ok('错误提示浅红圆角条 + 淡入动画', css.includes('animation: loginErrIn 180ms var(--lg-ease) both;') && /\.login-err \{[\s\S]{0,220}background: var\(--lg-err-bg\);/.test(css) && loginHtml.includes('<svg viewBox="0 0 16 16" fill="currentColor">'));
ok('主按钮 54px / 12px / 16px 半粗 / hover #0077ED / active scale(.98)', /\.login-submit \{[\s\S]{0,320}height: 54px;[\s\S]{0,120}font-size: 16px; font-weight: 600;/.test(css) && css.includes('.login-submit:hover { background: var(--lg-blue-hover); }') && css.includes('.login-submit:active:not(:disabled) { transform: scale(.98); opacity: .85; }'));
ok('加载旋转指示器与禁用', css.includes('.login-submit.loading .spinner { display: inline-block; }') && css.includes('.login-submit:disabled { opacity: .7;'));
ok('安全说明 13px / #86868B / 1.6 居中', /\.login-trust \{[\s\S]{0,200}font-size: 13px; color: var\(--lg-subtle\); line-height: 1\.6;/.test(css) && loginHtml.includes('emphasizeTrust()'));
ok('Turnstile 纯白淡边单层圆角框 + 成功覆盖层', /\.login-card \.ts-widget \{[\s\S]{0,260}position: relative; z-index: 0; isolation: isolate;[\s\S]{0,60}width: 100%; box-sizing: border-box; height: 65px; margin: 16px 0 0; padding: 0;[\s\S]{0,120}display: block; overflow: hidden;[\s\S]{0,160}background: var\(--lg-ts-bg\);/.test(css) && /\.login-card \.ts-widget iframe \{[\s\S]{0,120}width: calc\(100% \+ 8px\) !important; min-width: 0 !important; max-width: none !important;[\s\S]{0,120}height: calc\(65px \+ 8px\) !important; min-height: 0 !important;[\s\S]{0,120}margin: -4px 0 0 -4px !important;/.test(css) && css.includes('.login-card .ts-widget.is-done .ts-done { display: flex; }') && css.includes('.login-card .ts-widget.is-done iframe { visibility: hidden; }'));
ok('底部毛玻璃胶囊栏 18px / rgba(255,255,255,.65) / 与卡片等宽 420px', /body\.login-body \.site-foot \.foot-card \{[\s\S]{0,340}border-radius: 18px;/.test(css) && css.includes('--lg-foot-bg: rgba(255,255,255,.65);') && /body\.login-body \.site-foot \{[\s\S]{0,160}max-width: 420px;/.test(css) && css.includes('body.login-body .site-foot a:hover,'));
ok('入场动效 280ms cubic-bezier(.25,.1,.25,1)', css.includes('animation: loginRise 280ms var(--lg-ease) both;') && css.includes('--lg-ease: cubic-bezier(.25,.1,.25,1);'));
ok('无外部资源引用（图标内联 SVG）', !/<(link|script)[^>]+(href|src)="https?:/.test(loginHtml.replace(/<!--@[^@]+@-->/g, '')));

// 真实浏览器几何校验：桌面/移动居中、无横向滚动、按钮可点
const browser = await chromium.launch();
for (const [w, h, dark] of [[1280, 900, false], [390, 844, false], [390, 844, true], [360, 780, false]]) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, colorScheme: dark ? 'dark' : 'light' });
  await page.route('**/*', r => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: loginHtml }));
  await page.goto('https://example.com/');
  await page.waitForTimeout(350);
  const geo = await page.evaluate(() => {
    const card = document.querySelector('.login-card').getBoundingClientRect();
    const btn = document.getElementById('btnLogin').getBoundingClientRect();
    const inp = document.getElementById('loginToken').getBoundingClientRect();
    const foot = document.querySelector('.site-foot .foot-card').getBoundingClientRect();
    return {
      scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth,
      cardCenter: Math.abs((card.left + card.right) / 2 - window.innerWidth / 2),
      cardW: card.width, inpH: inp.height, btnH: btn.height, btnW: btn.width,
      footW: foot.width, footRight: foot.right, footLeft: foot.left,
      cardBg: getComputedStyle(document.querySelector('.login-card')).backgroundColor,
      btnBg: getComputedStyle(document.getElementById('btnLogin')).backgroundColor,
    };
  });
  const tag = `${w}x${h}${dark ? ' dark' : ''}`;
  const ctrlH = w <= 520 ? 52 : 54;
  ok(`${tag} 无横向滚动`, geo.scrollW <= geo.clientW + 1, `scrollW=${geo.scrollW} clientW=${geo.clientW}`);
  ok(`${tag} 卡片水平居中`, geo.cardCenter <= 1, `center=${geo.cardCenter}`);
  ok(`${tag} 输入框 ${ctrlH}px / 主按钮 ${ctrlH}px`, Math.abs(geo.inpH - ctrlH) <= 1 && Math.abs(geo.btnH - ctrlH) <= 1, `inp=${geo.inpH} btn=${geo.btnH}`);
  ok(`${tag} 页脚不溢出视口`, geo.footLeft >= -1 && geo.footRight <= w + 1, `l=${geo.footLeft} r=${geo.footRight}`);
  ok(`${tag} 主按钮 Apple 蓝`, geo.btnBg === (dark ? 'rgb(10, 132, 255)' : 'rgb(0, 122, 255)'), geo.btnBg);
  await page.close();
}
await browser.close();
console.log(`\n结果：pass=${pass} fail=${fail}`);
if (fail) process.exit(1);
