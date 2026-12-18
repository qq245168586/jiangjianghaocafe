;(function () {
  const {operations:ops,schemas,uiOnly,docs} = reviewData
  const i=icon, $=selector=>document.querySelector(selector), $$=selector=>Array.from(document.querySelectorAll(selector))
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
  const keywords=text=>text.trim().toLowerCase().split(/\s+/)
  const match=(q,source)=>keywords(q).every(token=>source.toLowerCase().includes(token))
  const byId=new Map(pages.map(p=>[p.id,p]))
  const groups={M:'微信小程序',A:'管理 App · 销售',B:'管理 App · 老板',W:'网页管理端'}
  const platforms={mini:'小程序',ios:'iOS',android:'Android',harmony:'鸿蒙',web:'Web'}
  const roleTypes={all:'全部权限',sales:'销售可用',boss:'老板可用',admin:'仅老板',customer:'采购人可用',open:'公开入口',system:'仅服务端'}
  const applicable={sales:['销售、老板','已登录','公开入口'],boss:['仅老板','销售、老板','已登录','公开入口'],admin:['仅老板'],customer:['采购人','公开入口','已登录'],open:['公开入口'],system:['微信支付验签','本机探针']}
  const roleMatches=(role,o)=>role==='all'||(applicable[role].includes(o.role)&&
    !(role==='customer'&&o.group==='staff')&& !(['sales','boss'].includes(role)&&o.group==='mini'))
  const family=id=>id[0]==='M'?'mini':id[0]==='W'?'web':'app'
  const sets=Object.fromEntries(Object.keys(groups).map(k=>[k,pages.filter(p=>p.id[0]===k).sort((a,b)=>a.id.localeCompare(b.id))]))
  const neighbors=page=>ops.filter(o=>o.pages.includes(page.id)).sort((a,b)=>Number(b.local)-Number(a.local))
  const labels={design:'设计稿',api:'接口目录',...Object.fromEntries(Object.entries(docs).map(([id,d])=>['doc/'+id,d.label]))}
  const state={page:'M01',app:'ios',view:'design',last:{mini:'M01',app:'A01',web:'W01'},pageQuery:'',apiQuery:'',client:'all',role:'all',stage:'all',op:'',hot:false,zoom:null}
  const sourcePath=id=>'#screen/'+(family(id)==='app'?state.app:family(id))+'/'+id
  const clientFor=id=>family(id)==='app'?state.app:family(id)
  const method=o=>`<span class="verb v-${o.method}">${o.method}</span>`
  const stage=o=>`<span class="phase ${o.local?'ok':''}">${o.local?'本地已实现':'待开发'}</span>`
  const key=(action,glyph,title,extra='',cls='')=>`<button type="button" class="ctrl ${cls}" data-do="${action}" title="${title}" aria-label="${title}" ${extra}>${glyph}</button>`
  const link=(href,body,cls='',extra='')=>`<a class="${cls}" href="${href}" ${extra}>${body}</a>`
  const search=(id,placeholder,value)=>`<label class="find">${i('search',16)}<input type="search" autocomplete="off" aria-label="${placeholder}" placeholder="${placeholder}" id="${id}" value="${esc(value)}"></label>`
  const pick=(id,items,value,label)=>`<label class="choice"><select id="${id}" aria-label="${label}">${Object.entries(items).map(([k,v])=>`<option value="${k}" ${value===k?'selected':''}>${v}</option>`).join('')}</select>${i('chevron-down',14)}</label>`
  const empty=(action,text)=>`<div class="empty">${i('search',24)}<p>${text}</p>${key(action,'清除筛选','清除筛选')}</div>`
  const panelClose=key('close',i('x',18),'关闭面板','','close-pane')
  const app=$('#review')
  let observer,toastTimer
  function toast(message) {
    $('#toast').textContent=message
    clearTimeout(toastTimer)
    toastTimer=setTimeout(()=>$('#toast').textContent='',2000)
  }
  function setHash(hash) {
    if(location.hash===hash) render()
    else {history.pushState({internal:true},'',hash);render()}
  }
  function header() {
    const locationOf=tab=>tab==='design'?sourcePath(state.page):tab==='api'?'#api'+(state.op?'/'+state.op:''):'#'+tab
    return `<header id="brandbar">
      ${link(sourcePath(state.page),brand(35)+'<strong>姜姜好咖啡</strong>','brandlink')}
      <nav aria-label="评审模块">${Object.entries(labels).map(([k,v])=>link(locationOf(k),v,state.view===k?'chosen':'')).join('')}</nav>
      <span class="collection">${i('layers',16)} 研发与设计评审</span>
    </header>`
  }
  function render() {
    observer?.disconnect()
    const [path,section,id]=location.hash.slice(1).split('/')
    const previous=state.view
    state.view=path==='api'?'api':path==='doc'&&docs[section]?'doc/'+section:'design'
    app.className=app.classList.contains('focused')&&state.view==='design'?'focused':''
    let body
    if(state.view==='design'){
      const page=byId.get(id)||byId.get('M01')
      const kind=family(page.id)
      if(kind==='app' && ['ios','android','harmony'].includes(section)) state.app=section
      if(state.page!==page.id || previous!=='design') state.zoom=null
      if(state.pageQuery&&!pageMatches(page)) state.pageQuery=''
      state.page=state.last[kind]=page.id
      body=design(page)
      document.title='姜姜好咖啡 · '+page.title+' · '+page.id
    } else if(state.view==='api') {
      const requested=ops.find(o=>o.id===section)
      if(requested && !apiMatches(requested))clearFilters()
      state.op=requested?.id||matchingOps()[0]?.id||''
      body=directory()
    } else body=documentView(section)
    if(state.view!=='design') document.title='姜姜好咖啡 · '+labels[state.view]
    app.innerHTML=header()+body+'<button class="shade" data-do="close" aria-label="收起"></button>'
    $('#brandbar .chosen')?.scrollIntoView({block:'nearest',inline:'nearest'})
    if(state.view==='design')initDesign()
    else if(state.view==='api')initAPI()
    else initDocument()
  }

  function pageMatches(page){
    return match(state.pageQuery,[page.id,page.title,page.note,page.role,groups[page.id[0]]].join(' '))
  }
  function drawPages() {
    const total=pages.filter(pageMatches).length
    $('#pages-total').textContent=total+' / '+pages.length
    $('#pages').innerHTML=Object.entries(sets).map(([k,all])=>{
      const list=all.filter(pageMatches)
      if(!list.length)return ''
      const open=state.pageQuery||state.page[0]===k
      const symbol=k==='M'?i('shopping-bag',16):k==='W'?i('monitor',16):i('smartphone',16)
      return `<details class="page-group" ${open?'open':''}><summary>${symbol}${groups[k]}<small>${list.length}</small>${i('chevron-down',14)}</summary>
      ${list.map(p=>link(sourcePath(p.id),'<code>'+p.id+'</code><span>'+esc(p.title)+'</span>',p.id===state.page?'active':'' )).join('')}</details>`
    }).join('')||empty('resetPages','未找到相关页面')
  }
  function design(page) {
    const platform=clientFor(page.id),web=platform==='web',list=sets[page.id[0]],idx=list.indexOf(page)
    const nav=(step,label,svg)=>list[idx+step]?link(sourcePath(list[idx+step].id),svg,'ctrl','aria-label="'+label+'" title="'+label+'"'):'<button class="ctrl" disabled>'+svg+'</button>'
    const related=neighbors(page)
    const help=web?'1440 × 960':platform==='android'?'390 × 844 · 手势导航':platform==='harmony'?'390 × 844 · 安全区适配':'390 × 844'
    return `<main class="studio">
      <aside class="pane leftpane navigation">
        <div class="p-title"><strong>页面目录</strong><small id="pages-total"></small>${panelClose}</div>
        ${search('page-filter','搜索页面、编号或功能',state.pageQuery)}
        ${family(state.page)==='app'?'<div class="switcher app-roles">'+['A','B'].map(k=>link(sourcePath(k+'01'),k==='A'?'销售':'老板',state.page[0]===k?'current':'')).join('')+'</div>':''}
        <div class="scroll" id="pages"></div>
      </aside>
      <section id="stage">
        <div id="tools">
          ${key('directory',i('panel-left',18),'页面目录','','left-toggle')}
          <div class="platforms">${Object.entries(platforms).map(([k,v])=>{
            const target=state.last[k==='mini'||k==='web'?k:'app']
            return link('#screen/'+k+'/'+target,v,k===platform?'selected':'')
          }).join('')}</div>
          ${key('inspect',i('panel-right',18),'页面说明与接口','','right-toggle')}
        </div>
        <div id="board" class="platform-${platform} ${state.hot?'highlight':''}"><div id="device" class="${web?'desktop':'handheld'}"><div id="sheet">${page.html}</div></div></div>
        <footer class="board-foot">
          <div>${nav(-1,'上一页',i('chevron-left',18))}<span class="pager-num">${idx+1} / ${list.length}</span>${nav(1,'下一页',i('chevron-right',18))}</div>
          <div class="board-ctrl">${key('hot',i('mouse-pointer-click',16)+'<span>热点</span>','标出可点击的区域','aria-pressed="'+state.hot+'"')}
          <b></b>${key('minus',i('minus',15),'缩小')}${key('fit','','适应窗口','id="scale"')}${key('plus',i('plus',15),'放大')}
          ${key('full',i('maximize',16),'切换专注模式')}</div>
        </footer>
      </section>
      <aside class="pane rightpane scroll">
        <div class="intro">
          <div class="eyebrow"><code>${page.id}</code>${platforms[platform]} <em>·</em> ${page.role}${panelClose}</div>
          <h1>${esc(page.title)}</h1>
          <p>${esc(page.note)}</p>
          <div class="dimensions">${i('scan',15)}${help}</div>
        </div>
        <section class="panel-block">
          <div class="p-title"><strong>关联接口</strong><small>${related.length}</small>${link('#api','全部 '+i('arrow-up-right',14),'more')}</div>
          ${related.map((o,j)=>`<details class="operation" ${!j?'open':''}>
          <summary><div><strong>${esc(o.title)}</strong>${stage(o)}${i('chevron-down',14)}</div><div>${method(o)}<code>${o.path}</code></div></summary>
          <div class="operation-body"><p>${esc(o.note)}</p>
          ${link('#api/'+o.id,'查看请求与返回字段 '+i('arrow-up-right',14),'inline-link')}</div></details>`).join('')||'<p>'+esc(uiOnly[page.id])+'</p>'}
        </section>
        <section class="panel-block" id="destinations"></section>
      </aside>
    </main>`
  }
  function initDesign(){
    const board=$('#board')
    drawPages()
    $('#page-filter').oninput=e=>{state.pageQuery=e.target.value;drawPages()}
    $('#pages .active')?.scrollIntoView({block:'nearest'})
    if(state.page==='M01') $('#sheet .hero').dataset.go='M04'
    const dests=new Set()
    for(const el of $$('#sheet [data-go]')){
      el.tabIndex=0
      el.setAttribute('role','button')
      const id=el.dataset.go
      if(byId.has(id)&&id!==state.page)dests.add(id)
    }
    $('#destinations').innerHTML=dests.size?'<div class="p-title"><strong>页面跳转</strong><small>'+dests.size+'</small></div>'+
      [...dests].map(id=>link(sourcePath(id),'<code>'+id+'</code>'+byId.get(id).title+i('chevron-right',15),'destination')).join(''):''
    if(!dests.size)$('#destinations').hidden=true
    observer=new ResizeObserver(fit)
    observer.observe(board)
    fit()
  }
  function fit(){
    const board=$('#board'),device=$('#device')
    if(!board)return
    const web=family(state.page)==='web',w=web?1440:390,h=web?960:844
    const margin=innerWidth<600?32:62
    const scale=state.zoom??Math.max(.1,Math.min((board.clientWidth-margin)/w,(board.clientHeight-margin)/h,1.4))
    device.style.cssText='width:'+w*scale+'px;height:'+h*scale+'px;--s:'+scale+';'
    $('#scale').textContent=Math.round(scale*100)+'%'
    $('#sheet').style.transform='scale('+scale+')'
  }

  function clearFilters(){
    Object.assign(state,{apiQuery:'',stage:'all',client:'all',role:'all'})
  }
  function apiMatches(o) {
    if(state.stage!=='all'&&o.local!==(state.stage==='local'))return false
    if(state.client!=='all'&&!o.clients.includes(state.client))return false
    if(!roleMatches(state.role,o))return false
    return match(state.apiQuery,[o.id,o.method,o.title,o.path,o.role,o.pages.join(' '),o.tag,o.note,o.input,o.output].join(' '))
  }
  function matchingOps(){return ops.filter(apiMatches)}
  function directory(){
    const availableClients={all:'全部平台','微信':'微信小程序',Web:'网页管理端',iOS:'iOS',Android:'Android','鸿蒙':'鸿蒙','服务端':'服务端','微信支付服务器':'微信支付服务器'}
    return `<main class="api-browser">
      <aside class="pane leftpane filters">
        <div class="p-title"><strong>接口目录</strong><small id="op-count"></small>${key('resetAPI','重置','重置全部筛选','','reset-filters')}${panelClose}</div>
        ${search('api-filter','搜索操作、路径、页面编号',state.apiQuery)}
        <div class="pickers">${pick('by-client',availableClients,state.client,'调用平台')}${pick('by-role',roleTypes,state.role,'调用权限')}</div>
        <div class="switcher">${Object.entries({all:'全部',local:'本地已实现',future:'待开发'}).map(([k,v])=>`<button data-stage="${k}" aria-pressed="${state.stage===k}">${v}</button>`).join('')}</div>
        <div class="scroll" id="ops"></div>
      </aside>
      <div class="api-work">
        <div class="small-tools">${key('directory',i('list-filter',17)+' 目录与筛选','目录与筛选')}<span id="small-count"></span></div>
        <div id="contract" class="scroll"></div>
      </div>
    </main>`
  }
  function paintOps(scroll=false) {
    const current=matchingOps()
    if(!current.some(o=>o.id===state.op))state.op=current[0]?.id||''
    const counts=current.length+' / '+ops.length
    $('#op-count').textContent=counts
    $('#small-count').textContent=counts
    $('#ops').innerHTML=[true,false].map(local=>{
      const group=current.filter(o=>o.local===local)
      if(!group.length)return ''
      return `<div class="stage-title">${stage(group[0])}<span>${group.length}</span></div>`+
        group.map(o=>link('#api/'+o.id,`<div>${method(o)} <strong>${esc(o.title)}</strong></div><code>${o.path}</code>`,'op-link '+(state.op===o.id?'active':''))).join('')
    }).join('')||empty('resetAPI','未找到匹配的接口')
    if(scroll)$('#ops .active')?.scrollIntoView({block:'nearest'})
    else $('#ops').scrollTop=0
    $('#contract').innerHTML=state.op?contract(ops.find(o=>o.id===state.op)):empty('resetAPI','当前筛选下暂无接口')
    $('#contract').scrollTop=0
  }
  function initAPI(){
    paintOps(true)
    $('#api-filter').oninput=e=>{state.apiQuery=e.target.value;paintOps()}
    $('#by-client').onchange=e=>{state.client=e.target.value;paintOps()}
    $('#by-role').onchange=e=>{state.role=e.target.value;paintOps()}
  }
  const typeOf=field=>field.$ref?.split('/').pop()||(field.type==='array'?typeOf(field.items)+'[]':field.format||field.type)
  const detail=field=>[
    field.description,field.enum?.join(' / '),field.minLength?'最短 '+field.minLength+' 字符':'',field.maxLength?'最长 '+field.maxLength+' 字符':'',
    field.minimum!==undefined?'≥ '+field.minimum:'',field.minItems?'至少 '+field.minItems+' 项':''
  ].filter(Boolean).join(' · ')
  function schemaFields(type,parents=[]) {
    const name=type.replace(/\[\]$/,''),model=schemas[name]
    if(!model||parents.includes(name))return ''
    return (model.description?'<p>'+esc(model.description)+'</p>':'')+`<div class="rows">
      ${Object.entries(model.properties).map(([key,field])=>{
        const type=typeOf(field),required=model.required?.includes(key)
        const nested=schemaFields(type,[...parents,name])
        return `<div class="schema-row">
          <div class="fields"><code>${key}</code><code>${esc(type)}</code><small class="${required?'mandatory':''}">${required?'必需':'可选'}</small></div>
          ${detail(field)?'<p>'+esc(detail(field))+'</p>':''}
          ${nested?`<details class="nested"><summary>展开 ${type} 字段 ${i('chevron-down',14)}</summary>${nested}</details>`:''}
        </div>`
      }).join('')}</div>`
  }
  function model(label,type){
    return `<section class="model"><h3>${label} <code>${type==='-'?'':type}</code></h3>${type!=='-'?schemaFields(type):'<p>无正文</p>'}</section>`
  }
  function contract(o){
    const auth=o.role==='微信支付验签'?'微信支付签名':(['公开入口','本机探针'].includes(o.role)?'无会话要求':'Bearer Token')
    const title=esc(o.title)
    const parameters=o.parameters.map(p=>`<div class="fields"><code>${p.name}</code><span>${p.in} · ${typeOf(p.schema)}</span><small>${p.required?'必传':'可选'}</small></div>`).join('')
    return `<article class="api-detail">
      <div class="meta-line">${stage(o)}<span>${o.tag}</span><code>${o.id}</code></div>
      <h1>${title}</h1><p>${esc(o.note)}</p>
      <div class="endpoint">${method(o)}<code>${o.path}</code>${key('copy',i('copy',17),'复制接口路径')}</div>
      <div class="facts"><div>调用平台<b>${o.clients.join('、')}</b></div><div>调用权限<b>${o.role}</b></div><div>身份校验<b>${auth}</b></div></div>
      ${o.pages.length?`<section class="linked-pages"><h3>关联页面 <small>${o.pages.length}</small></h3><div>${o.pages.map(id=>link(sourcePath(id),'<code>'+id+'</code>'+esc(byId.get(id).title))).join('')}</div></section>`:''}
      ${parameters?'<section class="model"><h3>路径、请求头与查询参数</h3><div class="rows">'+parameters+'</div></section>':''}
      <div class="model-columns">${model('请求正文',o.input)}${model('成功响应 · '+(o.output==='-'?'204':'200'),o.output)}</div>
      <div class="api-foot">${link('#doc/03','查看接口设计与异常处理 '+i('arrow-up-right',15),'inline-link')}</div>
    </article>`
  }
  function documentView(docKey) {
    const doc=docs[docKey]
    return `<main class="reader"><aside class="pane leftpane">
      <div class="p-title"><strong>${doc.label}</strong>${panelClose}</div>
      <div class="scroll" id="toc"></div></aside><div class="api-work">
      <div class="small-tools">${key('directory',i('list',17)+' 章节目录','章节目录')}</div>
      <div class="scroll" id="textview"><article class="paper">${doc.html}</article></div></div>
    </main>`
  }
  function initDocument() {
    const chapters=$$('.paper h2,.paper h3')
    $('#toc').innerHTML=chapters.map((h,idx)=>`<button data-chapter="${idx}" class="${h.tagName==='H3'?'child':''}">${esc(h.textContent)}</button>`).join('')
    const body=$('#textview')
    const activate=()=>{
      const top=body.getBoundingClientRect().top+30
      let current=0
      chapters.forEach((h,index)=>{if(h.getBoundingClientRect().top<=top)current=index})
      $$('#toc button').forEach((el,index)=>el.classList.toggle('active',index===current))
    }
    body.onscroll=activate
    activate()
    $$('.paper table').forEach(table=>{
      const box=document.createElement('div')
      box.className='wide'
      table.replaceWith(box)
      box.append(table)
    })
    $$('.paper pre').forEach(el=>el.insertAdjacentHTML('beforeend',key('copy',i('copy',16),'复制代码')))
  }
  function navigateHot(id) {
    if(id==='back') {
      if(history.state?.internal)history.back()
      else setHash(sourcePath(sets[state.page[0]][0].id))
    }
    else if(id==='tel')toast('评审模式下不会拨打电话')
    else if(byId.has(id))setHash(sourcePath(id))
  }
  async function copy(element) {
    const text=element.parentElement.querySelector('code').textContent
    try{
      await navigator.clipboard.writeText(text)
      toast('已复制')
    } catch {
      const range=document.createRange()
      range.selectNodeContents(element.parentElement.querySelector('code'))
      const selection=window.getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
      toast('已选中内容，请复制')
    }
  }
  const close=()=>app.classList.remove('open-left','open-right')
  function zoom(direction) {
    const current=parseFloat($('#device').style.getPropertyValue('--s'))
    state.zoom=Math.min(2,Math.max(.12,current*(direction>0?1.2:1/1.2)))
    fit()
  }
  const dispatch={
    close,directory:()=>{app.classList.add('open-left');$('.leftpane .active')?.scrollIntoView({block:'nearest'})},inspect:()=>app.classList.add('open-right'),
    minus:()=>zoom(-1),plus:()=>zoom(1),fit:()=>{state.zoom=null;fit()},
    full:()=>{app.classList.toggle('focused');state.zoom=null;fit()},
    hot:el=>{
      state.hot=!state.hot
      $('#board').classList.toggle('highlight',state.hot)
      el.setAttribute('aria-pressed',state.hot)
    },
    copy,
    resetAPI:()=>{clearFilters();setHash('#api')},
    resetPages:()=>{state.pageQuery='';$('#page-filter').value='';drawPages()},
  }
  document.addEventListener('click',e=>{
    const el=e.target.closest('a,[data-go],[data-do],[data-stage],[data-chapter]')
    if(!el)return
    const {go,do:act,stage,chapter}=el.dataset
    if(go)navigateHot(go)
    else if(act)dispatch[act]?.(el)
    else if(stage) {
      state.stage=stage
      $$('[data-stage]').forEach(btn=>btn.setAttribute('aria-pressed',btn===el))
      paintOps()
    } else if(chapter!==undefined) {
      close()
      $$('.paper h2,.paper h3')[Number(chapter)]?.scrollIntoView({block:'start'})
    } else if(el.getAttribute('href')?.startsWith('#')&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey){
      e.preventDefault()
      if(el.classList.contains('inline-link')&&state.view==='design')clearFilters()
      setHash(el.getAttribute('href'))
    }
  })
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'){close();app.classList.remove('focused');return}
    if(e.target.matches('input,select,textarea')||e.altKey||e.metaKey||e.ctrlKey)return
    if((e.key==='Enter'||e.key===' ')&&e.target.dataset.go){
      e.preventDefault()
      navigateHot(e.target.dataset.go)
      return
    }
    if(state.view==='design'&&['ArrowLeft','ArrowRight'].includes(e.key)){
      const buttons=$$('.board-foot>div:first-child .ctrl')
      buttons[e.key==='ArrowLeft'?0:1]?.click()
    }
  })
  window.addEventListener('popstate',render)
  render()
})();
