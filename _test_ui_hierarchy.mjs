// v2.9 信息架构专项测试：两级分组、层级标识、当前位置与下一级入口一致性。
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
const html = await (await worker.fetch(new Request('https://example.com/'), env)).text();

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

const errors = [];
const vc = new VirtualConsole();
vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.message || e)));
vc.on('error', (...a) => errors.push('console.error: ' + a.join(' ')));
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

const nav = d.querySelector('#quickNav');
const navGroups = [...nav.querySelectorAll('.nav-group')].map(n => n.dataset.group).join(',');
ok('导航四个层级组且顺序正确', navGroups === 'start,channels,ops,workspace', navGroups);

const navIds = [...nav.querySelectorAll('a[data-nav]')].map(a => a.dataset.nav).join(',');
ok('导航含贴士入口且工作区三项在末组',
  navIds === 'sec-integration,sec-send,sec-channels,sec-reach,sec-rules,sec-key,sec-tips,sec-team,sec-stats,sec-list', navIds);

const map = {
  'sec-integration': 'start', 'sec-send': 'start',
  'sec-channels': 'channels', 'sec-reach': 'channels', 'sec-rules': 'channels',
  'sec-key': 'ops', 'sec-tips': 'ops',
  'sec-team': 'workspace', 'sec-stats': 'workspace', 'sec-list': 'workspace',
};
const allMapped = [...nav.querySelectorAll('a[data-nav]')].every(a => a.dataset.group === map[a.dataset.nav]);
ok('每个导航项均标注所属组且与组一致', allMapped);

const groups = [...d.querySelectorAll('.side-group')];
ok('面板四个分组（左三 + 工作区）', groups.length === 4, 'got ' + groups.length);
ok('分组顺序与导航一致', groups.map(g => g.dataset.group).join(',') === navGroups,
  groups.map(g => g.dataset.group).join(','));
ok('组头均有两位序号', [...d.querySelectorAll('.group-head')].every(g => /^0[1-4]$/.test(g.querySelector('.grp-no')?.textContent || '')));
ok('左三组可折叠', [...d.querySelectorAll('.panel-side .group-head')].every(g => g.getAttribute('role') === 'button' && g.querySelector('.grp-caret')));
const wsHead = d.querySelector('.panel-main .group-head');
ok('工作区组仅作层级标识不折叠', !!wsHead && !wsHead.getAttribute('role') && !wsHead.querySelector('.grp-caret'));

// 当前位置：点击导航后组标签、组头、区块三处一致高亮
nav.querySelector('a[data-nav="sec-reach"]').click();
ok('导航项选中', nav.querySelector('a[data-nav="sec-reach"]').classList.contains('active'));
ok('所属组标签高亮', nav.querySelector('.nav-group[data-group="channels"]').classList.contains('current'));
ok('所属面板组头高亮', d.querySelector('.side-group[data-group="channels"] .group-head').classList.contains('current'));
ok('目标区块左缘标识', d.querySelector('#sec-reach').classList.contains('in-view'));
ok('其他组未误高亮', !nav.querySelector('.nav-group[data-group="ops"]').classList.contains('current'));

// 下一级入口：折叠目标经导航点击后展开
const rules = d.querySelector('#sec-rules');
if (!rules.classList.contains('collapsed')) rules.querySelector('.tool-head').click();
ok('规则区块处于折叠态', rules.classList.contains('collapsed'));
nav.querySelector('a[data-nav="sec-rules"]').click();
ok('导航点击后自动展开下一级入口', !rules.classList.contains('collapsed'));

// 团队版导航 class 不被导航切换清掉
const teamLink = nav.querySelector('a[data-nav="sec-team"]');
ok('团队导航保留 team-only 标识', teamLink.classList.contains('team-only'));

ok('模块按钮文案与消息操作区分',
  d.querySelector('#btnExpandAll').textContent === '展开全部模块' &&
  d.querySelector('#btnCollapseAll').textContent === '折叠全部模块');
ok('i18n 新增键齐备',
  ['nav.tips', 'group.workspace', 'btn.expandModules', 'btn.collapseModules'].every(k =>
    d.querySelector('[data-i18n="' + k + '"]')));
ok('核心入口完整', ['sec-integration', 'sec-send', 'sec-channels', 'sec-reach', 'sec-rules',
  'sec-key', 'sec-tips', 'sec-team', 'sec-stats', 'sec-list'].every(id => !!d.getElementById(id)));
ok('无 JS 运行时错误', errors.length === 0, errors.join(' | '));

console.log('\nresult: pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);
