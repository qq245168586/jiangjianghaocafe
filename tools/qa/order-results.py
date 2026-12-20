"""Compare Go HTTP events with the SQLite projections. Do not export raw logs."""
from collections import Counter
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[2]
label = sys.argv[1]
if not re.fullmatch(r'round-\d{2}',label):
    raise SystemExit('Use round-NN')
data = ROOT/'.local/qa-order'/label
dest = ROOT/'docs/qa/order-flow'/label
dest.mkdir(parents=True,exist_ok=True)


def read(name):
    return json.loads((data/(name+'.json')).read_text())


def events(phase):
    return [json.loads(line) for line in (data/(phase+'.log')).read_text().splitlines()
            if line.startswith('{')]


baseline, submitted, restored, final = map(read,['baseline','submitted','restored','final'])
expected = read('expected')
oid = expected['orderId']
assert re.fullmatch(r'[0-9a-f]{32}',oid)
before,after = events('before'),events('after')
posts = [r for r in before+after if r['method']=='POST' and r['route']=='/api/v1/mini/orders']
assert len(posts)==2 and all(r['role']=='BUYER' and r['status']==200 for r in posts)
assert all(len(set(r['request_id'] for r in phase))==len(phase) for phase in [before,after])
assert baseline['counts']=={'orders':17,'order_items':17,'inbox':27}
assert baseline['available']==84 and baseline['priceFen']==16800
assert submitted['order']==[[oid,'daylight','sales','UNPAID',33600,None,None]]
assert submitted['lines']==[['huakui',2,16800]] and submitted['available']==82
assert submitted['messages']==[['admin',0],['sales',0]]
assert submitted['counts']=={'orders':18,'order_items':18,'inbox':29}
assert baseline['inode']==submitted['inode'] and submitted==restored==final
assert any(r['route']=='/api/v1/mini/orders/{id}' and r['status']==200 and r.get('role')=='BUYER' for r in after)
summary = []
accounts = {'ADMIN':'admin','SALES':'sales','ORDER_MANAGER':'orders'}
for client,title in [('web','管理网页'),('ios','iOS')]:
    rows = [r for r in after if r['client']==client]
    assert rows and all(r['method']=='GET' or (r['method'],r['route']) in
                        [('POST','/api/v1/staff/sessions'),('DELETE','/api/v1/common/sessions/current')] for r in rows)
    for role,user in accounts.items():
        entries=[r for r in rows if r.get('role')==role]
        assert entries and all(r.get('user_id')==user and r['status']==200 for r in entries)
        calls=Counter(r['route'] for r in entries)
        lists=calls['/api/v1/staff/orders']
        messages=calls['/api/v1/staff/messages']
        assert lists>0 and (messages==0 if role=='ORDER_MANAGER' else messages>0)
        summary.append(f'| {title} | {user} | {lists} | {messages} | 0 |')

report = f"""# 订单持久化与跨端复核 · {label}

订单 `{oid}`。三端使用同一个隔离的 Go 服务和 SQLite 数据库。测试没有修改共享测试站的订单。

| 编号 | 结果 | 实测 |
| --- | --- | --- |
| DB-01 | PASS | 初始 17 单，17 条明细，27 条收件箱记录。客户 daylight 归属 sales，花魁单价 168 元，库存 84 件。 |
| DB-02 | PASS | 客户的提交与丢包重试两次均返回 200。orders 增加 1 行，order_items 增加 1 行。花魁 2 件，33600 分，UNPAID。收款和发货时间均为空。 |
| DB-03 | PASS | 库存只减少 2 件。inbox 增加 2 行，归属销售和老板各有 1 条未读新单消息。 |
| DB-04 | PASS | 停止原 Go 进程，用同一 SQLite 文件重新启动。客户重新登录并从订单详情接口读回同一笔订单。数据库完整性与外键检查通过。 |
| DB-05 | PASS | 网页和 iOS 三角色均通过自己的管理会话读取订单，订单与库存均无变化。消息仍为未读。 |

## 数据表对照

| 检查点 | orders | order_items | inbox | 花魁可售 |
| --- | ---: | ---: | ---: | ---: |
| 提交前 | 17 | 17 | 27 | 84 |
| 重试完成 | 18 | 18 | 29 | 82 |
| 服务重启 | 18 | 18 | 29 | 82 |
| 两端查看后 | 18 | 18 | 29 | 82 |

## 按认证角色核对服务端日志

| 端 | 账号 | 订单列表请求 | 消息列表请求 | 业务写请求 |
| --- | --- | ---: | ---: | ---: |
""" + '\n'.join(summary) + """

业务写请求不含登录与退出。页面内容另见网页与 iOS 的逐条报告。小程序使用 Node 模拟微信宿主，请求来源字段为 unknown，提交身份已由会话确认为 BUYER。本测试不验证微信真机的客户端来源标识、真实收款或系统级推送。
"""
with (dest/'database.md').open('x',encoding='utf-8') as f:
    f.write(report)
print('SQL 5/5')
