// v3.3 主标签范式兼容测试：验证旧 API 别名仍可用，旧图标栏 DOM 保留供脚本兼容。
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
  SEND_TOKEN: 'test-send-token', READ_TOKEN: '',
};
const html = await (await worker.fetch(new Request('https://example.com/'), env)).text();

class MockXHR {
  constructor() { this.readyState = 0; this.status = 0; this.responseText = ''; }
  open() {} setRequestHeader() {}
  send() { this.readyState = 4; this.status = 200; this.responseText = JSON.stringify({ ok: true, messages: [] }); if (this.onreadystatechange) this.onreadystatechange(); if (this.onload) this.onload(); }
}
function makeDom(presetView) {
  const errors = []; const vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.message || e)));
  vc.on('error', (...a) => errors.push('console.error: ' + a.join(' ')));
  const dom = new JSDOM(html, {
    runScripts: 'dangerously', url: 'https://example.com/', virtualConsole: vc, pretendToBeVisual: true,
    beforeParse(w) {
      w.XMLHttpRequest = MockXHR;
      w.fetch = async () => ({ ok: true, status: 200, json: async () => ({ ok: true, messages: [] }) });
      if (presetView) w.localStorage.setItem('cfn_active_view', presetView);
    },
  });
  return { dom, errors };
}
let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra ? ' — ' + extra : '')); }
}

const { dom, errors } = makeDom();
const d = dom.window.document;
const W = dom.window;
await new Promise(r => setTimeout(r, 450));

// 旧图标栏 DOM 仍保留（兼容脚本），视觉由 CSS 隐藏
ok('旧图标栏 DOM 保留', !!d.querySelector('#rail'));
ok('rail-mode 已启用', d.body.classList.contains('rail-mode'));
ok('工作区面包屑存在', !!d.querySelector('#viewTitle') && !!d.querySelector('#viewStatus'));
ok('CFN_RAIL API 完整', ['show','openModal','closeModal','openSettings','closeSettings','switchSetting','current','groups'].every(k => typeof W.CFN_RAIL[k] !== 'undefined'));

// 旧 API 别名：openModal(id) 改为直接切视图
W.CFN_RAIL.openModal('sec-send');
await new Promise(r => setTimeout(r, 20));
ok('openModal 别名切到发送视图', d.querySelector('#sec-send').classList.contains('active-view'));
ok('openModal 不打开旧弹窗', d.querySelector('#modalOverlay').classList.contains('hidden'));

// openSettings(id) 别名：直接切到对应视图
W.CFN_RAIL.openSettings('sec-key');
await new Promise(r => setTimeout(r, 20));
ok('openSettings 别名切到密钥视图', d.querySelector('#sec-key').classList.contains('active-view'));
ok('openSettings 不打开旧抽屉', d.querySelector('#settingsOverlay').classList.contains('hidden'));

// show() 主入口 + current()
W.CFN_RAIL.show('sec-api', true);
await new Promise(r => setTimeout(r, 20));
ok('show 切到 API 视图', d.querySelector('#sec-api').classList.contains('active-view'));
ok('current 返回当前视图', W.CFN_RAIL.current() === 'sec-api');
ok('视图写入 localStorage', W.localStorage.getItem('cfn_active_view') === 'sec-api');

// 兼容别名：团队版切换到团队视图，个人版忽略
d.body.classList.add('team-mode');
W.CFN_RAIL.show('sec-team', true);
await new Promise(r => setTimeout(r, 20));
ok('团队版可切团队视图', d.querySelector('#sec-team').classList.contains('active-view'));
// 切回个人版（触发 applyEdition，自动离开团队视图）
const sw = d.querySelector('#chkTeamMode');
sw.checked = false;
sw.dispatchEvent(new W.Event('change', { bubbles: true }));
await new Promise(r => setTimeout(r, 20));
ok('切回个人版自动离开团队视图', !d.querySelector('#sec-team').classList.contains('active-view'));
W.CFN_RAIL.show('sec-home', true);
W.CFN_RAIL.openSettings('sec-team');
await new Promise(r => setTimeout(r, 20));
ok('个人版团队入口被忽略', !d.querySelector('#sec-team').classList.contains('active-view'));

// 核心 section 完整
const secIds = [...d.querySelectorAll('.section')].map(s => s.id);
['sec-home','sec-integration','sec-send','sec-channels','sec-reach','sec-rules','sec-key','sec-tips','sec-api','sec-team','sec-stats','sec-list'].forEach(id => {
  ok('功能区块保留 ' + id, secIds.includes(id));
});

// 历史设置视图：正常恢复为主标签视图
const { dom: dom2 } = makeDom('sec-rules');
const d2 = dom2.window.document;
await new Promise(r => setTimeout(r, 400));
ok('历史规则视图正常恢复', d2.querySelector('#sec-rules').classList.contains('active-view'));
ok('统计与通知仍在首页同屏', !!d2.querySelector('#homeGrid #sec-stats') && !!d2.querySelector('#homeGrid #sec-list'));

ok('无 JS 运行时错误', errors.length === 0, errors.join(' | '));
console.log('\nresult: pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);
