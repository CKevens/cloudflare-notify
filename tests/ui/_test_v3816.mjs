// v3.8.18 专项测试：统计看板去柱状图并压缩、通知默认 10 条、工具栏按钮缩小、团队版字号收敛、统一苹果字体。
import { webcrypto } from 'node:crypto';
if (!globalThis.crypto) globalThis.crypto = webcrypto;
const mod = await import('../../worker.js');
const env = {
  APP_NAME: 'Cloudflare Notify',
  NOTIFICATIONS: { get: async () => null, put: async () => {}, list: async () => ({ keys: [], list_complete: true }) },
  SEND_TOKEN: 'test-send-token', READ_TOKEN: '',
};
const html = await (await mod.default.fetch(new Request('https://example.com/'), env)).text();
const extract = s => (html.match(s) || [])[1] || '';
const css = extract(/<style[^>]*>([\s\S]*?)<\/style>/);
let pass = 0, fail = 0;
const ok = (name, cond) => { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name); } };

console.log('=== v3.8.18 专项 ===');
ok('版本 3.8.18', html.includes("const VERSION = '3.8.18';") || html.includes('3.8.18'));
// 1. 统计看板去两个柱状图 + 压缩
ok('统计看板无 24 小时/近 14 天柱状图 DOM',
  !html.includes('id="statsHourly"') && !html.includes('id="statsDaily"') &&
  !html.includes('id="statsHourlyAxis"') && !html.includes('id="statsAxis"'));
ok('统计看板无柱状图渲染 JS',
  !html.includes("id('statsDaily')") && !html.includes("id('statsHourly')") && !html.includes('--bar-h:'));
ok('移除 stat-bars / stat-bar / stat-axis CSS',
  !css.includes('.stat-bars') && !css.includes('.stat-bar') && !css.includes('.stat-axis'));
ok('保留统计卡片/来源分布/渠道投递/采样脚注',
  html.includes('id="statsCards"') && html.includes('id="statsSources"') &&
  html.includes('id="statsChannels"') && html.includes('id="statsNote"'));
ok('压缩统计看板间距', css.includes('.stats-grid { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:10px; margin-bottom:10px; }') &&
  css.includes('#sec-stats .stat-block { margin-top:10px; background: var(--fill); border-radius: 14px; padding: 13px 15px 14px; }'));
// 2. 最近通知默认 10 条
ok('默认每页 10 条', html.includes('pageSize: 10'));
ok('下拉默认选中 10 条', html.includes('<option value="10" selected>10 条</option>'));
// 3. 工具栏按钮缩小
ok('列表操作按钮缩小（11.5px / 28px）',
  css.includes('.list-actions button {') && css.includes('font-size: 11.5px; padding: 4px 9px; min-height: 28px;'));
ok('列表操作间距收紧', css.includes('.list-actions { display: flex; gap: 6px;'));
// 4. 团队版字号收敛
ok('团队版 Apple UI 标题 20px / 说明 12.5px / 输入 13px / 主按钮 38px (v3.8.41)',
  css.includes('#sec-team .tool-head h2 {') &&
  css.includes('font-size: 20px; font-weight: 700; letter-spacing: -.4px;') &&
  css.includes('#sec-team .tool-note { font-size: 12.5px;') &&
  css.includes('#sec-team .member-form input {') &&
  css.includes('font-size: 13px; padding: 10px 12px; border-radius: 10px;') &&
  css.includes('#sec-team button.primary {') &&
  css.includes('height: 38px; font-size: 13px; font-weight: 600; padding: 0 18px;'));
ok('移动端团队版输入框回到 16px 防 iOS 缩放', css.includes('#sec-team input { font-size:16px; }'));
// 5. 统一苹果字体栈
ok('苹果字体栈含 SF Pro / PingFang SC，且无 Segoe UI',
  css.includes('--font-apple: -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text"') &&
  css.includes('"PingFang SC"') && !css.includes('Segoe UI'));
ok('等宽字体统一为苹果 SF Mono 栈',
  css.includes('--font-mono: "SF Mono", SFMono-Regular, ui-monospace, Menlo, Monaco, Consolas, monospace;') &&
  !css.includes('ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'));
ok('body 使用苹果字体栈', css.includes('font-family: var(--font-apple);'));

console.log('\nresult: pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);
