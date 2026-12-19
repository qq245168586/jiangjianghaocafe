import { stockKey } from '../browserCrypto'
import { useState } from 'react'
import { ApiError, ErrorCode, UploadKind, type Bean, type BeanDetail, type Product } from '@client'
import { zh } from '@staff/zh'
import { FEN_PER_YUAN, MAX_PRICE_FEN, MAX_BAGS, MAX_GRAMS, PERIOD } from '@staff/config'
import { periodDays, priceInFen } from '@staff/summary'
import { shortTime } from '@staff/model'
import { useAction, useOperations, useQuery } from '../operations'
import { Sheet, UploadButton, QueryNotice } from './Common'

interface EditorProps { close: () => void; onSave: () => void }
const blankBean: Bean = {name:'', origin:'', category:'', roast:'', flavor:'', mainImage:''}
export function BeanEditor({initial, close, onSave}: EditorProps & {initial?: BeanDetail}) {
  const {api}=useOperations()
  const [bean,setBean]=useState(initial?.bean ?? blankBean)
  const [uploading,setUploading]=useState(false)
  const task=useAction()
  const fields = [
    {label:zh.beanName, value:bean.name, set:(name:string)=>setBean({...bean,name})},
    {label:zh.origin, value:bean.origin, set:(origin:string)=>setBean({...bean,origin})},
    {label:zh.category, value:bean.category, set:(category:string)=>setBean({...bean,category})},
    {label:zh.roast, value:bean.roast, set:(roast:string)=>setBean({...bean,roast})},
    {label:zh.flavor, value:bean.flavor, set:(flavor:string)=>setBean({...bean,flavor})},
  ]
  return (
    <Sheet title={initial?zh.editBean:zh.newBean} close={close} busy={task.busy || uploading}>
      <form onSubmit={e=>{
        e.preventDefault()
        if (!bean.mainImage) {task.setError(zh.imageRequired);return}
        void task.run(()=>initial?api.updateBean(initial.id,bean):api.createBean(bean),onSave)
      }}>
        {fields.map(field=><label key={field.label}>{field.label}
          <input value={field.value} required onChange={e=>field.set(e.target.value)} autoComplete="off"/>
        </label>)}
        <UploadButton kind={UploadKind.Product} label={zh.uploadBean} disabled={task.disabled}
          onBusy={setUploading} onComplete={mainImage=>{setBean(prev=>({...prev,mainImage}));task.setError('')}}/>
        {bean.mainImage && bean.mainImage!==initial?.bean.mainImage && <p role="status">{zh.uploaded}</p>}
        {task.error && <p role="alert">{task.error}</p>}
        <button className="primary" disabled={task.disabled || uploading}>{initial?zh.save:zh.saveDraft}</button>
      </form>
    </Sheet>
  )
}
export function SpecEditor({detail, products, close, onSave}: EditorProps & {detail:BeanDetail; products:Product[]}) {
  const {api}=useOperations()
  const task=useAction()
  const [code,setCode]=useState('')
  const [price,setPrice]=useState('')
  const [grams,setGrams]=useState('')
  const [threshold,setThreshold]=useState('0')
  return (
    <Sheet title={zh.addSpec} close={close} busy={task.busy}>
      <h3>{detail.bean.name}</h3>
      <form onSubmit={e=>{
        e.preventDefault()
        const priceFen=priceInFen(price)
        if (!priceFen) {task.setError(zh.invalidPrice);return}
        if (products.some(sku=>sku.id.toLowerCase()===code.toLowerCase())) {task.setError(zh.skuExists);return}
        void task.run(()=>api.editSku(detail.id,code,{code,priceFen,weightGrams:Number(grams),threshold:Number(threshold)}),onSave)
      }}>
        <label>{zh.skuCode}<input value={code} required placeholder={zh.skuHint} pattern="[a-zA-Z0-9][a-zA-Z0-9_.\-]*" maxLength={64} onChange={e=>setCode(e.target.value)}/></label>
        <label>{zh.weightGrams}<input type="number" min={1} max={MAX_GRAMS} value={grams} onChange={e=>setGrams(e.target.value)} required/></label>
        <label>{zh.skuPrice}<input type="number" min={1/FEN_PER_YUAN} max={MAX_PRICE_FEN/FEN_PER_YUAN} step={1/FEN_PER_YUAN} value={price}
          onChange={e=>setPrice(e.target.value)} required/></label>
        <label>{zh.threshold}<input type="number" min={0} max={MAX_BAGS} value={threshold} onChange={e=>setThreshold(e.target.value)} required/></label>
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
      <div className="summary"><h3>{item.name} · {item.weightGrams}{zh.weight}</h3>
        <div className="row"><span>{zh.quantityNow} {item.available} {zh.bag}</span><b>{zh.newBalance} {available} {zh.bag}</b></div>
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
        <b className={entry.quantityDelta>0?'gain':'loss'}>{entry.quantityDelta>0?zh.plus:''}{entry.quantityDelta} {zh.bag}</b>
      </div>)}
    </Sheet>
  )
}
