import { project, View, type ViewProps } from '../views'
import { Search, Bell, ChevronRight } from 'lucide-react'
import { money, statusText, type OrderStatus } from '@client'
import { zh } from '@staff/zh'
import { shortTime, statuses, Tab } from '@staff/workspace'
import { OrderTable } from './OrderTable'

function CustomerTable({ vm }: ViewProps<typeof View.CustomerTable>) {
  if (!vm.visibleCustomers.length) return <div className="empty">{zh.noCustomers}</div>
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr><th>{zh.customer}</th><th>{zh.sales}</th><th>{zh.contact}</th><th>{zh.phone}</th></tr>
        </thead>
        <tbody>
          {vm.visibleCustomers.map(c => (
            <tr key={c.id} onClick={() => vm.openCustomer(c)}>
              <td><button className="link">{c.name}</button></td>
              <td>{c.salesName}</td><td>{c.contact}</td><td>{c.phone}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function Directory({ vm }: ViewProps<typeof View.Directory>) {
  const orders = vm.tab === Tab.Orders
  const hint = orders ? zh.searchOrder : zh.searchCustomer
  return (
    <section className="card">
      <div className="tools">
        {vm.linked && <span>{vm.linked.name}</span>}
        <label className="input-row search">
          <Search />
          <input type="search" value={vm.query} onChange={e => vm.updateQuery(e.target.value)}
                 placeholder={hint} aria-label={hint} />
        </label>
        {orders && (
          <select value={vm.status ?? ''} aria-label={zh.progress}
                  onChange={e => vm.updateStatus((e.target.value || undefined) as OrderStatus | undefined)}>
            <option value="">{zh.all}</option>
            {statuses.map(status => <option key={status} value={status}>{statusText(status)}</option>)}
          </select>
        )}
        <button className="link" onClick={vm.clear}>{zh.reset}</button>
      </div>
      {orders ? <OrderTable rows={vm.visibleOrders} onOpen={vm.openOrder} /> : <CustomerTable {...project(vm, View.CustomerTable)} />}
    </section>
  )
}

export function Inbox({ vm }: ViewProps<typeof View.Inbox>) {
  return (
    <section className="card">
      {vm.messages.map(m => (
        <button key={m.id} className={m.read ? "message read" : "message"} onClick={() => vm.openOrder(m.orderId)}>
          <Bell aria-label={m.read ? zh.read : zh.unread} />
          <div>
            <b>{zh.newOrder}{zh.separator}{m.customerName}</b>
            <p>{shortTime(m.createdAt)}{zh.separator}{m.orderId}</p>
          </div>
          <b>{money(m.totalFen)}</b>
          <ChevronRight />
        </button>
      ))}
      {!vm.messages.length && <div className="empty">{zh.noMessages}</div>}
    </section>
  )
}
