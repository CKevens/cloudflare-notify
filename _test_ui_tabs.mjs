// v3.3 顶部主标签 + 二级标签 + 全宽内容专项测试。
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

const tabbar = d.querySelector('#tabbar');
const mainTabs = d.querySelector('#mainTabs');
const subTabs = d.querySelector('#subTabs');
const tabs = [...mainTabs.querySelectorAll('.top-tab')];

// 顶部主标签结构
ok('主标签栏存在', !!tabbar && !!mainTabs && !!subTabs);
ok('rail-mode 已启用', d.body.classList.contains('rail-mode'));
ok('旧图标栏已隐藏（DOM 保留兼容）', !!d.querySelector('#rail'));
ok('四个主标签', tabs.map(t => t.dataset.group).join(',') === 'overview,send,config,system', tabs.map(t => t.dataset.group).join(','));
ok('主标签带图标', tabs.every(t => t.querySelector('.t-ico svg')));
ok('搜索框在主标签栏', !!tabbar.querySelector('#railSearch'));

// 默认概览：统计 + 通知同屏
const activeViews = [...d.querySelectorAll('.section.active-view')];
ok('默认仅一个激活视图', activeViews.length === 1, activeViews.map(s => s.id).join(','));
ok('默认激活首页', activeViews[0] && activeViews[0].id === 'sec-home');
ok('统计看板在首页同屏', !!d.querySelector('#homeGrid #sec-stats'));
ok('最近通知在首页同屏', !!d.querySelector('#homeGrid #sec-list'));
ok('概览标签高亮', tabs.find(t => t.dataset.group === 'overview').classList.contains('active'));
ok('首页仅一个视图时二级标签隐藏', subTabs.style.display === 'none' || subTabs.children.length === 0);

// 配置主标签：二级标签切换 + 全宽视图
tabs.find(t => t.dataset.group === 'config').click();
await new Promise(r => setTimeout(r, 30));
ok('切到配置视图', d.querySelector('#sec-integration').classList.contains('active-view'));
ok('配置标签高亮', tabs.find(t => t.dataset.group === 'config').classList.contains('active'));
const cfgSubs = [...subTabs.querySelectorAll('.sub-tab')];
ok('配置组 5 个二级标签', cfgSubs.length === 5, String(cfgSubs.length));
ok('二级标签顺序正确', cfgSubs.map(s => s.dataset.view).join(',') === 'sec-integration,sec-channels,sec-reach,sec-rules,sec-api', cfgSubs.map(s => s.dataset.view).join(','));
ok('二级标签含中文标题', !!cfgSubs[0].textContent.trim() && cfgSubs[0].textContent.trim().length > 1);
// 切到规则
subTabs.querySelector('[data-view="sec-rules"]').click();
await new Promise(r => setTimeout(r, 20));
ok('二级切换规则视图', d.querySelector('#sec-rules').classList.contains('active-view'));
ok('接入视图已取消激活', !d.querySelector('#sec-integration').classList.contains('active-view'));
ok('规则二级标签高亮', subTabs.querySelector('[data-view="sec-rules"]').classList.contains('active'));
ok('视图写入 localStorage', W.localStorage.getItem('cfn_active_view') === 'sec-rules');

// 系统主标签：密钥 / 贴士 / 团队（团队版放开）
tabs.find(t => t.dataset.group === 'system').click();
await new Promise(r => setTimeout(r, 20));
ok('切到系统视图', d.querySelector('#sec-key').classList.contains('active-view'));
const sysSubs = [...subTabs.querySelectorAll('.sub-tab')];
ok('系统组个人版 2 个二级标签', sysSubs.length === 2, String(sysSubs.length));
ok('团队二级标签个人版隐藏', !subTabs.querySelector('[data-view="sec-team"]'));
d.body.classList.add('team-mode');
tabs.find(t => t.dataset.group === 'system').click();
await new Promise(r => setTimeout(r, 20));
ok('团队版系统组 3 个二级标签', subTabs.querySelectorAll('.sub-tab').length === 3, String(subTabs.querySelectorAll('.sub-tab').length));
ok('团队版含团队二级标签', !!subTabs.querySelector('[data-view="sec-team"]'));

// 首页快捷入口直达视图
tabs.find(t => t.dataset.group === 'overview').click();
await new Promise(r => setTimeout(r, 20));
d.querySelector('.home-action[data-goto="sec-send"]').click();
await new Promise(r => setTimeout(r, 20));
ok('首页发送消息直达发送视图', d.querySelector('#sec-send').classList.contains('active-view'));
ok('发送标签高亮', tabs.find(t => t.dataset.group === 'send').classList.contains('active'));

// 搜索：过滤当前组二级标签 + 回车全局跳转
tabs.find(t => t.dataset.group === 'config').click();
await new Promise(r => setTimeout(r, 20));
const search = d.querySelector('#railSearch');
search.value = '密钥';
search.dispatchEvent(new W.Event('input', { bubbles: true }));
ok('搜索过滤隐藏不匹配的二级标签', subTabs.querySelector('[data-view="sec-integration"]').classList.contains('filtered-out'));
search.value = '';
search.dispatchEvent(new W.Event('input', { bubbles: true }));
ok('清空搜索恢复全部二级标签', [...subTabs.querySelectorAll('.sub-tab')].every(s => !s.classList.contains('filtered-out')));
// 全局跳转：输入「贴士」回车
search.value = '贴士';
search.dispatchEvent(new W.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
await new Promise(r => setTimeout(r, 20));
ok('回车全局跳转到贴士', d.querySelector('#sec-tips').classList.contains('active-view'));

// 状态镜像到主标签栏
ok('主标签栏状态镜像存在', !!d.querySelector('#tabStatus').textContent);
ok('工作区头状态镜像存在', !!d.querySelector('#viewStatus').textContent);

// 全部核心 section 保留
const secIds = [...d.querySelectorAll('.section')].map(s => s.id);
['sec-home','sec-integration','sec-send','sec-channels','sec-reach','sec-rules','sec-key','sec-tips','sec-api','sec-team','sec-stats','sec-list'].forEach(id => {
  ok('功能区块保留 ' + id, secIds.includes(id));
});
d.body.classList.remove('team-mode');

// 恢复上次视图
const { dom: dom2 } = makeDom('sec-channels');
const d2 = dom2.window.document;
await new Promise(r => setTimeout(r, 400));
ok('刷新后恢复上次视图', d2.querySelector('#sec-channels').classList.contains('active-view'));
ok('恢复视图时高亮配置标签', d2.querySelector('#mainTabs [data-group="config"]').classList.contains('active'));

ok('无 JS 运行时错误', errors.length === 0, errors.join(' | '));
console.log('\nresult: pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);
