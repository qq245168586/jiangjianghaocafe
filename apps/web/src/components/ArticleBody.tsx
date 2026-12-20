import {
  useLayoutEffect, useMemo, useRef, useState, Fragment, type ReactNode,
} from 'react'
import { Bold, Italic, Underline, Link2, Unlink, ImagePlus, Table2, Undo2, Redo2, Heading2,
  Rows3, Columns3, Minus, Trash2, type LucideIcon } from 'lucide-react'
import { toggleMark } from 'prosemirror-commands'
import { redo, undo } from 'prosemirror-history'
import type { Node as DocNode } from 'prosemirror-model'
import type { Command, EditorState } from 'prosemirror-state'
import { addColumnAfter, addRowAfter, deleteColumn, deleteRow, deleteTable, isInTable } from 'prosemirror-tables'
import { EditorView } from 'prosemirror-view'
import 'prosemirror-view/style/prosemirror.css'
import { compressImage, limits, loadArticle, newTable, safeHref, saveArticle, schema, toRun } from './article-model'
import { insertBlock, isolated, linkDraft, startState, status, toggleHeading, updateLink, type LinkDraft } from './article-commands'
import labels from './editor.zh.json'
import './article-body.css'

const {marks,nodes}=schema

// Match on the whole line first so a phrase remains searchable across formatting changes.
function lineContent(line:DocNode,search?:RegExp) {
  const ranges=search ? Array.from(line.textContent.matchAll(search),match=>[match.index!,match.index!+match[0].length]) : []
  let offset=0, index=0
  return line.content.content.map((node,key)=>{
    const run=toRun(node)
    const end=offset+run.text.length
    const parts:ReactNode[]=[]
    let cursor=offset
    while (index<ranges.length && ranges[index][0]<end) {
      const [left,right]=ranges[index]
      if(left>cursor) parts.push(run.text.slice(cursor-offset,left-offset))
      parts.push(<mark key={index}>{run.text.slice(Math.max(cursor,left)-offset,Math.min(end,right)-offset)}</mark>)
      cursor=Math.min(right,end)
      if (right>end) break
      index++
    }
    if (cursor<end) parts.push(run.text.slice(cursor-offset))
    offset=end
    let body:ReactNode=parts
    if(run.bold) body=<strong>{body}</strong>
    if(run.italic) body=<em>{body}</em>
    if(run.underline) body=<u>{body}</u>
    if(run.href) body=<a href={run.href} target="_blank" rel="noopener noreferrer">{body}</a>
    return <Fragment key={key}>{body}</Fragment>
  })
}

export function ArticleBody({content,query}:{content:string;query:string}) {
  const doc=useMemo(()=>loadArticle(content),[content])
  const search=useMemo(()=>{
    const terms=query.trim().split(/\s+/).filter(Boolean).sort((a,b)=>b.length-a.length)
    return terms.length ? new RegExp(terms.map(term=>term.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|'),'giu') : undefined
  },[query])
  if (!doc) return <p role="alert">{labels.invalidContent}</p>
  return <div className="article-prose article-reader">
    {doc.content.content.map((block,key)=>{
      if(block.type===nodes.heading) return <h2 key={key}>{lineContent(block,search)}</h2>
      if(block.type===nodes.image) return <img key={key} src={block.attrs.src} alt={labels.picture}/>
      if(block.type===nodes.table) return <div key={key} className="article-grid-scroll">
        <table><tbody>{block.content.content.map((row,i)=><tr key={i}>
          {row.content.content.map((cell,j)=><td key={j}>{lineContent(cell.child(0),search)}</td>)}
        </tr>)}</tbody></table>
      </div>
      return <p key={key}>{lineContent(block,search)}</p>
    })}
  </div>
}

interface EditorProps {
  initial:string
  onChange:(value:string)=>void
  onBusyChange?:(busy:boolean)=>void
}
export function ArticleEditor({initial,onChange,onBusyChange}:EditorProps) {
  const [document]=useState(()=>loadArticle(initial))
  const panel=useRef<HTMLDivElement>(null)
  const view=useRef<EditorView|null>(null)
  const latest=useRef({onChange,onBusyChange})
  const picker=useRef<HTMLInputElement>(null)
  const [state,sync]=useState<EditorState>()
  const [message,notify]=useState('')
  const [link,editLink]=useState<LinkDraft>()
  const [working,wait]=useState(false)
  useLayoutEffect(()=>{latest.current={onChange,onBusyChange}},[onChange,onBusyChange])

  function command(fn:Command) {
    const current=view.current
    if (!current || !current.editable) return
    fn(current.state,current.dispatch,current)
    current.focus()
  }
  function startLink() {
    const current=view.current
    if (current?.editable) editLink(linkDraft(current.state))
  }
  function finishLink(remove=false) {
    if (!link) return
    command(isolated(updateLink(link,remove)))
    editLink(undefined)
  }
  function cancelLink() {
    editLink(undefined)
    view.current?.focus()
  }
  async function addImage(file:File) {
    const current=view.current
    if (!current || !current.editable || isInTable(current.state)) return
    notify('')
    current.setProps({editable:()=>false})
    latest.current.onBusyChange?.(true)
    wait(true)
    try {
      const src=await compressImage(file)
      if (!current.isDestroyed) isolated(insertBlock(nodes.image.create({src})))(current.state,current.dispatch)
    } catch(error) {
      if (!current.isDestroyed) notify(error instanceof Error && error.message===labels.largeImage ?
        labels.largeImage : labels.invalidImage)
    } finally {
      if (!current.isDestroyed) {
        current.setProps({editable:()=>true})
        wait(false)
        latest.current.onBusyChange?.(false)
        current.focus()
      }
    }
  }
  useLayoutEffect(()=>{
    if(!panel.current || !document) return
    const editor=new EditorView(panel.current,{
      state:startState(document,startLink),
      attributes:({doc})=>({class:'article-prose',role:'textbox','aria-multiline':'true','aria-label':labels.editor,
        'data-placeholder':doc.childCount===1 && !doc.child(0).content.size && doc.child(0).type===nodes.paragraph ?
          labels.placeholder : ''}),
      dispatchTransaction(transaction) {
        const next=editor.state.apply(transaction)
        editor.updateState(next)
        sync(next)
        if (transaction.docChanged) {
          editLink(undefined)
          latest.current.onChange(saveArticle(next.doc))
        }
      },
      handleDOMEvents:{
        paste(current,event) {
          // Avoid parsing untrusted clipboard HTML, including remote image URLs.
          event.preventDefault()
          if (!current.editable) return true
          const data=event.clipboardData
          const picture=data?.files[0]
          if(picture) void addImage(picture)
          else {
            const plain=data?.getData('text/plain').replace(/\r\n?/g,'\n').replace(/[\x00-\x08\x0b-\x1f\x7f]/g,'')
            if (plain) current.dispatch(current.state.tr.insertText(plain).scrollIntoView())
          }
          return true
        },
        drop(_current,event) { event.preventDefault();return true },
        click(_current,event) {
          if (event.target instanceof Element && event.target.closest('a')) event.preventDefault()
          return false
        },
      },
    })
    view.current=editor
    sync(editor.state)
    return ()=>{
      if(!editor.editable) latest.current.onBusyChange?.(false)
      editor.destroy()
      view.current=null
    }
  },[document])
  if (!document) return <p role="alert">{labels.invalidContent}</p>
  const active=state && status(state)
  const table=active?.table
  function tool(label:string,Icon:LucideIcon,apply:()=>void,options:{pressed?:boolean;disabled?:boolean;show?:boolean}={}) {
    return <button type="button" aria-label={label} title={label} aria-pressed={options.pressed}
      disabled={working || !!link || options.disabled} onMouseDown={event=>event.preventDefault()} onClick={apply}>
      <Icon/>{options.show && label}
    </button>
  }
  return <div className="article-editor" aria-busy={working}>
    <div className="article-controls">
      <div className="article-tools" role="group" aria-label={labels.toolbar}>
        {tool(labels.undo,Undo2,()=>command(undo),{disabled:!active?.undo})}
        {tool(labels.redo,Redo2,()=>command(redo),{disabled:!active?.redo})}
        <i/>
        {tool(labels.heading,Heading2,()=>command(toggleHeading),{pressed:active?.heading,disabled:!!table})}
        {tool(labels.bold,Bold,()=>command(toggleMark(marks.bold)),{pressed:active?.bold})}
        {tool(labels.italic,Italic,()=>command(toggleMark(marks.italic)),{pressed:active?.italic})}
        {tool(labels.underline,Underline,()=>command(toggleMark(marks.underline)),{pressed:active?.underline})}
        <i/>
        {tool(labels.link,Link2,startLink,{disabled:!active?.isText})}
        {tool(labels.image,ImagePlus,()=>picker.current?.click(),{disabled:!!table})}
        {tool(labels.table,Table2,()=>command(isolated(insertBlock(newTable()))),{disabled:!!table})}
        <input ref={picker} hidden type="file" accept="image/jpeg,image/png,image/webp" aria-label={labels.image}
          onChange={event=>{
            const file=event.target.files?.[0]
            event.target.value=''
            if(file) void addImage(file)
          }}/>
      </div>
      {table && <div className="article-tools article-cells">
        {tool(labels.rowAfter,Rows3,()=>command(isolated(addRowAfter)),{show:true,disabled:table.map.height>=limits.rows})}
        {tool(labels.columnAfter,Columns3,()=>command(isolated(addColumnAfter)),{show:true,disabled:table.map.width>=limits.columns})}
        {tool(labels.removeRow,Minus,()=>command(isolated(deleteRow)),{show:true,disabled:table.bottom-table.top===table.map.height})}
        {tool(labels.removeColumn,Minus,()=>command(isolated(deleteColumn)),{show:true,disabled:table.right-table.left===table.map.width})}
        {tool(labels.removeTable,Trash2,()=>command(isolated(deleteTable)),{show:true})}
      </div>}
      {link && <div className="article-link" onKeyDown={event=>{
        if (event.nativeEvent.isComposing) return
        if (event.key==='Escape') {event.preventDefault();event.stopPropagation();cancelLink()}
        if (event.key==='Enter') {event.preventDefault();if (safeHref(link.href)) finishLink()}
      }}>
        <input aria-label={labels.linkLabel} placeholder={labels.linkLabel} value={link.text} autoFocus={!link.text}
          onChange={event=>editLink({...link,text:event.target.value})}/>
        <input aria-label={labels.url} placeholder={labels.linkPlaceholder} value={link.href} autoFocus={!!link.text}
          maxLength={limits.href} onChange={event=>editLink({...link,href:event.target.value})}/>
        <button type="button" className="primary" disabled={!safeHref(link.href)} onClick={()=>finishLink()}>{labels.apply}</button>
        {link.existing && <button type="button" aria-label={labels.unlink} title={labels.unlink} onClick={()=>finishLink(true)}>
          <Unlink/>
        </button>}
        <button type="button" onClick={cancelLink}>{labels.cancel}</button>
      </div>}
      {working && <p role="status">{labels.working}</p>}
      {message && <p role="alert">{message}</p>}
    </div>
    <div className="article-sheet" ref={panel}/>
  </div>
}
