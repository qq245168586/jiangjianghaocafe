import { useState } from 'react'
import { Printer, Truck } from 'lucide-react'
import { money, type Order } from '@client'
import { zh } from '@staff/zh'
import { shortTime } from '@staff/workspace'
import { View, type ViewProps } from '../views'
import { useAction, useOperations, useQuery } from '../operations'
import { StatusBadge } from './OrderTable'
import { QueryNotice } from './Common'

export function OrderReceipt({ order }: {order:Order}) {
  const subtotal=order.items.reduce((value,row)=>value+row.quantity*row.priceFen,0)
  return <>
    <div className="summary">
      <div className="row"><b>{order.id}</b><StatusBadge status={order.status} /></div>
      <h3>{order.customerName}</h3>
      <p>{zh.orderSales} {order.salesName}{zh.separator}{shortTime(order.createdAt)}</p>
    </div>
    <section>
      {order.items.map(item => (
        <div className="row item" key={item.skuId}>
          <div>
            <b>{item.name}</b>
            <p>{item.weightGrams} {zh.weight} {zh.times} {item.quantity} {zh.bag}</p>
          </div>
          <b>{money(item.priceFen * item.quantity)}</b>
        </div>
      ))}
      {order.totalFen>subtotal && <div className="row item">{zh.shippingFee}<b>{money(order.totalFen-subtotal)}</b></div>}
      <div className="row item">{zh.amount}<h2>{money(order.totalFen)}</h2></div>
    </section>
  </>
}

export function OrderDetail({ vm }: ViewProps<typeof View.OrderDetail>) {
  const {api}=useOperations()
  const task=useAction()
  const [receipt,setReceipt]=useState<Order>()
  const {order}=vm
  if (!order) return null
  if (receipt) return (
    <>
      <div className="printable">
        <h2>{zh.company}</h2><h3>{zh.printTitle}</h3>
        <OrderReceipt order={receipt}/>
      </div>
      <button className="primary" onClick={()=>window.print()}><Printer/>{zh.printNow}</button>
      <button onClick={()=>setReceipt(undefined)}>{zh.back}</button>
    </>
  )
  return (
    <>
      <OrderReceipt order={order}/>
      <PaymentAndParcel key={order.id} order={order}/>
      {vm.canShip && (
        <form onSubmit={e => { e.preventDefault(); void vm.ship() }}>
          <label>{zh.carrier}
            <input autoComplete="off" value={vm.carrier} onChange={e => vm.updateCarrier(e.target.value)} required />
          </label>
          <label>{zh.trackingNo}
            <input autoComplete="off" value={vm.trackingNo} onChange={e => vm.updateTracking(e.target.value)} required />
          </label>
          <button className="primary" disabled={vm.busy || vm.offline || task.busy}><Truck />{zh.shipment}</button>
        </form>
      )}
      <button disabled={task.disabled || vm.busy} onClick={()=>void task.run(()=>api.printCopy(order.id),setReceipt)}>
        <Printer/>{zh.printOrder}
      </button>
      {task.error && <p role="alert">{task.error}</p>}
    </>
  )
}

export function PaymentAndParcel({order}: {order: Order}) {
  const {api}=useOperations()
  const payment=useQuery(()=>api.staffPayment(order.id),order.status)
  const parcel=useQuery(async()=>order.trackingNo ? api.staffParcel(order.id) : undefined,order.trackingNo)
  return <>
    <QueryNotice {...payment}/>
    {payment.data && <section className="receipt">
      <div className="row"><span>{zh.paidAmount}</span><b>{money(payment.data.paidFen)}</b></div>
      {payment.data.verifying && <p>{zh.channelVerifying}</p>}
      {payment.data.paidAt && <p>{zh.paidAt} {shortTime(payment.data.paidAt)}</p>}
    </section>}
    {order.trackingNo && <section>
      <h3>{zh.shipmentInfo}</h3>
      <p>{order.carrier}{zh.separator}{order.trackingNo}</p>
      <QueryNotice {...parcel}/>
      {parcel.data?.history.map((row,i)=><p key={i}>{shortTime(row.at)} {row.text}</p>)}
    </section>}
  </>
}
