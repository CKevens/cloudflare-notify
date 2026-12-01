// v3.0 图标栏 + 单工作区专项测试。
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
const needIds = ['sec-home','sec-integration','sec-send','sec-channels','sec-reach','sec-rules','sec-key','sec-tips','sec-api','sec-team','sec-stats','sec-list'];
ok('全部入口齐全', needIds.every(id => ids.split(',').includes(id)), ids);
ok('图标栏搜索框存在', !!d.querySelector('#railSearch'));
ok('工作区面包屑存在', !!d.querySelector('#viewTitle') && !!d.querySelector('#viewStatus'));

// 单工作区：默认仅一个视图可见
const activeViews = [...d.querySelectorAll('.section.active-view')];
ok('默认仅一个激活视图', activeViews.length === 1, activeViews.map(s => s.id).join(','));
ok('默认激活首页', activeViews[0] && activeViews[0].id === 'sec-home');
ok('图标栏首个入口高亮', items[0].classList.contains('active') && items[0].getAttribute('aria-current') === 'page');

// 点击切换视图
items.find(i => i.dataset.view === 'sec-channels').click();
await new Promise(r => setTimeout(r, 50));
ok('切换后渠道视图激活', d.querySelector('#sec-channels').classList.contains('active-view'));
ok('切换后接入视图隐藏', !d.querySelector('#sec-integration').classList.contains('active-view'));
ok('切换后渠道入口高亮', items.find(i => i.dataset.view === 'sec-channels').classList.contains('active'));
ok('切换后面包屑标题更新', d.querySelector('#viewTitle').textContent.includes('渠道'));
ok('切换后写入 localStorage', W.localStorage.getItem('cfn_active_view') === 'sec-channels');

// 所有核心功能入口完整
const secIds = [...d.querySelectorAll('.section')].map(s => s.id);
['sec-home','sec-integration','sec-send','sec-channels','sec-reach','sec-rules','sec-key','sec-tips','sec-api','sec-team','sec-stats','sec-list'].forEach(id => {
  ok('功能区块保留 ' + id, secIds.includes(id));
});

// 图标栏搜索过滤
const railSearch = d.querySelector('#railSearch');
railSearch.value = '密钥';
railSearch.dispatchEvent(new W.Event('input', { bubbles: true }));
ok('搜索过滤保留密钥入口', !items.find(i => i.dataset.view === 'sec-key').classList.contains('filtered-out'));
ok('搜索过滤隐藏通知入口', items.find(i => i.dataset.view === 'sec-list').classList.contains('filtered-out'));
railSearch.value = '';
railSearch.dispatchEvent(new W.Event('input', { bubbles: true }));
ok('清空搜索恢复全部入口', items.every(i => !i.classList.contains('filtered-out')));

// 状态点同步到图标栏
ok('渠道状态点为 load 或 on', /load|on/.test(d.querySelector('[data-dot="sec-channels"]').className));
ok('工作区状态镜像存在', !!d.querySelector('#viewStatus').textContent);

// 恢复上次视图
const { dom: dom2 } = makeDom('sec-stats');
const d2 = dom2.window.document;
await new Promise(r => setTimeout(r, 400));
ok('刷新后恢复首页视图', d2.querySelector('#sec-home').classList.contains('active-view'));
ok('统计与通知已移入首页同屏', !!d2.querySelector('#homeGrid #sec-stats') && !!d2.querySelector('#homeGrid #sec-list'));

ok('无 JS 运行时错误', errors.length === 0, errors.join(' | '));
console.log('\nresult: pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);
