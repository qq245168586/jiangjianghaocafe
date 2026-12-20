import { Schema, type Mark, type Node as DocNode } from 'prosemirror-model'
import { tableNodes } from 'prosemirror-tables'
import labels from './editor.zh.json'

const kind = {
  paragraph:'paragraph', heading:'heading', text:'text', table:'table', row:'row', cell:'cell', image:'image',
} as const
export const limits = {rows:100, columns:12, href:2048, image:1024*1024, file:12*1024*1024}
const jpegPattern = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/
export function safeHref(raw:string):string {
  const value=raw.trim()
  if (!/^https?:\/\//i.test(value) || /[\s\p{Cc}\\]/u.test(value) || value.length>limits.href) return ''
  try {
    const target=new URL(value)
    return target.hostname && !target.username && !target.password ? value : ''
  } catch { return '' }
}
interface Run {
  type:typeof kind.text
  text:string
  bold?:boolean
  italic?:boolean
  underline?:boolean
  href?:string
}
type Block =
  | {type:typeof kind.paragraph | typeof kind.heading, children:Run[]}
  | {type:typeof kind.image, src:string}
  | {type:typeof kind.table, children:{type:typeof kind.row,children:{type:typeof kind.cell,children:Run[]}[]}[]}

export const schema=new Schema({
  nodes:{
    doc:{content:'block+'},
    paragraph:{group:'block',content:'text*',parseDOM:[{tag:'p'}],toDOM:()=>['p',0]},
    heading:{group:'block',content:'text*',defining:true,parseDOM:[{tag:'h2'}],toDOM:()=>['h2',0]},
    text:{group:'inline'},
    image:{
      group:'block', atom:true, attrs:{src:{}},
      toDOM:node=>['img',{src:node.attrs.src,alt:labels.picture,draggable:'false'}],
    },
    ...tableNodes({tableGroup:'block',cellContent:'paragraph+',cellAttributes:{}}),
  },
  marks:{
    bold:{parseDOM:[{tag:'strong'},{tag:'b'}],toDOM:()=>['strong',0]},
    italic:{parseDOM:[{tag:'em'},{tag:'i'}],toDOM:()=>['em',0]},
    underline:{parseDOM:[{tag:'u'}],toDOM:()=>['u',0]},
    link:{
      attrs:{href:{}},inclusive:false,
      parseDOM:[{tag:'a[href]',getAttrs:element=>{
        const href=safeHref(element.getAttribute('href') ?? '')
        return href ? {href} : false
      }}],
      toDOM:mark=>['a',{href:mark.attrs.href, rel:'noopener noreferrer'},0],
    },
  },
})
const {nodes,marks}=schema
function fromRuns(runs:Run[]):DocNode[] {
  return runs.map(run=>{
    if (run.type!==kind.text || typeof run.text!=='string' || !run.text) throw Error(labels.invalidContent)
    const applied:Mark[]=[]
    if (run.bold) applied.push(marks.bold.create())
    if (run.italic) applied.push(marks.italic.create())
    if (run.underline) applied.push(marks.underline.create())
    if (run.href && safeHref(run.href)) applied.push(marks.link.create({href:safeHref(run.href)}))
    return schema.text(run.text,applied)
  })
}
function fromBlock(block:Block):DocNode {
  switch(block.type) {
    case kind.heading:
    case kind.paragraph:
      return nodes[block.type].create(null,fromRuns(block.children))
    case kind.image:
      if (!jpegPattern.test(block.src)) throw Error(labels.invalidContent)
      return nodes.image.create({src:block.src})
    case kind.table:
      return nodes.table.create(null,block.children.map(row=>nodes.table_row.create(null,
        row.children.map(cell=>nodes.table_cell.create(null,nodes.paragraph.create(null,fromRuns(cell.children)))))))
    default: throw Error(labels.invalidContent)
  }
}

export function loadArticle(value:string):DocNode | null {
  try {
    const input:Block[]=value ? JSON.parse(value) : []
    if (!Array.isArray(input)) return null
    return nodes.doc.createChecked(null,input.length ? input.map(fromBlock) : nodes.paragraph.create())
  } catch { return null }
}

export function toRun(node:DocNode):Run {
  const run:Run={type:kind.text,text:node.text!}
  for (const mark of node.marks) {
    if (mark.type===marks.bold) run.bold=true
    if (mark.type===marks.italic) run.italic=true
    if (mark.type===marks.underline) run.underline=true
    if (mark.type===marks.link) run.href=mark.attrs.href
  }
  return run
}
// Saved cells store inline text only. Preserve line breaks between cell paragraphs.
function cellRuns(cell:DocNode) {
  const runs:Run[]=[]
  cell.forEach((line,_,i)=>{
    if(i) runs.push({type:kind.text,text:'\n'})
    line.forEach(child=>runs.push(toRun(child)))
  })
  return runs
}
function toBlock(block:DocNode):Block {
  if (block.type===nodes.image) return {type:kind.image,src:block.attrs.src}
  if (block.type===nodes.table) return {
    type:kind.table,children:block.content.content.map(row=>({
      type:kind.row,children:row.content.content.map(cell=>({type:kind.cell,children:cellRuns(cell)})),
    })),
  }
  return {type:block.type===nodes.heading?kind.heading:kind.paragraph,children:block.content.content.map(toRun)}
}
export const saveArticle=(doc:DocNode)=>JSON.stringify(doc.content.content.map(toBlock))
export function newTable(size=3):DocNode {
  const cell=nodes.table_cell.create(null,nodes.paragraph.create())
  const row=nodes.table_row.create(null,Array.from({length:size},()=>cell))
  return nodes.table.create(null,Array.from({length:size},()=>row))
}

export async function compressImage(file:File):Promise<string> {
  if (file.size>limits.file || !['image/jpeg','image/png','image/webp'].includes(file.type)) {
    throw Error(labels.invalidImage)
  }
  const bitmap=await createImageBitmap(file)
  try {
    const canvas=document.createElement('canvas')
    const context=canvas.getContext('2d')
    if (!context) throw Error(labels.invalidImage)
    const maxSide=Math.max(bitmap.width,bitmap.height)
    for (const edge of [1920,1440,1080,800]) {
      const ratio=Math.min(edge/maxSide,1)
      canvas.width=Math.max(1,Math.round(bitmap.width*ratio))
      canvas.height=Math.max(1,Math.round(bitmap.height*ratio))
      context.fillStyle='white'
      context.fillRect(0,0,canvas.width,canvas.height)
      context.drawImage(bitmap,0,0,canvas.width,canvas.height)
      const src=canvas.toDataURL('image/jpeg',.86)
      if (src.length*3/4<=limits.image && jpegPattern.test(src)) return src
    }
    throw Error(labels.largeImage)
  } finally { bitmap.close() }
}
