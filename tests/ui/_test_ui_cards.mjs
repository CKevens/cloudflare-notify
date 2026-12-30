// v3.4.0 UI 专项测试：回归 v2.7 双列面板 + 方片卡片 + 柔和阴影。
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
  SEND_TOKEN: 'test-send-token',
  READ_TOKEN: '',
};
const html = await (await mod.default.fetch(new Request('https://example.com/'), env)).text();

const errors = [];
const vc = new VirtualConsole();
vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.message || e)));
vc.on('error', (...a) => errors.push('console.error: ' + a.join(' ')));

class MockXHR {
  constructor() { this.readyState = 0; this.status = 0; this.responseText = ''; }
  open(m, u) { this._u = u; }
  setRequestHeader() {}
  send() {
    this.readyState = 4; this.status = 200;
    this.responseText = this._u.includes('/api/messages')
      ? JSON.stringify({ ok: true, messages: [] })
      : this._u.includes('/api/status')
        ? JSON.stringify({ ok: true, version: '3.4.0', rotatingKeyReady: false })
        : JSON.stringify({ ok: true });
    if (this.onreadystatechange) this.onreadystatechange();
    if (this.onload) this.onload();
  }
}

const dom = new JSDOM(html, {
  runScripts: 'dangerously', url: 'https://example.com/', virtualConsole: vc,
  beforeParse(window) {
    window.XMLHttpRequest = MockXHR;
    window.fetch = async () => ({ ok: true, status: 200, json: async () => ({ ok: true, messages: [] }) });
    window.scrollTo = () => {};
  },
});
await new Promise(r => setTimeout(r, 400));
const d = dom.window.document;
let pass = 0, fail = 0;
function ok(name, cond, extra) { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (extra ? ' → ' + extra : '')); } }

const ALL_IDS = ['sec-integration', 'sec-channels', 'sec-reach', 'sec-rules', 'sec-key', 'sec-send', 'sec-tips', 'sec-team', 'sec-stats', 'sec-list'];
const css = html;

// 1. v2.7 布局骨架回归
ok('恢复 v2.7 双列面板', !!d.querySelector('.panel-cols .panel-side') && !!d.querySelector('.panel-cols .panel-main'));
ok('保留顶部快捷导航', !!d.querySelector('#quickNav .nav-status'));
ok('快捷工具栏 3 个全局按钮（无重复分区锚点）', d.querySelectorAll('#quickNav a[data-nav]').length === 0 && d.querySelectorAll('#quickNav .quick-action').length === 3);
ok('面板外层不再是整体大卡片', css.includes('.panel { background: transparent; border: 0; box-shadow: none'));
ok('全宽单列平铺 + 主区统计与通知左右并排', /\.panel-cols\s*\{[^}]*display: grid;[^}]*grid-template-columns: minmax\(0, 1fr\);[^}]*gap: 16px/.test(css) && /\.panel-main\s*\{[^}]*display: grid;[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);[^}]*gap: 16px/.test(css));

// 2. 全部模块仍是独立卡片
const sections = Array.from(d.querySelectorAll('.section'));
ok('10 个功能区块齐全', ALL_IDS.every(id => !!d.getElementById(id)), ALL_IDS.filter(id => !d.getElementById(id)).join(','));
ok('每个区块都带 section 类', ALL_IDS.every(id => d.getElementById(id).classList.contains('section')));
ok('所有区块位于面板两列内', sections.every(s => !!s.closest('.panel-side, .panel-main')));
ok('区块不再用 border-top 相连', !css.includes('.section + .section { border-top'));
ok('区块使用圆角 20px（Apple 卡片）', css.includes('border-radius: var(--radius-card); box-shadow: var(--card-shadow)') && css.includes('--radius-card: 20px'));
ok('区块定义独立阴影变量', (css.match(/--card-shadow:/g) || []).length >= 2);
ok('区块悬停加深阴影', css.includes('.section:hover { box-shadow: var(--card-shadow-hover); }'));
ok('卡片顶部有强调色条', css.includes('.section::before'));
ok('标题前有彩色标识块', css.includes('.section h2::before'));
ok('标题区与内容用发丝线分隔', css.includes('.section .tool-head { padding-bottom: 12px; margin-bottom: 14px; border-bottom: var(--line); }'));

// 3. 每个功能一种强调色
ok('10 个功能各有强调色', ALL_IDS.every(id => css.includes('#' + id + ' { --accent:')), ALL_IDS.filter(id => !css.includes('#' + id + ' { --accent:')).join(','));
const accents = new Set((css.match(/--accent:\s*#[0-9a-f]{6}/gi) || []).map(s => s.replace(/\s/g, '')));
ok('强调色互不重复', accents.size === 10, String(accents.size));

// 4. 快捷导航也卡片化
ok('快捷工具栏带卡片阴影', css.includes('.quick-nav {') && css.includes('border-radius:14px; box-shadow:var(--card-shadow)'));
ok('快捷按钮有背景底色', css.includes('border-radius:999px; padding:6px 12px; background:var(--bg)'));

// 5. 旧范式彻底移除
ok('无顶部主标签栏', !d.querySelector('#tabbar, #mainTabs'));
ok('无设置中心抽屉', !d.querySelector('#settingsOverlay'));
ok('无弹窗容器', !d.querySelector('#modalOverlay'));
ok('无 rail-mode 遗留', !css.includes('rail-mode'));

// 6. 表单与关键字段保留
ok('发送表单字段保留', !!d.querySelector('#fTitle') && !!d.querySelector('#fContent'));
ok('团队版开关保留', !!d.querySelector('#chkTeamMode'));
const VERSION = (fs.readFileSync(new URL('../../worker.js', import.meta.url), 'utf8').match(/const VERSION\s*=\s*'([^']+)'/) || [])[1] || '';
ok('版本号与源码一致', !!VERSION && html.includes(VERSION), VERSION);
ok('移动端面板单列', css.includes('.panel-cols { grid-template-columns:1fr; }'));
ok('无 JS 运行时错误', errors.length === 0, errors.join(' | '));

console.log('result: pass=' + pass + ' fail=' + fail);
dom.window.close();
if (fail) process.exit(1);
