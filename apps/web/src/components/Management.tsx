import { useState } from 'react'
import { ArrowUpRight, Download, UserPlus } from 'lucide-react'
import { money, Role, ExportKind, type Customer, type User, type Settings } from '@client'
import { PERIOD, FEN_PER_YUAN } from '@staff/config'
import { zh } from '@staff/zh'
import { periodDays, priceInFen } from '@staff/summary'
import { useOperations, useAction, useQuery } from '../operations'
import { download, downloadExport } from '../attachments'
import { QueryNotice, Sheet } from './Common'

const exportLabels = {
  [ExportKind.Sales]: zh.downloadSales, [ExportKind.Orders]: zh.downloadOrders, [ExportKind.Invoices]: zh.downloadInvoices,
}
const gramsPerKilo = 1000
const weight = (grams:number) => (grams / gramsPerKilo).toLocaleString(zh.locale,{maximumFractionDigits:3})
export function Reports({admin}: {admin:boolean}) {
  const { api } = useOperations()
  const [period,setPeriod] = useState(() => periodDays(PERIOD.month))
  const [draft, setDraft] = useState(period)
  const ledger = useQuery(()=>api.reports(period), period.from + period.to)
  const task = useAction()
  const rows = ledger.data ?? []
  const total = rows.reduce((values,row) => ({
    net: values.net + row.netFen, grams: values.grams + row.netGrams, paid: values.paid + row.paidOrders,
  }), {net:0, grams:0, paid:0})
  const exportCSV = (kind: ExportKind) => task.run(async()=>{
    const token = await api.newExport({...period,kind})
    const file = await api.getExport(token.id)
    return downloadExport(file.url)
  }, result => download(result, [kind,period.from,period.to].join('-') + '.csv'))
  return (
    <section className="reports">
      <form className="range card" onSubmit={e=>{
        e.preventDefault()
        if (period.from === draft.from && period.to === draft.to) ledger.reload()
        else setPeriod(draft)
      }}>
        <label>{zh.rangeFrom}<input type="date" required value={draft.from} onChange={e=>setDraft({...draft,from:e.target.value})}/></label>
        <label>{zh.rangeTo}<input type="date" required min={draft.from} value={draft.to} onChange={e=>setDraft({...draft,to:e.target.value})}/></label>
        <button className="primary" disabled={ledger.loading || task.busy}>{zh.queryReport}</button>
        {draft.from>draft.to && <p role="alert">{zh.periodInvalid}</p>}
      </form>
      <QueryNotice {...ledger}/>
      {ledger.data && <>
        <div className="stats">
          <section><span>{zh.revenueNet}</span><strong>{money(total.net)}</strong></section>
          <section><span>{zh.paidOrders}</span><strong>{total.paid}</strong></section>
          <section><span>{zh.netWeight}</span><strong>{weight(total.grams)}</strong></section>
        </div>
        <section className="card">
          <div className="row tools">
            <div><h2>{zh.salesSummary}</h2><p>{period.from} — {period.to}</p></div>
            <div className="actions">
              {Object.values(ExportKind).filter(key=>admin||key!==ExportKind.Invoices).map(kind=>
                <button key={kind} disabled={task.disabled || ledger.loading} onClick={()=>void exportCSV(kind)}><Download/>{exportLabels[kind]}</button>)}
            </div>
          </div>
          {task.error && <p role="alert">{task.error}</p>}
          <div className="table-wrap">
            <table><thead><tr>
              {[zh.ownerName,zh.placedCount,zh.paidOrders,zh.paidAccounts,zh.average,zh.netWeight,zh.revenueNet]
                .map(title=><th key={title}>{title}</th>)}
            </tr></thead>
            <tbody>{rows.map(row=><tr key={row.salesId}>
              <td><b>{row.salesName}</b></td><td>{row.placed}</td><td>{row.paidOrders}</td><td>{row.buyers}</td>
              <td>{row.averageFen===undefined?zh.dash:money(row.averageFen)}</td>
              <td>{weight(row.netGrams)}</td><td><b>{money(row.netFen)}</b></td>
            </tr>)}</tbody></table>
          </div>
          <p className="footnote">{zh.netHint}</p>
        </section>
      </>}
    </section>
  )
}

interface TeamProps { customers: Customer[]; sales: User[]; onOwner: (id:string)=>void }
const invitedRoles = [Role.Sales, Role.OrderManager] as const
export function Team({customers,sales,onOwner}: TeamProps) {
  const {api}=useOperations()
  const users=useQuery(api.employees)
  const task=useAction()
  const [editing,setEditing]=useState(false)
  const [name,setName]=useState('')
  const [phone,setPhone]=useState('')
  const [account,setAccount]=useState('')
  const [role,setRole]=useState<typeof invitedRoles[number]>(Role.Sales)
  const close=()=>{setEditing(false);setName('');setPhone('');setRole(Role.Sales);task.setError('')}
  return (
    <section className="card team-members">
      <div className="row tools">
        <h2>{zh.staffTeam} · {users.data?.length ?? zh.dash}</h2>
        <button className="primary" onClick={()=>setEditing(true)}><UserPlus/>{zh.inviteEmployee}</button>
      </div>
      <QueryNotice {...users}/>
      {account && <div className="notice" role="status">{zh.invited} {account}</div>}
      <div className="table-wrap">
        <table>
          <thead><tr><th>{zh.employeeName}</th><th>{zh.account}</th><th>{zh.employeeRole}</th><th>{zh.ownedClients}</th><th>{zh.customers}</th></tr></thead>
          <tbody>{users.data?.map(user=><tr key={user.id}>
            <td><b>{user.name}</b></td><td>{user.id}</td>
            <td><span className="badge">{zh.role[user.role]}</span></td>
            <td>{user.role===Role.OrderManager ? zh.dash : customers.filter(c=>c.salesId===user.id).length}</td>
            <td>{user.role!==Role.OrderManager && sales.some(owner=>owner.id===user.id)
              ? <button className="link" onClick={()=>onOwner(user.id)}>{zh.viewClients}<ArrowUpRight/></button>
              : zh.ownerInactive}</td>
          </tr>)}</tbody>
        </table>
      </div>
      {editing && <Sheet title={zh.inviteEmployee} close={close} busy={task.busy}>
        <form onSubmit={e=>{
          e.preventDefault()
          void task.run(()=>api.inviteStaff({name:name.trim(),phone:phone.trim(),role}), result=>{
            setAccount(result.id)
            close()
            users.reload()
          })
        }}>
          <label>{zh.employeeName}<input value={name} required onChange={e=>setName(e.target.value)} autoComplete="off"/></label>
          <label>{zh.employeePhone}<input value={phone} required type="tel" pattern="1[0-9]{10}" onChange={e=>setPhone(e.target.value)} autoComplete="off"/></label>
          <label>{zh.employeeRole}
            <select value={role} disabled={task.busy} onChange={event=>{
              const selected=invitedRoles.find(id=>id===event.target.value)
              if (selected) setRole(selected)
            }}>
              {invitedRoles.map(id=><option key={id} value={id}>{zh.role[id]}</option>)}
            </select>
          </label>
          <p>{role===Role.OrderManager ? zh.dispatchInvitationHint : zh.invitationHint}</p>
          {task.error && <p role="alert">{task.error}</p>}
          <button className="primary" disabled={task.disabled}>{zh.sendInvite}</button>
        </form>
      </Sheet>}
    </section>
  )
}

export function ShippingSettings() {
  const {api}=useOperations()
  const query=useQuery(api.settings)
  const [saved,setSaved]=useState(false)
  return <section className="card settings">
    <QueryNotice {...query}/>
    {query.data && <div onChange={()=>setSaved(false)}><DeliveryEditor key={query.data.version} initial={query.data}
      reload={()=>{setSaved(true);query.reload()}}/></div>}
    {saved && <p role="status" className="notice">{zh.settingsSaved}</p>}
  </section>
}

export function DeliveryEditor({initial, reload}: {initial:Settings;reload:()=>void}) {
  const {api}=useOperations()
  const task=useAction()
  const [phone,setPhone]=useState(initial.servicePhone)
  const [address,setAddress]=useState(initial.returnAddress)
  const [areas,setAreas]=useState(initial.regions.join('\n'))
  const [charge,setCharge]=useState((initial.baseFreightFen/FEN_PER_YUAN).toFixed(2))
  return (
    <form onSubmit={e=>{
      e.preventDefault()
      const baseFreightFen=priceInFen(charge)
      if(baseFreightFen===undefined){task.setError(zh.invalidPrice);return}
      const regions=areas.split('\n').map(text=>text.trim()).filter(Boolean)
      void task.run(()=>api.updateSettings({servicePhone:phone.trim(), returnAddress:address.trim(), baseFreightFen,
        regions,version:initial.version}),reload)
    }}>
      <label>{zh.servicePhone}<input type="tel" required value={phone} onChange={e=>setPhone(e.target.value)}/></label>
      <label>{zh.returnAddress}<input required value={address} onChange={e=>setAddress(e.target.value)}/></label>
      <label>{zh.freight}<input inputMode="decimal" required value={charge} onChange={e=>setCharge(e.target.value)}/></label>
      <label>{zh.shippingAreas}<textarea placeholder={zh.areasHint} value={areas} onChange={e=>setAreas(e.target.value)}/></label>
      <p>{zh.settingsHint}</p>
      {task.error && <p role="alert">{task.error}</p>}
      <button className="primary" disabled={task.disabled}>{zh.save}</button>
    </form>
  )
}
