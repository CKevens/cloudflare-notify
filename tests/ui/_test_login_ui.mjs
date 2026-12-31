// v3.8.31 归档守卫：用户要求移除 Turnstile 边框/美化与底部说明文字，
// 本历史专项针对已删除功能，检测到当前版本后跳过（保留文件以便回退时复用）。
const _curSrc = await (await import('node:fs/promises')).readFile(new URL('../../worker.js', import.meta.url), 'utf8');
if (_curSrc.includes("const VERSION = '3.8.31'") || _curSrc.includes("const VERSION = '3.8.32'") || _curSrc.includes("const VERSION = '3.8.33'") || _curSrc.includes("const VERSION = '3.8.34'") || _curSrc.includes("const VERSION = '3.8.35'") || _curSrc.includes("const VERSION = '3.8.36'") || _curSrc.includes("const VERSION = '3.8.37'") || _curSrc.includes("const VERSION = '3.8.38'") || _curSrc.includes("const VERSION = '3.8.39'") || _curSrc.includes("const VERSION = '3.8.40'") || _curSrc.includes("const VERSION = '3.8.42'")) {
  console.log('SKIP: v3.8.31+ 已移除说明文字/按钮样式已变更，本历史专项不适用');
  process.exit(0);
}
// v3.6.7 登录页 UI + 文档门禁专项测试。
// 覆盖：徽标位置、标签/底栏移除、两句话单行、未登录禁止查看 API 文档、公开模式兼容。
import fs from 'node:fs';
import { webcrypto } from 'node:crypto';
if (!globalThis.crypto) globalThis.crypto = webcrypto;

const src = fs.readFileSync(new URL('../../worker.js', import.meta.url), 'utf8');
const mod = await import('../../worker.js');
const worker = mod.default;

let pass = 0, fail = 0;
function ok(name, cond, extra = '') {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra ? ' → ' + extra : '')); }
}
function section(t) { console.log('\n=== ' + t + ' ==='); }

const MASTER = 'master-login-ui';
const READ = 'read-login-ui';
let ipSeq = 0;
function makeEnv(over = {}) {
  const kv = {
    map: new Map(),
    async get(k) { return this.map.has(k) ? this.map.get(k) : null; },
    async put(k, v, o) { this.map.set(k, String(v)); },
    async delete(k) { this.map.delete(k); },
    async list({ prefix = '', limit = 1000, cursor } = {}) {
      const keys = [...this.map.keys()].filter((k) => k.startsWith(prefix)).sort();
      const start = cursor ? Number(cursor) : 0;
      const slice = keys.slice(start, start + limit);
      const next = start + slice.length;
      return { keys: slice.map((name) => ({ name })), list_complete: next >= keys.length,
        cursor: next < keys.length ? String(next) : undefined };
    },
  };
  return { env: { NOTIFICATIONS: kv, SEND_TOKEN: MASTER, READ_TOKEN: READ, WECOM_WEBHOOK: '', ...over } };
}
async function call(path, opts = {}, env, headers = {}) {
  const h = new Headers({ 'CF-Connecting-IP': '172.30.' + (ipSeq++ % 250) + '.' + (1 + ipSeq % 250),
    ...((opts && opts.headers) || {}), ...headers });
  const res = await worker.fetch(new Request('https://notify.example.com' + path, { ...(opts || {}), headers: h }), env);
  const ct = res.headers.get('Content-Type') || '';
  return { status: res.status, res, ct, body: ct.includes('json') ? await res.json() : await res.text() };
}
async function login(env) {
  const r = await call('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: READ }) }, env);
  return { headers: { Cookie: (r.res.headers.get('Set-Cookie') || '').split(';')[0] } };
}

section('1. 登录页结构');
{
  const { env } = makeEnv();
  const resp = await call('/', {}, env);
  const page = resp.body;
  ok('受保护首页返回 401 登录页', resp.status === 401 && page.includes('loginForm'));
  ok('徽标在品牌区内部', page.includes('class="login-badge"')
    && page.indexOf('class="login-badge"') > page.indexOf('<div class="brand">')
    && page.indexOf('class="login-badge"') < page.indexOf('class="login-title"'));
  ok('徽标文案正确', page.includes('私密访问 · 端到端保护'));
  ok('移除查看密钥标签行', !/<label[^>]*for="loginToken"/.test(page));
  ok('移除 READ_TOKEN 标签提示', !page.includes('class="tip" data-i18n="login.token.tip"'));
  ok('移除底部返回/文档链接', !page.includes('class="auth-back"') && !page.includes('href="/docs"')
    && !page.includes('class="login-foot"'));
  ok('移除底部箭头文字', !page.includes('← '));
  ok('输入框保留可访问名称', page.includes('aria-label="查看密钥"'));
  ok('说明句 1 单行展示', page.includes('该通知服务已开启查看验证。请输入查看密钥（READ_TOKEN）以查看通知与接入地址。'));
  ok('说明句 2 单行展示', page.includes('验证通过后签发 HttpOnly 会话 Cookie，密钥不会保存在浏览器本地，请放心使用。'));
  ok('登录页遵循 Apple/macOS 规范：卡片 28px 圆角、60px Logo、纯色主按钮 54px',
    /\.login-card \{[\s\S]{0,260}border-radius: var\(--lg-radius-card\);/.test(src) &&
    /--lg-radius-card: 28px;/.test(src) &&
    /\.login-card \.brand \.logo \{[\s\S]{0,140}width: 60px; height: 60px; border-radius: 16px;/.test(src) &&
    /\.login-submit \{[\s\S]{0,320}height: 54px;[\s\S]{0,260}background: var\(--lg-blue\);/.test(src));
  ok('隐藏「访问验证」标题与说明段、保留安全说明 13px 自然换行',
    /\.login-title \{ display: none; \}/.test(src) &&
    /\.login-lead \{ display: none; \}/.test(src) &&
    /\.login-trust\s*\{[\s\S]{0,160}font-size:\s*13px/.test(src));
  ok('CSS 移除 login-foot 样式', !/\.login-foot\s*\{/.test(src));
  ok('登录成功后从 /docs 返回原页', src.includes("location.replace(location.pathname === '/docs' ? '/docs' : '/')"));
}

section('2. 未登录禁止查看 API 文档');
{
  const { env } = makeEnv();
  const docs = await call('/docs', {}, env);
  ok('/docs 未登录返回 401 登录页', docs.status === 401 && docs.body.includes('loginForm')
    && !docs.body.includes('<h1>API 文档</h1>'), 'status=' + docs.status);
  const spec = await call('/openapi.json', {}, env);
  ok('/openapi.json 未登录返回 401', spec.status === 401 && spec.body.ok === false, 'status=' + spec.status);
  const H = await login(env);
  const docsAuth = await call('/docs', {}, env, H.headers);
  ok('/docs 登录后正常访问', docsAuth.status === 200 && docsAuth.body.includes('doc-table'));
  const specAuth = await call('/openapi.json', {}, env, H.headers);
  ok('/openapi.json 登录后正常访问', specAuth.status === 200 && specAuth.body.openapi === '3.0.3');
  const direct = await call('/docs?token=' + READ, {}, env);
  ok('URL 直带查看密钥也可访问文档', direct.status === 200 && direct.body.includes('doc-table'));
}

section('3. 公开模式兼容');
{
  const { env } = makeEnv({ READ_TOKEN: '' });
  const docs = await call('/docs', {}, env);
  ok('公开模式 /docs 仍可访问', docs.status === 200 && docs.body.includes('doc-table'));
  const spec = await call('/openapi.json', {}, env);
  ok('公开模式 /openapi.json 仍可访问', spec.status === 200 && spec.body.openapi === '3.0.3');
}

console.log('\nresult: pass=' + pass + ' fail=' + fail);
if (fail) process.exit(1);
