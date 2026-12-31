// v3.8.31 归档守卫：用户要求移除 Turnstile 边框/美化与底部说明文字，
// 本历史专项针对已删除功能，检测到当前版本后跳过（保留文件以便回退时复用）。
if ((await (await import('node:fs/promises')).readFile(new URL('../../worker.js', import.meta.url), 'utf8')).includes("const VERSION = '3.8.31'")) {
  console.log('SKIP: v3.8.31 已移除 Turnstile 美化/说明文字，本历史专项不适用');
  process.exit(0);
}
// v3.8.39 专项测试：Turnstile 成功态纯白淡边覆盖层，达成与未验证态一致的干净视觉。
// 覆盖 callback / expired / timeout / error / reset 的 is-done 切换，业务与 token 校验零改动。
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
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (extra ? ' → ' + extra : '')); } };

console.log('=== v3.8.39 Turnstile 成功态覆盖层专项 ===');
ok('版本 3.8.39', loginHtml.includes('3.8.39'));
ok('注入真实验证组件（含 tsWidget 与 ts-done 覆盖层）', loginHtml.includes('id="tsWidget"') && loginHtml.includes('class="ts-done"'));
ok('覆盖层为内联 SVG 图标，无外部资源', loginHtml.includes('ts-done-check') && loginHtml.includes('viewBox="0 0 24 24"') && !/<img[^>]+src="https?:/.test(loginHtml));
ok('容器与覆盖层均用 --lg-ts-bg 与卡片融合', /\.login-card \.ts-widget \{[\s\S]{0,300}background: var\(--lg-ts-bg\);/.test(css) && /\.login-card \.ts-widget \.ts-done \{[\s\S]{0,260}background: var\(--lg-ts-bg\);/.test(css));
ok('is-done 切换覆盖层显示 + iframe 隐藏', css.includes('.login-card .ts-widget.is-done .ts-done { display: flex; }') && css.includes('.login-card .ts-widget.is-done iframe { visibility: hidden; }'));
ok('回调成功 mark(true)，错误/过期/超时 mark(false)', /callback: function \(t\) \{ st\.token = t; mark\(true\);/.test(src) && /"error-callback": function \(\) \{ st\.token = ""; mark\(false\);/.test(src) && /"expired-callback": function \(\) \{ st\.token = ""; mark\(false\);/.test(src) && /"timeout-callback": function \(\) \{ st\.token = ""; mark\(false\);/.test(src));
ok('reset 清除 is-done', src.includes('b.classList.remove("is-done")'));
ok('mark 函数定义于 draw 内并作用于容器', src.includes('function mark(done) { box.classList.toggle("is-done", !!done); }'));
ok('token 校验与业务接口零改动', src.includes('size: "flexible"') && src.includes('theme: "auto"') && src.includes('window.turnstile.render(box, {'));
ok('登录页文案零改动（占位符 READ_TOKEN）', loginHtml.includes('请输入查看密钥（READ_TOKEN）'));

// 真实浏览器：模拟回调流转，验证覆盖层显示/隐藏随 is-done 切换一致
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
await page.route('**/*', r => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: loginHtml }));
await page.goto('https://example.com/');
await page.waitForTimeout(300);
const states = await page.evaluate(() => {
  const w = document.getElementById('tsWidget');
  const ifr = document.createElement('iframe');
  ifr.style.cssText = 'width:100%;height:65px;border:0;background:#F8F8F8;';
  w.insertBefore(ifr, w.firstChild);
  const snap = () => ({
    done: getComputedStyle(w.querySelector('.ts-done')).display,
    ifr: getComputedStyle(ifr).visibility,
  });
  const before = snap();
  w.classList.add('is-done');       // 模拟 callback 成功
  const afterSuccess = snap();
  w.classList.remove('is-done');    // 模拟 expired / timeout / reset
  const afterReset = snap();
  return { before, afterSuccess, afterReset };
});
ok('待验证态：覆盖层隐藏、iframe 可见', states.before.done === 'none' && states.before.ifr === 'visible');
ok('成功态：覆盖层显示、iframe 隐藏', states.afterSuccess.done === 'flex' && states.afterSuccess.ifr === 'hidden');
ok('重置态：覆盖层隐藏、iframe 可见', states.afterReset.done === 'none' && states.afterReset.ifr === 'visible');
await page.close();
await browser.close();
console.log(`\n结果：pass=${pass} fail=${fail}`);
if (fail) process.exit(1);
