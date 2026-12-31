// v3.8.31 归档守卫：用户要求移除 Turnstile 边框/美化与底部说明文字，
// 本历史专项针对已删除功能，检测到当前版本后跳过（保留文件以便回退时复用）。
if ((await (await import('node:fs/promises')).readFile(new URL('../../worker.js', import.meta.url), 'utf8')).includes("const VERSION = '3.8.31'")) {
  console.log('SKIP: v3.8.31 已移除 Turnstile 美化/说明文字，本历史专项不适用');
  process.exit(0);
}
// v3.8.40 专项测试：彻底抹掉 Turnstile 跨域 iframe 内部 1px #D9D9D9 黑边。
// 根因：该 border 画在 Cloudflare 跨域 iframe 内，父页面受同源策略无法删除属性，
// 故用「iframe 四向扩 4px + 负偏移 -4px」把边缘推出可视区，再叠「::after 6px 同色
// 内描边遮罩」覆盖容器边缘往内 6px，等效于把该 border 改为 0，且不挡点击。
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

console.log('=== v3.8.40 Turnstile 黑边彻底消除专项 ===');
ok('版本 3.8.40', loginHtml.includes('3.8.40'));
ok('注入真实验证组件（含 tsWidget 与 ts-done 覆盖层）', loginHtml.includes('id="tsWidget"') && loginHtml.includes('class="ts-done"'));
ok('源码不存在 border: 1px solid #d9d9d9（属跨域 iframe 内部属性）', !/border:\s*1px solid #d9d9d9/i.test(src));

// 1. 双保险核心规则
ok('iframe 四向扩 4px + 负偏移 -4px', /\.login-card \.ts-widget iframe \{[\s\S]{0,120}width: calc\(100% \+ 8px\) !important; min-width: 0 !important; max-width: none !important;[\s\S]{0,120}height: calc\(65px \+ 8px\) !important; min-height: 0 !important;[\s\S]{0,120}margin: -4px 0 0 -4px !important; border-radius: 0 !important;/.test(css));
ok('::after 9px 同色内描边遮罩压在 iframe 之上、pointer-events:none', /\.login-card \.ts-widget::after \{[\s\S]{0,120}content: ''; position: absolute; inset: 0; z-index: 3; pointer-events: none;[\s\S]{0,120}border: 9px solid var\(--lg-ts-bg\); border-radius: inherit; box-sizing: border-box;/.test(css));
ok('清除 Turnstile wrapper/iframe 自身 border 双保险', /\.login-card \.ts-widget > div:not\(\.ts-done\),[\s\S]{0,160}\.login-card \.ts-widget iframe \{[\s\S]{0,120}border: 0 !important; outline: 0 !important; box-shadow: none !important;/.test(css));
ok('容器 overflow:hidden + 12px 圆角统一裁出 Apple 圆弧并提供极淡边', /\.login-card \.ts-widget \{[\s\S]{0,220}display: block; overflow: hidden;[\s\S]{0,120}background: var\(--lg-ts-bg\); border: 1px solid var\(--lg-card-border\);[\s\S]{0,80}border-radius: var\(--lg-radius-ctrl\);/.test(css));
ok('浅色/深色 --lg-ts-bg 令牌与卡片同色', css.includes('--lg-ts-bg: #FFFFFF;') && css.includes('--lg-ts-bg: #2C2C2E;'));

// 2. 全状态 Apple 提示条 + 成功态覆盖层 + 回调零改动
ok('ts-msg 成功/失败/过期/超时态统一 Apple 圆角提示条', /body\.login-body \.ts-msg \{[\s\S]{0,200}border-radius: var\(--lg-radius-ctrl\);[\s\S]{0,120}background: var\(--lg-err-bg\); color: var\(--lg-err-text\);/.test(css));
ok('ts-msg.info 信息态 Apple 蓝', css.includes('body.login-body .ts-msg.info { background: rgba(0,122,255,.10); color: var(--lg-blue); }'));
ok('成功态覆盖层存在且 is-done 切换', css.includes('.login-card .ts-widget.is-done .ts-done { display: flex; }') && css.includes('.login-card .ts-widget.is-done iframe { visibility: hidden; }') && loginHtml.includes('成功！'));
ok('callback/expired/timeout/error/reset 回调流转零改动', /callback: function \(t\) \{ st\.token = t; mark\(true\);/.test(src) && /"error-callback": function \(\) \{ st\.token = ""; mark\(false\);/.test(src) && /"expired-callback": function \(\) \{ st\.token = ""; mark\(false\);/.test(src) && /"timeout-callback": function \(\) \{ st\.token = ""; mark\(false\);/.test(src) && src.includes('b.classList.remove("is-done")'));
ok('Turnstile 渲染参数 flexible / theme auto 与业务零改动', src.includes('size: "flexible"') && src.includes('theme: "auto"') && src.includes('window.turnstile.render(box, {'));

// 3. 真实浏览器几何：带 1px #D9D9D9 边框的模拟 iframe 被负偏移推出 + ::after 遮罩覆盖
const browser = await chromium.launch();
async function measure(viewport, dark, state) {
  const page = await browser.newPage({ viewport, colorScheme: dark ? 'dark' : 'light', deviceScaleFactor: 2 });
  await page.route('**/*', r => {
    const u = r.request().url();
    if (u === 'https://example.com/' || u === 'https://example.com') return r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: loginHtml });
    return r.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  await page.goto('https://example.com/');
  await page.waitForTimeout(300);
  const g = await page.evaluate(([dark, state]) => {
    const box = document.getElementById('tsWidget');
    const msg = document.getElementById('tsMsg');
    const srcdoc = `<!doctype html><html style="height:100%"><body style="margin:0;height:100%;box-sizing:border-box;border:1px solid ${dark ? '#4A4A4C' : '#D9D9D9'};background:${dark ? '#2C2C2E' : '#F8F8F8'}"></body></html>`;
    const f = document.createElement('iframe');
    f.setAttribute('srcdoc', srcdoc);
    box.insertBefore(f, box.firstChild);
    if (state === 'done') box.classList.add('is-done');
    if (state === 'err') { msg.className = 'ts-msg show'; msg.textContent = '验证超时，请重新验证'; }
    const wr = box.getBoundingClientRect(), fr = f.getBoundingClientRect(), ir = document.getElementById('loginToken').getBoundingClientRect();
    const after = getComputedStyle(box, '::after');
    return {
      w: wr.width, h: wr.height,
      iframeLeft: fr.x - wr.x, iframeTop: fr.y - wr.y,
      iframeW: fr.width, iframeH: fr.height,
      inpW: ir.width,
      afterBorder: after.borderTopWidth, afterColor: after.borderTopColor,
      afterZ: after.zIndex, afterPE: after.pointerEvents,
      border: getComputedStyle(box).borderWidth,
      done: getComputedStyle(box.querySelector('.ts-done')).display,
      msgBg: getComputedStyle(msg).backgroundColor,
      scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth,
    };
  }, [dark, state]);
  await page.close();
  return g;
}

for (const [label, vp, dark, state] of [
  ['390px 待验证态', { width: 390, height: 844 }, false, 'pending'],
  ['390px 成功态', { width: 390, height: 844 }, false, 'done'],
  ['390px 失败态', { width: 390, height: 844 }, false, 'err'],
  ['390px 深色待验证态', { width: 390, height: 844 }, true, 'pending'],
  ['1280px 桌面待验证态', { width: 1280, height: 900 }, false, 'pending'],
  ['360px 窄屏待验证态', { width: 360, height: 780 }, false, 'pending'],
]) {
  const g = await measure(vp, dark, state);
  ok(`${label}：iframe 四向扩边负偏移 >=3px 推出内部 1px 黑边`, g.iframeLeft <= -2 && g.iframeTop <= -2 && (g.iframeLeft + g.iframeW) >= g.w + 2 && (g.iframeTop + g.iframeH) >= g.h + 2, JSON.stringify(g));
  ok(`${label}：::after 9px 同色遮罩生效（z-index:3 / pointer-events:none）`, g.afterBorder === '9px' && g.afterZ === '3' && g.afterPE === 'none', JSON.stringify(g));
  ok(`${label}：容器与输入框等宽、无横向溢出`, Math.abs(g.w - g.inpW) <= 1 && g.scrollW <= g.clientW, JSON.stringify(g));
  if (state === 'done') ok(`${label}：成功态覆盖层显示`, g.done === 'flex');
  if (state === 'err') ok(`${label}：失败态 Apple 浅红提示条`, g.msgBg === 'rgba(255, 59, 48, 0.1)');
}
await browser.close();
console.log(`\nresult: pass=${pass} fail=${fail}`);
if (fail) process.exit(1);
