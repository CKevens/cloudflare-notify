// v3.5.0 响应式专项测试：断点、弹性规则、触控/键盘、安全区与溢出防护。
import fs from 'node:fs';
import { webcrypto } from 'node:crypto';
if (!globalThis.crypto) globalThis.crypto = webcrypto;
const mod = await import('../../worker.js');
const env = {
  APP_NAME: 'Cloudflare Notify',
  NOTIFICATIONS: { get: async () => null, put: async () => {}, list: async () => ({ keys: [], list_complete: true }) },
  SEND_TOKEN: 'test-send-token',
  READ_TOKEN: '',
};
const html = await (await mod.default.fetch(new Request('https://example.com/'), env)).text();
const css = html;
let pass = 0, fail = 0;
function ok(name, cond, extra) { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (extra ? ' → ' + extra : '')); } }

// 1. 断点完整性
const bps = ['1600','1180','980','760','600','380'];
ok('六级宽度断点齐全', bps.every(b => css.includes('@media (min-width: ' + b + 'px)') || css.includes('@media (max-width: ' + b + 'px)')), bps.filter(b => !css.includes(b + 'px)')).join(','));
ok('横屏矮屏断点', css.includes('@media (max-height: 560px) and (orientation: landscape)'));
ok('粗指针适配', css.includes('@media (pointer: coarse)'));
ok('无悬停适配', css.includes('@media (hover: none)'));
ok('减少动效适配', css.includes('@media (prefers-reduced-motion: reduce)'));

// 2. 弹性布局与限宽
ok('页面内容限宽 var(--max-w) = 960px', css.includes('.wrap { width:100%; max-width: var(--max-w); }') && css.includes('--max-w: 960px'));
ok('超宽屏保持 960px 居中限宽', /@media \(min-width: 1600px\)\s*\{[^}]*\.wrap \{ max-width: var\(--max-w\); \}/.test(css));
ok('笔记本统计卡片收窄为两列', css.includes('.stats-grid { grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; }'));
ok('平板单列', css.includes('.panel-cols { grid-template-columns:1fr; }'));
ok('统计卡片自适应', css.includes('grid-template-columns:repeat(auto-fit,minmax(150px,1fr))'));
ok('服务状态弹窗两列自适应', css.includes('.health-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; min-width: 0; }'));
ok('接入方式窄屏两列', css.includes('.intg-tabs { grid-template-columns:repeat(2,minmax(0,1fr)); }'));

// 3. 溢出防护
ok('页面容器 width 100%', css.includes('.wrap { width:100%;'));
ok('图片视频不超容器', css.includes('img, svg, video, canvas { max-width: 100%; }'));
ok('长标题可换行', css.includes('overflow-wrap: anywhere'));
ok('表格容器内滚动', css.includes('.doc-table { -webkit-overflow-scrolling: touch; overscroll-behavior-x: contain; }'));
ok('表格设最小宽度', css.includes('min-width: 520px'));
ok('代码块容器内滚动', css.includes('.intg-code, .m-body.rich pre { -webkit-overflow-scrolling: touch'));
ok('手机消息标题换行', css.includes('.msg .m-title { white-space:normal; display:-webkit-box'));

// 4. 触控与键盘
ok('触控目标 36px', css.includes('min-height:36px'));
ok('触控目标 40px（登录）', css.includes('min-height:40px'));
ok('通用最小点击高度 32px', css.includes('min-height:32px'));
ok('复选框触控放大', css.includes('width:20px; height:20px; accent-color:var(--primary)'));
ok('键盘焦点可见', css.includes(':focus-visible { outline:2px solid var(--primary); outline-offset:2px; }'));
ok('文本字号不被系统缩放', css.includes('-webkit-text-size-adjust: 100%'));

// 5. 安全区与横屏
ok('底部安全区', css.includes('env(safe-area-inset-bottom)'));
ok('左右安全区', css.includes('env(safe-area-inset-left)') && css.includes('env(safe-area-inset-right)'));
ok('登录页 flex 贴底首屏可见', css.includes('body.login-body { display: flex; flex-direction: column; min-height: 100vh;'));
ok('横屏压缩纵向间距', css.includes('.section { padding:14px 16px; }'));
ok('微屏收紧间距', css.includes('.section { padding:18px 16px; }'));

// 6. 版本与兼容
const VERSION = (fs.readFileSync(new URL('../../worker.js', import.meta.url), 'utf8').match(/const VERSION\s*=\s*'([^']+)'/) || [])[1] || '';
ok('版本号与源码一致', !!VERSION && html.includes(VERSION), VERSION);
ok('全宽平铺骨架（菜单/统计/通知各独占一行）', /\.panel-cols\s*\{[^}]*display: grid;[^}]*grid-template-columns: minmax\(0, 1fr\);[^}]*gap: 16px/.test(css) && /\.panel-main\s*\{[^}]*display: grid;[^}]*grid-template-columns: minmax\(0, 1fr\);[^}]*gap: 16px/.test(css));
ok('保留方片卡片阴影（Apple 20px 圆角）', css.includes('border-radius: var(--radius-card); box-shadow: var(--card-shadow)') && css.includes('--radius-card: 20px'));

console.log('result: pass=' + pass + ' fail=' + fail);
if (fail) process.exit(1);
