// v3.8.44 专项测试：推送接入示例代码块 Apple UI 字体美化（正体注释、加大字号行高、Xcode 语义配色）
import fs from 'node:fs';
import { webcrypto } from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire('file:///C:/Users/Administrator/.workbuddy/binaries/node/workspace/');
const { JSDOM, VirtualConsole } = require('jsdom');
if (!globalThis.crypto) globalThis.crypto = webcrypto;
const mod = await import('../../worker.js');
const env = {
  APP_NAME: 'Cloudflare Notify',
  NOTIFICATIONS: { get: async () => null, put: async () => {}, list: async () => ({ keys: [], list_complete: true }) },
  SEND_TOKEN: 'test-send-token', READ_TOKEN: '',
};
const html = await (await mod.default.fetch(new Request('https://example.com/'), env)).text();
const src = fs.readFileSync(new URL('../../worker.js', import.meta.url), 'utf8');
const errors = [];
const vc = new VirtualConsole();
vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.message || e)));
vc.on('error', (...a) => errors.push('console.error: ' + a.join(' ')));
const dom = new JSDOM(html, {
  runScripts: 'dangerously', url: 'https://example.com/', virtualConsole: vc,
  beforeParse(window) {
    window.XMLHttpRequest = class { open() {} setRequestHeader() {} send() { this.readyState = 4; this.status = 200; this.responseText = '{}'; if (this.onload) this.onload(); } };
    window.fetch = async (u) => ({
      ok: true, status: 200,
      json: async () => String(u).includes('/api/status')
        ? { ok: true, needSendToken: false, wecomConfigured: true, adminMode: true, version: '3.8.44',
            channels: [{ id: 'wecom', configured: true, enabled: true }],
            diagnostics: { kvOk: true, sendTokenSet: true, readTokenSet: true, wecomWebhookSet: true,
              turnstileEnabled: true, turnstileMisconfigured: false, delivery: { consecutiveFailures: 0 } } }
        : { ok: true, messages: [], settings: null },
    });
    window.scrollTo = () => {};
  },
});
await new Promise(r => setTimeout(r, 400));
const d = dom.window.document;
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (extra ? ' → ' + extra : '')); } };

console.log('=== 1. 版本与代码块结构 ===');
ok('版本号 3.8.44', src.includes("const VERSION = '3.8.44'"));
ok('代码块容器 .code-body + .intg-code 存在', !!d.querySelector('.code-body > pre.intg-code#intgCode'));
ok('代码块在推送接入弹窗 section 内', !!d.querySelector('#sec-integration .code-body #intgCode'));
ok('11 种示例标签渲染', d.querySelectorAll('#intgTabs .intg-tab').length === 11,
  '实际 ' + d.querySelectorAll('#intgTabs .intg-tab').length);

console.log('\n=== 2. 去除斜体 ===');
ok('全局无 font-style:italic 残留', !/font-style\s*:\s*italic/.test(src));
ok('.tok-com 默认正体', /\.tok-com\s*\{\s*color:#A1A1A6;\s*font-style:normal;\s*\}/.test(src));
ok('明亮模式 .tok-com 无斜体', /:root\[data-theme="light"\]\s*\.tok-com\s*\{\s*color:#6E6E73;\s*\}/.test(src));

console.log('\n=== 3. Apple UI 字体与布局 ===');
ok('字号 12.5px + 行高 1.78', /font-size:12\.5px;\s*line-height:1\.78;\s*letter-spacing:\.01em;/.test(src));
ok('关闭连字 + 抗锯齿', src.includes('font-variant-ligatures:none') && src.includes('-webkit-font-smoothing:antialiased'));
ok('Apple 分组灰背景 var(--fill) + 圆角 12px', /border-radius:12px;\s*border:var\(--line\);\s*background:var\(--fill\);/.test(src));
ok('中文字体回退（苹方/雅黑）', src.includes('"PingFang SC"') && src.includes('"Microsoft YaHei"'));
ok('等宽字体栈（SF Mono）', src.includes('"SF Mono"') && src.includes('SFMono-Regular'));
ok('intg-code 右侧留白 46px 避让复制按钮', /\.intg-code\s*\{\s*margin:0;\s*padding:12px 46px 12px 14px;/.test(src));
ok('移动端代码块字号行高', /\.code-body\s*\{\s*max-height:240px;\s*font-size:12\.5px;\s*line-height:1\.75;\s*\}/.test(src));

console.log('\n=== 4. Xcode 语义配色（明暗两套）===');
ok('暗色关键字紫 #BF5AF2', /\.tok-kw\s*\{\s*color:#BF5AF2;\s*font-weight:600;\s*\}/.test(src));
ok('暗色字符串绿 #30D158', /\.tok-str\s*\{\s*color:#30D158;\s*\}/.test(src));
ok('暗色数字橙 #FF9F0A', /\.tok-num\s*\{\s*color:#FF9F0A;\s*\}/.test(src));
ok('明亮关键字紫 #AF52DE', /:root\[data-theme="light"\]\s*\.tok-kw\s*\{\s*color:#AF52DE;\s*\}/.test(src));
ok('明亮字符串绿 #248A3D', /:root\[data-theme="light"\]\s*\.tok-str\s*\{\s*color:#248A3D;\s*\}/.test(src));
ok('明亮数字橙 #C86A00', /:root\[data-theme="light"\]\s*\.tok-num\s*\{\s*color:#C86A00;\s*\}/.test(src));

console.log('\n=== 5. 高亮渲染与弹窗交互 ===');
ok('highlight 输出 tok-com 正体注释 span', src.includes("'<span class=\"tok-com\">' + esc(s.slice(i, j)) + '</span>'"));
ok('highlight 输出 tok-str / tok-num / tok-kw', src.includes('class="tok-str"') && src.includes('class="tok-num"') && src.includes('class="tok-kw"'));
const btn = d.querySelector('.intg-tab');
btn.click();
await new Promise(r => setTimeout(r, 80));
ok('点击标签激活态', btn.classList.contains('active'));
ok('示例内容已渲染到 #intgCode', (d.getElementById('intgCode').textContent || '').length > 20);
ok('渲染结果含正体注释 span', !!d.querySelector('#intgCode .tok-com'));

console.log('\n=== 6. 无 JS 错误 ===');
ok('无运行时错误', errors.length === 0, errors.join(' | '));

dom.window.close();
console.log('\nresult: pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);
