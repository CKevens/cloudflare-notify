import urllib.request, json, subprocess, sys, os, zipfile, io

op = urllib.request.build_opener(urllib.request.ProxyHandler({}))
out = subprocess.run(['git', 'credential', 'fill'],
                     input='protocol=https\nhost=github.com\n\n',
                     capture_output=True, text=True).stdout
cred = dict(l.split('=', 1) for l in out.strip().split('\n') if '=' in l)
token = cred.get('password')
if not token:
    print('NO TOKEN'); sys.exit(1)

REPO = 'CKevens/cloudflare-notify'
LOCAL = r'D:/WorkBuddy_Project/Cloudflare Notify'
TAG = 'v3.7.8'

def api(path, method='GET', data=None, host='https://api.github.com',
        content_type='application/json'):
    body = None
    if data is not None:
        body = data if isinstance(data, bytes) else json.dumps(data).encode()
    req = urllib.request.Request(host + path, method=method, data=body,
        headers={'Authorization': 'Bearer ' + token,
                 'Accept': 'application/vnd.github+json',
                 'User-Agent': 'workbuddy', 'Content-Type': content_type})
    last = None
    for attempt in range(4):
        try:
            with op.open(req, timeout=60) as r:
                raw = r.read().decode()
            return json.loads(raw) if raw else {}
        except Exception as e:
            last = e
            if attempt < 3:
                continue
    raise last

head = api('/repos/%s/commits/main' % REPO)
HEAD = head['sha']
print('main head:', HEAD[:12], head['commit']['message'].split('\n')[0])

try:
    t = api('/repos/%s/git/refs' % REPO, 'POST',
            {'ref': 'refs/tags/' + TAG, 'sha': HEAD})
    print('tag created:', t['object']['sha'][:12])
except Exception as e:
    print('tag step:', e)

remote = json.load(open(os.path.join(LOCAL, '_remote_files.json')))
buf = io.BytesIO()
with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as z:
    for path in remote:
        p = os.path.join(LOCAL, path.replace('/', os.sep))
        if os.path.isfile(p):
            z.write(p, path)
zipdata = buf.getvalue()
zipname = 'cloudflare-notify-v3.7.8.zip'
with open(os.path.join(LOCAL, zipname), 'wb') as f:
    f.write(zipdata)
print('zip files:', len(remote), 'bytes:', len(zipdata))

body_lines = [
'v3.7.8 — RouterHook 来源统一为 RouterHook，去掉具体型号',
'',
'RouterHook 是 ASUSGO 软件中心的通用事件回调插件，适用于任何安装了它的路由器，并非仅针对某一具体型号。本版本把接入消息的「来源」统一为 `RouterHook`，并移除文档与示例中的具体型号（如 RAX50）。',
'',
'## 改动',
'- **来源标识**：RouterHook 普通事件与传感器汇总消息的「来源」统一为 `RouterHook`（此前为 `RouterHook/<设备>` 与 `RouterHook/<设备>/Sensors`）。',
'- **多设备区分不变**：不同路由器仍通过标题里的设备名与 `?device=` 参数区分，Durable Object 传感器聚合按设备隔离，互不干扰。',
'- **文档与示例**：`docs/ROUTERHOOK.md` 顶部补充插件介绍链接 `https://www.koolcenter.com/t/topic/29344` 与「通用插件」说明；正文、UI 接入面板 curl 示例、自测脚本、排障文档中的型号示例改为通用设备名。',
'',
'## 兼容与升级',
'- 无需新增绑定或 Secret；消息读写、分页、鉴权、渠道配置与 API 行为均不变。',
'- 仅改变新收到 RouterHook 消息的「来源」显示值；历史消息不受影响。',
'- v3.7.1 ~ v3.7.7 的安全加固、页脚样式、最近通知顶部对齐、手机端悬浮栏留白、GitHub 用户名改名全部保留。',
'- `/api/status` 版本返回 `3.7.8`。',
'',
'## 验证',
'- 全量 35 个 MJS 测试通过；RouterHook 专项 79/79、接入面板专项 47/47、模板渲染语法与 DOM 测试通过。',
'- 一键部署脚本与 `cloudflare-notify-deploy-kit` 内嵌 worker 字节一致，均为 v3.7.8。',
'- 详见 `docs/V378_RELEASE.md`。',
'',
'**许可**：个人及非营利用途免费（PolyForm Noncommercial 1.0.0）；商业用途详见 `COMMERCIAL_LICENSE.md`。',
]
body = '\n'.join(body_lines)

try:
    rel = api('/repos/%s/releases' % REPO, 'POST', {
        'tag_name': TAG, 'name': TAG + ' · RouterHook 来源统一，去掉具体型号',
        'body': body, 'draft': False, 'prerelease': False,
        'target_commitish': 'main'})
    print('release created:', rel.get('id'), rel.get('html_url'))
except Exception as e:
    print('release step:', e)
    rel = api('/repos/%s/releases/tags/%s' % (REPO, TAG))
    print('existing release:', rel.get('id'))

rid = rel['id']
try:
    asset = api('/repos/%s/releases/%s/assets?name=%s' % (REPO, rid, zipname),
                'POST', zipdata, host='https://uploads.github.com',
                content_type='application/zip')
    print('asset uploaded:', asset.get('name'), asset.get('size'))
except Exception as e:
    print('asset step:', e)

check = api('/repos/%s/releases/tags/%s' % (REPO, TAG))
print('verify release:', check.get('tag_name'), check.get('name'),
      'assets=', [a['name'] for a in check.get('assets', [])])
