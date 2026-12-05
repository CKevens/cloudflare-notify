// v3.6.8 专项：移除 WECOM_WEBHOOK 后，渠道配置完全由网页 KV 驱动。
// 覆盖：源码/内嵌脚本零残留、状态字段派生、残留环境变量不生效、渠道写入读取。
import fs from 'node:fs';
import zlib from 'node:zlib';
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

const MASTER = 'master-no-wecom';
const READ = 'read-no-wecom';
let ipSeq = 0;
function makeEnv(seed = {}) {
  const kv = {
    map: new Map(Object.entries(seed)),
    async get(k) { return this.map.has(k) ? this.map.get(k) : null; },
    async put(k, v) { this.map.set(k, String(v)); },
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
  return { env: { NOTIFICATIONS: kv, SEND_TOKEN: MASTER, READ_TOKEN: READ } };
}
async function call(path, opts = {}, env, headers = {}) {
  const h = new Headers({ 'CF-Connecting-IP': '172.31.' + (ipSeq++ % 250) + '.' + (1 + ipSeq % 250),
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

section('1. 源码与一键部署包零残留');
ok('worker.js 不含 WECOM_WEBHOOK', !src.includes('WECOM_WEBHOOK'));
ok('_worker.js 与 worker.js 字节一致', fs.readFileSync(new URL('../../_worker.js', import.meta.url), 'utf8') === src);
ok('无 env.WECOM_WEBHOOK 读取', !/env\s*\.\s*WECOM_WEBHOOK/.test(src));
ok('defaultChannelConfigs 不接收 env', /function defaultChannelConfigs\(\)/.test(src));
ok('sanitizePushError 为单参数', /function sanitizePushError\(err\)/.test(src));
ok('告警文案指向网页通知渠道', src.includes('请检查「通知渠道」中的企微 Webhook'));
ok('状态字段由 channels 派生', src.includes("channels.some((c) => c.id === 'wecom' && c.configured)"));
{
  const deploy = fs.readFileSync(new URL('../../deploy-oneclick.py', import.meta.url), 'utf8');
  const m = deploy.match(/WORKER_B64 = '([^']*)'/);
  const embedded = m ? zlib.inflateSync(Buffer.from(m[1], 'base64')).toString('utf8') : '';
  ok('一键部署脚本内嵌成功', !!m);
  ok('内嵌 worker 无 WECOM_WEBHOOK', !!m && !embedded.includes('WECOM_WEBHOOK'));
  const localVer = (src.match(/const VERSION = '([^']+)'/) || [])[1];
  ok('内嵌 worker 版本与本地一致', !!localVer && embedded.includes("const VERSION = '" + localVer + "';"), localVer);
  ok('部署脚本不再接受 --wecom 参数', !deploy.includes("--wecom"));
}

section('2. 无 WECOM_WEBHOOK 环境变量：状态完全来自 KV');
{
  const { env } = makeEnv();
  ok('测试 env 确实没有 WECOM_WEBHOOK', !('WECOM_WEBHOOK' in env));
  const H = await login(env);
  const st = await call('/api/status', {}, env, H.headers);
  ok('/api/status 返回 200', st.status === 200, 'status=' + st.status);
  ok('未配置渠道时 wecomConfigured=false', st.body.wecomConfigured === false);
  ok('诊断项来自渠道派生', st.body.diagnostics.wecomWebhookSet === false);
  const wc = (st.body.channels || []).find((c) => c.id === 'wecom');
  ok('channels 含 wecom 且 configured=false', !!wc && wc.configured === false);
  const page = await call('/', {}, env, H.headers);
  ok('主页面无 WECOM_WEBHOOK 字样', !page.body.includes('WECOM_WEBHOOK'));
  ok('提示文案指向通知渠道面板', page.body.includes('可在「通知渠道」面板中填写 Webhook 后开启推送'));
}
{
  const channels = [
    { id: 'wecom', name: '企微', webhook: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=secret-key-123456', enabled: true },
    { id: 'dingtalk', name: '钉钉', webhook: '', enabled: true },
  ];
  const { env } = makeEnv({ 'meta:channels': JSON.stringify(channels) });
  const H = await login(env);
  const st = await call('/api/status', {}, env, H.headers);
  ok('KV 有配置时 wecomConfigured=true', st.body.wecomConfigured === true);
  ok('KV 有配置时诊断=true', st.body.diagnostics.wecomWebhookSet === true);
  const wc = (st.body.channels || []).find((c) => c.id === 'wecom');
  ok('webhook 已脱敏', !!wc && wc.configured === true && wc.webhook.includes('***') && !wc.webhook.includes('secret-key-123456'));
}

section('3. 旧部署残留环境变量不生效');
{
  const { env } = makeEnv();
  env.WECOM_WEBHOOK = 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=legacy';
  const H = await login(env);
  const st = await call('/api/status', {}, env, H.headers);
  ok('残留 WECOM_WEBHOOK 不影响 wecomConfigured', st.body.wecomConfigured === false);
  ok('残留 WECOM_WEBHOOK 不影响诊断', st.body.diagnostics.wecomWebhookSet === false);
}

section('4. 渠道写入与读取仍正常');
{
  const { env } = makeEnv();
  const H = await login(env);
  const put = await call('/api/channels', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Token': MASTER },
    body: JSON.stringify({ channels: [
      { id: 'wecom', name: '企微', webhook: 'https://example.com/hook?key=abc123456', enabled: true },
    ] }),
  }, env, { Cookie: H.headers.Cookie });
  ok('PUT /api/channels 成功', put.status === 200 && put.body.ok === true, JSON.stringify(put.body).slice(0, 160));
  const st = await call('/api/status', {}, env, H.headers);
  ok('写入后立即反映到 wecomConfigured', st.body.wecomConfigured === true);
  const list = await call('/api/channels', {}, env, H.headers);
  const wc = (list.body.channels || []).find((c) => c.id === 'wecom');
  ok('GET /api/channels 可见已配置渠道', list.status === 200 && !!wc && wc.configured === true);
}

console.log('\n通过 ' + pass + ' / 失败 ' + fail);
process.exit(fail ? 1 : 0);
