import { specTitle } from '@staff/catalog'
import { ChevronRight, PackageOpen, RefreshCw, Search, Truck, X } from 'lucide-react'
import { money, OrderStatus, statusText } from '@client'
import { zh } from '@staff/zh'
import { shortTime } from '@staff/model'
import { View, project, type ViewProps } from '../views'
import { isPaidOrder } from '@staff/summary'
import { OrderReceipt, OrderUpdates, ShipmentForm } from './OrderDetail'
import { StatusBadge } from './OrderTable'

const filters = [OrderStatus.ToShip, OrderStatus.Shipped, OrderStatus.Unpaid,
  OrderStatus.Completed, OrderStatus.Closed, undefined] as const

// This workspace has no general operations provider or navigation to account management.
export function Dispatch({vm}: ViewProps<typeof View.Dispatch>) {
  const {visibleOrders, status, query} = vm
  return (
      <main className="dispatch-inner" aria-busy={vm.busy}>
        <div className="row heading">
          <div><h1>{zh.dispatch}</h1><p>{zh.company}</p></div>
          <button disabled={vm.busy} onClick={vm.refresh}><RefreshCw/>{zh.refresh}</button>
        </div>
        {vm.panel===undefined && (vm.offline || vm.error) && <div role="alert" className="notice row">
          {vm.error || zh.stale}<button onClick={vm.refresh} disabled={vm.busy}>{zh.retry}</button>
        </div>}
        {vm.notice && <div role="status" className="notice">{vm.notice}</div>}
        <section className="card">
          <div className="tools row">
            <div className="segments" role="group" aria-label={zh.progress}>
              {filters.map(key => <button key={key ?? zh.all} data-status={key ?? ''}
                aria-pressed={key===status} onClick={()=>vm.updateStatus(key)}>
                {key ? statusText(key) : zh.allOrders}
              </button>)}
            </div>
            <label className="input-row search">
              <Search/>
              <input type="search" value={query} onChange={e=>vm.updateQuery(e.target.value)}
                placeholder={zh.dispatchSearch} aria-label={zh.dispatchSearch}/>
            </label>
          </div>
          {!visibleOrders.length ? <div className="empty">
            <PackageOpen/><span>{zh.noOrders}</span>
            {(status || query) && <button className="link" onClick={vm.clear}><X/>{zh.reset}</button>}
          </div> : <div className="table-wrap">
            <table>
              <thead><tr>
                <th>{zh.orderId}</th><th>{zh.customer}</th><th>{zh.orderGoods}</th>
                <th className="num">{zh.amount}</th><th>{zh.progress}</th><th>{zh.action}</th>
              </tr></thead>
              <tbody>{visibleOrders.map(order=>{
                const ship=order.status===OrderStatus.ToShip
                return <tr key={order.id} onClick={()=>vm.openOrder(order.id)}>
                  <td>
                    <button className="link">{order.id}</button>
                    <time dateTime={order.createdAt}>{shortTime(order.createdAt)}</time>
                  </td>
                  <td>{order.customerName}</td>
                  <td>{order.items.map(line=><div key={line.skuId}>
                    {line.name}<small>{specTitle(line)} {zh.times} {line.quantity}{line.specName ? zh.pieces : zh.bag}</small>
                  </div>)}</td>
                  <td className="num">{money(order.totalFen)}
                    {isPaidOrder(order.status) && <small className="gain">{zh.paid}</small>}
                  </td>
                  <td><StatusBadge status={order.status}/></td>
                  <td><button className={ship?'primary':''} disabled={vm.busy}>
                    {ship?<><Truck/>{zh.dispatchAction}</>:<>{zh.openOrder}<ChevronRight/></>}
                  </button></td>
                </tr>
              })}</tbody>
            </table>
          </div>}
        </section>
      </main>
  )
}

export function DispatchDetail({vm}: ViewProps<typeof View.DispatchDetail>) {
  const {order, payment, parcel} = vm
  if (!order) return null
  return <>
    <OrderReceipt order={order}/>
    <OrderUpdates order={order} payment={payment} parcel={parcel}/>
    {order.status===OrderStatus.ToShip && !vm.canShip && <p role="alert">{zh.paymentHold}</p>}
    <ShipmentForm {...project(vm, View.ShipmentForm)}/>
  </>
}
