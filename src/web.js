(()=>{
const registry=[],register=(...args)=>registry.push(args);
const I=icon, B='老板',S='销售', C='共用',name='白昼咖啡（杭州）有限公司',phone='138 0000 6721',address='浙江省杭州市西湖区文三路 128 号 1 层', O='YB2612170086';
const go=n=>n?' data-go="W'+String(n).padStart(2,'0')+'"':'';
const box=(c,h,s='',n)=>`<div class="${c}" style="${s}"${go(n)}>${h}</div>`,fx=(h,s,n)=>box('wf',h,s,n), row=(h,s,n)=>box('wrow',h,s,n),
grid=(t,h,g=18,s='')=>box('wgrid',h,'grid-template-columns:'+t+';gap:'+g+'px;'+s),
card=(h,s,n)=>box('wcard',h,s,n),b=x=>'<b>'+x+'</b>',p=x=>'<p>'+x+'</p>',sm=x=>'<small>'+x+'</small>',mut=x=>'<span class="wmuted">'+x+'</span>',bold=x=>'<strong>'+x+'</strong>',sp=(c,h)=>'<span class="'+c+'">'+h+'</span>',
hr=box('whair',''),gap=h=>box('','', 'height:'+h+'px'), money=n=>'¥'+n.toLocaleString('en-US'), ar=I('chevron-right',15),down=I('chevron-down',15),
btn=(t,n,ic,c='')=>`<span class="wbtn ${c}"${go(n)}>${ic?I(ic,16):''}${t}</span>`,ok=(t,n,ic)=>btn(t,n,ic,'primary'),link=(t,n,a=false)=>`<span class="wlink"${go(n)}>${t}${a?ar:''}</span>`,
tag=(t,c='green',dot=true)=>sp('wtag '+c,(dot?sp('wdot',''):'')+t),ava=t=>box('wa',t.slice(-2)),
head=(t,a='',m=17)=>row('<h2>'+t+'</h2>'+a,'margin-bottom:'+m+'px'),sub=h=>box('wsub',h), pair=(l,v)=>row(mut(l)+b(v),'padding:7px 0'),
note=(x,g)=>box('wnote'+(g?' good':''),I(g?'circle-check':'info',16)+box('',x)),
field=(label,value,end='',style='')=>box('',box('wlabel',label.replace('*','<span class="wora">*</span>'))+box('wfield '+style,value+end)),fields=(...a)=>grid('1fr 1fr',a.map(x=>field(...x)).join(''),15),
tabs=(a,sel=0)=>box('wtabs',a.map((x,i)=>`<span class="${i==sel?'active':''}"${go(x[1]&&Array.isArray(x)?x[1]:0)}>${Array.isArray(x)?x[0]:x}</span>`).join('')),
filter=(q,...a)=>box('wfilter',btn(q,0,'search')+a.map(t=>btn(t+down)).join('')+link('重置')),
tbl=(hd,w,rows,sz='',tos=[])=>{const cols=hd.split('|'),cell=(v,i,h='td')=>`<${h} class="${cols[i]?.startsWith('>')?'r':cols[i]?.startsWith('=')?'c':''}"${h=='th'?' style="width:'+w[i]+'%"':''}>${v}</${h}>`;
return `<table class="wtable ${sz}"><thead><tr>${cols.map((x,i)=>cell(x.replace(/^[>=]/,''),i,'th')).join('')}</tr></thead><tbody>${rows.map((r,j)=>`<tr${go(tos[j])}>${r.map((v,i)=>cell(v,i)).join('')}</tr>`).join('')}</tbody></table>`},
pager=(n,k=7)=>box('wpager','共 '+n+' 条记录'+fx([I('chevron-left',13),...Array.from({length:Math.min(5,Math.ceil(n/k))},(_,i)=>i+1),ar].map(x=>sp(x===1?'active':'',x)).join(''),'gap:6px')),
track=(pc,w=110)=>box('wbar',box('','','width:'+pc+'%'),'width:'+w+'px'),
step=(a,i)=>box('wstage',a.map((x,j)=>box('',box('wa',j<i?I('check',14):j+1,j===i?'background:#39251f;color:#fff':j>i?'background:#eeefec;color:#796960':'')+(j===i?b(x):mut(x)))).join('<hr>')),
line=a=>a.map(([t,v,s])=>box('wtimeline '+(s||''),b(t)+sm(v))).join(''),
badge=(i,c='')=>box('wbadge '+c,I(i,18)),task=(i,t,n,to,c,d)=>box('wtask',badge(i,c)+box('wflex',b(t)+(d?sm(d):''))+b(n)+mut(ar),'',to),
logo=()=>box('wbrand',brand(41)+box('',b(IDENTITY.name)+sp('',IDENTITY.caption)));
const navBoss=[['工作空间'],['经营总览','layout-dashboard',1],['销售报表','chart-no-axes-combined',4],['订单管理','clipboard-list',19],['待发货队列','truck',41],['售后管理','rotate-ccw',34],['客户与商品'],['客户管理','building-2',20],['商品管理','package',26],['库存管理','warehouse',28],['组织与系统'],['员工管理','users',30],['操作日志','history',37],['系统设置','settings',36]];
const navRep=[['工作空间'],['我的工作台','layout-dashboard',2],['我的订单','clipboard-list',15],['我的客户','building-2',16],['在售商品','package',9],['个人业绩','chart-no-axes-combined',42],['账户'],['消息中心','bell',22,3],['个人设置','settings',43]];
function page(id,role,title,desc,nav,subtitle,actions,html){
 const rep=role===S,items=rep?navRep:navBoss,m=rep?22:23;
 const side=box('wside',logo()+items.map(([t,i,to,n])=>i?box('wnav'+(nav===to?' active':''),I(i,18)+t+(n?sp('wcnt',n):''),'',to):box('wgroup',t)).join('')+
 box('wprofile wf',ava(rep?'林晓':'陈屿')+box('wflex',b(rep?'林晓':'陈屿')+sm(rep?'销售 · 华东区':'老板 · 管理员'))+link(mut(I('log-out',17)),3),'',rep?43:36));
 const parent=items.find(x=>x[2]===nav)?.[0],top=box('wtop',fx(mut(IDENTITY.name)+mut(ar)+(parent&&parent!==title?link(parent,nav)+mut(ar):'')+b(title))+
 fx(mut('2026 年 12 月 17 日　星期四')+box('','', 'height:18px;width:1px;background:#ece4db')+box('wbell',I('bell',20),'',m)+link('消息中心',m)+tag('3 条未读','orange',false),'gap:15px'));
 const body=box('wmain',top+box('wcontent',box('whead',box('','<h1>'+title+'</h1>'+p(subtitle))+fx(actions))+html));
 register('W'+String(id).padStart(2,'0'),role,title,desc,box('web',side+body));
}
const names=['白昼咖啡','榆里烘焙','一席咖啡','森间小馆','麦浪餐饮','橙树咖啡','青禾咖啡','山下茶室'],
myNames=['白昼咖啡','榆里烘焙','一席咖啡','青禾咖啡','方庭咖啡','树下咖啡','云朵咖啡'],reps=['林晓','周野','沈微','许南','陈屿'],owners=[0,0,0,1,3,2,0],owner=(x='林晓')=>sp('wowner',x),sums=[52860,48720,45360,36252,3228],counts=[42,39,40,32,3],clients=[18,17,14,13,2],sku=['埃塞俄比亚 · 花魁','巴西 · 黄波旁','巴拿马 · 瑰夏',beans[3][0]],wts=['1 kg','1 kg','250 g','1 kg'],pr=[168,128,238,118],roast=['中浅烘焙','中深烘焙','浅烘焙','中深烘焙'],stock=[124,86,8,0],codes=['ET-HK-1000','BR-YB-1000','PA-GS-0250','YR-IS-1000'];
const prod=(i,detail)=>fx(box('wbag',bag(i))+box('',b(sku[i])+sm(detail||wts[i]+'　'+roast[i]))),
status=x=>tag(x,['未付款','售后中','低库存'].includes(x)?'orange':['已关闭','已完成','已下架'].includes(x)?'gray':['已失效','缺货'].includes(x)?'red':['待发货','已发货'].includes(x)?'blue':'green'),
st=['未付款','待发货','已发货','待发货','售后中','已完成','已关闭'],am=[1520,2180,892,1680,1180,1512,960],tm=['14:26','13:10','12:29','12:06','10:45','09:23','09:10'],
ord=i=>'YB2612'+(i<4?'17':i===4?'14':'13')+'00'+(86-i),period=btn('本月　12.01 – 12.17'+down,0,'calendar-days'), exp=btn('导出明细',0,'download');
const spark=i=>`<svg class="wspark" width="78" height="34" viewBox="0 0 78 34"><path d="M1 30${['L10 24 18 26 27 16 35 20 44 10 52 15 60 8 67 11 77 3','L10 15 18 20 27 12 35 21 45 14 57 8 67 13 77 4','L10 28 18 20 27 24 35 11 45 13 55 9 67 13 77 3','L9 21 18 26 25 17 33 13 42 20 52 12 61 17 68 8 77 5'][i]}" fill="none" stroke="${['#f4aa4e','#784229','#d57847','#784229'][i]}" stroke-width="2" stroke-linejoin="round"/></svg>`;
const metrics=(vals,labels=['净销售额','支付订单数','成交客户数','商品净销量'],delta=['18.6','12.2','8.5','14.3'])=>grid('repeat(4,1fr)',vals.map((v,i)=>card(box('wmetric'+(i?'':' dark'),mut(labels[i])+bold(v)+fx(mut('较上月同期')+sp('wgreen','↗ '+delta[i]+'%'),'font-size:12px')+spark(i)) ,i?'padding:18px 21px':'padding:18px 21px;background:#39251f;border-color:#39251f')).join(''),16);
function chart(rep){
const vals=rep?[3,1,4,3,2,3,4.86,2,3,4,2,3,4,3,3,4,4]:[7,9,7,12,10,13,9,7,12,15,8,11,12,11.42,14,13,16],prev=[5,6,5,8,7,9,10,7,9,10,12,8,7,8,10,11,9].map(v=>v*(rep?52.86*4/1.174:186.42/1.186)/141);
const xp=i=>56+i*39,yp=v=>191-v*9;
let path=vs=>vs.map((v,i)=>(i?'L':'M')+xp(i)+' '+yp(v)).join(' ');
return head('每日净销售额',fx(sp('wdot','')+'本月'+sp('wora',sp('wdot',''))+'上月同期','font-size:12px;gap:7px'))+
`<svg width="100%" height="220" viewBox="0 0 710 220" style="display:block"><defs><linearGradient id="wtrend" x1="0" x2="0" y1="0" y2="1"><stop stop-color="#a54a21" stop-opacity=".31"/><stop offset="1" stop-color="#a54a21" stop-opacity=".02"/></linearGradient></defs>
${[0,5,10,15,20].map(i=>`<path d="M52 ${yp(i)}H690" stroke="#e0e7e0" stroke-dasharray="3 4"/><text x="42" y="${yp(i)+4}" fill="#796960" text-anchor="end" font-size="12">${i?'¥'+(rep?i/4:i)+'k':'0'}</text>`).join('')}
${[0,2,4,6,8,10,12,14,16].map(i=>`<text x="${xp(i)}" y="215" fill="#796960" text-anchor="middle" font-size="12">12/${String(i+1).padStart(2,'0')}</text>`).join('')}
<path d="${path(vals.map(x=>rep?x*4:x))} V191 H56 Z" fill="url(#wtrend)"/><path d="${path(prev)}" fill="none" stroke="#de8455" stroke-width="2" stroke-dasharray="5 5"/>
<path d="${path(vals.map(x=>rep?x*4:x))}" fill="none" stroke="#784229" stroke-width="3" stroke-linejoin="round"/><circle cx="680" cy="47" r="5.5" fill="#784229" stroke="white" stroke-width="2"/></svg>`}
const summary=r=>metrics(r?['¥52,860','42','15','364 kg']:['¥186,420','156','51','1,286 kg'],undefined,r?['17.4','16.7','7.1','12.1']:undefined);
function home(rep){
let t=rep?'我的工作台':'经营总览',id=rep?2:1,r=rep?S:B;
page(id,r,t,rep?'只展示本人业务。新增客户自动绑定本人，邀请采购人在小程序自主下单。':'总览按支付及退款发生时间统计净额，从销售排行可追至个人客户及订单。',id,
rep?'林晓　/　我的销售码 LX0821　/　18 家客户':'本月经营数据 · 团队及本人　 /　更新于 14:28',period+(rep?'':btn('我负责的客户',67,'user-check'))+ok('新增客户',rep?17:52,'user-plus'),
summary(rep)+gap(17)+grid('1.95fr 1fr',
card(chart(rep),'height:307px')+card(head(rep?'常用操作':'待办事项',link('消息中心',rep?22:23,true),5)+(rep?
task('shopping-bag','小程序新订单',3,15,'hot')+task('wallet','未付款订单',4,38,'blue')+task('building-2','我的客户',18,16)+task('user-plus','邀请采购人','',18):
task('shopping-bag','小程序新订单',3,19,'hot')+task('truck','待发货',12,41,'blue')+task('package','库存预警',2,28)+task('rotate-ccw','售后处理',1,35)),'height:307px;padding:19px 22px'))+
gap(17)+grid('1.6fr 1fr',card(head('最新订单',link('查看全部',rep?15:19,true),12)+tbl('订单编号|客户|归属销售|来源|>金额|>状态',[24,15,14,15,15,17],st.slice(0,4).map((x,i)=>rep&&i===3?['YB2612170072','青禾咖啡',owner(),'小程序',b('¥1,180'),status('已发货')]:[ord(i),names[i],owner(reps[owners[i]]),'小程序',b(money(am[i])),status(x)]),'small',rep?[38]:[7,33,51,32]),'height:300px;padding:14px 18px')+
card(head(rep?'客户贡献排行':'销售业绩前四名',link('完整报表',rep?42:4,true),12)+tbl((rep?'客户':'销售')+'|净销售额占比|>净销售额',[32,37,31],(rep?myNames.slice(0,4):reps.slice(0,4)).map((x,i)=>[fx(mut('0'+(i+1))+b(x)),track(rep?[34,25,12,6][i]:Math.round(sums[i]/186420*100),112),b(money(rep?[17972,13215,6480,3100][i]:sums[i]))]),'small',[rep?44:5]),'height:300px;padding:14px 18px')));
}
home(false);home(true);
register('W03',C,'员工登录','按员工账号返回老板或销售工作台，不允许自行选角色。验证账号和密码后进入相应工作台。',box('web',
box('wlogin',logo()+gap(88)+box('',IDENTITY.slogan,'font:900 74px/1.32 Songti SC,STSong,serif;letter-spacing:-2px;transform:skew(-6deg);-webkit-text-stroke:1.3px')+gap(22)+box('',IDENTITY.caption+'　 /　 COFFEE ROASTERS','font-size:13px;letter-spacing:3px;color:#f6bd77')+
box('whero',ridge(780,560)+box('wbranch',BRANCH)))+
box('','<h1 style="font-size:32px">登录管理系统</h1>'+gap(13)+p('请使用公司分配的员工账号登录。')+gap(46)+field('账号','请输入员工账号',I('user-round',16))+gap(21)+field('密码','请输入密码',I('eye-off',16))+gap(20)+fx(I('square-check',16)+'记住账号')+gap(32)+box('wwide',ok('登录',2))+gap(28)+row(link('激活员工账号',61)+link('忘记密码？',61))+gap(65)+p(IDENTITY.company),'width:378px;margin:auto'),'background:#fff'));
const contact=(t='客户与收货信息',a='')=>card(head(t,a)+fx(badge('building-2')+box('wflex',b(name)+sm('文三路店'))+mut('归属销售')+owner())+hr+fx(I('map-pin',17)+b('苏晴　'+phone)+mut(address)));
const details=()=>card(head('商品明细')+tbl('商品 / 规格|>单价|=袋数|>小计',[40,16,24,20],[0,1].map(i=>[prod(i),money(pr[i]),i?4:6,b(money(i?512:1008))]),'large')+gap(12)+row(mut('2 种商品　/　10 袋　/　10 kg')+b('商品合计　¥1,520.00')));
const price=()=>pair('商品金额','¥1,520.00')+pair('运费','¥0.00')+hr+row(b('应付金额')+sp('w28',b('¥1,520.00'))),
single=(h)=>box('wwide',h),twocol=(l,r,ratio='1.92fr 1fr')=>grid(ratio,box('',l)+box('',r)),v=(...h)=>h.join(gap(17)),
rank=()=>tbl('归属销售|名下客户|成交客户|支付订单|商品净销量|>净销售额|>业绩占比|>操作',[17,12,11,11,13,14,11,11],reps.map((x,i)=>[fx(mut('0'+(1+i))+ava(x)+b(x)),clients[i]+' 家',[15,13,12,9,2][i]+' 家',counts[i]+' 单',[364,343,308,243,28][i]+' kg',b(money(sums[i])),(100*sums[i]/186420).toFixed(1)+'%',link('查看客户',i===4?67:i?0:5,true)]),'',[5,0,0,0,67]);
page(4,B,'销售报表','净销售额按商品实收扣减退款统计，点击林晓查看名下客户及对应订单。',4,'按支付及退款成功时间统计，运费单列。',period+exp,
summary(false)+gap(18)+card(tabs(['团队业绩','客户贡献','商品销量',['本人客户',67]])+head('团队业绩明细',mut('本月　/　小程序订单　/　含本人共 5 人'))+rank()+gap(20)+sub(row(b('全员合计')+mut('64 家名下客户　　　51 家成交客户　　　156 笔支付订单　　　1,286 kg')+b('净销售额　¥186,420.00')))));
const csums=[17972,13215,6480,3100,2180,1650,1220],cpyTable=(rep=false)=>tbl('客户名称|归属销售|收货联系人|最近下单|支付订单|>本月净销售额|>操作',[23,11,13,14,11,15,13],myNames.slice(0,6).map((x,i)=>[b(i?x:name)+(i===1?sm('个体工商户 · 林川'):''),owner(),['苏晴','林川','杨易','夏静','张薇','江秋'][i],['12-17 14:26','12-17 13:10','12-17 12:29','12-16 11:27','12-15 09:30','12-14 15:36'][i],[8,6,5,4,2,2][i]+' 单',b(money(csums[i])),link('查看订单',i===1&&rep?66:i?0:rep?44:6,true)]),'',[rep?44:6,rep?66:0]);
for(const rep of [false,true])page(rep?42:5,rep?S:B,rep?'个人业绩':'林晓的销售业绩',rep?'只统计归属本人的成交与退款，支持按客户核对。':'客户按当前归属展示。已转出客户的历史业绩仍计入林晓。',rep?42:4,'林晓　 /　 华东区销售　 /　 名下 18 家客户',period+(rep?'':exp),summary(true)+gap(18)+card(head('名下客户',link('客户档案',rep?16:20,true))+cpyTable(rep)+pager(18,6)));
const companyCode='91330106•••••••21T',yuCode='92330105•••••••26X';
function company(rep){
const addr=card(head('客户档案',link('编辑资料',rep?17:53))+pair('客户编号','KH-0036')+pair('归属销售',owner())+pair('采购账号','苏晴 · 已加入')+pair('主体类型','公司')+pair('统一社会信用代码',companyCode)+pair('营业执照',link('已上传',rep?17:53))+pair('经营证照','文三路店 · 1 份')+hr+head('默认收货地址',tag('门店','gray',false))+b('苏晴　'+phone)+gap(8)+p(address)+hr+head('跟进记录',link('新增',0))+p('文三路店上新手冲菜单，可推荐浅烘瑰夏。')+gap(14)+single(btn('邀请采购人',rep?18:54,'user-plus')));
const history=card(head('客户订单',mut('本月　/　小程序订单'))+tbl('订单编号|下单时间|订单销售|来源|>金额|>状态',[22,18,14,15,14,17],[0,1,2,3,4,5].map((x,i)=>[b(i?'YB2612'+(16-i)+'006'+i:O),'12-'+(i?16-i:17)+' '+tm[i],owner(),'小程序',money([1520,3220,2100,1320,3840,2050][i]),status(['未付款','已发货','已完成','已完成','已完成','已完成'][i])]),'',[rep?38:7])+pager(9,6));
page(rep?44:6,rep?S:B,name,rep?'从本人客户档案查看小程序订单，邀请新采购人。':'从业绩明细进入客户订单，查看客户、归属员工和每笔交易。',rep?16:20,'归属销售　林晓　/　公司　/　杭州市西湖区　/　已生效', (rep?ok('邀请采购人',18,'user-plus'):ok('转交客户',21,'arrow-right-left')),twocol(v(card(grid('1fr 1fr 1fr',['本月净销售额','支付订单','本月净销量'].map((x,i)=>box('',p(x)+gap(4)+sp('w28',b(['¥17,972','8 单','112 kg'][i])))).join(''))),history),addr,'2fr 1fr'))}
company(false);
function order(rep){page(rep?38:7,rep?S:B,'订单详情','小程序提交后显示未付款。服务端核实足额支付成功后，订单自动转为待发货。',rep?15:19,O+'　 /　 小程序自购　 /　 归属销售 林晓　 /　 2026-12-17 14:26',btn('复制订单号',0,'copy')+btn('打印客户联',rep?45:62,'printer')+ok('查看客户',rep?44:6,'building-2'),
twocol(v(contact(),details(),card(head('配送与开票')+row(mut('配送要求')+'工作日 9 点后送达，送前电话联系。'+mut('发票')+b('无需开票')))),
v(card(head('支付状态',status('未付款'))+note('还剩 28 分钟，超时未付款将关闭订单并释放 10 袋库存。')+gap(9)+price()+hr+p('服务端核实足额支付成功后，订单自动进入待发货队列。')),card(head('订单动态')+line([['等待客户付款','客户可在小程序内继续支付。','now'],['已发送新单提醒','14:26　林晓、陈屿','ok'],['客户提交订单','14:26　苏晴 · 小程序','ok']])))))}
order(false);
const skuList=sku.map((_,i)=>card(row(tag(i<3?'单一产地':'拼配','gray',false)+status(stock[i]?'在售':'缺货'))+box('wbag',bag(i),'width:100%;height:184px;margin:15px 0;padding:13px;background:'+['#f4eae0','#f6f0dc','#f6dfb8','#f6dfb8'][i])+'<h3>'+sku[i]+'</h3>'+gap(6)+p(roast[i]+'　/　'+['日晒','蜜处理','水洗','拼配'][i]+'　/　'+wts[i])+gap(15)+row(sp('w20',b(money(pr[i])))+mut('可售 '+stock[i]+' 袋')),'padding:17px')).join('');
page(9,S,'在售咖啡豆','查看小程序商品、规格、售价和可售库存。购买由客户在小程序内完成。',9,'小程序商品目录　/　4 款咖啡豆',btn('返回工作台',2,'arrow-left'),card(filter('搜索商品名称或规格编码','全部类别','全部产地','烘焙程度')+grid('repeat(4,1fr)',skuList,15)+gap(22)+note('价格与库存同步至小程序。客户提交订单时系统重新确认可售量。',true)));
function invoice(n,isRep){
const num=O;
page(n,isRep?S:B,'客户联预览','按小程序订单生成只读客户联，打印前核对订单号、金额及支付状态。',isRep?15:19,'小程序订单　 /　 '+num,btn('返回订单',isRep?38:7,'arrow-left')+ok('打印客户联',0,'printer'),
twocol(box('winvoice',row(fx(brand(38)+b(IDENTITY.company))+sp('w20',b('咖啡豆销售单　客户联')))+hr+row(b(num)+mut('2026-12-17　'+'14:26'))+gap(18)+b(name)+gap(5)+p('苏晴　'+phone+'　/　'+address)+gap(19)+tbl('商品名称|规格|>单价|>数量|>商品小计',[35,15,15,15,20],[0,1].map(i=>[sku[i],wts[i],money(pr[i]),i?'4 袋':'6 袋',i?'¥512.00':'¥1,008.00']),'small')+gap(18)+pair('共 10 袋　/　10 kg','商品金额　¥1,520.00')+pair('运费','¥0.00')+hr+row(status('未付款')+sp('w20',b('应付　¥1,520.00')))+hr+p('销售　林晓　139 0000 1812　　/　　请在小程序「我的订单」中核对并支付。')),
card(head('小程序订单',tag('未付款','orange'))+note('客户已提交订单，请在小程序内完成付款。',true)+hr+head('分享给客户')+sub(b('白昼咖啡 · 订单未付款')+sm(num)+gap(14)+fx(prod(0,'等 2 种商品 · 10 袋')))+gap(16)+p('仅此客户已绑定的采购人可打开链接，分享卡片不含收货资料。')+gap(18)+single(btn('复制小程序入口',0,'link'))),'2fr 1fr'))}
function orders(rep){
page(rep?15:19,rep?S:B,rep?'我的订单':'订单管理',rep?'仅展示下单时归属本人的记录，转出后旧单隐藏联系人和地址。':'老板查看全体及本人订单，可筛选客户、销售、时间和状态。',rep?15:19,rep?'小程序订单　/　下单时归属林晓':'全部销售及本人　 /　 小程序订单　 /　 近 30 天', rep?btn('我的客户',16,'building-2'):btn('我负责的客户',67,'user-check')+exp,card(tabs(['全部订单','未付款',rep?'待发货':['待发货 12',41],'已发货','已完成','已关闭'])+filter('输入订单号、客户名称',...(rep?[]:['全部销售']),'下单时间')+
tbl('订单编号|下单时间|客户|来源|归属销售|>订单金额|>状态|>操作',[15,14,13,11,11,12,12,12],st.map((x,i)=>[b(rep&&i>2?ord(i).slice(0,10)+(75-i):ord(i)),'12-'+ord(i).slice(6,8)+' '+tm[i],(rep?myNames:names)[i]+(i===1?sm('个体工商户 · 林川'):''),'小程序',owner(rep?'林晓':reps[owners[i]]),b(money(am[i]))+(!['未付款','已关闭'].includes(x)?sm('已收款'):''),status(i===4?'已发货':x)+(i===4?sm('售后中'):''),link(rep?'查看详情':['详情','发货','物流','详情','售后','详情','详情'][i],rep?[38][i]:[7,33,51,32,35][i],true)]),'',rep?[38]:[7,33,51,32,35])+pager(rep?68:244)))}
orders(true);
const people=['苏晴','林川','杨易','夏静','张薇','江秋','温瑾'], clientType=x=>['榆里烘焙','青禾咖啡','森间小馆','南窗咖啡'].includes(x)?'个体工商户':'公司';
const yuPhone='138 0000 7513', yuAddress='杭州市拱墅区和睦路 118 号', permitNo='JY2330105•••••31';
const assignedCustomers=myNames.map((x,i)=>({name:x,contact:people[i],tail:i?7512+i:6721,sales:'林晓',salesAmount:csums[i],last:['12-17','12-17','12-17','12-16','12-15','12-14','—'][i]}));
const allCustomers=names.slice(0,6).map((x,i)=>assignedCustomers.find(c=>c.name===x)||{name:x,contact:['夏静','张薇','江秋'][i-3],tail:7641+i,sales:reps[owners[i]],salesAmount:[4450,3280,2570][i-3],last:['12-17','12-14','12-13'][i-3]}).concat([{name:'南窗咖啡',contact:'程远',tail:7610,sales:'陈屿',salesAmount:2368,last:'12-17'}]);
function clientList(rep){
page(rep?16:20,rep?S:B,rep?'我的客户':'客户管理',rep?'公司和个体工商户共用客户列表。可按名称、经营者、门店或信用代码搜索。':'客户按经营主体建档，同码多店合并展示。可看全部或本人负责的客户，也可直接转交。',rep?16:20,rep?'归属销售　林晓　/　18 家客户　/　销售码 LX0821':'64 家客户　/　本人负责 2 家　/　按经营主体统计',(rep?btn('新增个体户',63,'store'):btn('我负责的客户',67,'user-check'))+ok('新增客户',rep?17:52,'plus'),card(filter('名称、经营者、门店或信用代码',...(rep?[]:['归属销售']),'主体类型','证照期限','最近下单')+
tbl('客户名称 / 主体类型|归属销售|收货联系人|最近下单|>本月净销售额|>操作',[25,11,14,11,14,25],(rep?assignedCustomers:allCustomers).map(({name:x,sales,salesAmount,tail,contact,last},i)=>{
 const dest=i===0?(rep?44:6):i===1&&rep?66:0;
 return [b(i?x:name)+sm(i===1?'个体工商户 · 林川　/　2 家门店':clientType(x)+(i===0?'　/　文三路店':'')),owner(sales),contact+sm('138 **** '+tail),last,money(salesAmount),link('详情',dest)+'　'+link('邀请',i?0:rep?18:54)+(rep?'':'　'+link('转交',i?0:21))]
}),'large',[rep?44:6,rep?66:0])+pager(rep?18:64))) }
clientList(true);
const imageFile=(label,file,caption)=>box('',box('wlabel',label+'<span class="wora"> *</span>')+box('wfile',fx(box('wdocico',I('file-text',25))+box('wflex',b(file)+sm(caption)))+link('更换',0)));
const choice=(person,rep)=>box('',box('wlabel','主体类型 <span class="wora">*</span>')+box('wchoice',box(person?'':'picked','公司','',person&&rep?17:0)+box(person?'picked':'','个体工商户','',!person&&rep?63:0)));
const license=(person,rep,edit)=>imageFile('营业执照图片',(person?'林川':'白昼咖啡')+'-营业执照.jpg','已自动识别，支持手动修正')+gap(16)+fields(['统一社会信用代码 *',person?yuCode:companyCode,edit?I('lock-keyhole',15):I('circle-check',16)],person?['经营者 *','林川']:['公司全称 *',name])+(person?gap(16)+fields(['执照字号',fx(I('square-check',16)+'无字号')],['门店展示名 *','榆里烘焙']):'');
function newClient(rep,edit=false,person=false){
const home=rep?16:20,detail=person?66:rep?44:6;
const teamField=field('归属销售 *',fx(owner()+(rep?mut('本人 · 自动归属'):mut('可选陈屿本人或员工'))),rep?I('lock-keyhole',15):down);
const labels=grid('1fr 1fr',choice(person,rep)+(edit?field('归属销售',owner(),link('转交',21)):teamField),15);
const addr=fields(['收货联系人 *',person?'林川':'苏晴'],['联系电话 *',person?yuPhone:phone],['省市区 *','浙江省　杭州市　'+(person?'拱墅区':'西湖区'),down],['详细地址 *',person?'和睦路 118 号':'文三路 128 号 1 层']);
const meta=card(head('信用代码查重',tag(edit?'原档更新':'保存即生效'))+p('18 位信用代码在本商家内唯一，包含已归档客户。不同销售、不同主体类型也不能重复建档。')+gap(13)+p('同名或同一经营者使用不同代码时仅提醒，分别保留档案。')+(person?gap(14)+sm('如代码已登记，将提示使用原档。'):''));
const permits=card(head('经营许可与备案',link(edit?'维护证照':'＋ 添加证照',person?65:0))+p('按门店实际情况填写。每个经营场所可保存多份许可或备案。')+gap(14)+(edit?sub(b('文三路店　·　经营许可')+sm('有效期至 2028-03-10')):sm('可在客户档案中补充，证号不参与客户查重。')));
const inviteCard=card(head('采购人邀请',tag('可选','gray',false))+p(rep?'新客户自主建档时可用销售码 LX0821。已有档案的采购人请用邀请链接加入。':'保存后可邀请采购人。客户加入后在微信小程序选豆、下单。')+gap(14)+single(btn(edit?'邀请采购人':'保存并邀请',person?64:rep?18:54,'user-plus')));
page(person?63:edit?53:rep?17:52,rep?S:B,person?'个体工商户建档':edit?'编辑客户资料':'新增客户',person?'无字号可用经营者与门店名展示，无需身份证。营业执照识别结果可修正。':edit?'同码更名、经营者变更或直接个转企时更新原档，保留历史。':'上传营业执照后自动带入主体信息，核对 18 位代码、收货信息和销售，保存即生效。',home,'客户管理　/　* 为必填　/　信用代码已脱敏展示',btn('返回客户',home,'arrow-left'),
twocol(card(head('客户与归属',tag(edit?'原客户编号 KH-0036':'录入即生效'))+labels+gap(17)+license(person,rep,edit)+hr+head('默认收货信息')+addr+gap(16)+row(link('更多资料　'+down,0)+fx(btn('取消',home)+ok(edit?'保存修改':'保存并绑定',person?64:detail,'check')))),
v(meta,permits,inviteCard),'1.86fr 1fr'))}
newClient(true);
function invite(rep){
page(rep?18:54,rep?S:B,'邀请采购人','一次性邀请绑定客户与采购人手机号，24 小时内有效。转交客户后旧链接作废。',rep?16:20,'客户档案　/　白昼咖啡　/　添加采购账号',btn('返回档案',rep?44:6,'arrow-left'),twocol(card(head('邀请信息',status('邀请有效'))+pair('受邀客户',name)+pair('归属销售','林晓')+pair('采购人手机号',phone)+pair('有效期至','2026-12-18　14:28')+hr+head('邀请链接')+box('wfield','https://yu.example/i/6sPk2…'+link('复制链接',0))+gap(13)+p('将链接发送给苏晴。对方在微信内验证手机号后直接加入，自动带入客户和销售。')+gap(25)+note('仅限指定手机号使用一次。重新生成会立即使旧邀请失效。')+gap(20)+row(btn('撤销邀请',rep?44:6,'x')+ok('重新生成',0,'refresh-cw'))),
card(head('采购人看到的邀请')+box('',fx(brand(36)+b(IDENTITY.name))+gap(37)+box('','归属销售　林晓　/　邀请你加入','font-size:15px;color:#f0dfcb')+gap(9)+sp('w20',b(name))+gap(18)+box('','请使用 138 **** 6721 验证身份','font-size:13px;color:#f0dfcb')+gap(35)+single(btn('验证手机号并加入')),'background:#39251f;color:white;border-radius:13px;padding:29px')+gap(22)+p('完成绑定后，采购人可以查看和支付本客户的全部订单。')),'1.3fr 1fr'))}
invite(true);orders(false);clientList(false);
function transferClient(){
page(21,B,'转交客户','老板可转交给自己或其他在职销售。旧邀请失效，历史订单和业绩仍归原销售。',20,'客户管理　 /　 调整归属销售',btn('返回客户',20,'arrow-left'),twocol(card(head('客户信息',tag('已生效'))+pair('客户名称',name)+pair('采购人','苏晴 · 138 **** 6721')+pair('归属销售',owner())+hr+grid('1fr 1fr 1fr',['未结订单','已绑采购人','有效邀请'].map((x,i)=>sub(p(x)+gap(5)+sp('w20',b([2,1,1][i]+' 条')))).join(''))+gap(22)+field('新归属销售 *',fx(owner('陈屿')+mut('本人 · 老板')),down)+gap(16)+field('转交备注（选填）','门店区域调整，由陈屿本人负责。','','tall')+gap(23)+row(btn('取消',20)+ok('确认转交给本人',20))),
card(head('转交后')+line([['旧单仍归林晓','原销售仅能看脱敏历史订单，老板跟进未结事项。','ok'],['更新客户归属','旧邀请立即失效，已绑定的采购人无需重绑。','now'],['新订单归陈屿','陈屿同时负责销售与管理，每笔新单只收到一次通知。']])+hr+note('转交立即生效，请核对接收人姓名。'))))}
transferClient();
function inbox(rep){
let list=[['shopping-bag','白昼咖啡在小程序下单','应付 ¥1,520　·　未付款　·　'+O+'　·　销售 林晓',rep?38:7,'14:26'],...(rep?[['user-check','一席咖啡已加入','杨易已加入采购，可在小程序下单。',16,'13:42'],['wallet','榆里烘焙已完成付款','实收 ¥2,180　·　待发货。',15,'13:13']]:[['shopping-bag','南窗咖啡在小程序下单','实收 ¥1,344　·　待发货　·　销售 陈屿（本人）',67,'13:45'],['wallet','森间小馆已收款','实收 ¥1,680　·　待发货　·　销售 周野',32,'12:14']]),['truck','一席咖啡已发货','顺丰速运　·　运单号 SF123456789012。',rep?15:51,'12:45'],rep?['file-text','榆里烘焙经营许可证即将到期','和睦路店　·　有效期至 2027-01-10。',65,'11:30']:['package','榆里烘焙已完成付款','微信支付　·　¥2,180　·　待发货。',33,'13:13'],['user-check','采购人已完成绑定','白昼咖啡　·　苏晴已验证手机号。',rep?44:6,'09:10']];
page(rep?22:23,rep?S:B,'消息中心','小程序提交即给归属销售和老板发站内通知。老板同时为销售时仅收一条消息。',rep?22:0,'3 条未读　/　已读消息不影响业务待办',btn('消息偏好',rep?43:36,'settings')+ok('全部标为已读',0,'check-check'),card(tabs(['全部消息','未读 3','订单通知','客户动态'])+list.map(([i,t,d,to,time],j)=>box('wtask',badge(i,j<3?'hot':'')+box('wflex',fx(b(t)+(j<3?sp('wora',sp('wdot','')):''))+sm(d))+mut(time)+link('查看详情',to,true),'height:92px;gap:20px',to)).join('')+pager(32,6)))}
inbox(true);inbox(false);
page(26,B,'商品管理','新增、编辑、上下架。商品主图和规格价格同步至客户小程序，历史订单快照不变。',26,'4 款咖啡豆　/　按规格管理售价与可售库存',btn('查看库存',28,'warehouse')+ok('新增商品',27,'plus'),card(tabs(['全部商品','已上架 4','已下架','草稿'])+filter('商品名称、规格编码','类别','烘焙度','产地')+tbl('商品 / 规格编码|类别|烘焙度|规格|>售价|>可售库存|>状态|>操作',[24,11,12,8,9,11,12,13],sku.map((x,i)=>[prod(i,codes[i]),['SOE','SOE','手冲单品','意式拼配'][i],roast[i],wts[i],b(money(pr[i])),stock[i]+' 袋',i===3?tag('售罄','orange'):status('已上架'),link('编辑',i?0:27)+'　'+link('下架',0)]),'large',[27])+pager(4)+gap(20)+note('可售库存由账面库存扣除锁定量得出。库存为零时，小程序展示「售罄」。',true)));
page(27,B,'编辑咖啡豆','商品图片、产地、风味、烘焙度与规格分别维护。调整售价仅影响后续订单。',26,'商品管理　/　已上架　/　* 为必填',btn('取消',26)+btn('保存草稿',26)+ok('保存并上架',26,'check'),twocol(v(card(head('基本信息')+fields(['商品名称 *',sku[0]],['选购类别 *','单一产地浓缩 · SOE',down],['国家及产区 *','埃塞俄比亚 · 古吉'],['烘焙程度 *','中浅烘焙',down],['处理法','日晒',down],['品种','当地原生种'])+gap(14)+field('风味描述','草莓、白花、蜜桃')),card(head('销售规格',link('＋ 添加规格',0))+tbl('规格编码 *|克重 *|售价 *|库存 *|预警值|>操作',[25,14,16,14,15,16],[[codes[0],'1000 g','¥168','140 袋','20 袋',link('库存',28)]])+gap(8)+note('新售价同步至小程序，已提交的订单保持原成交金额。'))),
v(card(head('商品图片 *')+box('wbag',bag(0),'width:100%;height:215px;padding:20px')+gap(11)+row(tag('主图','green',false)+link('更换图片',0))+gap(13)+box('wf',I('image-plus',23)+'上传轮播图','justify-content:center;border:1px dashed #c6b09b;border-radius:8px;height:65px;color:#796960')),card(head('冲煮建议')+field('小程序详情','建议粉水比 1:15，水温 90–92°C。也适合制作清爽的美式。','','tall')))));
page(28,B,'库存管理','查看每个规格的账面、锁定、可售与预警数。足额支付成功后自动扣库存，取消或超时释放锁定。',28,'姜姜好主仓　/　单位为袋',btn('库存流水',55,'history')+ok('调整库存',29,'plus'),card(tabs(['全部规格','库存预警 2','售罄 1'])+filter('搜索商品、规格编码','锁定状态','库存状态')+tbl('商品 / 规格|>账面库存|>已锁定|>可售库存|>预警值|>库存状态|>操作',[27,12,12,12,11,13,13],sku.map((x,i)=>[prod(i),[140,100,10,0][i],[16,14,2,0][i],b(stock[i]),[20,20,10,20][i],status(['正常','正常','低库存','缺货'][i]),link('调整',i?0:29,true)]),'large',[29])+pager(4)+gap(22)+note('巴拿马 · 瑰夏仅余 8 袋，岛屿拼配已售罄。建议尽快安排烘焙补货。')));
page(29,B,'库存调整','录入批次和烘焙日期以追溯出库。盘点后库存不得低于当前锁定量。',28,'姜姜好主仓　/　新建入库单',btn('取消',28)+ok('确认入库',55,'check'),twocol(card(head('调整明细')+prod(0,codes[0]+'　/　1 kg')+hr+fields(['操作类型 *','烘焙入库',down],['增加数量 *','30',mut('袋')],['烘焙批次','ET261217-A'],['烘焙日期','2026-12-17',I('calendar',16)])+gap(17)+field('调整原因 *','今日烘焙完成，质检通过后入库。','','tall')+gap(18)+p('操作人　陈屿　　　仓库　姜姜好主仓')),
card(head('库存变动预览')+pair('账面库存','140 → 170 袋')+pair('订单锁定','16 袋')+pair('可售库存','124 → 154 袋')+hr+note('确认后记录库存流水，商品可售数同步更新。',true))));
page(30,B,'员工管理','查看人员与各自客户数，停用前须完成交接。冻结账号时立即终止现有会话。',30,'1 位老板　/　4 位在职销售　/　账号按角色授权',ok('邀请员工',31,'user-plus'),
card(filter('员工姓名、手机号','员工角色','账号状态')+tbl('员工|登录手机号|角色|名下客户|最近登录|状态|>操作',[18,16,12,12,17,10,15],['陈屿',...reps.slice(0,4)].map((x,i)=>[fx(ava(x)+b(x)),(i===1?'139':'138')+' **** '+[1290,1812,1530,6202,1372][i],i?S:B,(i?clients[i-1]:clients[4])+' 家','12-17 '+tm[i],status('正常'),i?link('详情',i===1?5:0)+'　'+link('管理',i===1?56:0):link('个人设置',36)]),'large',[36,56])+pager(5)+gap(19)+note('禁止停用最后一个有效老板账号。员工离职时，请先完成客户转交。')));
page(31,B,'邀请员工','绑定登录手机号并选择角色，员工用已验证手机号激活。',30,'员工管理　/　新增内部账号',btn('取消',30),twocol(card(head('账号资料')+fields(['姓名 *','顾岚'],['登录手机号 *','138 0000 3651'],['角色 *','销售',down],['所属区域','华东区',down])+hr+head('销售码')+p('账号激活后自动生成，销售可直接分享给新客户。')+gap(20)+note('发送后，员工需使用同一手机号完成激活，并自行设置密码。',true)+gap(22)+row(btn('取消',30)+ok('发送激活邀请',30,'send'))),card(head('销售权限')+['查看本人业绩和订单','维护本人名下客户并发出邀请','跟进客户付款及发货进度','查看在售商品及库存'].map(t=>fx(I('check',16)+t,'padding:9px 0')).join('')+hr+p('不开放其他员工数据、商品改价、发货与退款权限。'))));

page(32,B,'已收款订单详情','服务端核实订单号、商户和支付金额后自动记入实收，同一笔交易仅记一次。',19,
ord(3)+'　/　小程序　/　森间小馆　/　归属销售 周野',btn('返回待发货队列',41,'arrow-left'),
twocol(v(card(head('订单商品',status('待发货'))+tbl('商品 / 规格|>单价|>袋数|>金额',[46,17,15,22],[[prod(0),'¥168.00','10 袋',b('¥1,680.00')]],'large')+hr+row(mut('共 10 袋　/　10 kg')+b('商品合计　¥1,680.00'))),
card(head('支付明细',tag('已收款'))+pair('支付方式','微信支付')+pair('支付时间','2026-12-17　12:14')+pair('微信支付交易号','420000••••••••2215')+hr+pair('商品金额','¥1,680.00')+pair('运费','¥0.00')+pair('应付金额','¥1,680.00')+row(b('实收金额')+sp('w28',b('¥1,680.00'))))),
card(head('订单动态')+line([['待发货','12:14　自动扣减库存，进入待发货队列。','now'],['已收款','12:14　微信支付成功，实收与应付金额一致。','ok'],['客户提交订单','12:06　森间小馆在小程序下单。','ok']])+hr+note('系统已通知周野和陈屿。订单实收金额计入周野的销售业绩。',true)),'1.6fr 1fr'));
page(33,B,'订单发货','仅已足额收款、无进行中售后的订单可发货。提交物流信息时再次核验订单状态。',19,ord(1)+'　/　榆里烘焙 · 和睦路店　/　归属销售 林晓',btn('返回待发货队列',41,'arrow-left'),twocol(v(card(head('待发商品',status('待发货'))+tbl('商品|>袋数|>小计|>烘焙批次',[38,13,18,31],[[prod(0),'7 袋','¥1,176',btn('ET261215-A'+down)],[prod(1),'6 袋','¥768',btn('BR261215-A'+down)],[prod(3),'2 袋','¥236',btn('YR261215-A'+down)]],'large')+hr+row(mut('共 15 袋　/　15 kg')+b('已收款　¥2,180.00'))),card(head('收货信息')+b('林川　138 0000 7513')+gap(7)+p('浙江省杭州市拱墅区和睦路 118 号 榆里烘焙')+hr+pair('配送要求','请在门口致电收货人。'))),card(head('物流信息')+field('物流公司 *','顺丰速运',down)+gap(16)+field('运单号 *','SF123456780014',I('scan-line',17))+gap(16)+field('发货时间 *','2026-12-17　14:28',I('calendar',16))+gap(17)+note('请一次发出全部商品。确认后将发送运单信息并开始 10 天收货计时。',true)+gap(22)+single(ok('确认发货',19,'truck'))),'1.55fr 1fr'));
page(34,B,'售后管理','按原订单追踪售后单，可区分待处理、寄回验收及退款失败。',34,'待处理 1 笔　/　待验收 1 笔　/　退款异常 1 笔',btn('查看操作日志',37,'history'),card(tabs(['全部售后','待处理 1','待寄回','待验收 1','退款中','已退款','已关闭'])+filter('搜索售后单号、订单号或客户','售后类型','申请时间')+tbl('售后编号|客户|原订单|类型|>申请金额|>进度|>操作',[15,13,17,13,13,15,14],['待处理','待验收','退款失败','待寄回','已退款','已关闭'].map((x,i)=>[b('SH26121'+(7-i)+'00'+(9-i)),names[(i+4)%8],i?'YB26120'+(9-i)+'00'+(8-i)+'1':ord(4),i%2?'退货退款':'仅退款',money([118,256,238,168,128,336][i]),tag(x,['orange','blue','red','gray','green','gray'][i]),link(['处理','验收','核查','查看','查看','查看'][i],[35,57,58][i],true)]),'large',[35,57,58])+pager(6)));
page(35,B,'处理售后','按已购数量和成交金额限制退款，发货后仅退款不自动恢复库存。',34,'SH261217009　/　麦浪餐饮　/　销售 许南',btn('返回售后',34,'arrow-left'),twocol(v(card(head('申请详情',tag('待处理','orange'))+pair('原订单',ord(4))+pair('类型','已发货 · 仅退款')+hr+row(prod(3)+mut('申请 1 袋 / 已购 10 袋')+b('¥118.00'))+hr+pair('原因','运输破损')+p('外箱挤压，1 袋包装开裂漏气，申请退回该袋的货款。')+gap(18)+sub(row(fx(I('image',18)+'破损照片.jpg')+link('查看原图',0,true)))),card(head('处理记录')+line([['麦浪餐饮发起售后','12-17 10:45　自动收货计时已暂停。','now']]))),card(head('退款核算')+pair('订单实收','¥1,180.00')+pair('已退款','¥0.00')+pair('商品可退','¥118.00')+pair('退回运费','¥0.00')+hr+row(b('拟退款')+sp('w28',b('¥118.00')))+gap(15)+field('备注（关闭售后时填写原因）','同意退回破损商品金额。','','tall')+gap(17)+note('微信原路退款。核对金额并验证本人身份后直接退回。')+gap(20)+row(btn('关闭售后',34,'x','warn')+ok('去退款',59,'shield-check'))),'1.45fr 1fr'));
const switches=(t,items)=>card(head(t)+items.map(x=>row(x+box('wswitch',''),'height:50px;border-top:1px solid #edf0ec')).join(''));
page(36,B,'系统设置','老板维护配送与退货信息，微信支付状态由系统自动同步。',36,IDENTITY.company+'　 /　 单仓发货',btn('发票登记',60,'receipt')+ok('保存设置',0,'check'),twocol(v(card(head('配送与服务')+fields(['配送范围','浙江、江苏、上海',down],['运费模板','配送范围内包邮',down],['客户服务电话','0571-0000 1001'],['退货联系人','姜姜好售后仓　0571 0000 1001'])+gap(15)+field('默认退货地址','杭州市余杭区示例路 8 号 1 号仓')),card(head('小程序支付',tag('已接入'))+pair('支付方式','微信支付')+pair('商户名称',IDENTITY.company)+hr+p('客户提交订单后，订单显示未付款。服务端核实足额支付成功后，系统自动记录实收金额并更新为待发货。'))),v(switches('我的消息偏好',['App 新订单提醒','客户归属变更提醒','支付成功提醒','售后进度提醒']),card(head('交易规则')+pair('付款时限','30 分钟')+pair('邀请有效期','24 小时')+pair('自动收货','发货后 10 天')+pair('售后期','收货后 7 天')+hr+p('站内业务消息始终保留，外部提醒可按需关闭。')))));
page(37,B,'操作日志','敏感操作记录操作者、终端、时间和变更前后值，日志只读。',37,'全员审计　/　仅老板可见',exp,card(filter('搜索订单号、售后单号或客户','操作类型','操作人','时间范围')+tbl('操作时间|操作人|终端|动作|业务对象|变更摘要',[15,11,11,16,19,28],[['14:28','陈屿','Web','查看收货信息',O,'订单履约 · 查看明文'],['14:20','林晓','iOS','创建邀请','白昼咖啡','采购人 138 **** 6721'],['13:46','系统','微信支付','已收款','YB2612170082','实收 ¥1,344 · 自动转待发货'],['13:20','陈屿','iOS','接手客户','南窗咖啡','周野 → 陈屿 · 本人负责'],['12:32','陈屿','Web','调整库存',codes[0],'+ 30 袋 · 烘焙入库'],['11:56','陈屿','Web','转交客户','云朵咖啡','周野 → 沈微 · 区域调整'],['10:20','陈屿','Web','导出销售报表','本月业绩','小程序订单 · 含本人共 5 人'],['09:35','陈屿','Web','商品调价',codes[1],'¥130 → ¥128']].map(a=>['12-17 '+a[0],b(a[1]),...a.slice(2)]))+pager(188,8)));
order(true);
page(41,B,'待发货队列','队列仅包含已足额收款且可发货的订单。售后处理中的订单暂停发货。',41,'已收款　/　待发货 12 单　/　按收款时间排列',btn('全部订单',19,'arrow-left'),
card(head('等待发货',tag('已收款'))+tbl('订单编号|客户|归属销售|收款时间|>实收金额|>状态|>操作',[18,15,13,15,13,12,14],[
 [ord(3),'森间小馆',owner('周野'),'12-17 12:14',b('¥1,680.00'),status('待发货'),link('订单详情',32,true)],
 [ord(1),'榆里烘焙',owner(),'12-17 13:13',b('¥2,180.00'),status('待发货'),link('登记发货',33,true)],
 ['YB2612170082','南窗咖啡',owner('陈屿'),'12-17 13:46',b('¥1,344.00'),status('待发货'),link('登记发货',0,true)],
 ['YB2612170088','方庭咖啡',owner(),'12-17 13:52',b('¥1,180.00'),status('待发货'),link('登记发货',0,true)],
 ['YB2612170090','橙树咖啡',owner('沈微'),'12-17 14:01',b('¥1,512.00'),status('待发货'),link('登记发货',0,true)],
 ['YB2612170092','麦浪餐饮',owner('许南'),'12-17 14:19',b('¥1,024.00'),status('待发货'),link('登记发货',0,true)]],'large',[32,33])+pager(12,6)+gap(12)+note('微信支付成功后，系统核实实收与订单应付金额一致，自动将订单加入队列。',true)));
page(43,S,'个人设置','员工可维护本人资料、消息偏好和密码，销售角色只能由老板变更。',43,'林晓　 /　 华东区销售',ok('保存更改',2,'check'),twocol(v(card(head('员工资料')+fields(['姓名','林晓'],['所属区域','华东区',I('lock-keyhole',15)],['登录手机号','139 0000 1812'],['员工角色','销售',I('lock-keyhole',15)])+gap(16)+fields(['对客联系电话','139 0000 1812'],['我的销售码','LX0821',link('复制',0)])),card(head('账号安全')+pair('最近登录','2026-12-17 13:10 · Web')+hr+row(link('修改密码',61)+btn('退出登录',3,'log-out')))),switches('App 消息偏好',['小程序新订单','付款成功','客户归属变更','物流进度','售后进度'])));
company(true);invoice(45,true);invoice(62,false);
page(51,B,'物流详情','核对运单、批次及物流节点。更正运单须填写原因并再次通知客户。',19,ord(2)+'　/　一席咖啡　/　归属销售 林晓　/　已发货',btn('返回订单',19,'arrow-left'),twocol(card(head('配送信息',status('已发货'))+pair('物流服务','顺丰速运')+pair('运单号','SF123456789012')+pair('发货时间','2026-12-17　12:40')+pair('实收金额','¥892.00')+hr+row(prod(2)+b('4 袋　/　PA261215-A'))+hr+fields(['更正运单号',mut('填写新单号')],['更正原因',mut('必填')])+gap(20)+row(p('更正后将通知采购人和销售。')+ok('确认更正',0))),card(head('运输动态')+line([['运输中','14:10　已到达杭州中转场。','now'],['已揽收','12:45　快递员已取件。','ok'],['已发货','12:40　姜姜好主仓已出库。','ok']]))));
newClient(false);newClient(false,true);invite(false);
page(55,B,'库存流水','每笔库存变动可追溯至操作人、订单或批次。',28,'埃塞俄比亚 · 花魁　 /　 '+codes[0],btn('返回库存',28)+ok('调整库存',29,'plus'),card(filter('输入订单号或烘焙批次','变动类型','时间范围')+tbl('变动时间|业务类型|关联记录|>账面变动|>锁定变动|>变动后可售|>操作人',[15,15,19,13,13,14,11],[['14:28','烘焙入库','ET261217-A','+30','—',154,'陈屿'],['14:26','下单锁定',O,'—','+6',124,'系统'],['13:13','支付扣减',ord(1),'−7','−7',130,'系统'],['13:10','下单锁定',ord(1),'—','+7',130,'系统'],['12:14','支付扣减',ord(3),'−10','−10',137,'系统'],['12:06','下单锁定',ord(3),'—','+10',137,'系统'],['11:21','超时释放','YB2612170070','—','−3',147,'系统']].map(x=>['12-17 '+x[0],...x.slice(1)]),'large')+pager(86,7)));
page(56,B,'管理员工','离职需先交接客户，紧急冻结将使登录失效并暂停名下客户下单。',30,'林晓　/　销售　/　在职',btn('返回团队',30),twocol(card(head('账号资料')+fields(['姓名 *','林晓'],['手机号 *','139 0000 1812'],['角色 *','销售',down],['所属区域','华东区',down])+hr+pair('销售码','LX0821')+pair('名下客户','18 家')+pair('本月支付订单','42 单')+gap(17)+row(link('查看名下客户',5,true)+ok('保存更改',30))),card(head('账号状态',status('正常'))+note('还有 18 家客户未交接，暂不能停用。紧急冻结将暂停该员工名下客户的新订单。')+gap(20)+single(ok('开始交接客户',21))+gap(12)+row(btn('紧急冻结',0,'lock','warn')+btn('停用账号',0,'','disabled')))));
page(57,B,'退货验收','核对退货数量与可售数量。验收后仅可再售部分入库，退款需二次验证。',34,'SH261216008　/　橙树咖啡　/　退货退款',btn('返回售后',34),twocol(card(head('退回商品',tag('已签收','blue'))+row(prod(1)+b('申请退回 2 袋　/　¥256'))+hr+pair('寄回运单','顺丰速运 · SF123456782232')+pair('签收时间','2026-12-17　13:42')+gap(21)+fields(['验收数量 *','2 袋'],['可重新销售 *','1 袋'])+gap(16)+field('验收说明 *','1 袋封装完好，另 1 袋受潮，不重新入库。','','tall')),card(head('处理结果')+pair('商品退款','¥256.00')+pair('退回运费','¥0.00')+pair('可售入库','1 袋')+hr+note('退款退回原付款账户，完成验收后不可重复入库。')+gap(23)+single(ok('确认验收并验证身份',0)))));
page(58,B,'退款异常处理','系统按原退款单号自动同步微信支付结果。退款状态未明确前不会重复发起，也不会提前扣减业绩。',34,
'SH261215007　/　青禾咖啡　/　仅退款',btn('返回售后',34),twocol(
card(head('微信原路退款',tag('退款失败','red'))+pair('客户','青禾咖啡')+pair('原订单实收','¥238.00')+pair('申请退款','¥238.00')+pair('成功退款','¥0.00')+hr+pair('退款单号','TK261215007')+pair('退款路径','微信支付原账户')+hr+note('支付渠道返回退款失败。原订单实收与业绩保持不变，系统将按原退款单号继续处理。')),
card(head('退款进度')+line([['退款失败','12-17 11:30　渠道返回账户异常。','now'],['发起退款','12-16 15:40　原路退回微信支付账户。','ok'],['登记退款','12-16 15:20　同意退款 ¥238。','ok']]))));
page(59,B,'验证退款身份','通过短信验证后提交退款。待渠道确认成功后再扣减净销售额。',34,'SH261217009　 /　 仅退款',btn('返回售后',35),card(head('验证本人身份',I('shield-check',24))+pair('操作人','陈屿')+pair('退款对象','麦浪餐饮')+pair('原路退回','微信支付　¥118.00')+hr+p('请使用已验证手机号 138 **** 1290 确认此次操作。')+gap(18)+field('短信验证码 *',mut('输入 6 位验证码'),link('获取验证码',0))+gap(25)+single(ok('确认退款　¥118.00',34)),'max-width:590px;margin:60px auto;padding:36px'));
page(60,B,'发票登记','随订单收集客户开票资料。老板导出待处理申请，线下开具后登记结果。',36,'财务处理　/　订单发票',exp,twocol(card(head('待开票申请')+tbl('订单编号|发票抬头|>开票金额|>状态',[29,31,20,20],[['YB2612170084','一席咖啡有限公司','¥892.00',tag('待开','orange')],['YB2612170081','杭州麦禾餐饮','¥560.00',tag('待开','orange')],['YB2612170076','云朵咖啡有限公司','¥1,024.00',status('已开')]],'large')+hr+head('选中申请')+pair('开票税号','91330100XXXXXXXXXX')+pair('电子邮箱','finance@example.com')),card(head('登记开具结果')+field('发票号码 *',mut('请输入发票号码'))+gap(16)+field('开票日期 *','2026-12-17',I('calendar',17))+gap(16)+field('交付方式 *','已发送至收票邮箱',down)+gap(20)+single(ok('登记为已开票',0)))));
register('W61',C,'验证手机号与设置密码','激活邀请、找回账号和修改密码共用已验证员工手机号校验。',box('web',box('',fx(brand(36)+b(IDENTITY.name))+gap(25)+card(head('设置登录密码',link('返回登录',3))+field('员工手机号 *','139 0000 1812',I('smartphone',16))+gap(16)+field('短信验证码 *',mut('请输入验证码'),link('获取验证码',0))+gap(16)+field('新密码 *',mut('设置新密码'),I('eye-off',16))+gap(16)+field('确认密码 *',mut('再次输入新密码'),I('eye-off',16))+gap(22)+single(ok('确认并重新登录',3)),'padding:36px'),'width:575px;margin:auto')));
newClient(true,false,true);
const yuLabel='榆里烘焙　/　个体工商户　/　归属销售 林晓';
const storeLine=(store,hint,selected=false)=>row(fx(I('map-pin',17)+box('',b(store)+sm(hint)))+(selected?tag('当前门店'):link('切换',0)));
page(64,S,'信用代码已存在','同一商家内按统一社会信用代码拦截重复建档。此例为本人名下记录，跨销售时隐藏客户资料。',16,'新增客户　/　重复录入',btn('返回修改',63,'arrow-left'),
twocol(card(head('此客户已有档案',tag('未新建','orange'))+note('识别到相同的 18 位信用代码。原销售及订单保持不变。')+gap(20)+field('本次录入的统一社会信用代码',yuCode,I('lock-keyhole',16))+hr+head('已匹配客户',link('打开原档',66,true))+sub(row(b('榆里烘焙 · 曾用名榆里咖啡')+owner('归属销售　林晓'))+gap(5)+sm('KH-0037　/　个体工商户　/　经营者 林川'))+gap(22)+storeLine('和睦路店',yuAddress,true)+hr+storeLine('运河店','杭州市拱墅区丽水路 88 号')+gap(24)+row(btn('重新识别执照',63,'scan-line')+ok('使用已有客户',66,'check'))),
card(head('如何继续')+line([['同一客户新开门店','进入已有客户档案添加经营场所，门店可分别维护证照。','ok'],['更名或变更经营者','信用代码不变时在原档更新执照，保留原名称、经营者和历史订单。','ok'],['原档已归档或属于其他销售','联系老板恢复原档或转交。不得覆盖当前归属或复制建档。','ok']])+hr+note('如识别错误，返回修改代码。不同代码即使名称或经营者相同也不自动合并。',true)),'1.45fr 1fr'));
const permitAttach=imageFile('新证附件','和睦路店-食品经营许可证.jpg','JPG　·　1.2 MB');
page(65,S,'经营许可与备案','按经营场所管理多张证照。换证后保留原件和期限，新证保存生效，不改变主体和销售。',16,yuLabel,btn('客户档案',66,'arrow-left'),
twocol(card(head('登记新证',tag('换证'))+field('经营场所 *','和睦路店　/　'+yuAddress,down)+gap(18)+fields(['证照类型 *','食品经营许可证',down],['证照编号 *','JY2330105•••••31'])+gap(15)+p('可选食品经营许可、备案或其他适用证照。填证件原编号，保存后按权限脱敏。')+gap(18)+permitAttach+gap(20)+fields(['生效日期 *','2026-12-18',I('calendar',15)],['有效期至 *','2031-12-17',I('calendar',15)])+gap(14)+row(fx(I('square',16)+'长期有效')+fx(mut('到期提醒')+btn('提前 30 天'+down)))+hr+note('原证保留历史。到期前 30 天提醒归属销售和老板。',true)+gap(23)+row(btn('取消',66)+ok('保存新证',66,'check'))),
v(card(head('当前证照',tag('即将到期','orange'))+b('食品经营许可证')+gap(14)+pair('证照编号',permitNo)+pair('经营场所','和睦路店')+pair('有效期至','2027-01-10')+pair('到期提醒','提前 30 天')+hr+row(fx(I('file-text',18)+'原证附件')+link('查看原件',0,true))),
card(head('该场所其他证照',link('＋ 新增',0))+p('如有其他许可或备案，可分别上传附件和填写期限。')+hr+p('证照编号仅作经营资料，不作为客户的唯一标识。'))),'1.65fr 1fr'));
const storeList=tbl('门店与经营场所|许可或备案|有效期|>操作',[39,27,20,14],[
 [b('和睦路店')+sm(yuAddress),b('食品经营许可证')+sm(permitNo),'2027-01-10'+sm(sp('wora','即将到期')),link('换证',65,true)],
 [b('运河店')+sm('杭州市拱墅区丽水路 88 号'),b('备案信息')+sm('备案号　•••• 4832'),'长期有效',link('维护',0,true)]],'large',[65]);
const yuHistory=card(head('变更记录',link('查看历史执照',0,true))+line([
 ['和睦路店更新展示名','2026-11-09　榆里咖啡 → 榆里烘焙　·　林晓','ok'],
 ['新增运河店','2026-09-02　与和睦路店共用客户编号 KH-0037。','ok'],
 ['首次建档','2026-03-12　个体工商户，经营者林川。','ok']]));
page(66,S,'榆里烘焙 · 客户档案','一个信用代码对应一个客户和一名销售。门店分别记录经营场所和证照，订单和业绩统一归集。',16,'KH-0037　/　个体工商户　/　归属销售 林晓',btn('我的客户',16,'arrow-left')+ok('维护证照',65,'file-text'),
twocol(v(card(head('门店与经营证照',link('＋ 新增门店',0))+storeList+gap(18)+p('同一信用代码下的门店均归林晓负责。独立执照、不同信用代码的门店应分别建档。')),
 card(head('最近订单',link('我的订单',15,true))+tbl('订单编号|门店|归属销售|>订单金额|>状态',[26,21,18,18,17],[[ord(1),'和睦路店',owner(),b('¥2,180'),status('待发货')],['YB2612100053','运河店',owner(),b('¥1,260'),status('已完成')]])+hr+row(mut('本月支付订单　6 笔')+b('本月净销售额　¥13,215')))),
v(card(head('经营主体',tag('已生效'))+pair('统一社会信用代码',yuCode)+pair('执照字号','无字号')+pair('经营者','林川')+pair('门店曾用名','榆里咖啡')+pair('归属销售',owner())+pair('营业执照',link('查看图片',0))+hr+p('同码更名或直接个转企更新原档。更换经营者时重新核对采购授权。')+gap(14)+single(btn('更新主体资料',0,'file-pen-line'))),yuHistory),'1.82fr 1fr'));
page(67,B,'我负责的客户','老板直接负责客户，按本人名下客户和订单查看业绩。本人既是销售又是老板时，新单只提醒一次。',20,
'陈屿　/　本人负责 2 家客户　/　销售码 CY1201',btn('全部客户',20,'building-2')+ok('新增客户',52,'plus'),
card(head('本人名下客户',tag('归属销售　陈屿'))+tbl('客户名称|主体类型|联系人|归属销售|支付订单|>本月净销售额',[20,18,17,15,14,16],[
[b('南窗咖啡'),'个体工商户','程远'+sm('138 **** 7610'),owner('陈屿'),'2 单',b('¥2,368')],
[b('初光餐饮'),'公司','陈曦'+sm('138 **** 1362'),owner('陈屿'),'1 单',b('¥860')]],'large'))+
gap(18)+card(head('我负责的订单',link('全部订单',19,true))+tbl('订单编号|下单时间|客户|归属销售|来源|>金额|>状态',[20,17,14,12,13,12,12],[
['YB2612170082','12-17 13:45','南窗咖啡',owner('陈屿'),'小程序','¥1,344',status('待发货')],
['YB2612160062','12-16 11:26','初光餐饮',owner('陈屿'),'小程序','¥860',status('已发货')],
['YB2612080022','12-08 10:05','南窗咖啡',owner('陈屿'),'小程序','¥1,024',status('已完成')]])+gap(16)+note('客户在微信小程序提交订单后，陈屿仅收到一次新单提醒。',true)));

registry.sort((a,b)=>a[0].localeCompare(b[0])).forEach(args=>add(...args));
})();
