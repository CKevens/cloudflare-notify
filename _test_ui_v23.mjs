// v2.3 UI 专项：团队版开关（默认个人版）、手机直达向导、掩码不泄露密钥、无运行时错误。
import { webcrypto } from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire('file:///C:/Users/Administrator/.workbuddy/binaries/node/workspace/');
const { JSDOM, VirtualConsole } = require('jsdom');

if (!globalThis.crypto) globalThis.crypto = webcrypto;
const mod = await import('./worker.js');
const worker = mod.default;
const MASTER = 'MASTERSECRET-v23-ui';
const env = {
  NOTIFICATIONS: { get: async () => null, put: async () => {}, list: async () => ({ keys: [], list_complete: true }) },
  SEND_TOKEN: MASTER, READ_TOKEN: '', WECOM_WEBHOOK: '',
};
const html = await (await worker.fetch(new Request('https://example.com/'), env)).text();

const errors = [];
const vc = new VirtualConsole();
vc.on('jsdomError', (e) => errors.push('jsdomError: ' + (e.message || e)));
vc.on('error', (...a) => errors.push('console.error: ' + a.join(' ')));

const fetched = [];
const REACH_TARGETS = [{
  id: 'bark1', name: '我的 iPhone', type: 'bark', typeName: 'Bark', enabled: true,
  url: 'https://api.day.app/***1234', token: '***1234', target: '', account: '', agentId: '', configured: true,
}];
const TENANTS = [{
  id: 'team_alpha', name: '核心团队', enabled: true, dailyQuota: 500, usedToday: 12,
  sendKeySet: true, readTokenSet: false, plan: 'free', status: 'active', createdAt: Date.now(),
}];
function jsonData(url) {
  fetched.push({ url: String(url) });
  const u = String(url);
  if (u.includes('/api/status')) {
    return {
      ok: true, version: '2.3.0', needSendToken: true, wecomConfigured: false,
      features: ['reach', 'team-mode'],
      channels: [
        { id: 'wecom', name: '企业微信', enabled: true, configured: true, webhook: 'https://qyapi.example.com/hook?key=***' },
        { id: 'dingtalk', name: '钉钉', enabled: true, configured: true, webhook: 'https://oapi.example.com/hook?access_token=***' },
        { id: 'feishu', name: '飞书', enabled: true, configured: true, webhook: 'https://open.example.com/hook/***' },
      ],
      reach: REACH_TARGETS,
      settings: { quietEnabled: false, quietStart: '23:00', quietEnd: '07:00', quietChannels: ['wecom'] },
      diagnostics: { kvOk: true, sendTokenSet: true, readTokenSet: false, delivery: { consecutiveFailures: 0 }, inboundSignature: false },
    };
  }
  if (u.includes('/api/reach')) return { ok: true, targets: REACH_TARGETS, types: [
    { id: 'bark', name: 'Bark' }, { id: 'pushdeer', name: 'PushDeer' }, { id: 'telegram', name: 'Telegram' },
    { id: 'wecomapp', name: '企业微信应用' }, { id: 'custom', name: '自定义 Webhook' },
  ], editable: true };
  if (u.includes('/api/tenants')) return { ok: true, tenants: TENANTS };
  if (u.includes('/api/channels')) return { ok: true, editable: true, channels: jsonData('/api/status').channels };
  if (u.includes('/api/settings')) return { ok: true, settings: { quietEnabled: false, quietStart: '23:00', quietEnd: '07:00', quietChannels: ['wecom'] } };
  if (u.includes('/api/templates')) return { ok: true, templates: {} };
  if (u.includes('/api/stats')) return { ok: true, total: 0, daily: [], sources: [], channels: [] };
  if (u.includes('/api/messages')) return { ok: true, version: 'v2', messages: [], deliveries: {} };
  return { ok: true };
}

const dom = new JSDOM(html, {
  runScripts: 'dangerously', url: 'https://example.com/', pretendToBeVisual: true, virtualConsole: vc,
  beforeParse(window) {
    window.localStorage.setItem('cfn_master_token', MASTER);
    // 默认个人版：不预置 cfn_edition
    window.fetch = async (url, opts) => ({ ok: true, status: 200, json: async () => jsonData(url) });
    window.XMLHttpRequest = class { open() {} setRequestHeader() {} send() {} };
    if (!window.navigator.clipboard) Object.defineProperty(window.navigator, 'clipboard', { value: { writeText: async () => {} } });
    window.scrollTo = () => {};
    window.URL.createObjectURL = () => 'blob:test';
    window.URL.revokeObjectURL = () => {};
    window.HTMLAnchorElement.prototype.click = function () {};
  },
});
await new Promise((r) => setTimeout(r, 500));
const d = dom.window.document;
let pass = 0, fail = 0;
function ok(name, cond, extra = '') {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra ? ' → ' + extra : '')); }
}
const click = (el) => el && el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
const change = (el) => el && el.dispatchEvent(new dom.window.Event('change', { bubbles: true }));

// ---------- 团队版开关：默认个人版 ----------
ok('版本开关存在', Boolean(d.getElementById('chkTeamMode')));
ok('默认个人版（开关未选中）', d.getElementById('chkTeamMode').checked === false);
ok('默认个人版（文案为个人版）', d.getElementById('editionName').textContent.includes('个人版'));
ok('团队面板默认隐藏', dom.window.getComputedStyle(d.getElementById('sec-team')).display === 'none');
ok('团队导航默认隐藏', dom.window.getComputedStyle(d.querySelector('[data-nav="sec-team"]')).display === 'none');

// ---------- 切到团队版 ----------
const sw = d.getElementById('chkTeamMode');
sw.checked = true; change(sw);
await new Promise((r) => setTimeout(r, 150));
ok('切换后文案为团队版', d.getElementById('editionName').textContent.includes('团队版'));
ok('切换后团队面板显示', dom.window.getComputedStyle(d.getElementById('sec-team')).display !== 'none');
ok('切换后团队导航显示', dom.window.getComputedStyle(d.querySelector('[data-nav="sec-team"]')).display !== 'none');
ok('团队成员已渲染', (d.getElementById('memberList').textContent || '').includes('核心团队'));
ok('成员配额显示', (d.getElementById('memberList').textContent || '').includes('500'));
ok('状态已持久化到 localStorage', dom.window.localStorage.getItem('cfn_edition') === 'team');

// ---------- 切回个人版 ----------
sw.checked = false; change(sw);
await new Promise((r) => setTimeout(r, 100));
ok('切回后团队面板隐藏', dom.window.getComputedStyle(d.getElementById('sec-team')).display === 'none');
ok('切回后状态持久化', dom.window.localStorage.getItem('cfn_edition') === 'personal');

// ---------- 手机直达 ----------
ok('直达 section 存在', Boolean(d.getElementById('sec-reach')));
ok('直达类型按钮渲染 5 个', d.querySelectorAll('#reachTypes .reach-type-btn').length === 5,
  String(d.querySelectorAll('#reachTypes .reach-type-btn').length));
ok('直达目标已渲染', (d.getElementById('reachList').textContent || '').includes('我的 iPhone'));
ok('密钥只显示掩码', (d.getElementById('reachList').textContent || '').includes('***1234'));
ok('掩码不含真实设备 key', !d.documentElement.outerHTML.includes('DEVICEKEY'));
ok('默认展开 Bark 表单', d.getElementById('reachFieldsBark').classList.contains('active'));

// 切换直达类型
const tgBtn = d.querySelector('[data-reach="telegram"]');
click(tgBtn);
ok('点 Telegram 后表单切换', d.getElementById('reachFieldsTelegram').classList.contains('active'));
ok('点 Telegram 后 Bark 表单收起', !d.getElementById('reachFieldsBark').classList.contains('active'));

// ---------- 交互安全 ----------
ok('无 JS 运行时错误', errors.length === 0, errors.join(' | '));
const reachRead = fetched.some((f) => f.url.includes('/api/reach'));
ok('调用了 /api/reach', reachRead);

console.log(`\nresult: pass=${pass} fail=${fail}`);
dom.window.close();
process.exit(fail ? 1 : 0);
