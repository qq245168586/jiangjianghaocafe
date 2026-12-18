import { View, type ViewProps } from '../views'
import { Draft } from '@staff/fields'
import { useState } from 'react'
import { useAction, useOperations } from '../operations'
import { UploadButton } from './Common'
import { UploadKind, type CustomerType } from '@client'
import { zh } from '@staff/zh'
import { kinds } from '@staff/workspace'
import { SalesPicker } from './SalesPicker'

export function CustomerForm({ vm }: ViewProps<typeof View.CustomerForm>) {
  const {api}=useOperations()
  const task=useAction()
  const [notice,setNotice]=useState('')
  const [uploading,setUploading]=useState(false)
  const blocked=task.disabled || uploading || vm.busy || vm.offline
  function process(ref:string) {
    vm.setDraft(Draft.LicenseRef,ref)
    setNotice('')
    void task.run(()=>api.ocr(ref), info=>{
      if (!info.creditCode) {setNotice(zh.ocrManual);return}
      if (vm.draft.creditCode && vm.draft.creditCode!==info.creditCode) {setNotice(zh.ocrConflict);return}
      vm.setDraft(Draft.CreditCode,info.creditCode)
      setNotice(zh.ocrReview)
    })
  }
  return (
    <form onSubmit={e => { e.preventDefault(); if (!blocked) void vm.create() }}>
      <UploadButton kind={UploadKind.License} onComplete={process} onBusy={setUploading}
        label={zh.uploadLicense} disabled={blocked}/>
      {notice && <p role="status">{notice}</p>}
      {task.error && <p role="alert">{task.error}</p>}
      <label>
        {zh.sales}
        <SalesPicker value={vm.draft.salesId} sales={vm.sales}
                     onPick={id => vm.setDraft(Draft.SalesId, id)} disabled={!vm.admin} />
      </label>
      <label>
        {zh.type}
        <select value={vm.draft.type} onChange={e => vm.setDraft(Draft.Type, e.target.value as CustomerType)}>
          {kinds.map(kind => <option key={kind} value={kind}>{zh.kinds[kind]}</option>)}
        </select>
      </label>
      {vm.fields.map(field => (
        <label key={field}>
          {zh[field]}
          <input disabled={blocked} required autoComplete="off" value={vm.draft[field] ?? ''}
                 onChange={e => vm.setDraft(field, e.target.value)} />
        </label>
      ))}
      <button className="primary" disabled={blocked}>{zh.save}</button>
    </form>
  )
}
