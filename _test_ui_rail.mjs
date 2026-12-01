// v3.2 图标栏精简 + 设置中心专项测试。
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

const rail = d.querySelector('#rail');
const items = [...rail.querySelectorAll('.rail-item')];
const ids = items.map(i => i.dataset.view).join(',');

ok('图标栏存在', !!rail);
ok('rail-mode 已启用', d.body.classList.contains('rail-mode'));
ok('图标栏精简为 5 个入口', ids === 'sec-home,sec-send,sec-settings,sec-stats,sec-list', ids);
ok('设置入口存在', !!items.find(i => i.dataset.settings === '1'));
ok('图标栏搜索框存在', !!d.querySelector('#railSearch'));
ok('工作区面包屑存在', !!d.querySelector('#viewTitle') && !!d.querySelector('#viewStatus'));

// 单工作区：默认仅一个视图可见
const activeViews = [...d.querySelectorAll('.section.active-view')];
ok('默认仅一个激活视图', activeViews.length === 1, activeViews.map(s => s.id).join(','));
ok('默认激活首页', activeViews[0] && activeViews[0].id === 'sec-home');
ok('图标栏首个入口高亮', items[0].classList.contains('active') && items[0].getAttribute('aria-current') === 'page');

// 统计/通知入口回到首页并定位卡片
items.find(i => i.dataset.view === 'sec-stats').click();
await new Promise(r => setTimeout(r, 50));
ok('统计入口回到首页视图', d.querySelector('#sec-home').classList.contains('active-view'));
ok('统计入口回首页后高亮首页', items.find(i => i.dataset.view === 'sec-home').classList.contains('active'));
ok('统计写入 localStorage', W.localStorage.getItem('cfn_active_view') === 'sec-home');

// 切换视图入口：发送走独立弹窗
items.find(i => i.dataset.view === 'sec-send').click();
await new Promise(r => setTimeout(r, 20));
ok('发送入口打开独立弹窗', !d.querySelector('#modalOverlay').classList.contains('hidden'));
W.CFN_RAIL.closeModal();
await new Promise(r => setTimeout(r, 20));

// 设置入口打开设置中心
items.find(i => i.dataset.settings === '1').click();
await new Promise(r => setTimeout(r, 30));
ok('设置入口打开设置中心抽屉', !d.querySelector('#settingsOverlay').classList.contains('hidden'));
ok('设置中心 8 个标签', d.querySelectorAll('#settingsTabs .settings-tab').length === 8, String(d.querySelectorAll('#settingsTabs .settings-tab').length));
ok('设置中心默认显示接入', d.querySelector('#settingsBody #sec-integration') && d.querySelector('#settingsBody #sec-integration').classList.contains('active-setting'));
W.CFN_RAIL.closeSettings();
await new Promise(r => setTimeout(r, 30));

// 所有核心功能入口完整（设置类 section 归位后仍在 DOM）
const secIds = [...d.querySelectorAll('.section')].map(s => s.id);
['sec-home','sec-integration','sec-send','sec-channels','sec-reach','sec-rules','sec-key','sec-tips','sec-api','sec-team','sec-stats','sec-list'].forEach(id => {
  ok('功能区块保留 ' + id, secIds.includes(id));
});

// 图标栏搜索过滤
const railSearch = d.querySelector('#railSearch');
railSearch.value = '设置';
railSearch.dispatchEvent(new W.Event('input', { bubbles: true }));
ok('搜索过滤保留设置入口', !items.find(i => i.dataset.settings === '1').classList.contains('filtered-out'));
ok('搜索过滤隐藏通知入口', items.find(i => i.dataset.view === 'sec-list').classList.contains('filtered-out'));
railSearch.value = '';
railSearch.dispatchEvent(new W.Event('input', { bubbles: true }));
ok('清空搜索恢复全部入口', items.every(i => !i.classList.contains('filtered-out')));

// 状态点同步到图标栏
ok('统计状态点为 load 或 on', /load|on/.test(d.querySelector('[data-dot="sec-stats"]').className));
ok('工作区状态镜像存在', !!d.querySelector('#viewStatus').textContent);

// 恢复上次视图：设置类历史值应回退首页
const { dom: dom2 } = makeDom('sec-rules');
const d2 = dom2.window.document;
await new Promise(r => setTimeout(r, 400));
ok('历史设置视图回退首页', d2.querySelector('#sec-home').classList.contains('active-view'));
ok('统计与通知已移入首页同屏', !!d2.querySelector('#homeGrid #sec-stats') && !!d2.querySelector('#homeGrid #sec-list'));

ok('无 JS 运行时错误', errors.length === 0, errors.join(' | '));
console.log('\nresult: pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);
