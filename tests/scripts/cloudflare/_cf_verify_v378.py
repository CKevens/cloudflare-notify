"""v3.7.8 线上验证：版本、RouterHook 来源统一、旧型号清除、绑定与 HTTP。"""
import os, re, json, urllib.request, urllib.error, time

TOKEN = os.environ.get('CF_TOKEN', '').strip()
ACCOUNT = 'e427e1f610cf8d3901de877fb3993eb2'
SCRIPT = 'cloudflare-notify'
ORIGIN = 'https://ntfy.588816.xyz'

if not TOKEN:
    raise SystemExit('CF_TOKEN env missing')

opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
H = {'Authorization': 'Bearer ' + TOKEN, 'User-Agent': 'verify-v378'}

def get(path, retry=6):
    last = None
    for attempt in range(retry):
        try:
            req = urllib.request.Request('https://api.cloudflare.com/client/v4' + path, headers=H)
            with opener.open(req, timeout=90) as r:
                return r.read().decode('utf-8', 'ignore')
        except Exception as e:
            last = e
            if attempt < retry - 1:
                time.sleep(2 + attempt)
    raise last

body = get('/accounts/%s/workers/scripts/%s' % (ACCOUNT, SCRIPT))
settings = json.loads(get('/accounts/%s/workers/scripts/%s/settings' % (ACCOUNT, SCRIPT)))
bindings = settings.get('result', {}).get('bindings', [])

checks = {
    'VERSION 3.7.8': "const VERSION = '3.7.8';" in body,
    '来源统一为 RouterHook（无 RouterHook/ 拼接）': 'RouterHook/\' + device.key' not in body and "RouterHook/' + device.key" not in body,
    'source 固定值存在': "source: 'RouterHook'," in body,
    '无具体型号 RAX50': 'RAX50' not in body and 'rax50' not in body,
    'UI 示例用 MyRouter': 'manuINFO?device=MyRouter' in body,
    '插件介绍链接已加入': 'koolcenter.com/t/topic/29344' in body,
    '无残留旧用户名 P4x1s': 'P4x1s' not in body and 'p4x1s' not in body,
    '企微文案统一': '企业微信' not in body and "wecom: '企微'" in body,
    '渠道顺序飞书/企微/钉钉': "CHANNEL_IDS = Object.freeze(['feishu', 'wecom', 'dingtalk'])" in body,
    'DO 聚合保留': 'RouterHookSensorDO' in body and 'ROUTERHOOK_SENSOR' in body,
    '页脚 CKevens 署名保留': 'href="https://github.com/CKevens"' in body and '<span>CKevens</span>' in body,
    'favicon 保留': 'const FAVICON_LINK =' in body,
    '线上绑定共 7 个': len(bindings) == 7,
    'DO 绑定完好': any(b.get('name') == 'ROUTERHOOK_SENSOR' and b.get('class_name') == 'RouterHookSensorDO' for b in bindings),
}
fail = 0
for k, v in checks.items():
    print(('  PASS  ' if v else '  FAIL  ') + k)
    if not v:
        fail += 1
print('\n=== 脚本特征与绑定: %d/%d ===' % (len(checks) - fail, len(checks)))

def http(path, headers=None, method='GET', body=None):
    h = {'User-Agent': 'verify-v378'}
    h.update(headers or {})
    data = None
    if body is not None:
        data = body if isinstance(body, bytes) else body.encode('utf-8')
    req = urllib.request.Request(ORIGIN + path, headers=h, data=data, method=method)
    try:
        with opener.open(req, timeout=60) as r:
            return r.status, r.read().decode('utf-8', 'ignore')
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode('utf-8', 'ignore')

print('\n=== 线上 HTTP ===')
try:
    st, home = http('/')
    print('  /  status=%s  login=%s  v3.7.8=%s' % (st, 'loginForm' in home, 'v3.7.8' in home))
    for name, cond in [
        ('登录页版本 v3.7.8', 'v3.7.8' in home and 'CFN_VERSION' in home),
        ('登录页无 RAX50', 'RAX50' not in home),
        ('登录页无残留旧用户名', 'P4x1s' not in home and 'p4x1s' not in home),
        ('登录页页脚 CKevens', 'Power By' in home and '<span>CKevens</span>' in home),
    ]:
        print(('  PASS  ' if cond else '  FAIL  ') + name)
        if not cond:
            fail += 1

    read_token = next((b.get('text') or b.get('value') or '' for b in bindings if b.get('name') == 'READ_TOKEN'), '')
    if read_token:
        st4, raw = http('/api/status', {'X-Token': read_token})
        data = json.loads(raw) if st4 == 200 else {}
        print('  /api/status status=%s version=%s' % (st4, data.get('version')))
        cond = data.get('version') == '3.7.8'
        print(('  PASS  ' if cond else '  FAIL  ') + 'status version=3.7.8')
        if not cond:
            fail += 1
    else:
        print('  SKIP  status 版本（未读到 READ_TOKEN）')
except Exception as e:
    print('  FAIL  HTTP 异常:', e)
    fail += 1

print('\nRESULT: %s (fail=%d)' % ('PASS' if fail == 0 else 'FAIL', fail))
if fail:
    raise SystemExit(1)
