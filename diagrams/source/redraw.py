#!/usr/bin/env python3
"""在任意目录运行 python3 redraw.py 即可重新生成九幅矢量图和 Mermaid 源文件。仅依赖标准库。"""
from pathlib import Path
from html import escape
import math, unicodedata, xml.etree.ElementTree as ET
D=Path(__file__).resolve().parent
W,H=1600,1050
G='#39251f'; E='#c44124'; O='#a54a21'; BG='#faf7f0'
M='#796960'; P='#f0dfcb'; K='#c6b09b'; T='#fbe9df'; N='#ffffff'
FONT='PingFang SC, Microsoft YaHei, Noto Sans CJK SC, Arial Unicode MS, sans-serif'
def width(t,s):
    return sum(1 if unicodedata.east_asian_width(c) in 'WF' else .34 if c in '· ,.:ilI/()' else .62 for c in t)*s
def rec(x,y,w,h,f=N,r=0,stroke='none',sw=1.3):
    g.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{f}" stroke="{stroke}" stroke-width="{sw}"/>')
def text(x,y,t,s=20,c=G,b=500,anchor='middle',maxw=0,back=None):
    if maxw and width(t,s)>maxw: print('检查宽度',name,t,round(width(t,s)),maxw)
    if back:
        w=round(width(t,s))+14
        rec(x-w/2,y-s,w,s+7,back,5)
    g.append(f'<text x="{x}" y="{y}" text-anchor="{anchor}" font-family="{FONT}" font-size="{s}" font-weight="{b}" fill="{c}">{escape(t)}</text>')
def dot(x,y,r,c): g.append(f'<circle cx="{x}" cy="{y}" r="{r}" fill="{c}"/>')
def line(points,c=M,sw=2,dash='',arrow=True):
    pts=' '.join(f'{x},{y}' for x,y in points)
    typ=f' stroke-dasharray="{dash}"' if dash else ''
    g.append(f'<polyline points="{pts}" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke="{c}" stroke-width="{sw}"{typ}/>')
    if arrow:
        (a,b),(x,y)=points[-2:]; q=math.degrees(math.atan2(y-b,x-a))
        g.append(f'<path d="M 1 0 L -12 -6 L -12 6 Z" fill="{c}" transform="translate({x} {y}) rotate({q})"/>')
def label(x,y,t,s=18,c=G,back=BG): text(x,y+6,t,s,c,600,back=back)
def title(i,n,category,subtitle,tip,tiptitle='业务规则'):
    global g,name
    name=f'{i:02d}-{n}'
    g=[f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" role="img">',f'<title>姜姜好咖啡 · {n}</title><desc>{escape(subtitle)}</desc>']
    rec(0,0,W,H,BG)
    logo=(D.parents[1]/'brand/mark.svg').read_text().split('>',1)[1].split('</svg>')[0]
    g.append(f'<g transform="translate(60 30) scale(.54)" fill="{G}">{logo}</g>')
    text(105,54,'姜姜好咖啡',20,G,700,'start')
    line([(280,36),(280,58)],K,1.7,'',False)
    text(300,54,'咖啡豆销售系统   /   '+category+'    V1.3',19,M,500,'start')
    for j in range(9): rec(1167+j*29,44,23,5,E if j==i-1 else G if j<i-1 else K,2.5)
    text(1540,55,f'{i:02d}   /   09',21,G,600,'end')
    text(60,114,n,40,G,650,'start')
    text(61,155,subtitle,21,M,400,'start',1450)
    rec(60,937,1480,71,P,13)
    rec(83,962,5,22,'#28795e',2)
    text(106,980,tiptitle,20,G,600,'start',100)
    text(223,980,tip,20,G,400,'start',1290)
def finish(m):
    g.append('</svg>')
    path=D.parent/(name+'.svg')
    path.write_text('\n'.join(g),encoding='utf-8')
    ET.parse(path)
    (D/(name+'.mmd')).write_text(m.strip()+'\n',encoding='utf-8')
def role(x,y,w,h,sub,t,body,dark=False):
    rec(x,y,w,h,G if dark else N,15,'none' if dark else K)
    text(x+24,y+36,sub,17,'#b5d3c7' if dark else M,500,'start',w-40)
    text(x+24,y+82,t,28,N if dark else G,600,'start',w-42)
    for j,tx in enumerate(body): text(x+24,y+123+30*j,tx,19,N if dark else M,400,'start',w-36)
def overview():
    title(1,'角色与系统','业务关系图','仅客户可在微信小程序下单和复购。老板可亲自负责客户，也可转交给其他在职销售。管理账号按权限维护资料、跟进订单。',
          '管理账号只能查看支付结果，不能改写收款状态、金额或替客户提交订单。未付款禁止发货，服务端核实全额到账后才可发货。','权限边界')
    for x,txt in [(60,'01   使用者'),(415,'02   操作入口'),(765,'03   共享服务'),(1250,'04   相关服务')]:
        text(x,212,txt,19,M,550,'start')
    for y in (321,563,805): line([(336,y),(407,y)],G,2.2)
    for y in (321,684): line([(677,y),(757,y)],G,2.2)
    for y in (321,563,805):
        line([(1175,y-7),(1242,y-7)],G,2.2)
        line([(1242,y+8),(1175,y+8)],M,1.8,'5 5')
    for j,(sub,t,body) in enumerate([
        ('客户 · 采购账号','苏晴',['选豆、下单与复购','付款、收货、申请售后']),
        ('业务员 · 仅本人','林晓',['维护客户、邀请采购人','跟进付款、物流与售后']),
        ('老板 · 团队与本人','陈屿',['自管客户、分配与转交','管商品、发货和售后'])]):
        role(60,229+242*j,268,185,sub,t,body)
    role(415,229,254,185,'客户入口','微信小程序',['购物袋、结算与复购','客户证照与归属销售'])
    rec(415,471,254,427,N,15,K)
    text(439,509,'销售与老板共用',17,M,500,'start')
    text(439,555,'网页管理系统',28,G,600,'start')
    text(439,596,'客户档案与履约跟进',19,M,400,'start')
    text(439,626,'筛选与业绩分析',19,M,400,'start')
    line([(438,664),(646,664)],K,1.5,'',False)
    text(439,721,'移动 App',28,G,600,'start')
    text(439,765,'iOS、Android 与鸿蒙',19,M,400,'start')
    text(439,795,'管理客户与跟进订单',19,M,400,'start')
    text(439,825,'推送提醒与业务查询',19,M,400,'start')
    rec(765,229,402,669,G,15)
    text(793,281,'统一业务服务',29,N,650,'start')
    for j,(t,txt) in enumerate([
        ('客户归属','按信用代码去重，证照和门店见图 09'),
        ('商品与库存','维护豆种、规格、价格及可售量'),
        ('小程序下单','客户本人提交，按当前上架价计费'),
        ('订单与资金','微信支付全额到账后自动转待发货'),
        ('通知与审计','销售与老板为同一账号时只提醒一次'),
        ('经营分析','汇总实收与退款，保留原单业绩归属')]):
        y=306+98*j
        line([(793,y),(1138,y)],'#426259',1.3,'',False)
        dot(798,y+36,4.5,'#fa9e69')
        text(817,y+43,t,22,N,550,'start')
        text(793,y+76,txt,18,'#d9ebe2',400,'start',354)
    for j,(sub,t,body) in enumerate([
        ('唯一支付渠道','微信支付',['支付通知、主动查单','自动入账、原路退款']),
        ('触达','消息渠道',['站内信和 App 推送','回执、重试与异常提醒']),
        ('配送','物流与仓储',['拣货、运单与签收信息','退货验收与可售量调整'])]):
        role(1250,229+242*j,290,185,sub,t,body)
    finish("""flowchart LR
  U[客户采购账号] --> W[微信小程序下单与复购]
  S[销售 · 仅本人] --> A[Web 管理系统与移动 App]
  B[老板 · 团队与本人] --> A
  W -->|仅已绑定采购人可提交订单| P[统一业务服务]
  A -->|维护档案与跟进已有订单| P
  P <--> X[仅微信支付，核实全额到账后自动转待发货]
  P <--> Y[消息渠道]
  P <--> Z[物流与仓储]
  P --> M[客户可由老板本人或在职销售负责]
  P --> N[按下单时归属记录业绩，新单消息按账号去重]
  P --> O[订单履约与资金]
  P --> R[经营分析与审计]""")

def er():
    title(2,'核心数据关系','实体关系图','每个客户只有一名当前销售，可以是老板本人。采购人通过小程序提交订单。1 表示唯一，0..1 表示可选，N 表示可有多条。',
          '订单保存下单时的客户、销售、联系方式、价格和地址快照。转交只改变当前客户归属，历史订单按原销售统计。','历史追溯')
    xs=[179,490,800,1110,1421]; ys=[269,547,825]; w=238; h=156
    entities=[
        ('归属变更','OwnershipLog','主体 ID · 变更时间','新旧销售 · 操作人'),
        ('经营主体','Customer','主体 ID · 信用代码唯一','归属销售 ID（必填）'),
        ('员工与老板','Staff','员工 ID · 姓名 · 角色','销售码 · 在职状态'),
        ('销售规格','SKU','规格 ID · 商品 ID','净重 · 单价 · 库存'),
        ('咖啡豆','Product','商品 ID · 名称','产地 · 烘焙度 · 图片'),
        ('收货地址','Address','地址 ID · 主体 ID','联系人 · 电话 · 地址'),
        ('采购账号','Buyer','主体 ID · 手机号','微信身份 · 账号状态'),
        ('小程序订单','SalesOrder','订单号 · 采购人 ID','销售快照 · 金额 · 状态'),
        ('订单明细','OrderItem','订单号 · 规格 ID','单价快照 · 购买袋数'),
        ('订单通知','Notice','事件 ID · 收件账号','按事件、账号、渠道去重'),
        ('购物袋条目','CartItem','采购人 ID · 规格 ID','购买袋数 · 更新时间'),
        ('支付记录','Payment','支付单号 · 订单号','交易号 · 金额 · 到账时间'),
        ('发货记录','Shipment','订单号 · 运单号','承运商 · 发货时间'),
        ('售后单','AfterSale','售后单号 · 订单号','商品数量 · 类型 · 状态'),
        ('退款记录','Refund','退款单号 · 售后单号','原支付单号 · 金额 · 状态')]
    for i,(t,en,a,b) in enumerate(entities):
        x=xs[i%5];y=ys[i//5]; focus=i==7
        rec(x-w//2,y-h//2,w,h,G if focus else N,13,'none' if focus else K)
        text(x-100,y-39,t,24,N if focus else G,600,'start')
        text(x-100,y-12,en,17,'#f0dfcb' if focus else M,500,'start')
        line([(x-99,y+2),(x+99,y+2)],'#719085' if focus else P,1.5,'',False)
        for k,tx in enumerate([a,b]): text(x-100,y+32+k*29,tx,17.5,N if focus else M,400,'start',208)
    mer='erDiagram\n'
    def edge(a,b,pts,xy,rel='1:N',verb='包含'):
        nonlocal mer
        line(pts,'#3d7160',2)
        if len(pts)==2 and pts[0][1]==pts[1][1]:
            text(xy[0],xy[1]-11,rel,15.5,'#235647',600)
        else:
            label(*xy,rel,16,'#235647')
        code={'1:N':'||--o{','0..1:N':'|o--o{','0..1:0..1':'|o--o|','1:0..1':'||--o|','1:1..N':'||--|{'}[rel]
        mer+=f'  {entities[a][1]} {code} {entities[b][1]} : "{verb}"\n'
    edge(1,0,[(370,269),(300,269)],(335,269),verb='记录转交')
    edge(2,1,[(680,269),(611,269)],(646,269),'1:N','当前负责，可为老板')
    edge(4,3,[(1301,269),(1231,269)],(1266,269),verb='销售规格')
    edge(1,5,[(422,349),(422,405),(179,405),(179,467)],(298,405),verb='维护')
    edge(1,6,[(490,349),(490,467)],(490,409),verb='授权采购')
    edge(1,7,[(556,349),(556,405),(735,405),(735,467)],(646,405),verb='所属客户')
    edge(2,7,[(814,349),(814,467)],(814,409),verb='业绩归属')
    edge(3,8,[(1110,349),(1110,467)],(1110,409),verb='出现在')
    edge(6,7,[(611,547),(679,547)],(645,547),'1:N','在小程序下单')
    edge(7,8,[(920,547),(989,547)],(955,547),'1:1..N')
    edge(6,10,[(421,627),(421,686),(179,686),(179,745)],(298,686),verb='选择')
    edge(7,11,[(727,627),(727,686),(490,686),(490,745)],(605,686),verb='发起微信支付')
    edge(7,12,[(800,627),(800,745)],(800,688),'1:0..1','发货')
    edge(7,13,[(873,627),(873,703),(1110,703),(1110,745)],(982,703),verb='发起')
    edge(7,9,[(920,597),(953,597),(953,655),(1421,655),(1421,627)],(1188,655),verb='触发')
    edge(13,14,[(1230,825),(1300,825)],(1266,825),verb='退款尝试')
    for (t,en,a,b),fields in zip(entities,[
        'change_id PK,customer_id FK,old_sales_id FK,new_sales_id FK,operator_id FK,changed_at',
        'customer_id PK,uscc_normalized UK,uscc_raw,customer_type,registered_name,operator_name,license_file_id FK,current_sales_id FK,ownership_version,archived_at',
        'employee_id PK,role,name,sales_code UK,status',
        'sku_id PK,product_id FK,grams,price_fen,stock,locked_qty',
        'product_id PK,name,origin,roast,images',
        'address_id PK,customer_id FK,contact,phone,address',
        'buyer_id PK,customer_id FK,phone,wx_openid UK,status',
        'order_id PK,customer_id FK,store_id FK,buyer_id FK,sales_id FK,request_id UK,ownership_version,freight_fen,total_fen,status,address_snapshot',
        'item_id PK,order_id FK,sku_id FK,price_snapshot_fen,qty',
        'notice_id PK,order_id FK,event_id,recipient_id FK,channel,status,retries',
        'cart_item_id PK,buyer_id FK,sku_id FK,qty,updated_at',
        'payment_id PK,order_id FK,transaction_id UK,merchant_id,currency,amount_fen,status,paid_at',
        'shipment_id PK,order_id FK,carrier,tracking_no,shipped_at',
        'after_sale_id PK,order_id FK,line_quantities,type,status',
        'refund_id PK,after_sale_id FK,payment_id FK,amount_fen,status']):
        mer+='  '+en+' {\n'
        for f in fields.split(','):
            typ='int' if f.endswith(('_fen','qty','version')) or f in ['grams','stock','retries'] else 'datetime' if f.endswith('_at') else 'string'
            mer+=f'    {typ} {f}\n'
        mer+='  }\n'
    mer+='''  Staff ||--o{ OwnershipLog : "执行转交"
  Staff ||--o{ Notice : "事件、收件账号与渠道联合唯一"
  SKU ||--o{ CartItem : "加入购物袋"
  Customer ||--o{ Store : "经营场所"
  Store ||--o{ Permit : "按场所录入许可或备案"
  Store |o--o{ SalesOrder : "订单所属门店"
  Customer ||--|{ LicenseFile : "留存执照及历史版本"
  Store {
    string store_id PK
    string customer_id FK
    string display_name
    string premises
  }
  Permit {
    string permit_id PK
    string store_id FK
    string kind
    string permit_number
    string scope
    string attachment_id FK
    datetime expires_at
  }
  LicenseFile {
    string license_file_id PK
    string customer_id FK
    string file_id
    int version
  }
'''
    finish(mer)

def state():
    title(3,'订单与售后状态','业务状态图','客户提交后订单显示“未付款”。服务器核实该订单微信支付全额到账，自动转为“待发货”，付款详情显示“已收款”、实收金额及到账时间。',
          '单笔订单只允许一次有效收款。退款中的金额先冻结，累计已退款与冻结金额不得超过实收。退款成功后再扣减业绩。','金额校验')
    text(60,209,'01   正式订单',21,G,600,'start')
    text(1539,209,'购物袋不占库存，客户在小程序提交成功后才开始锁货',18,M,400,'end')
    def box(x,y,t,desc,kind=0,w=232,h=103):
        fill=[N,G,T,P][kind]
        rec(x-w/2,y-h/2,w,h,fill,14,K if kind==0 else 'none')
        text(x,y-3,t,25,N if kind==1 else O if kind==2 else G,600)
        text(x,y+29,desc,18,'#f0dfcb' if kind==1 else O if kind==2 else M,400,maxw=w-20)
    for x,t,desc,kind in [(178,'未付款','锁定库存 30 分钟',1),(592,'待发货','付款详情显示已收款',0),(1007,'已发货','查看运单及物流',0),(1422,'已完成','售后窗口 7 天',3)]: box(x,302,t,desc,kind)
    for x,tx in [(178,'核实全额到账'),(592,'老板登记发货'),(1007,'确认或自动收货')]:
        line([(x+118,302),(x+296,302)],G,2.1)
        text(x+206,286,tx,18,G,500)
    box(178,564,'已关闭','显示关闭原因，禁止发货',2)
    line([(178,356),(178,510)],O,2.1,'6 5')
    label(178,401,'取消或超时',17,O)
    label(178,442,'查单后关闭支付',17,O)
    line([(592,356),(592,564),(298,564)],O,2.1,'6 5')
    label(445,564,'发货前全额退款成功',17,O)
    rec(724,390,815,225,N,13,K)
    text(750,432,'收款与发货限制',21,G,600,'start')
    for j,tx in enumerate(['结果未知时自动查单，仍显示未付款，禁止发货、重复支付或关单。','取消或超时先查单，确认未支付且微信订单已关闭后，再释放锁定库存。','发货前全额退款成功，关闭原单并恢复已扣库存。','发货满 10 天自动收货。售后中暂停，全额退款后停止自动收货。']):
        text(750,476+37*j,tx,19,M,400,'start',757)
    line([(60,648),(1540,648)],K,1.3,'',False)
    text(60,691,'02   售后单',21,G,600,'start')
    text(1539,691,'全额到账至收货完成 7 天内可申请。商家直接处理，无法受理时说明原因',18,M,400,'end')
    for x,t,desc,kind in [(178,'待处理','选择明细和数量',1),(592,'待寄回','7 天内寄回',0),(1007,'待验收','核实数量与可售性',0),(1422,'退款中','到账后标记已退款',3)]:
        box(x,788,t,desc,kind)
    for x,tx in [(178,'通知寄回'),(592,'填写退货运单'),(1007,'登记验收')]:
        line([(x+118,788),(x+296,788)],G,2.1)
        text(x+206,772,tx,18,G,500)
    line([(178,842),(178,887),(1422,887),(1422,842)],G,2.1)
    label(800,887,'仅退款时直接办理，无需寄回商品',18)
    finish("""stateDiagram-v2
    state 正式订单 {
      [*] --> 未付款 : 客户小程序提交并锁定库存
      未付款 --> 待发货 : 服务端核实该订单微信支付全额到账，详情显示已收款
      未付款 --> 未付款 : 结果未知自动查单，不得发货、重复支付或关闭
      未付款 --> 已关闭 : 取消或超时，查单确认未支付且渠道已关闭后释放库存
      待发货 --> 已关闭 : 发货前退清全部款项
      待发货 --> 已发货 : 老板登记发货
      已发货 --> 已完成 : 确认或自动收货
    }
    state 售后单 {
      state "已关闭" as AfterSaleClosed
      [*] --> 待处理 : 全额到账至完成7天内
      待处理 --> AfterSaleClosed : 无法受理并说明理由
      待处理 --> 退款中 : 直接办理退款
      待处理 --> 待寄回 : 通知寄回
      待寄回 --> 待验收 : 填写运单
      待验收 --> 退款中 : 登记验收
      退款中 --> 已退款 : 到账确认
      退款中 --> 退款异常 : 失败后查单
      退款异常 --> 退款中 : 核对后重试
    }""")

def sequence(no,n,sub,tip,tipt,actors,steps):
    title(no,n,'交互时序图',sub,tip,tipt)
    line([(1154,105),(1214,105)],G,2.1)
    text(1227,111,'操作',17,M,500,'start')
    line([(1287,105),(1347,105)],G,2.1,'5 5')
    text(1360,111,'结果',17,M,500,'start')
    line([(1420,105),(1480,105)],O,2.1)
    text(1493,111,'异常',17,O,500,'start')
    mer=['sequenceDiagram','    autonumber']
    xx=[211,515,819,1123,1427]
    for j,(actor,kind) in enumerate(actors):
        mer.append(f'    participant P{j} as {actor}')
        x=xx[j]
        rec(x-113,186,226,56,G if kind else N,12,'none' if kind else K)
        text(x,222,actor,22,N if kind else G,600,maxw=211)
        line([(x,244),(x,912)],'#b5c8bf',1.7,'5 7',False)
    size=len([a for a in steps if not isinstance(a,str)])
    delta=613/(size-1); y=274
    assert delta>=43
    cnt=0
    for step in steps:
        if isinstance(step,str):
            mer.append('    '+step)
            continue
        if isinstance(step[0],str):
            tag,tx=step
            warn=tag.endswith('!')
            tag=tag.rstrip('!')
            mer.append('    Note over P0,P4: '+tag+' · '+tx)
            rec(60,round(y)-15,1480,34,T if warn else P,8)
            text(80,round(y)+9,tag,18,O if warn else G,600,'start',158)
            text(265,round(y)+9,tx,18.5,O if warn else G,450,'start',1250)
        else:
            cnt+=1
            a,b,tx,kind=step; exception=kind.startswith('!')
            dash=kind.endswith('r')
            arr='-->>' if dash else '->>'
            mer.append(f'    P{a}{arr}P{b}: {tx}')
            x1=xx[a];x2=xx[b];d=1 if x2>x1 else -1
            yy=round(y)+13;col=O if exception else G
            text(78,yy-1,f'{cnt:02d}',16,O if exception else M,500)
            dot(x1,yy,4.1,col)
            line([(x1+d*2,yy),(x2-d*3,yy)],col,2.1,'6 5' if dash else '')
            text((x1+x2)/2,yy-10,tx,19,col,500,maxw=abs(x2-x1)-23,back=BG)
        y+=delta
    finish('\n'.join(mer))

def flows():
    sequence(4,'客户绑定与转交','客户保存即生效。销售新增自动归本人，老板可以选自己或其他在职销售。已建档客户凭邀请加入，采购账号无需重复上传执照。',
        '转交后旧邀请失效，采购人不用重绑。旧单和业绩仍属原销售，原销售仅看脱敏旧单，老板跟进未结事项。','转交后',
        [('销售 · 林晓',0),('采购人 · 苏晴',0),('客户服务',1),('老板 · 陈屿',0),('销售 · 周野',0)],
        [('管理端建档','拍营业执照，核对识别结果，补联系人、电话和收货地址。客户列表和详情都显示归属销售。证照去重见图 09。'),
         'alt 员工建档',
         (0,2,'保存客户资料，销售自动填林晓',''),
         (2,0,'立即生效，显示“归属销售　林晓”','r'),
         'else 老板建档',
         (3,2,'选择本人或在职销售后保存',''),
         (2,3,'选本人即列入陈屿名下','r'),
         'end',
         ('受邀加入','负责人可从客户档案发送一次性邀请，绑定客户、手机号及归属版本，24 小时内有效。已验证的同一手机号免重验。'),
         'alt 已有客户受邀加入',
         (0,1,'发送采购邀请链接',''),
         (1,2,'核对客户及销售，验证手机',''),
         (2,1,'绑定成功，返回原购物袋','r'),
         'else 新客户自行登记',
         ('自主登记','新客户输入销售码 LX0821 即显示林晓，上传执照并补齐资料。销售码仅用于新建，不能访问已有客户的订单。'),
         (1,2,'填销售码及客户资料并保存',''),
         (2,1,'绑定当前账号，返回购物袋','r'),
         'end',
         ('老板转交','以白昼咖啡从林晓转给周野为例。保存时更新归属版本，记录转交前后销售、操作者和生效时间。'),
         'opt 变更归属',
         (3,2,'选周野并保存，立即生效',''),
         (2,4,'转交完成。后续新单归周野，提醒周野和陈屿','r'),
         'end'])
    sequence(5,'小程序下单与消息去重','白昼咖啡的苏晴在小程序购买花魁 10 袋，单价 ¥168，应付 ¥1,680。订单尾号 0086，提交成功就通知林晓与陈屿。',
        '站内消息和未读状态在 Web 与 App 同步。外部推送失败后分别在 1、5、30 分钟重试，不重复生成站内消息。','送达保障',
        [('采购人 · 苏晴',0),('订单服务',1),('消息服务',1),('销售 · 林晓',0),('老板 · 陈屿',0)],
        [(0,1,'小程序结算，核对门店和地址',''),
         (1,0,'显示林晓、应付金额及库存','r'),
         (0,1,'提交订单，携带唯一请求号',''),
         ('仅客户可下单','只接受已绑定客户的小程序身份。管理账号请求直接拒绝。归属、价格或可售量变化时保留购物袋，提示重新核对。'),
         'alt 校验未通过',
         (1,0,'标明变化项，等待客户提交','!r'),
         'else 校验通过',
         ('创建新单','保存提交时的销售和价格快照，锁货 30 分钟。销售与老板账号先去重，再按事件、账号、渠道登记消息任务。'),
         (1,0,'提交成功，订单显示未付款','r'),
         (1,2,'发出新单事件，无需等客户支付',''),
         ('两位收件人','白昼咖啡的销售和老板是两个账号。站内消息显示客户、订单销售、单号、应付金额和未付款状态。'),
         'par 提醒订单销售',
         (2,3,'林晓收到一条新单消息',''),
         'and 提醒老板',
         (2,4,'陈屿收到一条新单消息，查看客户和归属销售',''),
         'end',
         (3,1,'打开本人订单，服务端再校验权限',''),
         (4,1,'从全部订单查看该单及下单时的销售',''),
         'end',
         ('同账号只发一次','老板亲自负责客户只登记一个收件账号，未读数只加一。客户再次购买会产生新的订单和提醒，见图 06。')])
    sequence(6,'老板自管客户与复购','陈屿在同一个管理账号内切换全部客户和本人客户。南窗咖啡由陈屿负责，采购人程远在微信小程序发起复购。',
        '若先成单后转交，原订单销售和历史业绩不变。若转交先完成，结算页更新销售姓名，客户核对后再提交。','归属时点',
        [('老板 · 陈屿',0),('客户服务',1),('采购人 · 程远',0),('订单服务',1),('消息服务',1)],
        [('本人客户','老板建档时选择自己，或从客户详情转交给自己。无需另建销售账号。陈屿可查看本人名下的南窗咖啡和初光餐饮。'),
         (0,1,'选陈屿为归属销售并保存',''),
         (1,0,'纳入本人客户和个人业绩范围','r'),
         ('客户发起复购','管理账号只能跟进已有订单。程远在小程序点“再次购买”，只带入在售的规格和数量，失效项单独提示。'),
         (2,3,'选择历史订单再次购买',''),
         (3,2,'返回购物袋，按现价重新计费','r'),
         (2,3,'核对门店、地址和袋数',''),
         (3,1,'读取南窗咖啡的当前负责人及归属版本',''),
         (1,3,'归属销售为陈屿，返回最新版本','r'),
         (3,2,'显示销售陈屿与最新应付金额','r'),
         (2,3,'提交新订单，使用新请求号',''),
         ('新订单','系统复核归属、价格和库存，创建新订单，原单金额和原销售不变。陈屿同时是订单销售和老板，按员工账号合并。'),
         (3,4,'只登记陈屿一个收件账号',''),
         (4,0,'陈屿收到一次提醒，未读数加一。核实全额到账后个人和团队报表均按同一笔订单统计。','r'),
         (3,2,'新单未付款，原单保持不变','r')])
    sequence(7,'微信支付与自动入账','白昼咖啡的订单 0086 应付 ¥1,680。服务器核实同一订单全额到账后自动转待发货，客户和管理人员同步看到更新。',
        '不匹配的回调不得改写订单。实际到账金额不符或关单后迟到的款项记入异常，按微信原路退款，不发货、不计业绩。','异常款项',
        [('小程序客户',0),('订单服务',1),('微信支付',0),('库存与账务',1),('销售与老板',0)],
        [('未付款','客户提交订单后锁货 30 分钟。仅支持微信支付。未付款禁止发货，结果未知时也暂停重复支付和关单。管理端只读。'),
         (0,1,'为原订单发起微信支付',''),
         (1,2,'关联商户、订单号和应付金额',''),
         (2,1,'发送微信支付结果通知','r'),
         ('服务器校验','验证通知来源，逐项核对商户、订单号、交易号、币种及含运费的应付总额。支付成功且金额完全一致才入账。'),
         'opt 支付结果未知',
         (1,2,'结果未知，自动查询原单','!'),
         (2,1,'结果未知仍显示未付款','!r'),
         'end',
         'alt 首次核实该订单全额到账',
         ('待发货','首次核实 ¥1,680 全额到账，订单从“未付款”直接转“待发货”。付款详情显示“已收款”、实收金额和到账时间。'),
         (1,3,'同一事务记录收款、扣减账面库存和锁定量、更新业绩',''),
         (1,0,'同步待发货及已收款详情','r'),
         (1,4,'同步原订单，老板可登记发货，销售可跟进履约',''),
         'else 已处理的成功通知再次到达',
         (1,2,'重复回调只返回原处理结果','r'),
         'else 未付款取消或超时',
         ('取消或超时!','先查支付结果。已全额到账则按成功路径处理。仍未知则保持“未付款”并续查。下方仅适用于确认未支付的订单。'),
         (1,2,'确认未支付后关闭微信订单',''),
         (1,3,'渠道关闭成功后，关闭原订单并释放锁定库存',''),
         'end'])
    sequence(8,'履约与售后退款','仅“待发货”订单可登记发货。发货前整单退，发货后可退款或退货退款。原路退回微信支付渠道，按退款结果更新进度。',
        '发货前整单退款成功恢复库存并关闭订单。发货后仅退款不入库，退货验收仅将可再售部分入库。','库存处理',
        [('采购人 · 苏晴',0),('订单与售后',1),('老板 · 陈屿',0),('仓库与物流',0),('支付与账务',1)],
        [(2,3,'待发货，核实批次并发货',''),
         (2,1,'登记承运商、运单和时间',''),
         (1,0,'告知已发货，展示物流信息','r'),
         (0,1,'确认收货，满 10 天自动收货',''),
         ('售后受理','全额到账至收货完成 7 天内可申请。发货前申请暂停发货，发货后处理中暂停自动收货。'),
         (0,1,'选择明细、数量及退款原因',''),
         (1,2,'显示可退数量与金额',''),
         'alt 无法受理',
         (2,0,'说明原因并关闭本次售后，客户可查看处理结果','!r'),
         'else 直接办理',
         ('直接处理','仅退款时直接办理。需退货时告知客户寄回地址，7 天内寄回，逾期由老板跟进。'),
         'opt 退货退款',
         (0,1,'退货时填写寄回运单',''),
         (3,2,'反馈验收结果及可售数量','r'),
         'end',
         (2,4,'核验操作人身份，按原微信支付交易发起退款',''),
         (4,1,'微信退款成功后更新退款状态和业绩，失败则查单后重试','r'),
         (1,0,'展示退款金额和处理结果','r'),
         'end'])

def identity():
    title(9,'经营主体去重与门店证照','客户档案关系图','公司和个体工商户共用一份客户名册。用营业执照上的 18 位统一社会信用代码识别主体，经营许可证号和备案号仅作业务资料。',
          '市场监管总局《个体工商户登记管理规定》第 17、35 条。代码延续与唯一性依据登记规则，图中建档和权限安排为产品设计。','规则依据')
    src='https://www.samr.gov.cn/zw/zfxxgk/fdzdgknr/fgs/art/2025/art_521d2635c33c4a439f638905ed92056c.html'
    g.append(f'<a href="{src}" target="_blank" rel="noopener noreferrer"><rect x="218" y="956" width="489" height="31" fill="transparent"/><path d="M223 988 H699" stroke="#4c8272" stroke-width="1.1"/></a>')
    def panel(x,y,w,h,heading,lines,mode=0):
        col=[G,N,O][mode]; fg=[M,'#deeee6',O][mode]
        rec(x,y,w,h,[N,G,T][mode],14,'none' if mode else K)
        text(x+22,y+39,heading,23,col,600,'start',w-40)
        for i,t in enumerate(lines): text(x+22,y+75+30*i,t,18.5,fg,400,'start',w-40)
    panel(60,192,427,134,'01   上传营业执照影像',['OCR 自动填入证照信息，允许手动纠错。','个体户无字号时，填经营者，以店名展示。'])
    panel(575,192,450,134,'02   规范化与校验',['全角转半角、移除空白、字母转大写。','校验长度、字符和校验位，错误就地修正。'])
    panel(1113,192,427,134,'03   全库按信用代码查重',['跨销售、主体类型及已归档记录查重。','数据库对规范化代码设唯一约束。'],1)
    line([(493,259),(567,259)],G,2.1); line([(1031,259),(1105,259)],G,2.1)
    line([(1327,331),(1327,365),(295,365),(295,405)],G,2.1)
    for x in [800,1305]:
        dot(x,365,4.5,G)
        line([(x,365),(x,405)],G,2.1)
    panel(60,411,470,176,'未命中　/　保存生效',['员工新增归本人，老板可以选自己。','同名、同经营者但代码不同，仅提醒核对。','注销后新设且代码不同，单独建档。'])
    panel(565,411,470,176,'已命中　/　沿用原档',['有权限时查看原档、更新资料或新增门店。','无权限时提示联系销售，不披露原档信息。','归档仍保留代码，由老板按需恢复原档。'])
    panel(1070,411,470,176,'同码变更　/　保留历史',['更名直接换照。变更经营者或直接个转企，','需换照、重授采购权限并复查许可。','历史订单保留成交时资料和归属销售。'],2)
    text(60,640,'同码多店　/　一个主体，一名销售，按门店管理经营资料',22,G,600,'start')
    text(1540,640,'并发保存若触发唯一约束，返回已有客户路径。',18,M,500,'end')
    panel(60,679,390,212,'经营主体',['统一社会信用代码（唯一）','营业执照影像（必填）','主体类型、登记名称或经营者','归属销售　林晓'],1)
    panel(602,679,380,212,'门店 · 经营场所',['独立门店 ID、店名及经营地址','各店沿用同一主体的归属销售。','下单时可区分文三店和湖滨店，','订单同时保存客户与门店信息。'])
    panel(1134,679,406,212,'食品经营许可证或备案',['按各经营场所实际适用情况录入。','保留类型、编号、范围及证明附件。','到期前 30 天提醒当前销售。','证件变动不生成第二个客户。'])
    line([(457,785),(594,785)],G,2.1);text(525,768,'1 对多',17.5,G,550)
    line([(988,785),(1126,785)],G,2.1);text(1057,768,'0 到多份',17.5,G,550)
    finish('''flowchart TD
    A[上传营业执照影像，OCR 预填并允许纠正] --> B[规范化统一社会信用代码，校验 18 位和校验位]
    B -->|失败| A
    B -->|有效| C{跨销售、主体类型及归档查重}
    C -->|不同代码| D[同名或经营者相同仅提醒，不自动合并]
    D --> E[选定当前销售，可为老板本人，保存生效]
    E -->|并发唯一冲突| F[回到原档路径]
    C -->|相同代码| F
    F --> G{可操作原档}
    G -->|否| H[不泄露客户信息，联系销售获取邀请]
    G -->|归档| I[保留代码，老板按需恢复原档]
    G -->|是| J[更名换照，变更经营者或直接个转企时更新执照、重新授权并复查许可]
    E --> K[经营主体，不以名称或经营者判重]
    J --> K
    K --> L[同码多门店，继承同一销售]
    L --> M[按经营场所录入适用的许可证或备案及附件]
    L --> N[订单保存主体、门店与销售快照]
    ''')

if __name__=='__main__':
    overview()
    er()
    state()
    flows()
    identity()
