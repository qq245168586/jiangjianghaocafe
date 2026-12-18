import { View, type ViewProps } from '../views'
import { Truck } from 'lucide-react'
import { money } from '@client'
import { zh } from '@staff/zh'
import { shortTime } from '@staff/workspace'
import { StatusBadge } from './OrderTable'

export function OrderDetail({ vm }: ViewProps<typeof View.OrderDetail>) {
  const { order } = vm
  if (!order) return null
  return (
    <>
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
        <div className="row item">{zh.amount}<h2>{money(order.totalFen)}</h2></div>
      </section>
      {order.trackingNo && (
        <section>
          <h3>{zh.shipmentInfo}</h3>
          <p>{order.carrier}{zh.separator}{order.trackingNo}</p>
        </section>
      )}
      {vm.canShip && (
        <form onSubmit={e => { e.preventDefault(); void vm.ship() }}>
          <label>{zh.carrier}
            <input autoComplete="off" value={vm.carrier} onChange={e => vm.updateCarrier(e.target.value)} required />
          </label>
          <label>{zh.trackingNo}
            <input autoComplete="off" value={vm.trackingNo} onChange={e => vm.updateTracking(e.target.value)} required />
          </label>
          <button className="primary" disabled={vm.busy || vm.offline}><Truck />{zh.shipment}</button>
        </form>
      )}
    </>
  )
}
