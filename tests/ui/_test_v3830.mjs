// v3.8.31 专项测试：网站 favicon 换成最新版 Apple 蓝品牌图标（与页面 logo 一致）。
// 旧 favicon 为 v3.6.6 紫色渐变 #8b6cf6→#5b3fd6；全站 logo 已升级为 Apple 蓝 #007AFF
// 圆角方块 + 白色四角星，本版把 favicon 同步为同款，内联 data URI 无需额外文件/请求。
import { webcrypto } from 'node:crypto';
if (!globalThis.crypto) globalThis.crypto = webcrypto;
import fs from 'node:fs/promises';
const mod = await import('../../worker.js');
const src = await fs.readFile(new URL('../../worker.js', import.meta.url), 'utf8');
const srcIndex = await fs.readFile(new URL('../../src/index.js', import.meta.url), 'utf8');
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

console.log('=== v3.8.31 网站 icon 更新专项 ===');
ok('版本 3.8.31', loginHtml.includes('3.8.31'));
ok('FAVICON_LINK 用 Apple 蓝 #007AFF 圆角方块', src.includes('<rect width="64" height="64" rx="16" fill="#007AFF"/>'));
ok('保留白色四角星路径', src.includes('d="M32 9c1.5 11 9.5 19 20.5 21-11 2-19 10-20.5 21-1.5-11-9.5-19-20.5-21C22.5 28 30.5 20 32 9z"'));
ok('移除旧紫色渐变', !src.includes('8b6cf6') && !src.includes('5b3fd6') && !src.includes('linearGradient id="g"'));
ok('favicon 与页面 logo 主色 --primary:#007AFF 一致', /--primary: #007AFF;/.test(css) && /--lg-blue: #007AFF;/.test(css));
ok('favicon 内联 data URI + encodeURIComponent', src.includes('const FAVICON_LINK =') && src.includes('data:image/svg+xml,') && src.includes('encodeURIComponent('));
ok('登录页注入 favicon', loginHtml.includes('rel="icon"') && loginHtml.includes('data:image/svg+xml'));
ok('favicon 在 <title> 之前', loginHtml.indexOf('rel="icon"') < loginHtml.indexOf('<title>'));
ok('src/index.js 旧紫色 logo 同步为 Apple 蓝', !srcIndex.includes('#8b6cf6') && srcIndex.includes('.logo { width:42px; height:42px; border-radius:12px; background:var(--primary);'));

// 解码 favicon 的 data URI，确认 SVG 结构是纯白四角星 + Apple 蓝底
const m = src.match(/const FAVICON_LINK = '<link rel="icon" type="image\/svg\+xml" href="data:image\/svg\+xml,' \+\s*encodeURIComponent\(\s*([\s\S]*?)\s*\)\s*\+ '" \/>';/);
ok('可解析 FAVICON_LINK 结构', !!m);
if (m) {
  const svgExpr = m[1].replace(/\s*\+\s*/g, '').replace(/'/g, '"');
  ok('SVG 含 rect(Apple 蓝) 与 path(白星)', svgExpr.includes('fill="#007AFF"') && svgExpr.includes('fill="#fff"') && svgExpr.includes('viewBox="0 0 64 64"'));
}
console.log(`\nresult: pass=${pass} fail=${fail}`);
if (fail) process.exit(1);
