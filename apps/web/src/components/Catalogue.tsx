import { useEffect, useMemo, useState } from 'react'
import { Coffee, Pencil, Plus, Search, Shapes, SlidersHorizontal, PackageOpen } from 'lucide-react'
import { money, type BeanDetail, type Product } from '@client'
import { CATALOG } from '@staff/config'
import { categoryIdOf, filterGroups, finiteStock, matchFilters, specTitle, toggleFilter, type AttributeFilters } from '@staff/catalog'
import { AttributeFilterPanel } from './AttributeChoices'
import { CategoryManager } from './Categories'
import { zh } from '@staff/zh'
import { useOperations, useAction, useQuery } from '../operations'
import { productImage } from '../attachments'
import { productArt } from '../productArt'
import { QueryNotice } from './Common'
import { BeanEditor, SpecEditor, StockEditor } from './Inventory'
import './catalog-density.css'

export function ProductPhoto({imageId}: {imageId: string}) {
  const {api}=useOperations()
  const [image,setImage]=useState(productArt.get(imageId))
  useEffect(()=>{
    const artwork=productArt.get(imageId)
    setImage(artwork)
    if (artwork || !imageId) return
    let live=true, url=''
    productImage(api, imageId).then(file=>{
      if (!live) return
      url=URL.createObjectURL(file)
      setImage(url)
    }).catch(()=>{ /* Use the neutral fallback for inaccessible attachments. */ })
    return ()=>{ live=false; if(url) URL.revokeObjectURL(url) }
  },[imageId,api])
  return <div className="photo">{image?<img src={image} alt="" referrerPolicy="no-referrer" onError={()=>setImage(undefined)}/>:<Coffee/>}</div>
}
const Editor = { Bean:0, Spec:1, Stock:2, Categories:3 } as const
type Edit = { type:typeof Editor.Bean; detail?: BeanDetail }
  | {type:typeof Editor.Spec; detail: BeanDetail; previous?: Product}
  | {type:typeof Editor.Stock; item: Product}
  | {type:typeof Editor.Categories}

function searchTerms(row: BeanDetail) {
  const b=row.bean
  return [b.name,b.category,b.origin,b.roast,b.flavor,b.description,...(b.tags ?? []),
    ...(b.attributes ?? []).flatMap(a=>[a.name,a.value]),...row.skus.flatMap(s=>[s.id,s.specName,s.specCode])]
    .join(' ').toLowerCase()
}

export function Catalogue({ admin }: { admin: boolean }) {
  const {api}=useOperations()
  const query=useQuery(api.catalog)
  const types=useQuery(api.categories)
  const task=useAction()
  const [edit,setEdit]=useState<Edit>()
  const [search,setSearch]=useState('')
  const [visibility,setVisibility]=useState<boolean>()
  const [category,setCategory]=useState('')
  const [selected,setSelected]=useState<AttributeFilters>(new Map())
  const beans=query.data ?? []
  const categories=types.data ?? []
  const names=new Map(categories.map(entry=>[entry.id,entry.name]))
  const filter=names.has(category)?category:''
  const activeCategory=categories.find(c=>c.id===filter)
  const groups=useMemo(()=>filterGroups(activeCategory,beans.map(row=>row.bean)),[activeCategory,beans])
  const target=search.trim().toLowerCase()
  const filtered=beans.filter(row=>(!filter || categoryIdOf(row.bean)===filter) &&
    (visibility===undefined||row.visible===visibility) &&
    matchFilters(row.bean,activeCategory,selected) &&
    (searchTerms(row).includes(target) || names.get(categoryIdOf(row.bean))?.toLowerCase().includes(target)))
  const listed=beans.filter(row=>row.visible).length
  const others=beans.flatMap(row=>row.skus)
  const stock=finiteStock(others)
  const stats = [{label:zh.listedCount,value:listed}, ...(admin?[{label:zh.draftCount,value:beans.length-listed}]:[]),
    {label:zh.skuCount,value:others.length},
    ...(stock!==undefined?[{label:zh.skuStockCount,value:stock+zh.pieces}]:[])]
  const update=(row: BeanDetail) => {
    const version=row.bean.version
    if (admin && version) void task.run(()=>api.publish(row.id,{version, visible:!row.visible}),query.reload)
  }
  const close=()=>setEdit(undefined)
  const chooseCategory=(id:string)=>{setCategory(id);setSelected(new Map())}
  const clear=()=>{setVisibility(undefined);setSearch('');chooseCategory('')}
  const onSave=()=>{close();clear();query.reload()}
  const categorySaved=()=>{setSelected(new Map());types.reload();query.reload()}
  const busy=query.loading||types.loading||!query.data||!types.data
  return (
    <>
      {query.data && <div className="stats catalog-stats">{stats.map(item=><section key={item.label}>
        <span>{item.label}</span><strong>{item.value}</strong>
      </section>)}</div>}
      <div className="row tools catalogue-tools">
        <div className="actions">
          <label className="input-row search">
            <Search/><input type="search" aria-label={zh.beanSearch} placeholder={zh.beanSearch}
              value={search} onChange={e=>setSearch(e.target.value)}/>
          </label>
          <select value={filter} aria-label={zh.categoryFilter} onChange={e=>chooseCategory(e.target.value)}>
            <option value="">{zh.allCategories}</option>
            {categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          {admin && <div className="segments">{[undefined,true,false].map((flag,index)=>
            <button key={index} aria-pressed={visibility===flag} onClick={()=>setVisibility(flag)}>
              {[zh.all,zh.published,zh.hidden][index]}
            </button>)}</div>}
        </div>
        {admin && <div className="actions create-actions">
          <button disabled={busy} onClick={()=>setEdit({type:Editor.Categories})}><Shapes/>{zh.manageCategories}</button>
          <button disabled={busy} className="primary" onClick={()=>setEdit({type:Editor.Bean})}><Plus/>{zh.newBean}</button>
        </div>}
      </div>
      <AttributeFilterPanel groups={groups} selected={selected} clear={clear}
        toggle={(name,value)=>setSelected(previous=>toggleFilter(previous,name,value))}/>
      <QueryNotice {...types}/>
      <QueryNotice {...query}/>
      {task.error && <p role="alert">{task.error}</p>}
      {!filtered.length && query.data && <div className="card empty"><PackageOpen/>{zh.noBeans}</div>}
      <div className="catalog-grid">
        {filtered.map(row=>{
          const bean=row.bean
          const kind=names.get(categoryIdOf(bean)) ?? bean.category
          const legacy=categoryIdOf(bean)===CATALOG.coffee && bean.category!==kind ? bean.category : ''
          const custom=bean.attributes?.length ? bean.attributes.map(field=>field.name+zh.keyValueSeparator+field.value)
            : [bean.origin,bean.roast,bean.flavor].filter(Boolean)
          return <article key={row.id} className="bean-card card">
            <div className="product">
              <ProductPhoto imageId={bean.mainImage}/>
              <div>
                <div className="actions">
                  <span className={'badge '+(row.visible?'positive':'closed')}>{row.visible?zh.published:zh.hidden}</span>
                  <span className="kind">{[kind,legacy].filter(Boolean).join(zh.separator)}</span>
                </div>
                <h2>{bean.name}</h2>
                {bean.description && <p className="product-description">{bean.description}</p>}
                {!!custom.length && <p>{custom.join(zh.separator)}</p>}
                {!!bean.tags?.length && <div className="tags">{bean.tags.map(tag=><span key={tag}>{tag}</span>)}</div>}
              </div>
            </div>
            {!row.skus.length && <p className="footnote">{zh.createSpecFirst}</p>}
            {row.skus.map(sku=><div key={sku.id} className="sku">
              <span>{specTitle(sku)}</span>
              <b>{money(sku.priceFen)}</b>
              {!sku.unlimited && (sku.available===0 ? <span className="badge loss">{zh.soldOut}</span>
                : <span>{zh.stock} <b>{sku.available}</b> {zh.pieces}</span>)}
              {admin && <div className="actions">
                <button className="link" aria-label={zh.editSpec} title={zh.editSpec}
                  onClick={()=>setEdit({type:Editor.Spec,detail:row,previous:sku})}><Pencil/>{zh.editSpec}</button>
                {!sku.unlimited && <button className="link" aria-label={zh.stockAdjustment} title={zh.stockAdjustment}
                  onClick={()=>setEdit({type:Editor.Stock,item:sku})}>
                  <SlidersHorizontal/>{zh.stockAdjustment}</button>}
              </div>}
            </div>)}
            {admin && <div className="actions bean-actions">
              <button className="link" disabled={busy} onClick={()=>setEdit({type:Editor.Bean,detail:row})}>{zh.editBean}</button>
              <button className="link" disabled={busy} onClick={()=>setEdit({type:Editor.Spec,detail:row})}><Plus/>{zh.addSpec}</button>
              <button className={row.visible?'':'primary'} onClick={()=>update(row)}
                disabled={!row.skus.length || task.disabled || query.loading || !row.bean.version}>
                {row.visible?zh.unlist:zh.publish}
              </button>
            </div>}
          </article>
        })}
      </div>
      {admin && edit?.type===Editor.Categories && <CategoryManager categories={categories}
        used={new Set(beans.map(row=>categoryIdOf(row.bean)))} close={close} onSave={categorySaved}/>}
      {admin && edit?.type===Editor.Bean && <BeanEditor initial={edit.detail} categories={categories} products={others}
        defaultCategory={filter} close={close} onSave={onSave}/>}
      {admin && edit?.type===Editor.Spec && <SpecEditor detail={edit.detail} products={others} previous={edit.previous}
        close={close} onSave={onSave}/>}
      {admin && edit?.type===Editor.Stock && <StockEditor item={others.find(p=>p.id===edit.item.id) ?? edit.item}
        close={close} onSave={query.reload}/>}
    </>
  )
}
