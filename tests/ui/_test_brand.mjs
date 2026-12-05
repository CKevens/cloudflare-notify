// v3.6.5 品牌专项：紫色四角星 logo、Cloudflare Notify 名字与介绍、页面 title 统一。
import fs from 'node:fs';
import { webcrypto } from 'node:crypto';
if (!globalThis.crypto) globalThis.crypto = webcrypto;

const src = fs.readFileSync(new URL('../../worker.js', import.meta.url), 'utf8');
const mod = await import('../../worker.js');
const env = {
  APP_NAME: 'Cloudflare Notify',
  NOTIFICATIONS: { get: async () => null, put: async () => {}, list: async () => ({ keys: [], list_complete: true }) },
  SEND_TOKEN: 'test-send-token',
  READ_TOKEN: '',
};

let pass = 0, fail = 0;
function ok(name, cond) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name); }
}

const main = await (await mod.default.fetch(new Request('https://notify.example.com/'), env)).text();
const loginEnv = { ...env, READ_TOKEN: 'read-demo' };
const login = await (await mod.default.fetch(new Request('https://notify.example.com/'), loginEnv)).text();
const docs = await (await mod.default.fetch(new Request('https://notify.example.com/docs'), env)).text();

ok('主界面 title = Cloudflare Notify', /<title>Cloudflare Notify<\/title>/.test(main));
ok('登录页 title = Cloudflare Notify', /<title>Cloudflare Notify<\/title>/.test(login));
ok('API 文档 title = Cloudflare Notify', /<title>Cloudflare Notify<\/title>/.test(docs));
ok('主界面名字 Cloudflare Notify', /data-i18n="app\.name">Cloudflare Notify</.test(main));
ok('登录页名字 Cloudflare Notify', /data-i18n="app\.name">Cloudflare Notify</.test(login));
ok('介绍整句正确', main.includes('Cloudflare Notify 消息推送中心 · 开源 · 免费 · 免服务器的消息通知服务'));
ok('中文 i18n app.name', /'app\.name': 'Cloudflare Notify'/.test(src));
ok('中文 i18n app.sub', /'app\.sub': 'Cloudflare Notify 消息推送中心 · 开源 · 免费 · 免服务器的消息通知服务'/.test(src));
ok('英文 i18n app.name', /'app\.name': 'Cloudflare Notify'/.test(src));
ok('紫色渐变 logo', /\.brand \.logo \{[\s\S]{0,200}linear-gradient\(135deg, #8b6cf6, #5b3fd6\)/.test(src));
ok('四角星 SVG path', src.includes('M12 1.5c.7 5.1 4.4 8.8 9.5 9.5-5.1.7-8.8 4.4-9.5 9.5-.7-5.1-4.4-8.8-9.5-9.5C7.6 10.3 11.3 6.6 12 1.5z'));
ok('主界面 logo 用 SVG', /class="logo" aria-hidden="true"><svg/.test(main));
ok('登录页 logo 用 SVG', /class="logo" aria-hidden="true"><svg/.test(login));
ok('API 文档 logo 用 SVG', /class="logo" aria-hidden="true"><svg/.test(docs));
ok('无旧 ✦ 字符 logo', !/class="logo"[^>]*>✦</.test(src));
ok('无旧「通知中心」品牌文本', !/data-i18n="app\.name">通知中心</.test(src));

console.log('\nresult: pass=' + pass + ' fail=' + fail);
if (fail) process.exit(1);
