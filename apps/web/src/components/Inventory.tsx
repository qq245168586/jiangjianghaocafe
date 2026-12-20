import { stockKey } from '../browserCrypto'
import { useRef, useState } from 'react'
import { Check, Plus, X } from 'lucide-react'
import { ApiError, ErrorCode, UploadKind, type Bean, type BeanDetail, type Product, type ProductCategory } from '@client'
import { zh } from '@staff/zh'
import { CATALOG, MAX_BAGS, PERIOD } from '@staff/config'
import { attributesFor, categoryIdOf, fieldsForCategory, newSpecDraft, optionFor, parseList, selectedAttributes,
  specTitle, toBean, validList, type CategoryFields } from '@staff/catalog'
import { periodDays } from '@staff/summary'
import { shortTime } from '@staff/model'
import { useAction, useOperations, useQuery } from '../operations'
import { Sheet, UploadButton, QueryNotice } from './Common'
import { SpecificationFields, validatedSpec } from './Specification'
import { AttributeChoices } from './AttributeChoices'

interface EditorProps { close: () => void; onSave: () => void }
interface BeanEditorProps extends EditorProps {
  initial?: BeanDetail
  categories: ProductCategory[]
  products: Product[]
  defaultCategory: string
}
const blankBean: Bean = {name:'', origin:'', category:'', roast:'', flavor:'', mainImage:''}
export function BeanEditor({initial, categories, products, defaultCategory, close, onSave}: BeanEditorProps) {
  const {api}=useOperations()
  const [bean,setBean]=useState(initial?.bean ?? blankBean)
  const [categoryId,setCategoryId]=useState(initial ? categoryIdOf(initial.bean) : defaultCategory || CATALOG.coffee)
  const category=categories.find(row=>row.id===categoryId)
  const [attributes,setAttributes]=useState(()=>category ? attributesFor(bean,category) : bean.attributes ?? [])
  const [tagText,setTagText]=useState((bean.tags ?? []).join(zh.fieldDivider))
  const drafts=useRef(new Map<string,CategoryFields>())
  const tags=parseList(tagText)
  const [spec,setSpec]=useState(()=>newSpecDraft())
  const [code]=useState(stockKey)
  const [uploading,setUploading]=useState(false)
  const task=useAction()
  function changeCategory(id:string) {
    const selected=categories.find(c=>c.id===id)
    if (!selected) return
    drafts.current.set(categoryId,{attributes,tagText})
    const fields=fieldsForCategory(drafts.current,selected,bean)
    setCategoryId(id)
    setAttributes(fields.attributes)
    setTagText(fields.tagText)
    task.setError('')
  }
  function toggleTag(tag:string) {
    setTagText((tags.includes(tag) ? tags.filter(t=>t!==tag) : [...tags,tag]).join(zh.fieldDivider))
  }
  function save() {
    if (!category) return task.setError(zh.categoryMissing)
    if (!bean.name.trim()) return task.setError(zh.requiredName)
    if (!validList(tags)) return task.setError(zh.invalidList)
    if (!selectedAttributes(attributes)) return task.setError(zh.invalidAttributes)
    const input=toBean(bean,category,attributes,tags)
    if (initial) {
      void task.run(()=>api.updateBean(initial.id,input),onSave)
    } else {
      const initialSpec=validatedSpec(spec,code,products,[])
      if (typeof initialSpec==='string') return task.setError(initialSpec)
      void task.run(()=>api.createBean({...input,initialSpec}),onSave)
    }
  }
  return (
    <Sheet title={initial?zh.editBean:zh.newBean} close={close} busy={task.busy || uploading}>
      <form className="product-editor" onSubmit={e=>{e.preventDefault();save()}}>
        <fieldset disabled={task.busy}>
          <div className="product-fields">
            <label>{zh.category}
              <select aria-label={zh.category} value={categoryId} required onChange={e=>changeCategory(e.target.value)}>
                {!category && <option value="">{zh.selectCategory}</option>}
                {categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label>{zh.beanName}
              <input value={bean.name} required maxLength={CATALOG.nameLimit} autoComplete="off"
                onChange={e=>setBean({...bean,name:e.target.value})}/>
            </label>
          </div>
          <label>{zh.productDescription}
            <textarea maxLength={CATALOG.descriptionLimit} placeholder={zh.productDetailsHint} rows={3}
              value={bean.description ?? ''} onChange={e=>setBean({...bean,description:e.target.value})}/>
          </label>
          {!initial && <section className="spec-panel">
            <h3>{zh.firstSpec}</h3>
            <SpecificationFields draft={spec} change={setSpec} existing={false}/>
            <p>{zh.addSpecHint}</p>
          </section>}
          <section className="product-attributes">
            <div className="row">
              <h3>{zh.productAttributes}</h3>
              <button type="button" className="link" disabled={attributes.length>=CATALOG.fieldLimit}
                onClick={()=>setAttributes([...attributes,{name:'',value:''}])}><Plus/>{zh.addAttribute}</button>
            </div>
            {attributes.map((attr,i)=>{
              const change=(value:string)=>setAttributes(rows=>rows.map((a,j)=>j===i?{...a,value}:a))
              return <div className="attribute-entry" key={i}>
                <div className="attribute-fields">
                  <input aria-label={zh.attributeName} placeholder={zh.attributeName} value={attr.name} maxLength={CATALOG.nameLimit}
                    onChange={e=>setAttributes(attributes.map((a,j)=>j===i?{...a,name:e.target.value}:a))}/>
                  <input aria-label={attr.name || zh.attributeValue} placeholder={zh.attributeValue} value={attr.value} maxLength={CATALOG.valueLimit}
                    onChange={e=>change(e.target.value)}/>
                  <button type="button" aria-label={zh.removeAttribute} onClick={()=>setAttributes(attributes.filter((_,j)=>i!==j))}><X/></button>
                </div>
                <AttributeChoices group={optionFor(category,attr.name)} value={attr.value} change={change}/>
              </div>
            })}
          </section>
          <div>
            <label>{zh.productTags}
              <input value={tagText} placeholder={zh.tagsHint} onChange={e=>setTagText(e.target.value)}/>
            </label>
            {!!category?.tags?.length && <div className="tags">{category.tags.map(tag=>
              <button type="button" key={tag} aria-pressed={tags.includes(tag)} onClick={()=>toggleTag(tag)}>
                {tags.includes(tag) && <Check/>}{tag}
              </button>)}</div>}
          </div>
          <UploadButton kind={UploadKind.Product} label={zh.uploadBean} disabled={task.disabled}
            onBusy={setUploading} onComplete={mainImage=>{setBean(prev=>({...prev,mainImage}));task.setError('')}}/>
          {bean.mainImage && bean.mainImage!==initial?.bean.mainImage && <p role="status">{zh.uploaded}</p>}
        </fieldset>
        {task.error && <p role="alert">{task.error}</p>}
        <button className="primary save-product" disabled={task.disabled || uploading}>{initial?zh.save:zh.saveDraft}</button>
      </form>
    </Sheet>
  )
}

interface SpecEditorProps extends EditorProps { detail:BeanDetail; products:Product[]; previous?:Product }
export function SpecEditor({detail, products, previous, close, onSave}: SpecEditorProps) {
  const {api}=useOperations()
  const task=useAction()
  const [draft,setDraft]=useState(()=>newSpecDraft(previous))
  const [code]=useState(stockKey)
  function save() {
    const input=validatedSpec(draft,code,products,detail.skus,previous)
    if (typeof input==='string') return task.setError(input)
    void task.run(()=>api.editSku(detail.id,previous?.id ?? input.code,input),onSave)
  }
  return (
    <Sheet title={previous?zh.editSpec:zh.addSpec} close={close} busy={task.busy}>
      <h3>{detail.bean.name}</h3>
      <form onSubmit={e=>{e.preventDefault();save()}}>
        <SpecificationFields draft={draft} change={setDraft} existing={!!previous}/>
        {task.error && <p role="alert">{task.error}</p>}
        <button className="primary" disabled={task.disabled}>{zh.saveSpec}</button>
      </form>
    </Sheet>
  )
}

const reasonLabels = new Map(Object.entries(zh.movementReasons))
export function StockEditor({item,close,onSave}: EditorProps & {item:Product}) {
  const {api}=useOperations()
  const ledger=useQuery(()=>api.stockLedger(item.id),item.id)
  const task=useAction()
  const [qty,setQty]=useState('')
  const [reason,setReason]=useState('')
  const [batch,setBatch]=useState('')
  const [date,setDate]=useState('')
  const [done,setDone]=useState(false)
  const [key,newKey]=useState<string>(()=>stockKey())
  const delta=Number(qty)
  const available=item.available+delta
  function submit() {
    if (!ledger.data || ledger.loading) return
    if (!delta) {task.setError(zh.zeroDelta);return}
    if (available<0) {task.setError(zh.insufficient);return}
    const version=ledger.data.version
    const input={version,quantityDelta:delta,reason:reason.trim(),...(batch.trim()?{batch:batch.trim()}:{}),...(date?{roastDate:date}:{})}
    void task.run(async()=>{
      try { return await api.adjustStock(item.id,input,key) }
      catch(e) {
        if(e instanceof ApiError && e.code===ErrorCode.InvalidStatus) {
          ledger.reload()
          onSave()
          newKey(stockKey())
        }
        throw e
      }
    },()=>{
      setQty(''); setReason(''); setDate(''); setBatch('')
      setDone(true)
      newKey(stockKey())
      ledger.reload()
      onSave()
    })
  }
  return (
    <Sheet title={zh.stockAdjustment} close={close} busy={task.busy}>
      <div className="summary"><h3>{item.name} · {specTitle(item)}</h3>
        <div className="row"><span>{zh.quantityNow} {item.available} {zh.pieces}</span><b>{zh.newBalance} {available} {zh.pieces}</b></div>
      </div>
      <form onChange={()=>{setDone(false);newKey(stockKey())}}
        onSubmit={e=>{e.preventDefault();submit()}}>
        <label>{zh.qty}<input type="number" placeholder={zh.qtyHint} min={-item.available} max={MAX_BAGS-item.available} value={qty}
          onChange={e=>setQty(e.target.value)} required/></label>
        <label>{zh.reason}<input maxLength={240} required value={reason} onChange={e=>setReason(e.target.value)}/></label>
        <div className="stock-fields">
          <label>{zh.batch}<input maxLength={100} value={batch} onChange={e=>setBatch(e.target.value)}/></label>
          <label>{zh.roastedOn}<input type="date" max={periodDays(PERIOD.day).to} value={date} onChange={e=>setDate(e.target.value)}/></label>
        </div>
        {task.error && <p role="alert">{task.error}</p>}
        <button className="primary" disabled={task.disabled || !ledger.data || ledger.loading}>{zh.applyStock}</button>
      </form>
      {done && <p role="status" className="notice">{zh.changed}</p>}
      <h3>{zh.ledger}</h3>
      <QueryNotice {...ledger}/>
      {!ledger.data?.movements.length && !ledger.loading && <p>{zh.empty}</p>}
      {ledger.data?.movements.map(entry=><div key={entry.id} className="row item">
        <div><b>{reasonLabels.get(entry.reason) ?? entry.reason}</b><p>{shortTime(entry.at)}</p></div>
        <b className={entry.quantityDelta>0?'gain':'loss'}>{entry.quantityDelta>0?zh.plus:''}{entry.quantityDelta} {zh.pieces}</b>
      </div>)}
    </Sheet>
  )
}
