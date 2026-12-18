/**
 * Print the editable Chinese product specification from docs/产品需求文档.md.
 * Dependencies: Node 22+, marked, playwright, pdf-lib and local Chrome with PingFang SC.
 * Run node src/prd.cjs from the project root with dependencies in NODE_PATH.
 */
const fs = require('node:fs')
const path = require('node:path')
const { chromium } = require('playwright')
const { parse } = require('marked')
const root = path.resolve(__dirname, '..')
const out = path.join(root, 'output/pdf/01-产品需求文档.pdf')
fs.mkdirSync(path.dirname(out), { recursive: true })
const source = fs.readFileSync(path.join(root, 'docs/产品需求文档.md'), 'utf-8')
const titles = [
  [1, '产品与客户'],
  [5, '采购与归属'],
  [10, '履约与经营'],
  [14, '交付与验收']
]
const widths = [
  [], [16, 43, 41], [18, 39, 43], [21, 17, 62], [17, 42, 41],
  [19, 39, 42], [33, 67], [17, 40, 43], [39, 29, 32], [21, 37, 42],
  [17, 36, 47], [21, 34, 45], [25, 26, 49], [21, 45, 34], [25, 75],
  [10, 37, 53], [21, 40, 39]
]
const pad = n => String(n).padStart(2, '0')
const chapters = source.split(/^## /m).slice(1).map((part, index) => {
  const n = index + 1
  const [head, ...body] = part.split('\n')
  const title = head.replace(/^\d+\s+/, '')
  const section = titles.filter(([start]) => start <= n).at(-1)[1]
  const colgroup = '<colgroup>' + widths[n].map(w => '<col style="width:' + w + '%">').join('') + '</colgroup>'
  const html = parse(body.join('\n'), { gfm: true })
    .replaceAll('<table>', '<table>' + colgroup)
    .replace(/−?¥[\d,.]+(?:\/袋)?|−?\d+ kg|YB\d{10}|\d{3} \d{4} \d{4}|文三路 128 号 1 层|未付款|待发货|已收款|待处理|待寄回|待验收|退款中|已退款|5–120 字/g, m => '<span class="num">' + m + '</span>')
    .replace(/(花魁|黄波旁)，(日晒|蜜处理)，(中浅烘焙|中深烘焙)/g, '$1<br>$2，$3')
  return { n, number: pad(n), title, section, html }
})
const count = chapters.length + 2
const logo = require('../brand/load.cjs').MARK.replace('<svg ', '<svg width="32" height="32" ')
const signature = '<div class="signature">' + logo + '<b>姜姜好咖啡</b><em>JIANG JIANG HAO</em></div>'
// Procedural, deterministic terraced coffee hills. The vector paths print at full resolution.
function landscape() {
  let seed = 1421
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const layers = ['#f4aa4e', '#f7bd6d', '#db8d43', '#b55e2f', '#804122', '#49281c', '#39251f']
  let paths = '<circle cx="556" cy="152" r="80" fill="#c44124"/>'
  layers.forEach((color, j) => {
    const x = i => i * 4 - 20
    const y = i => Math.round(164 + j * 50 + (82 - 6 * j) * Math.cos(i / 36 + 0.88 * j + .4)
      + (19 - j) * Math.sin(i / 13.7 + 1.54 * j) + 3 * Math.cos(i / 3.2) + rand() * 4)
    const top = Array.from({length: 212}, (_, i) => [x(i), y(i)])
    paths += '<path d="M-20 610L' + top.map(p => p.join(' ')).join('L') + 'V610Z" fill="' + color + '"/>'
    let lines = ''
    for (let i=0; i < top.length; i++) {
      const [px, py] = top[i]
      const d = (-32 + 8 * j) + Math.round(20 * Math.cos(i / 65))
      const end = (40 + rand() * 66).toFixed(1)
      lines += 'M' + px + ' ' + (py+4) + 'q' + d + ' 43 ' + d + ' ' + end
    }
    paths += '<path d="' + lines + '" fill="none" stroke="#fdf1d7" stroke-width="1.15" stroke-opacity="' + (j === 6 ? .16 : .34) + '"/>'
  })
  return '<svg class="mountains" viewBox="0 0 794 610" preserveAspectRatio="none">' + paths + '</svg>'
}
const css = `
@page {size:A4;margin:0}
:root {--g:#39251f;--o:#c44124;--m:#796960;--line:#ece4db}
* {box-sizing:border-box}
body,h1,h2,h3,p,ul,ol {margin:0;padding:0}
body {color:#39251f;font:16.5px/1.75 "PingFang SC","Hiragino Sans GB",sans-serif;background:white;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.sheet {width:210mm;height:296.85mm;position:relative;padding:13.5mm 17.5mm 12mm;break-after:page;overflow:hidden}
.sheet:last-child {break-after:auto}
a {color:inherit;text-decoration:none}
article a {color:#784229;text-decoration:underline;text-underline-offset:2.5px}
b,strong,h1,h2,h3 {color:var(--g);font-weight:600}
.signature,header,footer,.folio,.group,.tocrow,.row, .heading,.topic {display:flex;align-items:center}
.signature {gap:8px;color:var(--g)}
.signature b{font-size:20px;letter-spacing:.05em}
.signature em {font:700 14px Arial,sans-serif;letter-spacing:2px}
header,footer {font-size:13.5px;letter-spacing:.055em;color:var(--m);justify-content:space-between}
header {border-bottom:1px solid var(--line);padding-bottom:14px}
footer {position:absolute;left:17.5mm;right:17.5mm;bottom:12mm;border-top:1px solid var(--line);padding-top:13px}
.folio {gap:10px;font:14px Arial,sans-serif;font-variant-numeric:tabular-nums}
.folio b {font-weight:700}
.folio i {font:12px Arial,sans-serif;color:#c6b09b}
.topic {gap:14px}
.tick {display:flex;gap:3px}
.tick span {width:7px;height:5px;background:#ece4db}
.tick span.on {background:var(--o)}
.cover {background:#f8f4e9;color:var(--g);padding-top:18mm}
.cover .signature {gap:12px}
.cover .signature svg {width:50px;height:50px}
.cover .signature b {font-size:30px}
.cover .signature em {font-size:20px;letter-spacing:2.6px}
.cover .row {justify-content:space-between}
.cover small {display:block;font-size:16px;letter-spacing:1.6px;color:#554039}
.cover h1 {margin-top:116px;font-size:68px;letter-spacing:1px;line-height:1.25}
.cover .subtitle {font-size:44px;line-height:1.35;letter-spacing:2px;font-weight:500;margin-top:13px}
.cover .intro {display:flex;gap:15px;align-items:center;color:#554039;font:19px "PingFang SC",sans-serif;letter-spacing:.04em;margin-top:48px}
.cover .intro i {height:10px;width:1px;background:#c6b09b}
.cover .bottom {position:absolute;bottom:52px;left:17.5mm;right:17.5mm;color:#fff6e5;display:flex;justify-content:space-between;align-items:center;font-size:16px;letter-spacing:1.25px}
.cover .bottom span {font:600 13px Arial;letter-spacing:2px}
.mountains {position:absolute;bottom:-1px;left:0;height:612px;width:100%}
h2 {font-size:33px;line-height:1.45;letter-spacing:.025em}
.heading {margin:31px 0 26px;gap:19px}
.heading span {font:500 39px Arial,sans-serif;color:var(--o)}
.toc .heading {margin:30px 0 23px;justify-content:space-between}
.toc .heading span {font:14px "PingFang SC",sans-serif;color:var(--m)}
.group {align-items:stretch;border-top:1px solid var(--g);padding:9px 0}
.group .group-title {font-size:20px;color:var(--g);font-weight:600;width:194px;padding-top:7px}
.group-title .index {display:block;font:600 12px/1.8 Arial,sans-serif;color:#b74924;letter-spacing:.14em;margin-bottom:2px}
.group>div:nth-child(2) {flex:1}
.tocrow {font-size:17.3px;line-height:1.45;min-height:46px;gap:17px;border-bottom:1px solid var(--line)}
.tocrow:last-child {border:0}
.tocrow .num {font:14px Arial;color:var(--m)}
.tocrow b {margin-left:auto;font:600 14px Arial;color:var(--g)}
article {--fs:16.5px;--tf:15.7px;--lineh:1.74;--lh:1.57;--pad:11px;--gap:15px;font-size:var(--fs);line-height:var(--lineh);line-break:strict;text-wrap:pretty;display:flow-root}
article h3 {font-size:20.5px;line-height:1.4;margin:calc(1.44 * var(--gap)) 0 calc(var(--gap) * .7);font-weight:600;letter-spacing:.025em}
article > :first-child {margin-top:0}
article > :last-child {margin-bottom:0}
article p,ul,ol,table {margin-bottom:var(--gap)}
.num {white-space:nowrap;font-variant-numeric:tabular-nums}
ul,ol {padding-left:1.32em}
li {padding-left:.21em;margin-bottom:calc(.57 * var(--gap))}
li:last-child {margin-bottom:0}
li::marker {color:#c95527;font-weight:600}
table {border-collapse:collapse;table-layout:fixed;width:100%;font-size:var(--tf);line-height:var(--lh);text-align:left;line-break:strict}
td,th {padding:var(--pad) 12px;vertical-align:top}
th {background:var(--g);color:white;font-weight:500;letter-spacing:.055em}
td {border-bottom:.7px solid var(--line);text-wrap:balance}
td:first-child {color:var(--g);font-weight:600}
tr:nth-child(even) td {background:#f5eee5}
#s08 tbody tr:last-child td {font-weight:600;background:#fdf1e6;color:#7a351c}
#s15 td:first-child {color:#ba4821;letter-spacing:.025em}
`
function header() {
  return `<header><a href="#contents">${signature}</a><span>咖啡豆销售系统　产品需求文档　V1.3</span></header>`
}
function footer(n, group) {
  const ticks = n ? '<div class="tick">' + chapters.map(ch => '<span' + (ch.n === n ? ' class="on"' : '') + '></span>').join('') + '</div>' : ''
  return `<footer><div class="topic">${ticks}${group}</div>${n ? '<a href="#contents">返回目录</a>' : '<span></span>'}<div class="folio"><b>${pad(n + 2)}</b><i>/</i>${count}</div></footer>`
}
const cover = `<section class="sheet cover">
<div class="row">${signature}<small>V1.3　小团队版</small></div>
<h1>咖啡豆销售系统</h1>
<div class="subtitle">产品需求文档</div>
<div class="intro">客户小程序<i></i>管理 App<i></i>管理 Web</div>
${landscape()}
<div class="bottom"><span>深圳市姜姜好咖啡有限公司</span>2026 年 12 月 18 日</div></section>`
const contents = `<section class="sheet toc" id="contents">${header()}<div class="heading"><h2>目录</h2><span>点击章节可跳转</span></div>` +
  titles.map(([,title],i) => `<div class="group"><div class="group-title"><span class="index">PART ${pad(i+1)}</span>${title}</div><div>` +
    chapters.filter(ch => ch.section === title).map(ch => `<a class="tocrow" href="#s${ch.number}"><span class="num">${ch.number}</span>${ch.title}<b>${pad(ch.n+2)}</b></a>`).join('') +
    '</div></div>').join('') + footer(0, '姜姜好咖啡') + '</section>'
const main = chapters.map(ch => `<section class="sheet" id="s${ch.number}">${header()}<div class="heading"><span>${ch.number}</span><h2>${ch.title}</h2></div><article>${ch.html}</article>${footer(ch.n, ch.section)}</section>`).join('')
const html = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>姜姜好咖啡 · 咖啡豆销售系统产品需求文档</title><style>${css}</style></head><body>${cover}${contents}${main}</body></html>`

// Chrome on macOS can map the same printed Chinese glyph to an index radical.
// Normalize only the target of single-character PDF mappings for copy/search.
// Embedded font shapes, print streams, links, bookmarks and positions are unchanged.
async function normalizeChinese(file) {
  const { PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } = require('pdf-lib')
  const doc = await PDFDocument.load(fs.readFileSync(file), {updateMetadata:false})
  const ctx = doc.context
  const seen = new Set()
  let changes = 0
  for(const [,obj] of ctx.enumerateIndirectObjects()) {
    const ref = obj.get?.(PDFName.of('ToUnicode'))
    if (!ref || seen.has(ref)) continue
    seen.add(ref)
    const stream = ctx.lookup(ref)
    if (!(stream instanceof PDFRawStream)) continue
    const code = Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1')
    const fixed = code.replace(/^<([\da-f]+)>[ \t]+<(2f[\da-f]{2})>$/gmi,(line,source,num)=>{
      const c = String.fromCodePoint(parseInt(num,16)).normalize('NFKC')
      if(c.codePointAt(0)<0x4e00||c.length!==1) return line
      changes++
      return '<'+source+'> <'+c.charCodeAt(0).toString(16).toUpperCase()+'>'
    })
    if (code !== fixed) ctx.assign(ref,ctx.flateStream(Buffer.from(fixed,'latin1')))
  }
  if(changes) fs.writeFileSync(file, await doc.save({useObjectStreams:false}))
  console.log('Chinese text mappings',changes)
}
async function render() {
  const browser = await chromium.launch({channel:'chrome',headless:true})
  try {
    const page = await browser.newPage({viewport:{width:850,height:1150}})
    await page.route('**/*', route => route.abort())
    await page.emulateMedia({media:'print'})
    await page.setContent(html)
    const stats = await page.evaluate(async() => {
      await document.fonts.ready
      const result = []
      for (const section of document.querySelectorAll('.sheet:not(.cover)')) {
        const art = section.querySelector('article')
        const block = art || section.querySelector('.group:last-of-type')
        const space = () => Math.floor(section.querySelector('footer').getBoundingClientRect().top - block.getBoundingClientRect().bottom)
        if (art) {
          for(let k=5;k>=-11;k--) {
            art.style.setProperty('--pad', (11 + .75*k)+'px')
            art.style.setProperty('--gap', (16 + .8*k)+'px')
            art.style.setProperty('--lh', (1.56 + .018*k))
            art.style.setProperty('--lineh', (1.76 + .016*k))
            art.style.setProperty('--fs', (16.5 + .10*k)+'px')
            art.style.setProperty('--tf', (15.7 + .11*k)+'px')
            if (space() >= 31) break
          }
        }
        result.push([section.id,space(),[...section.querySelectorAll('td,th,p,li')].filter(el => el.scrollWidth > el.clientWidth+1).map(el => el.textContent)])
      }
      return result
    })
    console.log(stats)
    if(stats.some(([, gap, spill]) => gap < 8 || spill.length)) throw Error('Check overlap.')
    await page.pdf({path:out,format:'A4',printBackground:true,preferCSSPageSize:true,outline:true,tagged:true})
    await normalizeChinese(out)
    console.log('PDF',out)
  } finally {
    await browser.close()
  }
}
module.exports = { normalizeChinese }
if (require.main === module) render().catch(e => {console.error(e);process.exitCode=1})
