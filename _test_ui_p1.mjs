// P1 展示层专项测试：分组、图标、命名、徽章语义、间距、选中态与滚动联动。
import { webcrypto } from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire('file:///C:/Users/Administrator/.workbuddy/binaries/node/workspace/');
const { JSDOM, VirtualConsole } = require('jsdom');

if (!globalThis.crypto) globalThis.crypto = webcrypto;

const mod = await import('./worker.js');
const worker = mod.default;
const env = {
  APP_NAME: 'Cloudflare Notify',
  NOTIFICATIONS: { get: async () => null, put: async () => {}, list: async () => ({ keys: [], list_complete: true }) },
  SEND_TOKEN: 'test-send-token',
  READ_TOKEN: '',
};
const resp = await worker.fetch(new Request('https://example.com/'), env);
const html = await resp.text();

const errors = [];
const vc = new VirtualConsole();
vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.message || e)));
vc.on('error', (...a) => errors.push('console.error: ' + a.join(' ')));

class MockXHR {
  constructor() { this.readyState = 0; this.status = 0; this.responseText = ''; }
  open() {}
  setRequestHeader() {}
  send() {
    this.readyState = 4; this.status = 200;
    this.responseText = JSON.stringify({ ok: true, messages: [] });
    if (this.onreadystatechange) this.onreadystatechange();
    if (this.onload) this.onload();
  }
}

const dom = new JSDOM(html, {
  runScripts: 'dangerously',
  url: 'https://example.com/',
  virtualConsole: vc,
  beforeParse(window) {
    window.XMLHttpRequest = MockXHR;
    window.fetch = async () => ({ ok: true, status: 200, json: async () => ({ ok: true, messages: [] }) });
  },
});
await new Promise(r => setTimeout(r, 400));
const d = dom.window.document;
let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra ? ' — ' + extra : '')); }
}

const groups = [...d.querySelectorAll('.panel-side .side-group')];
ok('三个分组存在', groups.length === 3, 'got ' + groups.length);
ok('分组顺序正确', groups.map(g => g.dataset.group).join(',') === 'start,channels,ops',
  groups.map(g => g.dataset.group).join(','));

const ids = g => [...g.querySelectorAll('section.section')].map(s => s.id).join(',');
ok('快速开始含接入+发送', ids(groups[0]) === 'sec-integration,sec-send', ids(groups[0]));
ok('通道配置含渠道+直达+规则', ids(groups[1]) === 'sec-channels,sec-reach,sec-rules', ids(groups[1]));
ok('安全与运维含密钥+小贴士+API', ids(groups[2]) === 'sec-key,sec-tips,sec-api', ids(groups[2]));

const allSections = [...d.querySelectorAll('.panel .section')];
const noIcon = allSections.filter(s => !s.querySelector('.sec-title .sec-ico svg'));
ok('全部区块头均有 16px 图标', noIcon.length === 0, noIcon.map(s => s.id).join(','));

// 服务端初始 class 用未执行脚本的静态 DOM 校验，避免异步赋值覆盖
const s = new JSDOM(html, { runScripts: 'outside-only' }).window.document;
ok('接入徽章为 idle', !!s.querySelector('#sec-integration .tool-badge.idle'));
ok('规则徽章为 optional', !!s.querySelector('#ruleBadge.optional'));
ok('渠道徽章为 loading（初始态）', !!s.querySelector('#channelBadge.loading'));
ok('直达徽章为 loading（初始态）', !!s.querySelector('#reachBadge.loading'));
ok('密钥徽章为 loading（初始态）', !!s.querySelector('#keyBadge.loading'));
ok('企微徽章为 idle', !!s.querySelector('#wecomBadge.idle'));
ok('小贴士徽章为 optional', !!s.querySelector('#sec-tips .tool-badge.optional'));

const navIds = [...d.querySelectorAll('#quickNav a[data-nav]')].map(a => a.dataset.nav).join(',');
ok('导航顺序与页面顺序一致',
  navIds === 'sec-integration,sec-send,sec-channels,sec-reach,sec-rules,sec-key,sec-tips,sec-team,sec-stats,sec-list', navIds);
ok('发送区块标题为短名「发送测试」', d.querySelector('#sec-send h2')?.textContent === '发送测试');
ok('三个组头 i18n 键存在',
  ['group.start', 'group.channels', 'group.ops'].every(k => d.querySelector('[data-i18n="' + k + '"]')));

ok('无遗留内联 margin-top', !/class="row" style="margin-top/.test(html));
ok('滚动联动 CSS 存在', /\.section\.in-view\s*\{/.test(html) && /\.quick-nav a\.active::after/.test(html));
ok('IntersectionObserver 联动代码存在', /bindSectionSpy/.test(html) && /IntersectionObserver/.test(html));
ok('无 JS 运行时错误', errors.length === 0, errors.join(' | '));

console.log('\nresult: pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);
