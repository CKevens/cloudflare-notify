// v3.8.45 专项测试：「使用帮助」Apple UI 分组卡上手指南
// 1) 5 组结构化内容（三步快速开始 / 三把密钥 / 常见接入方式 / 功能菜单速览 / 遇到问题）+ 引导语 + 底部胶囊
// 2) 中英 i18n：data-i18n-html="tips.help" 与 D.zh/D.en 的 tips.help 完整切换
// 3) 弹窗显隐规则不被破坏（#sec-tips 不使用 !important 覆盖 .side-popup-body #sec-tips）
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
    window.fetch = async () => ({ ok: true, status: 200, json: async () => ({ ok: true, messages: [], settings: null }) });
    window.scrollTo = () => {};
  },
});
await new Promise(r => setTimeout(r, 400));
const d = dom.window.document;
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (extra ? ' → ' + extra : '')); } };

console.log('\n=== 1. 结构与内容 ===');
ok('版本 3.8.45', src.includes("const VERSION = '3.8.45';"));
const sec = d.getElementById('sec-tips');
ok('保留 .tool-head（弹窗去重标题栏来源）', !!sec.querySelector('.tool-head h2[data-i18n="tips.title"]'));
const body = sec.querySelector('.help-body[data-i18n-html="tips.help"]');
ok('内容区用 data-i18n-html="tips.help"', !!body);
ok('引导语 .help-lead 存在', !!body.querySelector('.help-lead b'));
const groups = body.querySelectorAll('.help-group');
ok('5 个分组齐全', groups.length === 5, String(groups.length));
const icos = Array.from(body.querySelectorAll('.help-group-head .help-sec-ico')).map(e => e.textContent.trim());
ok('分组编号 1-5', icos.join(',') === '1,2,3,4,5', icos.join(','));
ok('分组徽章配色类齐全', ['c-blue','c-red','c-green','c-orange','c-gray'].every(c => body.querySelector('.help-sec-ico.' + c)));
ok('三步快速开始（3 个 .help-step + 01/02/03）',
  body.querySelectorAll('.help-step').length === 3 &&
  Array.from(body.querySelectorAll('.help-step-no')).map(e => e.textContent.trim()).join(',') === '01,02,03');
ok('curl 代码块含 /send?token= 与轮换密钥占位',
  !!body.querySelector('.help-code code') && body.querySelector('.help-code code').textContent.includes('/send?token='));
ok('三把密钥彩色胶囊（SEND_TOKEN / 轮换推送密钥 / READ_TOKEN）',
  body.querySelectorAll('.help-kv-row').length === 3 &&
  !!body.querySelector('.help-key-tag.t-admin') && !!body.querySelector('.help-key-tag.t-rotate') && !!body.querySelector('.help-key-tag.t-read'));
ok('常见接入方式 4 张卡', body.querySelectorAll('.help-card').length === 4);
ok('接入卡图标 4 色', ['i-blue','i-orange','i-cyan','i-purple'].every(c => body.querySelector('.help-card-ico.' + c)));
ok('功能菜单速览 7 项', body.querySelectorAll('.help-menu > div').length === 7);
ok('遇到问题 2 条 FAQ', body.querySelectorAll('.help-faq > div').length === 2);
ok('底部 API 文档 / GitHub / 单文件胶囊保留',
  sec.querySelectorAll('.tips-foot a').length === 2 && !!sec.querySelector('.tips-foot span'));

console.log('\n=== 2. 中英 i18n 切换 ===');
const i18n = dom.window.I18N;
ok('I18N 暴露', !!i18n);
ok('apply 支持 data-i18n-html', src.includes("querySelectorAll('[data-i18n-html]')"));
ok('D.zh 含 tips.help', !!(i18n.dict.zh && i18n.dict.zh['tips.help'] && i18n.dict.zh['tips.help'].includes('三步快速开始')));
ok('D.en 含 tips.help', !!(i18n.dict.en && i18n.dict.en['tips.help'] && i18n.dict.en['tips.help'].includes('Quick start in 3 steps')));
i18n.setLang('en'); i18n.apply();
ok('切英文后内容变为英文', body.querySelector('.help-group-head b').textContent.includes('Quick start'));
ok('切英文后仍有 5 组与 3 步', body.querySelectorAll('.help-group').length === 5 && body.querySelectorAll('.help-step').length === 3);
i18n.setLang('zh'); i18n.apply();
ok('切回中文后内容恢复中文', body.querySelector('.help-group-head b').textContent.includes('三步快速开始'));

console.log('\n=== 3. 弹窗显隐与暗色令牌 ===');
ok('保留 .side-popup-body #sec-tips { display: none; }', src.includes('.side-popup-body #sec-tips { display: none; }'));
ok('active 态用精确规则显示，无 !important 破坏',
  src.includes('.side-popup-body #sec-tips.active { display: block; }') &&
  !/#sec-tips \{ display: block !important/.test(src));
ok('卡片用 var(--card-solid)/var(--fill) 主题令牌',
  src.includes('#sec-tips .help-step {') && /background: var\(--card-solid\)/.test(src));
ok('胶囊暗色态覆盖', src.includes(':root[data-theme="dark"] #sec-tips .help-key-tag.t-admin'));
ok('响应式移动单列', src.includes('#sec-tips .help-grid, #sec-tips .help-menu { grid-template-columns: 1fr; }'));
ok('代码块防撑破容器（min-width:0 + overflow-x:auto）',
  /#sec-tips \.help-step \{[^}]*min-width: 0;/.test(src) &&
  /#sec-tips \.help-code \{[^}]*overflow-x: auto; max-width: 100%; min-width: 0;/.test(src));

ok('无 JS 运行错误', errors.length === 0, errors.join(' | '));
console.log(`\nresult: pass=${pass} fail=${fail}`);
dom.window.close();
process.exit(fail ? 1 : 0);
