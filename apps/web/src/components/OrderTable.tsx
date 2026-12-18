import { PackageOpen } from 'lucide-react'
import { money, statusText, OrderStatus, type Order } from '@client'
import { zh } from '@staff/zh'
import { shortTime } from '@staff/workspace'

interface Props {
  rows: Order[]
  onOpen: (id: string) => void
}
const tone: Record<OrderStatus, string> = {
  [OrderStatus.Unpaid]: 'pending',
  [OrderStatus.ToShip]: 'ready',
  [OrderStatus.Shipped]: 'positive',
  [OrderStatus.Completed]: 'positive',
  [OrderStatus.Closed]: 'closed',
}

export function StatusBadge({ status }: { status: OrderStatus }) {
  return <span className={'badge ' + tone[status]}>{statusText(status)}</span>
}

export function OrderTable({ rows, onOpen }: Props) {
  if (!rows.length) return <div className="empty"><PackageOpen />{zh.noOrders}</div>
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>{zh.orderId}</th><th>{zh.customer}</th><th>{zh.orderSales}</th>
            <th>{zh.date}</th><th className="num">{zh.amount}</th><th>{zh.progress}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(o => (
            <tr key={o.id} onClick={() => onOpen(o.id)}>
              <td><button className="link">{o.id}</button></td>
              <td>{o.customerName}</td>
              <td>{o.salesName}</td>
              <td><time dateTime={o.createdAt}>{shortTime(o.createdAt)}</time></td>
              <td className="num">{money(o.totalFen)}</td>
              <td><StatusBadge status={o.status} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
