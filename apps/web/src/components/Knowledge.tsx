import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, BookOpenText, Check, ChevronRight, FileText, Folder as FolderIcon, FolderOpen, FolderPlus, LibraryBig, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import type { Article, ArticleSummary, Folder, KnowledgeIndex, KnowledgeHit } from '@client'
import { ApiError, ErrorCode } from '@client'
import { zh } from '@staff/zh'
import { useAction, useOperations, useQuery } from '../operations'
import { ArticleBody, ArticleEditor } from './ArticleBody'
import t from './knowledge.zh.json'
import './knowledge.css'

const limits={folder:48,title:120,query:80,bytes:2_800_000,debounce:220}
const fresh=JSON.stringify([{type:'paragraph', children:[]}])
const blank={folders:[],articles:[]}
const formatter=new Intl.DateTimeFormat(zh.locale,{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',timeZone:zh.calendarZone})
const timeOf=(row:ArticleSummary)=>formatter.format(new Date(row.updatedAt))
const confirmDelete=(name:string)=>window.confirm(t.deletePrompt.replace('{name}',()=>name))

function buildTree({folders,articles}:KnowledgeIndex) {
  const byID=new Map(folders.map(f=>[f.id,f]))
  function lineage(id:string) {
    const parents:Folder[]=[]
    const seen=new Set<string>()
    for(let entry=byID.get(id);entry && !seen.has(entry.id);entry=byID.get(entry.parentId)){
      parents.unshift(entry)
      seen.add(entry.id)
    }
    return parents
  }
  const trail=(id:string)=>lineage(id).map(f=>f.name).join(t.trail)||t.root
  const list=folders.map(f=>({...f,parents:lineage(f.id),path:trail(f.id)}))
    .sort((a,b)=>a.path.localeCompare(b.path,zh.locale))
  const count=new Map<string,number>()
  const paths=new Map<string,Set<string>>()
  for(const record of articles){
    const ids=new Set(lineage(record.folderId).map(f=>f.id))
    paths.set(record.id,ids)
    for(const id of ids) count.set(id,(count.get(id)??0)+1)
  }
  return {byID,list,trail,count,paths}
}
function markText(text:string,query:string){
  if (!query) return text
  const terms=query.split(/\s+/).map(word=>word.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).sort((a,b)=>b.length-a.length)
  return text.split(new RegExp('('+terms.join('|')+')','giu')).map((part,i)=>i%2?<mark key={i}>{part}</mark>:part)
}
function useGuard(dirty:boolean){
  useEffect(()=>{
    if(!dirty)return
    const leave=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=true}
    const navigate=(event:MouseEvent)=>{
      if(event.target instanceof Element && event.target.closest('aside button,main>header button') && !window.confirm(t.discard)){
        event.preventDefault()
        event.stopPropagation()
      }
    }
    window.addEventListener('beforeunload',leave)
    document.addEventListener('click',navigate,true)
    return ()=>{window.removeEventListener('beforeunload',leave);document.removeEventListener('click',navigate,true)}
  },[dirty])
}

export function Knowledge({admin}:{admin:boolean}) {
  const {api}=useOperations()
  const index=useQuery(api.knowledge)
  const library=index.data??blank
  const tree=useMemo(()=>buildTree(library),[library])
  const [folder,pick]=useState('')
  const [term,type]=useState('')
  const [query,search]=useState('')
  const [article,read]=useState('')
  const [draft,write]=useState<Article>()
  const [editing,edit]=useState<Folder>()
  const [modified,dirty]=useState(false)
  const [processing,wait]=useState(false)
  const [saved,announce]=useState(false)
  const dialog=useRef<HTMLDialogElement>(null)
  const reader=useRef<HTMLDivElement>(null)
  const active=tree.byID.get(folder)
  const {run,disabled,busy,error,setError}=useAction()
  const results=useQuery(()=>query ? api.searchKnowledge(query):Promise.resolve({hits:[] as KnowledgeHit[]}),query)
  const detail=useQuery(()=>article ? api.article(article):Promise.resolve(undefined),article)
  const selected=detail.data
  const hits=results.data?.hits??[]
  const shown=query ? hits : library.articles.filter(row=>!active||tree.paths.get(row.id)?.has(folder))
  const working=!!draft
  useGuard(working && modified)
  useEffect(()=>{
    const timer=window.setTimeout(()=>search(term.trim()),term.trim()?limits.debounce:0)
    return ()=>window.clearTimeout(timer)
  },[term])
  useEffect(()=>{
    if(editing)dialog.current?.showModal()
  },[!!editing])
  useEffect(()=>{
    if(!working && selected && query) reader.current?.querySelector('mark')?.scrollIntoView({block:'center'})
  },[selected,working,query])
  function reset(){
    write(undefined);dirty(false);setError('');wait(false);announce(false)
  }
  function open(id:string){
    reset()
    read(id)
    window.scrollTo({top:0})
  }
  function choose(id:string) {
    pick(id);search('');type('');open('')
  }
  function start(input?:Article) {
    reset()
    write(input??{id:'',title:'',folderId:active?.id??'',content:fresh,version:0,updatedAt:'',updatedBy:''})
    window.scrollTo({top:0})
  }
  function update(patch:Partial<Article>){
    write(old=>old&&({...old,...patch}));dirty(true);setError('')
  }
  const tooBig=useMemo(()=>draft && new TextEncoder().encode(draft.content).length>limits.bytes,[draft?.content])
  const canSave=draft?.title.trim() && !disabled && !processing && !tooBig && modified
  const feedback=(problem:unknown,conflict:string)=>{
    if(problem instanceof ApiError && problem.code===ErrorCode.InvalidStatus){setError(conflict);return}
    throw problem
  }
  function saveArticle(){
    if(!draft||!canSave)return
    const {id,title,folderId,version,content}=draft
    const input={title:title.trim(),folderId,version,content}
    void run(async()=>{
      try{return await (id?api.updateArticle(id,input):api.createArticle(input))}
      catch(err){feedback(err,t.conflict)}
    },doc=>{
      if(!doc)return
      index.reload();results.reload()
      if(article===doc.id)detail.reload()
      pick(doc.folderId);open(doc.id);announce(true)
    })
  }
  function saveFolder(){
    if(!editing?.name.trim()) return
    const {id,name,parentId,version}=editing
    const input={name:name.trim(),parentId,version}
    void run(async()=>{
      try{return await (id?api.updateFolder(id,input):api.createFolder(input))}
      catch(err){feedback(err,t.folderConflict)}
    },row=>{if(row){edit(undefined);index.reload();choose(row.id)}})
  }
  function options(exclude?:string) {
    return <>
      <option value="">{t.root}</option>
      {tree.list.filter(f=>!exclude||!f.parents.some(p=>p.id===exclude)).map(f=>
        <option key={f.id} value={f.id}>{f.path}</option>)}
    </>
  }
  const failure=(message:string|undefined,retry?:()=>void)=>message &&
    <div className="kb-alert" role="alert">{message}{retry&&<button className="link" onClick={retry}>{t.retry}</button>}</div>
  if(index.error&&!draft)return <div>{failure(index.error,index.reload)}</div>
  if(!index.data && !draft)return <p role="status">{t.loading}</p>
  if(draft)return <div className="kb kb-writing" onKeyDown={e=>{
      if(!e.nativeEvent.isComposing && (e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='s'){e.preventDefault();saveArticle()}
    }}>
    <div className="kb-buttons">
      <label><FolderIcon/>{t.place}<select value={draft.folderId} disabled={busy} onChange={e=>update({folderId:e.target.value})}>{options()}</select></label>
      <div className="actions">
        {modified&&<small>{t.edited}</small>}
        <button disabled={busy} onClick={()=>{if(!modified||window.confirm(t.discard))reset()}}>{t.cancel}</button>
        <button className="primary" disabled={!canSave} onClick={saveArticle}><Check/>{t.save}</button>
      </div>
    </div>
    {failure(tooBig?t.large:error)}
    <div className="kb-paper" inert={busy}>
      <input className="kb-title" autoFocus={!draft.id} aria-label={t.title} maxLength={limits.title} value={draft.title}
        placeholder={t.title} onChange={e=>update({title:e.target.value})}/>
      <ArticleEditor initial={draft.content} onChange={content=>update({content})} onBusyChange={wait}/>
    </div>
  </div>
  if(article) return <div className="kb">
    <div className="kb-buttons">
      <button onClick={()=>open('')} disabled={busy}><ArrowLeft/>{t.back}</button>
      {admin && selected && <div className="actions">
        {saved&&<small role="status"><Check/>{t.saved}</small>}
        <button aria-label={t.remove} title={t.remove} disabled={disabled} onClick={()=>{
          if(confirmDelete(selected.title))void run(()=>api.deleteArticle(selected.id,selected.version),()=>{
            index.reload();results.reload();open('')
          })
        }}><Trash2/></button>
        <button className="primary" disabled={disabled||detail.loading} onClick={()=>start(selected)}><Pencil/>{t.edit}</button>
      </div>}
    </div>
    {failure(detail.error,detail.reload)}{failure(error)}
    {detail.loading?<p role="status">{t.loading}</p>:selected&&<article ref={reader} className="kb-paper">
      <small><FolderOpen/>{tree.trail(selected.folderId)}</small>
      <h2>{markText(selected.title,query)}</h2>
      <p>{selected.updatedBy}{t.separator}{t.update} {timeOf(selected)}</p>
      <ArticleBody content={selected.content} query={query}/>
    </article>}
  </div>
  const pending=query!==term.trim()||!!query&&results.loading
  const nonempty=editing?.id && (tree.count.has(editing.id)||tree.list.some(f=>f.parentId===editing.id))
  return <div className="kb">
    <div className="kb-buttons">
      <label className="input-row kb-search"><Search/>
        <input aria-label={t.find} type="search" maxLength={limits.query} value={term} placeholder={t.placeholder} title={t.clearHint}
          onChange={e=>type(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)search(term.trim())}}/>
        {term&&<button aria-label={t.clear} onClick={()=>{type('');search('')}}><X/></button>}
      </label>
      {admin&&<div className="actions">
        <button disabled={disabled} onClick={()=>{setError('');edit({id:'',name:'',parentId:active?.id??'',version:0})}}><FolderPlus/>{t.addFolder}</button>
        <button className="primary" disabled={disabled} onClick={()=>start()}><Plus/>{t.add}</button>
      </div>}
    </div>
    <section className="kb-library">
      <div className="kb-tree">
        <button className={!query&&!active?'kb-on':''} onClick={()=>choose('')}><LibraryBig/>{t.all}<small>{library.articles.length}</small></button>
        <h3>{t.folders}</h3>
        {tree.list.map(f=>{
          const current=!query&&folder===f.id
          return <div className={'kb-branch'+(current?' kb-on':'')} key={f.id}>
            <button title={f.path} onClick={()=>choose(f.id)} style={{paddingLeft:12+Math.min(5,f.parents.length-1)*14}}>
              {current?<FolderOpen/>:<FolderIcon/>}<span>{f.name}</span><small>{tree.count.get(f.id)??0}</small>
            </button>
            {admin&&<button className="kb-pencil" disabled={disabled} aria-label={t.move+f.name} title={t.move}
              onClick={()=>{setError('');edit(f)}}><Pencil/></button>}
          </div>
        })}
      </div>
      <div className="kb-list">
        <div className="kb-label">
          <h2>{query?t.matches:active?.name??t.all}</h2>
          {!pending&&<span>{shown.length} {t.count}</span>}
          {!query&&shown.length>0&&<small>{t.sort}</small>}
        </div>
        {query&&failure(results.error,results.reload)}
        {pending?<p role="status">{t.loading}</p>:shown.length===0 && !results.error?
          <div className="kb-empty"><BookOpenText/><h3>{query?t.miss:t.empty}</h3><p>{query?t.again:admin?t.emptyAdmin:t.emptySales}</p></div>:
          shown.map(row=><button key={row.id} className="kb-result" onClick={()=>open(row.id)}>
            <FileText/><div>
              <b>{markText(row.title,query)}</b>
              {query&&<p>{markText((row as KnowledgeHit).snippet,query)}</p>}
              <small>{tree.trail(row.folderId)}{t.separator}{row.updatedBy}{t.separator}{timeOf(row)}</small>
            </div><ChevronRight/>
          </button>)}
      </div>
    </section>
    {editing&&<dialog className="kb-dialog" ref={dialog} onCancel={event=>{event.preventDefault();if(!busy)edit(undefined)}}>
      <form onSubmit={event=>{event.preventDefault();saveFolder()}}>
        <h2>{editing.id?t.editFolder:t.addFolder}</h2>
        <label>{t.folderName}<input autoFocus required maxLength={limits.folder} placeholder={t.folderHint}
          value={editing.name} onChange={e=>edit({...editing,name:e.target.value})}/></label>
        <label>{t.parent}<select value={editing.parentId} onChange={e=>edit({...editing,parentId:e.target.value})}>{options(editing.id)}</select></label>
        {nonempty&&<p>{t.nonEmpty}</p>}
        {failure(error)}
        <div className="actions">
          {editing.id&&<button className="kb-danger" type="button" disabled={disabled||!!nonempty} aria-label={t.removeFolder} title={t.removeFolder}
            onClick={()=>{if(confirmDelete(editing.name))void run(()=>api.deleteFolder(editing.id,editing.version),()=>{
              edit(undefined);index.reload();choose(editing.parentId)
            })}}><Trash2/></button>}
          <button type="button" disabled={busy} onClick={()=>edit(undefined)}>{t.cancel}</button>
          <button className="primary" disabled={disabled||!editing.name.trim()}>{t.saveFolder}</button>
        </div>
      </form>
    </dialog>}
  </div>
}
