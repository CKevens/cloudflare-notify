// v3.7.0 专项测试：文案统一 / 渠道顺序 / 按分类清空 / 卡片顺序 / 页脚 / 响应式。
import fs from 'node:fs';
import { webcrypto } from 'node:crypto';
if (!globalThis.crypto) globalThis.crypto = webcrypto;

const src = fs.readFileSync(new URL('../../worker.js', import.meta.url), 'utf8');
const loginHtml = src.slice(src.indexOf('const LOGIN_HTML'), src.indexOf('const HTML_CSP'));
const mod = await import('../../worker.js');
const worker = mod.default;

let pass = 0, fail = 0;
function ok(name, cond, extra = '') {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra ? ' → ' + extra : '')); }
}
function section(t) { console.log('\n=== ' + t + ' ==='); }

const MASTER = 'master-v370';
const READ = 'read-v370';
let ipSeq = 0;
class MockKV {
  constructor() { this.map = new Map(); }
  async get(k) { return this.map.has(k) ? this.map.get(k) : null; }
  async put(k, v) { this.map.set(k, String(v)); }
  async delete(k) { this.map.delete(k); }
  async list({ prefix = '', limit = 1000, cursor } = {}) {
    const keys = [...this.map.keys()].filter((k) => k.startsWith(prefix)).sort();
    const start = cursor ? Number(cursor) : 0;
    const slice = keys.slice(start, start + limit);
    const next = start + slice.length;
    return { keys: slice.map((name) => ({ name })), list_complete: next >= keys.length,
      cursor: next < keys.length ? String(next) : undefined };
  }
}
function makeEnv(seed = {}) {
  const kv = new MockKV();
  for (const [k, v] of Object.entries(seed)) kv.map.set(k, String(v));
  return { env: { NOTIFICATIONS: kv, SEND_TOKEN: MASTER, READ_TOKEN: READ }, kv };
}
async function call(path, opts = {}, env, headers = {}) {
  const h = new Headers({ 'CF-Connecting-IP': '172.32.' + (ipSeq++ % 250) + '.' + (1 + ipSeq % 250),
    ...((opts && opts.headers) || {}), ...headers });
  const res = await worker.fetch(new Request('https://notify.example.com' + path, { ...(opts || {}), headers: h }), env);
  const ct = res.headers.get('Content-Type') || '';
  return { status: res.status, res, body: ct.includes('json') ? await res.json() : await res.text() };
}
async function login(env) {
  const r = await call('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: READ }) }, env);
  return { headers: { Cookie: (r.res.headers.get('Set-Cookie') || '').split(';')[0] } };
}
async function send(env, source, title) {
  return call('/api/send?token=' + MASTER + '&source=' + encodeURIComponent(source) +
    '&title=' + encodeURIComponent(title || source) + '&content=x', {}, env);
}

section('1. 文案统一：企业微信 → 企微');
ok('worker.js 无「企业微信」', !src.includes('企业微信'));
ok('渠道名为企微', src.includes("wecom: '企微'"));
ok('chn 字典为企微', src.includes("wecom: '企微', dingtalk: '钉钉', feishu: '飞书'") || src.includes("wecom: '企微'"));
ok('测试按钮为测试企微', src.includes('>测试企微</button>'));
ok('src 版也无「企业微信」', !fs.readFileSync(new URL('../../src/ui.html', import.meta.url), 'utf8').includes('企业微信'));

section('2. 渠道顺序：飞书 / 企微 / 钉钉');
ok('CHANNEL_IDS 顺序正确', src.includes("CHANNEL_IDS = Object.freeze(['feishu', 'wecom', 'dingtalk'])"));
{
  const { env } = makeEnv();
  const H = await login(env);
  const st = await call('/api/status', {}, env, H.headers);
  const ids = (st.body.channels || []).map((c) => c.id);
  ok('status.channels 顺序 = 飞书/企微/钉钉', JSON.stringify(ids) === JSON.stringify(['feishu', 'wecom', 'dingtalk']), ids.join(','));
}
{
  const { env } = makeEnv();
  const H = await login(env);
  const page = await call('/', {}, env, H.headers);
  const html = page.body;
  const pFeishu = html.indexOf('id="btnTestFeishu"');
  const pWecom = html.indexOf('id="btnTestWecom"');
  const pDing = html.indexOf('id="btnTestDingtalk"');
  ok('测试按钮顺序 = 飞书/企微/钉钉', pFeishu > 0 && pFeishu < pWecom && pWecom < pDing,
    `${pFeishu},${pWecom},${pDing}`);
}

section('3. 卡片顺序：密钥在接入下、发送测试在渠道下');
{
  const { env } = makeEnv();
  const H = await login(env);
  const page = await call('/', {}, env, H.headers);
  const html = page.body;
  const order = ['sec-integration', 'sec-key', 'sec-channels', 'sec-send', 'sec-reach', 'sec-rules', 'sec-tips']
    .map((id) => html.indexOf('id="' + id + '"'));
  ok('七张卡片顺序正确', order.every((p, i) => p > 0 && (i === 0 || p > order[i - 1])), order.join(','));
}

section('4. 分类清空接口 /api/clear?source=');
{
  const { env, kv } = makeEnv();
  await send(env, 'github', 'A');
  await send(env, 'github', 'B');
  await send(env, 'ci', 'C');
  const H = await login(env);
  const before = await call('/api/messages?limit=50', {}, env, H.headers);
  ok('清空前 3 条', (before.body.messages || []).length === 3);

  const r = await call('/api/clear', { method: 'POST', headers: { 'X-Token': MASTER, 'Content-Type': 'application/json' },
    body: JSON.stringify({ source: 'github' }) }, env);
  ok('按来源清空成功', r.status === 200 && r.body.ok === true && r.body.deleted === 2,
    JSON.stringify(r.body));
  const after = await call('/api/messages?limit=50', {}, env, H.headers);
  ok('仅剩 ci 分类 1 条', (after.body.messages || []).length === 1
    && after.body.messages[0].source === 'ci', JSON.stringify(after.body.messages));
  const cntRaw = kv.map.get('meta:count');
  const cnt = cntRaw ? JSON.parse(cntRaw).n : null;
  ok('总数缓存同步为 1', cnt === 1, cntRaw);
}
{
  const { env } = makeEnv();
  await send(env, 'a', 'A');
  const r = await call('/api/clear', { method: 'POST', headers: { 'X-Token': MASTER,
    'Content-Type': 'application/json' }, body: JSON.stringify({}) }, env);
  ok('不带 source 仍清空全部', r.status === 200 && r.body.deleted === 1 && r.body.source === null,
    JSON.stringify(r.body));
}
{
  const { env } = makeEnv();
  await send(env, 'a', 'A');
  const r = await call('/api/clear', { method: 'POST', headers: {}, body: JSON.stringify({ source: 'a' }) }, env);
  ok('无鉴权按来源清空被拒', r.status === 401);
}

section('5. 前端分类 chip 清空按钮');
ok('chip-clear 样式存在', src.includes('.chip-clear'));
ok('data-clear-source 事件存在', src.includes('data-clear-source'));
ok('清空按钮 title 用 i18n', src.includes("T('chip.clearSource'"));
ok('中文 i18n 有 chip.clearSource', src.includes("'chip.clearSource': '清空「{name}」分类通知'"));
ok('英文 i18n 有 chip.clearSource', src.includes("'chip.clearSource': 'Clear {name} category'"));

section('6. 页脚：Power By / 图标 / 授权 / 感谢 + 两页复用');
ok('SITE_FOOTER_HTML 常量存在', src.includes('const SITE_FOOTER_HTML'));
ok('页脚含 Power By', src.includes('Power By'));
ok('页脚含作者 GitHub 链接', src.includes('href="https://github.com/CKevens"'));
ok('页脚含项目仓库链接', src.includes('href="https://github.com/CKevens/cloudflare-notify"'));
ok('页脚含 GitHub 图标 svg', src.includes('class="foot-gh"'));
ok('页脚含授权链接', src.includes('blob/main/COMMERCIAL_LICENSE.md'));
ok('页脚感谢 Cloudflare', src.includes('>Cloudflare</a>'));
ok('页脚感谢 GitHub', src.includes('>GitHub</a>'));
ok('内页引用页脚', /<\/div>\s*\$\{SITE_FOOTER_HTML\}\s*<div class="overlay hidden" id="loginOverlay"/.test(src));
ok('登录页引用页脚', loginHtml.includes('${SITE_FOOTER_HTML}'));
ok('页脚 CSS 存在', src.includes('.site-foot {'));
ok('页脚为圆角卡片 foot-card', src.includes('class="foot-card"') && src.includes('.site-foot .foot-card {'));
ok('页脚卡片有阴影', src.includes('box-shadow: var(--card-shadow)'));
ok('页脚授权胶囊 foot-pill', (src.match(/class="foot-pill"/g) || []).length >= 1);
ok('页脚绿点 foot-dot', src.includes('class="foot-dot"'));
ok('登录页 body flex 贴底', src.includes('body.login-body { display: flex; flex-direction: column'));
ok('登录场景 min-height 归零', src.includes('.login-scene {\n    min-height: 0;'));
ok('CSP 未放行外部图片（用内联 SVG）', src.includes("img-src 'self' data:"));

section('7. 响应式与版本号');
ok('版本号 3.7.9', src.includes("const VERSION = '3.7.9';"));
ok('页脚含 max-width 1220', src.includes('max-width: 1220px'));
ok('页脚 flex-wrap 居中', src.includes('flex-wrap: wrap; gap: 8px 18px'));
ok('页脚有移动断点', /@media \(max-width: 600px\)[\s\S]{0,600}\.site-foot/.test(src));
ok('chip-group flex', src.includes('.chip-group { display:inline-flex'));
ok('_worker.js 与 worker.js 一致', fs.readFileSync(new URL('../../_worker.js', import.meta.url), 'utf8') === src);
ok('package.json 版本 3.7.9', JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version === '3.7.9');

console.log('\n通过 ' + pass + ' / 失败 ' + fail);
process.exit(fail ? 1 : 0);
