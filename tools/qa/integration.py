"""Write a new HTTPS reconciliation record from the current run's private evidence."""
from pathlib import Path
import re
import json
import sys

root = Path(__file__).resolve().parents[2]
label = sys.argv[1]
assert re.fullmatch(r'round-\d\d', label)
source = root / '.local/qa-20261220' / label / 'integration'
out = root / 'docs/qa/2026-12-20' / label
out.mkdir(exist_ok=True, parents=True)
web = (source/'web.log').read_text()
auth = (source/'auth.log').read_text().lower()
config = (source/'config.log').read_text()
data = json.loads((source/'trace.json').read_text())
window = (source/'window.txt').read_text().strip()
roles = {'ADMIN': '老板', 'SALES': '销售', 'ORDER_MANAGER': '订单管理员'}
channels = {'ios':'iOS', 'web':'网页'}
counts = {r:(int(q),int(p)) for r,q,p in re.findall(r'^(admin|sales|orders) PASS orders: (\d+) product images: (\d+)',web,re.M)}
admin,sales,orders = [counts.get(k,(0,0)) for k in ['admin','sales','orders']]
rows=[]
def add(n,ok,actual,proof):
    result='PASS' if ok else 'FAIL'
    rows.append(f'| INT-{n:03} | {result} | {actual} | {proof} |')

add(1,'cross-origin login PASS' in web,'站点来源、受限路径和跨站拦截验证' + ('成功' if 'cross-origin login PASS' in web else '未完成'),'management-check · verify')
add(2,admin[0]>sales[0]>0 and admin[1]==sales[1]>0,
    f'老板 {admin[0]} 单、销售 {sales[0]} 单，各 {sales[1]} 张商品图。逐项比对归属和订单子集','Chrome 经营与商品截图')
add(3,orders[0]==admin[0]>0 and orders[1]==0,
    f'订单管理员 {orders[0]} 单，老板 {admin[0]} 单，订单 ID 比对和不同状态走查','Chrome 订单截图及 inspectDispatch')
details=[]
verified=0
for key,name in channels.items():
    entry=data[key]
    for role,title in roles.items():
        r=entry['roles'].get(role,{})
        ok=all(r.get(k,False) for k in ('identity','exited','access')) and set(r.get('statuses',{}))=={'200'}
        verified+=int(ok)
        details.append('| '+ ' | '.join([name,title,str(r.get('calls',0)),('一致' if r.get('identity') else '待查'),
            ('符合' if r.get('access') else '待查'),('成功' if r.get('exited') else '待查')])+' |')
add(4,verified==6 and all(data[k]['three_logins'] for k in channels) and data['ios']['version_matches'] and data['unique'],
    f'已核对 {verified}/6 组独立会话，App 版本与安装包匹配为 {data["ios"]["version_matches"]}','下表及 trace.json')
add(5,all(data[k] for k in ('fields','unique','profile_denied','media_anonymous')) and all(data[c]['only_reads'] and data[c]['attributed'] and data[c]['images']>0 for c in channels)
    and auth.count('401')==2 and auth.count('x-request-id: present')==2,
    f'{data["total"]} 次 Go 请求。请求编号唯一 {data["unique"]}，字段合规 {data["fields"]}，无会话资料和品类 401 数量 {auth.count("401")}/2','探针头及日志字段检查')
add(6,config.count('OK\n')==2 and 'pass 5' in config and 'fail 0' in config,'iOS 构建检查、运行器检查和 HTTPS 网关规则','config.log')
intro=[f'# {label} · 联调复核','',window,'',
       '[预期和步骤](../cases/integration.md) · [脱敏日志统计](trace.json)','',
       '| 用例 | 结果 | 实测 | 证据 |','| --- | --- | --- | --- |', *rows,'',
       '## 角色及访问范围','',
       '| 端 | 角色 | 已认证请求数 | 内部身份 | 路由范围 | 退出 |','| --- | --- | ---: | --- | --- | --- |', *details,
       '', '按服务端分配的登录编号核对，合计不含匿名挑战和图片。操作只读，登录和退出除外。原始网页截图和运行日志仅保存在本机该轮受限目录。']
for dest,content in [('trace.json',json.dumps(data,indent=2,ensure_ascii=False)),('integration.md','\n'.join(intro))]:
    with (out/dest).open('x') as f:
        f.write(content+'\n')
print(*rows,sep='\n')
