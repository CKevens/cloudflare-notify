// P2 交互层专项测试：折叠展开、状态记忆、模块搜索、组折叠、导航联动。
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
const resp = await worker.fetch(new Request('https://example.com/'), env);
const html = await resp.text();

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

function makeDom(preset) {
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
      if (preset) window.localStorage.setItem('cfn_side_sections', JSON.stringify(preset));
    },
  });
  return { dom, errors };
}

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra ? ' — ' + extra : '')); }
}

const main = makeDom(null);
await new Promise(r => setTimeout(r, 400));
const d = main.dom.window.document;
const W = main.dom.window;
const side = d.querySelector('.panel-side');
const sections = [...side.querySelectorAll('.section')];

ok('侧栏搜索框存在', !!d.querySelector('.side-tools #fModuleSearch'));
ok('全部展开/折叠按钮存在', !!d.querySelector('#btnExpandAll') && !!d.querySelector('#btnCollapseAll'));
ok('侧栏共 7 个区块', sections.length === 7, 'got ' + sections.length);
ok('全部区块运行时包裹 sec-body', sections.every(s => s.querySelector(':scope > .sec-body > .sec-inner')),
  sections.filter(s => !s.querySelector(':scope > .sec-body > .sec-inner')).map(s => s.id).join(','));
ok('区块头为可聚焦按钮', sections.every(s => s.querySelector('.tool-head.section-toggle[role="button"][tabindex="0"]')));
ok('区块头 aria-expanded 已设置', sections.every(s => ['true', 'false'].includes(s.querySelector('.tool-head')?.getAttribute('aria-expanded'))));
ok('组头为可聚焦按钮', [...side.querySelectorAll('.group-head')].every(g => g.getAttribute('role') === 'button' && g.querySelector('.grp-caret')));

const isOpen = id => !d.querySelector('#' + id).classList.contains('collapsed');
ok('默认展开接入与发送', isOpen('sec-integration') && isOpen('sec-send'));
ok('默认折叠其余五个区块',
  ['sec-channels', 'sec-reach', 'sec-rules', 'sec-key', 'sec-tips'].every(id => !isOpen(id)));

// 点击区块头切换折叠
const keyHead = d.querySelector('#sec-key .tool-head');
keyHead.click();
ok('点击区块头展开密钥模块', isOpen('sec-key') && keyHead.getAttribute('aria-expanded') === 'true');
keyHead.click();
ok('再次点击折叠密钥模块', !isOpen('sec-key') && keyHead.getAttribute('aria-expanded') === 'false');

// 状态记忆写入 localStorage
const stored = JSON.parse(W.localStorage.getItem('cfn_side_sections') || '{}');
ok('折叠状态写入 localStorage', stored.sec_key === false || stored['sec-key'] === false, JSON.stringify(stored));

// 组头折叠整组
const grpOps = side.querySelector('.side-group[data-group="ops"]');
const grpHead = grpOps.querySelector('.group-head');
grpHead.click();
ok('组头点击后整组折叠', grpOps.classList.contains('collapsed') && grpHead.getAttribute('aria-expanded') === 'false');
ok('组内区块同步折叠', [...grpOps.querySelectorAll('.section')].every(s => s.classList.contains('collapsed')));
grpHead.click();
ok('组头再次点击展开整组', !grpOps.classList.contains('collapsed') && grpHead.getAttribute('aria-expanded') === 'true');

// 全部展开 / 全部折叠
d.querySelector('#btnCollapseAll').click();
ok('全部折叠生效', sections.every(s => s.classList.contains('collapsed')));
d.querySelector('#btnExpandAll').click();
ok('全部展开生效', sections.every(s => !s.classList.contains('collapsed')));

// 模块搜索
const search = d.querySelector('#fModuleSearch');
search.value = '密钥';
search.dispatchEvent(new W.Event('input', { bubbles: true }));
ok('搜索命中的密钥模块高亮并展开',
  d.querySelector('#sec-key').classList.contains('search-hit') && isOpen('sec-key'));
ok('搜索未命中的规则模块被隐藏', d.querySelector('#sec-rules').classList.contains('filtered-out'));
ok('搜索展开其所属分组', !side.querySelector('.side-group[data-group="ops"]').classList.contains('collapsed'));
search.value = '';
search.dispatchEvent(new W.Event('input', { bubbles: true }));
ok('清空搜索后取消高亮与隐藏',
  !d.querySelector('#sec-key').classList.contains('search-hit') && !d.querySelector('#sec-rules').classList.contains('filtered-out'));

// 快捷键聚焦（v3.0：模块搜索已移到图标栏）
d.dispatchEvent(new W.KeyboardEvent('keydown', { key: '/', bubbles: true }));
ok('斜杠键聚焦图标栏模块搜索框', d.activeElement === d.querySelector('#railSearch'));

// 导航点击先展开目标模块
d.querySelector('#sec-rules .tool-head').click();
ok('导航测试前规则模块已折叠', !isOpen('sec-rules'));
d.querySelector('#quickNav a[data-nav="sec-rules"]').click();
ok('点击导航后目标模块自动展开', isOpen('sec-rules'));
ok('导航选中态同步', d.querySelector('#quickNav a[data-nav="sec-rules"]').classList.contains('active'));

// 状态记忆恢复（新开页面读取 localStorage）
const restored = makeDom({ 'sec-key': true, 'sec-tips': false, 'sec-rules': true });
await new Promise(r => setTimeout(r, 300));
const rd = restored.dom.window.document;
ok('刷新后恢复已保存的展开状态', !rd.querySelector('#sec-key').classList.contains('collapsed'));
ok('刷新后恢复已保存的折叠状态', rd.querySelector('#sec-tips').classList.contains('collapsed'));
ok('未保存区块使用默认值', !rd.querySelector('#sec-send').classList.contains('collapsed'));
ok('无 JS 运行时错误', main.errors.length === 0 && restored.errors.length === 0,
  [...main.errors, ...restored.errors].join(' | '));

console.log('\nresult: pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);
