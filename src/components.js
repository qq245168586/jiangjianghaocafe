const pages=[],add=(id,role,title,note,html)=>pages.push({id,role,title,note,html});
function icon(name,size=20){
 const d=ICONS[name];if(!d) {console.warn('missing icon',name);return ''}
 return '<svg aria-hidden="true" class="ico" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+d+'</svg>'
}
const brand=(s=32)=>MARK.replace('<svg ',`<svg width="${s}" height="${s}" `).replace(IDENTITY.espresso,'currentColor')
const word=(s=30)=>`<div class="word">${brand(s)}<span style="font-size:${s*.63}px">${IDENTITY.name}</span></div>`
function ridge(w=600,h=250,light=false) {
 let seed=88,r=()=>((seed=seed*16807%2147483647)/2147483647),res='';
 for(let j=0;j<6;j++){
 let y=i=>95+j*32-85*Math.cos(i/114-4.6+j*.6)/(j*.38+1)+14*Math.sin(i/45+j)+10*Math.cos(i/23+j*2)+2*Math.sin(i/4)
 let a=[]; for(let i=0;i<=600;i+=3)a.push([i,y(i)-r()*6])
 let c=(light?['#f9d69c','#f3b95e','#d98840','#b55929','#7d3e24','#44251a']:['#a85f33','#814022','#713621','#5b3221','#45261d','#301c16'])[j];
 res+='<path d="M0 260L'+a.map(([x,v])=>x+' '+v.toFixed(1)).join('L')+'V290Z" fill="'+c+'"/>';
 let details='';for(let i=0;i<200;i+=3){let x=i*3,z=a[i][1]+3;details+='M'+x+' '+z.toFixed(1)+'q'+(j%2?'-12':'12')+' 10 '+(j%2?'-15':'15')+' '+Math.round(r()*40+16)}
 res+='<path d="'+details+'" fill="none" stroke="#fffadc" stroke-width=".9" opacity=".15"/>'
 }
 return `<svg width="${w}" height="${h}" viewBox="0 0 600 250" preserveAspectRatio="xMidYMax slice" xmlns="http://www.w3.org/2000/svg"><circle cx="376" cy="76" r="54" fill="${light?'#ee7739':'#ffb568'}"/>${res}</svg>`
}
const packColors=['#DD5D31','#F8B442','#8DA89A','#523026'],packNames=['ETHIOPIA','BRAZIL','PANAMA','CLASSIC'],packTitles=['GUJI  /  HAMBELA','YELLOW BOURBON','GEISHA  /  WASHED','HOUSE BLEND'];
function bag(i=0){
 i=Number(i)%4;
 const c=packColors[i],shade=i===3?'#FDE3AB':'#39251F';
 const lines=Array.from({length:10},(_,j)=>`<path d="M22 ${150+j*3.2} C46 ${118+j*4} 72 ${180+j*1.6} 102 ${146+j*3} Q117 ${125+j*4} 140 ${143+j*3.5}" fill="none" stroke="${shade}" stroke-width="1.25" />`).join('')
 const seal=MARK.slice(MARK.indexOf('>')+1,MARK.lastIndexOf('</svg>'))
 return `<svg width="100%" height="100%" viewBox="0 0 170 222" xmlns="http://www.w3.org/2000/svg"><defs>
 <linearGradient id="pouch" x1="0" x2="1" y2="0"><stop stop-color="#cbc0aa"/><stop offset=".06" stop-color="#fffdf1"/><stop offset=".26" stop-color="#f6f1e2"/><stop offset=".85" stop-color="#efe7d7"/><stop offset="1" stop-color="#c3b69c"/></linearGradient>
 <linearGradient id="shiny" x1="0" x2="1" y2=".1"><stop stop-color="#443322" stop-opacity=".22"/><stop offset=".08" stop-color="white" stop-opacity=".1"/><stop offset=".47" stop-color="white" stop-opacity="0"/><stop offset=".87" stop-color="#201400" stop-opacity=".08"/><stop offset=".94" stop-color="#fff" stop-opacity=".22"/><stop offset="1" stop-color="#201d11" stop-opacity=".18"/></linearGradient></defs>
 <path d="M18 9H144L153 57L159 203L142 211L39 208Z" fill="#bdae96"/><path d="M144 10L145 187L156 200L149 55Z" fill="#8d8069"/>
 <path d="M18 8L144 9L142 40Q148 124 144 208L15 206Q14 117 19 39Z" fill="url(#pouch)" stroke="#d6c9b0" stroke-width="1"/>
 <path d="M18 21h125M18 25h125M19 36h123" stroke="#ac9f85" opacity=".55"/><path d="M18 22h125M18 26h125M19 37h123" stroke="#fffefb"/>
 <g fill="${IDENTITY.espresso}"><g transform="translate(25 45) scale(.47)">${seal}</g>
 <text x="60" y="60.5" font-size="14.4" font-weight="800" letter-spacing=".5" font-family="PingFang SC,Microsoft YaHei,sans-serif">${IDENTITY.name}</text>
 <text x="60.5" y="71" font-size="6.3" font-weight="bold" letter-spacing="1.28" font-family="Arial,sans-serif">${IDENTITY.caption}</text></g>
 <rect x="22" y="84" width="118" height="98" rx="4" fill="${c}"/>
 <g fill="${shade}" font-family="Arial,sans-serif"><text x="29" y="105" font-size="16.8" font-weight="900" letter-spacing="-.8">${packNames[i]}</text>
 <text x="29" y="115" font-size="6.3" font-weight="bold" letter-spacing="1">${packTitles[i]}</text>
 <circle cx="108" cy="130" r="9.5" fill="${i===1?'#fff2c6':'#ffd786'}"/>
 <path d="M45 118Q45 128 52 128Q45 128 45 138Q45 128 38 128Q45 128 45 118M65 129Q65 136 70 136Q65 136 65 143Q65 136 60 136Q65 136 65 129"/>
 ${lines}</g>
 <g transform="translate(126 92) rotate(-12)" text-anchor="middle">
 <rect x="-14.5" y="-10" width="29" height="20" rx="4" fill="${IDENTITY.vermilion}" stroke="#fff3d9" stroke-width="1.6"/>
 <text y="4" font-size="11.5" font-family="Songti SC,STSong,serif" font-weight="900" fill="#fff3d9" stroke="#fff3d9" stroke-width=".45">${IDENTITY.slogan.split('，')[0]}</text></g>
 <text x="25" y="196" font-family="Arial,sans-serif" font-size="6.5" font-weight="bold" letter-spacing=".65" fill="${IDENTITY.espresso}">SPECIALTY COFFEE　 /　 ${i===2?'250 G':'1 KG'}</text>
 <path d="M18 10L144 10L142 40Q148 124 144 208L15 206Q14 117 19 39Z" fill="url(#shiny)"/><path d="M16 206L25 184L21 202L130 206M143 205L131 176L139 192L143 160" fill="#62583f" opacity=".18"/></svg>`
}
const beans=[
 ['埃塞俄比亚 · 花魁','日晒','中浅烘焙','草莓、白花、蜜桃',168,'1kg','单品 · SOE','ETHIOPIA'],
 ['巴西 · 黄波旁','蜜处理','中深烘焙','榛果、焦糖、巧克力',128,'1kg','单品 · SOE','BRAZIL'],
 ['巴拿马 · 瑰夏','水洗','浅烘焙','茉莉、柑橘、蜂蜜',238,'250g','手冲单品','PANAMA'],
 ['姜姜好 · 经典拼配','拼配','中深烘焙','奶油、烤杏仁、可可',118,'1kg','意式拼配','HOUSE BLEND']
];
