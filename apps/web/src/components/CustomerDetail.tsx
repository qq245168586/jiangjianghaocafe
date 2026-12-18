import { View, type ViewProps } from '../views'
import { useState } from 'react'
import { type InviteLink } from '@client'
import { useAction, useOperations } from '../operations'
import { shortTime } from '@staff/model'
import { ArrowRight, UserPlus } from 'lucide-react'
import { zh } from '@staff/zh'
import { Tab } from '@staff/workspace'
import { SalesPicker } from './SalesPicker'

export function CustomerDetail({ vm }: ViewProps<typeof View.CustomerDetail>) {
  const { customer } = vm
  if (!customer) return null
  return (
    <>
      <div className="summary">
        <h3>{customer.name}</h3>
        <p>{zh.sales} {customer.salesName}</p>
      </div>
      <div className="item row">{zh.contact}<b>{customer.contact}</b></div>
      <div className="item row">{zh.phone}<b>{customer.phone}</b></div>
      <div className="item row">{zh.address}<b>{customer.address}</b></div>
      <button onClick={() => vm.navigate(Tab.Orders, undefined, customer)}>
        {zh.customerOrders}<ArrowRight />
      </button>
      <BuyerInvitation key={customer.id} id={customer.id} version={customer.version}/>
      {vm.admin && (
        <form onSubmit={e => { e.preventDefault(); void vm.transfer() }}>
          <label>
            {zh.transfer}
            <SalesPicker value={vm.assignedTo} sales={vm.sales} onPick={id => vm.updateOwner(id)} />
          </label>
          <p>{zh.transferHint}</p>
          <button className="primary" disabled={vm.busy || vm.offline || vm.assignedTo === customer.salesId}>
            {zh.transfer}
          </button>
        </form>
      )}
    </>
  )
}

export function BuyerInvitation({id, version}: {id:string;version:number}) {
  const {api}=useOperations()
  const task=useAction()
  const [editing,setEditing]=useState(false)
  const [mobile,setMobile]=useState('')
  const [link,setLink]=useState<InviteLink>()
  const [result,setResult]=useState('')
  if (link) return (
    <div className="summary">
      <h3>{zh.inviteGenerated}</h3>
      <div>{link.inviteId}</div>
      <p>{zh.validUntil} {shortTime(link.expiresAt)}</p>
      <button className="link" onClick={async()=>{
        try{ await navigator.clipboard.writeText(link.inviteId);setResult(zh.copied) }
        catch{setResult(zh.copyFailed)}
      }}>{zh.copy}</button>
      {result && <span role="status">{result}</span>}
    </div>
  )
  if (!editing) return <button onClick={()=>setEditing(true)}><UserPlus/>{zh.inviteBuyer}</button>
  return (
    <form onSubmit={e=>{
      e.preventDefault()
      void task.run(()=>api.invite(id,{mobile,version}),result=>{setLink(result);setMobile('')})
    }}>
      <label>{zh.buyerPhone}
        <input type="tel" autoComplete="off" required pattern="1[0-9]{10}" value={mobile} onChange={e=>setMobile(e.target.value)}/>
      </label>
      {task.error && <p role="alert">{task.error}</p>}
      <button disabled={task.disabled}>{zh.generateInvite}</button>
    </form>
  )
}
