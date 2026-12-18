import { useEffect, useState } from 'react'
import { Coffee, Plus, Search, SlidersHorizontal, PackageOpen } from 'lucide-react'
import { money, type BeanDetail, type Product } from '@client'
import { zh } from '@staff/zh'
import { useOperations, useAction, useQuery } from '../operations'
import { productImage } from '../attachments'
import { QueryNotice } from './Common'
import { BeanEditor, SpecEditor, StockEditor } from './Inventory'
import sun from '../assets/sun.svg'
import gold from '../assets/gold.svg'
import mist from '../assets/mist.svg'
import pine from '../assets/pine.svg'

const images = new Map(Object.entries({sun, gold, mist, pine}))
export function ProductPhoto({imageId}: {imageId: string}) {
  const {api}=useOperations()
  const [image,setImage]=useState(images.get(imageId))
  useEffect(()=>{
    const builtIn=images.get(imageId)
    setImage(builtIn)
    if (builtIn || !imageId) return
    let live=true, url=''
    productImage(api, imageId).then(file=>{
      if (!live) return
      url=URL.createObjectURL(file)
      setImage(url)
    }).catch(()=>{ /* Use the neutral fallback for inaccessible attachments. */ })
    return ()=>{ live=false; if(url) URL.revokeObjectURL(url) }
  },[imageId,api])
  return <div className="photo">{image?<img src={image} alt="" />:<Coffee/>}</div>
}
const Editor = { Bean:0, Spec:1, Stock:2 } as const
type Edit = { type:typeof Editor.Bean; detail?: BeanDetail } | {type:typeof Editor.Spec; detail: BeanDetail}
  | {type:typeof Editor.Stock; item: Product}

export function Catalogue({ admin }: { admin: boolean }) {
  const {api}=useOperations()
  const query=useQuery(api.catalog)
  const task=useAction()
  const [edit,setEdit]=useState<Edit>()
  const [search,setSearch]=useState('')
  const [visibility,setVisibility]=useState<boolean>()
  const beans=query.data ?? []
  const filtered=beans.filter(row=>(visibility===undefined||row.visible===visibility) &&
    [row.bean.name,row.bean.origin,...row.skus.map(sku=>sku.id)].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
  const listed=beans.filter(row=>row.visible).length
  const others=beans.flatMap(row=>row.skus)
  const stats = [{label:zh.listedCount,value:listed}, ...(admin?[{label:zh.draftCount,value:beans.length-listed}]:[]),
    {label:zh.skuCount,value:others.length},{label:zh.stock,value:others.reduce((sum,row)=>sum+row.available,0)+zh.bag}]
  const update=(row: BeanDetail) => {
    const version=row.bean.version
    if (admin && version) void task.run(()=>api.publish(row.id,{version, visible:!row.visible}),query.reload)
  }
  const close=()=>setEdit(undefined)
  const onSave=()=>{close();setVisibility(undefined);setSearch('');query.reload()}
  return (
    <>
      {query.data && <div className="stats">{stats.map(item=><section key={item.label}>
        <span>{item.label}</span><strong>{item.value}</strong>
      </section>)}</div>}
      <div className="row tools catalogue-tools">
        <div className="actions">
          <label className="input-row search">
            <Search/><input type="search" aria-label={zh.beanSearch} placeholder={zh.beanSearch}
              value={search} onChange={e=>setSearch(e.target.value)}/>
          </label>
          {admin && <div className="segments">{[undefined,true,false].map((flag,index)=>
            <button key={index} aria-pressed={visibility===flag} onClick={()=>setVisibility(flag)}>
              {[zh.all,zh.published,zh.hidden][index]}
            </button>)}</div>}
        </div>
        {admin && <button className="primary" onClick={()=>setEdit({type:Editor.Bean})}><Plus/>{zh.newBean}</button>}
      </div>
      <QueryNotice {...query}/>
      {task.error && <p role="alert">{task.error}</p>}
      {!filtered.length && query.data && <div className="card empty"><PackageOpen/>{zh.noBeans}</div>}
      <div className="catalog-grid">
        {filtered.map(row=><article key={row.id} className="bean-card card">
          <div className="product">
            <ProductPhoto imageId={row.bean.mainImage}/>
            <div>
              <span className={'badge '+(row.visible?'positive':'closed')}>{row.visible?zh.published:zh.hidden}</span>
              <h2>{row.bean.name}</h2>
              <p>{[row.bean.origin,row.bean.category,row.bean.roast].join(zh.separator)}</p>
              <p>{row.bean.flavor}</p>
            </div>
          </div>
          {!row.skus.length && <p className="footnote">{zh.createSpecFirst}</p>}
          {row.skus.map(sku=><div key={sku.id} className="sku">
            <span>{sku.weightGrams}{zh.weight}<small>{sku.id}</small></span>
            <b>{money(sku.priceFen)}</b>
            <span>{zh.stock} <b>{sku.available}</b> {zh.bag}</span>
            {admin && <button className="link" onClick={()=>setEdit({type:Editor.Stock,item:sku})}><SlidersHorizontal/>{zh.stockAdjustment}</button>}
          </div>)}
          {admin && <div className="actions bean-actions">
            <button className="link" onClick={()=>setEdit({type:Editor.Bean,detail:row})}>{zh.editBean}</button>
            <button className="link" onClick={()=>setEdit({type:Editor.Spec,detail:row})}><Plus/>{zh.addSpec}</button>
            <button className={row.visible?'':'primary'} onClick={()=>update(row)}
              disabled={!row.skus.length || task.disabled || query.loading || !row.bean.version}>
              {row.visible?zh.unlist:zh.publish}
            </button>
          </div>}
        </article>)}
      </div>
      {admin && edit?.type===Editor.Bean && <BeanEditor initial={edit.detail} close={close} onSave={onSave}/>}
      {admin && edit?.type===Editor.Spec && <SpecEditor detail={edit.detail} products={others} close={close} onSave={onSave}/>}
      {admin && edit?.type===Editor.Stock && <StockEditor item={others.find(p=>p.id===edit.item.id) ?? edit.item}
        close={close} onSave={query.reload}/>}
    </>
  )
}
