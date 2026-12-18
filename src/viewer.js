(()=>{
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)],app=$('#app'),byId=Object.fromEntries(pages.map(p=>[p.id,p])),get=id=>byId[id],
team={'M':'微信小程序','A':'iOS 销售','B':'iOS 老板','W':'Web 管理端'},nav={home:'总览',M:'小程序',A:'iOS 销售',B:'iOS 老板',W:'Web 后台',P:'产品文档',D:'关系与时序',S:'设计规范'},
sets=Object.fromEntries(Object.keys(team).map(k=>[k,pages.map(p=>p.id).filter(id=>id[0]===k).sort()])),
routes=[
['选豆下单与双通知','苏晴自购 10 kg，林晓与陈屿分别收到新单提醒。','M01 M04 M05 M06 M07 M08 A14 A04 B09 B10 M09 M11'],
['销售绑定客户','建档默认归本人，发出邀请后由采购人在小程序下单。','A01 A06 A07 A18 M20 M01'],
['从团队业绩查到订单','按销售、客户、订单逐级查看，追溯销售额来源。','B01 B02 B03 B04 B10 W01 W04 W05 W06 W07'],
['客户转交给老板','将客户交给陈屿本人，历史订单保留原销售。','B01 B21 B04 B22 B53'],
['老板自己的客户','老板也可以直接负责客户，查看名下企业和小程序订单。','B01 B21 B33 B52 B33 B50 B51 B49'],
['网页管理客户','销售维护本人客户，老板可查看自己和全团队的客户归属。','W02 W17 W44 W18 W01 W67 W20 W21'],
['付款后自动进入待发货','客户微信支付，系统核实到账后自动更新。老板直接登记发货。','B12 M08 M09 B37 B13 B14 B35 M12 M29 M33'],
['退款与退货','发货前全退与到货后部分退货的两种处理方案。','M11 M13 M14 B15 B16 B31 M33 M38 M40 M34 M39 B29'],
['上架一款新豆','维护图片、产地、烘焙度和规格，管理批次库存。','W26 W27 W28 W29 W55 B17 B18 B40 M02 M04'],
['个体户改名与查重','换了店名，还是同一张执照。系统找到原档，可直接添加门店。','A34 A35 A37 A38'],
['按门店管理证照','同码多店共用一个客户和一名销售，各门店的许可与备案分别维护。','W63 W64 W66 W65'],
['客户再次采购','从已完成的采购订单回到购物袋，核对最新价格和库存后提交。','M10 M33 M06 M07 M08 M09']
].map(([title,note,ids])=>({title,note,ids:ids.split(' ')}));
let active='',prev='',isHot=false,zoom=false,stepNext='',stepPrev='',observer=null;
const C=(text,dest,cl='jump')=>`<button type="button" class="${cl}" data-dest="${dest}">${text}</button>`,right=icon('chevron-right',16),left=icon('chevron-left',16),
head=k=>`<header class="navtop">${C(word(32),'home','')}<nav class="links">${Object.entries(nav).map(([t,v])=>C(v,t,t===k?'chosen':'')).join('')}</nav><span class="kicker">V1.3　 /　 2026.12</span></header>`,
jump=(k,v='查看全部')=>C(v+right,k),cap=(h,v='')=>`<div class="foliohead"><h2>${h}</h2><div class="dim">${v}</div></div>`,
win=(id,portion=0)=>`<div class="miniwindow ${id[0]==='W'?'w':''}" data-shot="${id}" data-portion="${portion}"><div>${get(id).html}</div></div>`,
home=()=>head('home')+`<main class="stage"><section class="poster"><div class="land">${ridge(840,350)}</div><div class="goods">${bag(1)}${bag(0)}</div><div class="copy"><div class="kicker">${IDENTITY.company}　 /　 产品与交互设计</div><h1>${IDENTITY.slogan}</h1><p>咖啡豆销售系统　·　客户选豆下单，销售跟进，老板掌握经营情况。</p><div class="trialbtn">${C('查看选豆下单 '+icon('arrow-up-right',17),'R0.0','caps')}${C('查看品牌设计','brand')}</div></div></section>
${cap('三端设计稿','166 张页面与状态　 /　 点击进入浏览')}
<div class="covers">${[['M01','微信小程序','客户采购　·　43 张'],['A01','iOS 管理 App','销售与老板　·　71 张'],['W01','Web 管理系统','销售与老板　·　52 张']].map(([id,h,v])=>`<div role="button" tabindex="0" data-dest="${id}" class="coverlink" style="cursor:pointer"><div class="coverimg">${win(id,id==='W01'?.9:.61)}</div><div class="spread covercaption"><div>${h}<div class="dim">${v}</div></div>${icon('arrow-up-right',20)}</div></div>`).join('')}</div>
${cap('按业务流程演示',C('试改店名，体验查重 '+right,'demo','jump'))}
<div class="routes">${routes.map(({title,note,ids},i)=>C(`<div class="kicker">${String(i+1).padStart(2,"0")}　 /　 ${ids.length} 步</div><div class="spread">${title}${right}</div><div class="dim">${note}</div>`,'R'+i+'.0','routecard')).join('')}</div>
${cap('产品与交付说明')}
<div class="routes">${[['产品需求文档','16 节业务规则、字段定义和验收用例。','P'],['业务关系与交互时序','角色、数据、状态、去重规则及 5 张时序图。','D'],['设计规范与页面索引','设计尺寸、组件规范、状态与交互说明。','S']].map(([h,v,t])=>C(`<div class="spread">${h}${right}</div><div class="dim">${v}</div>`,t,'routecard')).join('')}</div><div class="footline">${IDENTITY.company}　/　客户、商品、支付和消息均为模拟数据。业务假设汇总在产品文档第 16 节。</div></main>`
function sizeShots(){
 for(const el of $$('.miniwindow')){
 let w=el.classList.contains('w')?1440:390,h=w===1440?960:844,f=+el.dataset.portion,sc=el.parentElement.clientWidth*(f||(w===1440?.935:.855))/w;
 el.style.width=w*sc+'px';el.style.height=h*sc+'px';el.firstElementChild.style.transform='scale('+sc+')'
 }
}
function gallery(k){
 let list=sets[k]
 app.innerHTML=head(k)+`<main class="stage">${cap(team[k]+' · 页面总览',C('进入演示 '+right,list[0],'caps dark'))}<div class="toolrow"><div class="toolbox"><b id="count"></b>　${k==='W'?'<select id="role"><option>全部角色</option><option>老板</option><option>销售</option><option>共用</option></select>':''}${k==='A'?jump('B','老板端'):k==='B'?jump('A','销售端'):''}</div><input type="search" id="query" placeholder="搜索页面、编号或功能" aria-label="搜索页面"></div><div class="scrgrid ${k==='W'?'webshots':''}"></div></main>`
 function draw(){let q=$('#query').value.trim().toLowerCase(),role=$('#role')?.value;
 let ids=list.filter(id=>{const p=get(id);return (!role||role==='全部角色'||role===p.role)&&(id+p.title+p.note).toLowerCase().includes(q)})
 $('#count').textContent=ids.length+' / '+list.length+' 张'
 $('.scrgrid').innerHTML=ids.map(id=>{let p=get(id);return `<div role="button" tabindex="0" data-dest="${id}" class="thumbcard" style="cursor:pointer"><div class="coverimg">${win(id)}</div><div class="covercaption"><span class="mutedid">${id}　${p.role}　</span>${p.title}</div></div>`}).join('')||'<p>没有匹配的页面，请更换关键词。</p>';sizeShots()}
 $('#query').oninput=draw;if($('#role'))$('#role').onchange=draw;draw()
}
function inspect(id,route=null,pos=-1){
 const page=get(id),k=id[0],flow=route===null?null:routes[route],list=flow?flow.ids:sets[k],idx=flow?pos:list.indexOf(id),dest=i=>flow?'R'+route+'.'+i:list[i],hand=k!=='W';
 stepNext=idx<list.length-1?dest(idx+1):flow?'home':k;stepPrev=idx>0?dest(idx-1):flow?'home':k;
 const clarifications={'R6.3':'服务器已核实全额到账。老板在待发货列表中查看白昼咖啡的订单。','R6.7':'切换到客户的小程序，查看物流并确认收货。','R7.6':'以下为第二个售后示例。客户确认收货后申请退回其中一袋。'};
 const explanation=clarifications['R'+route+'.'+pos]||page.note;
 let txt=i=>(flow?get(list[i]).role+' · ':'')+get(list[i]).title
 app.innerHTML=head(k)+`<div class="review"><aside class="inspector">${C(left+(flow?'所有演示':team[k]+'总览'),flow?'home':k)}<div class="reviewtitle"><div class="kicker">${flow?flow.ids.length+' 步演示':team[k]}</div><h2>${flow?flow.title:page.title}</h2><div class="dim">${explanation}</div></div><div class="reviewlist">${list.map((v,i)=>C('<span class="mutedid">'+(flow?String(i+1).padStart(2,'0'):v)+'</span>'+txt(i),dest(i),'indexline '+(i===idx?'active':''))).join('')}</div></aside>
 <section class="workspace"><div class="worktop"><div><b>${page.title}</b> <span class="dim">　${id}　/　${page.role}　/　${hand?'390 × 844':'1440 × 960'}</span></div><select class="picker" aria-label="当前页">${list.map((v,i)=>`<option value="${dest(i)}" ${i===idx?'selected':''}>${v} ${txt(i)}</option>`).join('')}</select><div class="toolbox">${C('返回','back','')}${C('热点','hot',isHot?'on':'')}${C(zoom?'适应':'放大','zoom','')}</div></div>
 <div class="artboard"><div class="viewport ${hand?'handset':''} ${isHot?'showhot':''}"><div>${page.html}</div></div></div>
 <div class="workbottom">${C(left+(idx?'上一步':'返回目录'),stepPrev)}<span class="dim">${idx+1} / ${list.length}</span>${C((idx+1===list.length?'完成':'下一步')+right,stepNext,'jump dark')}</div><div class="mobilehelp">${explanation}</div></section></div>`
 $('.picker').onchange=e=>navigate(e.target.value)
 if(id==='M01')$('.viewport .hero').dataset.go='M04'
 $('.reviewlist .active').scrollIntoView({block:'nearest'})
 $$('.viewport [data-go]').forEach(e=>{e.setAttribute('tabindex','0');e.setAttribute('role','button')})
 observer=new ResizeObserver(fit);observer.observe($('.artboard'));fit()
}
function fit(){
 const board=$('.artboard'),el=$('.viewport');if(!el)return
 let w=el.classList.contains('handset')?390:1440,h=w===390?844:960,edge=innerWidth>825?42:29,
 scale=zoom?(w===390?1.25:1):Math.max(.1,Math.min((board.clientWidth-edge)/w,(board.clientHeight-edge)/h,1.2))
 el.style.width=w*scale+'px';el.style.height=h*scale+'px';el.firstElementChild.style.transform='scale('+scale+')';if(w===390)el.style.borderRadius=34*scale+'px'
}
function read(k,n){
 const graph=k==='D',list=graph?graphs:prd,links=list.map(([h],i)=>graph?('0'+(i+1)+'　'+h):h)
 n=Math.min(Math.max(0,n),list.length-1);stepPrev=n?k+n:'home';stepNext=n+1<list.length?k+(n+2):'home';
 let controls=`<div class="toolrow">${C(left+(n?'上一'+(graph?'张':'节'):'总览'),stepPrev)}${graph?C('放大 / 适应','graph','jump'):''}${C((n+1<list.length?'下一'+(graph?'张':'节'):'总览')+right,stepNext,'jump dark')}</div>`
 app.innerHTML=head(k)+`<div class="reader"><aside class="readnav"><h2>${nav[k]}</h2><select id="chapter" aria-label="章节">${links.map((h,i)=>`<option value="${k+(i+1)}" ${i===n?'selected':''}>${h}</option>`).join('')}</select>${links.map((h,i)=>C(h,k+(i+1),'indexline '+(i===n?'active':''))).join('')}</aside><div class="paperview">${graph?'<div class="graphframe">'+list[n][1]+'</div>'+controls:`<article class="paper"><div class="kicker">${IDENTITY.name}　/　产品需求文档　 V1.3</div><h1>${list[n][0]}</h1>${list[n][1]}${controls}</article>`}</div></div>`
 $('#chapter').onchange=e=>navigate(e.target.value);if(innerWidth>825)$('.readnav .active').scrollIntoView({block:'nearest'})
}
function brandView(){
 const picks=[['M01','小程序选豆'],['A02','管理端登录'],['B01','老板工作台'],['W03','网页登录']]
 return head('home')+`<main class="stage visual-id">
 <div class="spread brandbar">${C(left+' 回到总览','home')}<div class="dim">品牌与包装　 /　 ${IDENTITY.name}</div></div>
 <div class="brandposter">${brandArtwork()}</div>
 <div class="origin"><div><h2>有胆色，也有分寸。</h2><p>“姜姜好”取“刚刚好”的谐音。在广东话里，“够姜”是够胆、有底气。“啱啱好”是一口喝下去，浓淡正合心意。</p></div>
 <div><h2>两颗豆，一张笑脸。</h2><p>两颗豆呼应“姜姜”，杯里的笑脸回应“好”。朱红小印像一句爽快的自我介绍，袋身留出位置，一眼能认出产地和品种。</p></div></div>
 <div class="roasts">${beans.map(([name,method,roast],i)=>`<article>${bag(i)}<strong>${name}</strong><span>${method}　/　${roast}</span></article>`).join('')}</div>
 <div class="trialbtn">${picks.map(([id,title])=>C(title+right,id,'caps dark')).join('')}${C('设计规范'+right,'S')}</div>
 </main>`
}
function spec(){
 return head('S')+`<div class="stage"><article class="paper"><div class="kicker">${IDENTITY.name}　 /　 DESIGN SYSTEM　01</div><h1>设计规范与页面索引</h1><p>销售与老板共用管理产品，按账号角色显示不同范围。采购人使用微信小程序。页面编号只用于设计评审，手机管理端以 iOS 为基准，Android 沿用信息结构、字段和业务规则。</p><table><tr><th>入口</th><th>尺寸</th><th>覆盖范围</th></tr>${Object.entries(team).map(([k,v])=>'<tr><td>'+C(v+right,k,'jump')+'</td><td>'+(k==='W'?'1440 × 960':'390 × 844')+'</td><td>'+sets[k][0]+' – '+sets[k].at(-1)+'，共 '+sets[k].length+' 张</td></tr>').join('')}</table>
 <h3>姜姜好咖啡</h3><p>“姜姜好”取“刚刚好”的谐音，也借广东话“够姜”表达敢做、有底气。两颗豆子升起，杯沿下留一道笑。门店招牌、包装与首页用「${IDENTITY.slogan}」，订单、报表和支付页只呈现业务信息。协议与商户信息使用全称「${IDENTITY.company}」。</p><h3>颜色与状态</h3><div class="swatches">${[['#39251f','品牌与主操作'],['#f4aa4e','姜黄点缀'],['#e7f0ea','通过与成功'],['#faf7f0','商城底色']].map(([c,l],i)=>'<span style="background:'+c+';color:'+(i===0?'white':'#39251f')+'">'+l+'<br>'+c+'</span>').join('')}</div>
 <p>待发货和未付款用暖橙配文字，成功用深绿，关闭和失效用灰色。危险操作保留取消入口，涉及退款或老板权限时再次核验身份。颜色始终配合状态名称。</p>
 <h3>排版、组件与输入</h3><ul><li>简体中文优先使用苹方，数字使用 Arial 等宽数字。移动端页标题 17，正文 14–16，辅助文字 12，金额 23–31。Web 的金额右对齐，订单号完整展示。</li><li>移动端侧边距 16，卡片间隔 12，圆角 16。操作区避开底部安全区域。交付实现时扩展小图标的触控热区至至少 44 点。Android 适配系统状态栏、返回手势和底部安全区。</li><li>金额按分计价，界面显示人民币。按袋输入正整数，规格标明净含量。必填项带星号，错误提示紧跟字段。长公司名换行，订单列表默认不显示电话及详细地址。</li></ul>
 <h3>关键状态检查</h3><table><tr><th>环节</th><th>操作与反馈</th><th>示例</th></tr>${[['客户','统一社会信用代码相同，改店名仍使用原档。','A35'],['跨销售','重复建档不覆盖他人归属，不返回私密资料。','A39'],['证照','营业执照判重，经营许可与备案按场所单独记录。','W66'],['库存','可售数量变化后由用户决定是否改量。','M24'],['复购','客户从已完成的订单再次选购，结算时核对价格和库存。','M33'],['权限','转交或停用时重新核验访问身份。','A23'],['归属','老板与销售均可绑定客户。转交只影响后续新单。','B53'],['支付','服务器核实全额到账后自动转为待发货。未付款时无法发货。','B13'],['退款','异常保留原退款号，核查后再重试。','B38']].map(([h,n,t])=>'<tr><td>'+h+'</td><td>'+n+'</td><td>'+jump(t,t)+'</td></tr>').join('')}</table>
 <h3>评审操作</h3><p>打开页面后点“热点”显示可跳转区域。方向键切换上一步与下一步，Esc 回到总览。按流程演示会切换角色，真实用户只能进入自己账号的范围。画面为不同业务时点的静态样例，输入框、筛选、上传、分享和交易均未接入服务。</p></article></div>`
}
function duplicateDemo(){
 app.innerHTML=head('home')+`<main class="samplecheck"><div class="spread">${C(left+' 回总览','home')}${C('查看登记页面 '+right,'R9.0','jump dark')}</div>
 <article class="paper">
 <div class="kicker">${IDENTITY.name}　/　个体工商户</div>
 <h1>改了店名，会多出一个客户吗？</h1>
 <p>先改店名，再切换执照。两份示例执照的经营者都是林川。</p>
 <div class="matchgrid"><section>
 <label>营业执照<select id="tryLicense"><option value="yuli">原执照　·　尾号 26X</option><option value="new">另一张执照　·　尾号 82P</option></select></label>
 <div class="dim" id="tryCode"></div>
 <label>门店展示名<input id="tryName" value="榆里烘焙" maxlength="40" autocomplete="off"></label>
 <label>经营者<input value="林川" readonly></label>
 <button class="caps dark" id="trySave">模拟保存</button>
 </section><section class="tryresult" aria-live="polite">
 <div class="kicker" id="verdict"></div><h2 id="matchTitle"></h2><div id="what"></div><hr>
 <div class="spread"><strong>客户档案</strong><span id="recordCount"></span></div>
 <div id="tryRecords"></div></section></div>
 <div class="spread footline"><span>仅使用脱敏示例，未连接登记系统。刷新页面后重置。</span><button class="jump" id="tryReset">重置</button></div>
 </article></main>`
 const codes={yuli:'92330105•••••••26X',new:'92330106•••••••82P'},records=new Map(),code=()=>codes[$('#tryLicense').value],name=()=>$('#tryName').value.trim()
 function refresh(save=false){
  const key=code(),old=records.get(key),n=name()
  $('#trySave').disabled=!n
  $('#tryCode').textContent=key
  const create=save&&!old&&!!n
  if(create)records.set(key,{name:n,number:'KH-0065',owner:'林晓'})
  $('#verdict').textContent=old?'信用代码相同':'经营者相同 · 信用代码不同'
  $('#matchTitle').textContent=old?(save?'已拦截重复建档':'已有客户，沿用原档'):create?'已建档，立即生效':'可单独建档'
  $('#what').textContent=old?(n===old.name?'这个门店已有关联客户。':'变更门店名或新增门店，请在原档案中操作。')+'订单和归属销售保持不变。':create?'归属销售为林晓。原有客户的订单不会转入新档案。':'确认两张执照的完整代码不同后可以分别保存，不会按经营者姓名合并。'
  $('#recordCount').textContent=records.size+' 份'
  $('#tryRecords').replaceChildren()
  for(let [key,v] of records){
   const row=document.createElement('div'),a=document.createElement('strong'),b=document.createElement('div')
   a.textContent=v.name+'　·　'+v.number;b.className='dim';b.textContent='代码尾号 '+key.slice(-3)+'　 /　归属销售 '+v.owner
   row.append(a,b);$('#tryRecords').append(row)
  }
 }
 function reset(){records.clear();records.set(codes.yuli,{name:'榆里咖啡',number:'KH-0037',owner:'林晓'});$('#tryName').value='榆里烘焙';$('#tryLicense').value='yuli';refresh()}
 $('#trySave').onclick=()=>refresh(true);$('#tryReset').onclick=reset;$('#tryLicense').onchange=()=>refresh();$('#tryName').oninput=()=>refresh();reset()
}

function render(){
 observer?.disconnect();stepNext='';stepPrev='';zoom=false;
 let loc=location.hash.slice(1)||'home',k=loc[0];if(active!==loc){prev=active;active=loc}
 if(get(loc))inspect(loc)
 else if(sets[loc])gallery(loc)
 else if(/^R\d+\.\d+$/.test(loc)){let [i,j]=loc.slice(1).split('.').map(Number);let id=routes[i]?.ids[j];if(id)inspect(id,i,j);else app.innerHTML=home()}
 else if(/^[PD]\d*$/.test(loc))read(k,Number(loc.slice(1)||1)-1)
 else if(loc==='S')app.innerHTML=spec()
 else if(loc==='brand')app.innerHTML=brandView()
 else if(loc==='demo')duplicateDemo()
 else app.innerHTML=home()
 window.scrollTo(0,0);sizeShots();$('.navtop .chosen')?.scrollIntoView({block:'nearest',inline:'nearest'})
}
function navigate(t){
 if(!t)return
 if(t==='tel'){let box=document.createElement('div');box.className='toastbox';box.innerText='演示模式下不会拨打电话';document.body.append(box);setTimeout(()=>box.remove(),1800);return}
 if(t==='graph'){$('.graphframe').classList.toggle('enlarged');return}
 if(t==='hot'){isHot=!isHot;$('.viewport').classList.toggle('showhot',isHot);$('[data-dest="hot"]').classList.toggle('on',isHot);return}
 if(t==='zoom'){zoom=!zoom;$('[data-dest="zoom"]').innerText=zoom?'适应':'放大';fit();return}
 if(t==='back'){if(prev)history.back();else location.hash=sets[active[0]]?active[0]:'home';return}
 if(t===active)return
 location.hash=t
}
document.addEventListener('click',e=>{
 const dest=e.target.closest('[data-dest]');if(dest){navigate(dest.dataset.dest);return}
 if(!e.target.closest('.viewport'))return
 let go=e.target.closest('[data-go]')?.dataset.go;if(!go && e.target.closest('.screenM01 .hero'))go='M04';if(!go)return;
 if(active[0]==='R'){let [r,i]=active.slice(1).split('.').map(Number),ids=routes[r].ids;if(ids[i+1]===go)go=stepNext;else if(go==='back'&&i>0)go=stepPrev;else if(ids.includes(go))go='R'+r+'.'+ids.indexOf(go)}
 navigate(go)
})
document.addEventListener('keydown',e=>{
 if(e.target.matches('input,select,textarea'))return;
 if(e.key==='ArrowRight')navigate(stepNext);if(e.key==='ArrowLeft')navigate(stepPrev);
 if(e.key==='Escape')navigate('home');if(e.key==='Enter'&&e.target.matches('[role=button]'))e.target.click()
})
window.addEventListener('hashchange',render);window.addEventListener('resize',sizeShots);render()
})();
