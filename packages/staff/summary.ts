import { OrderStatus, type Order } from '@client'
import { RECENT_LIMIT } from './config'

interface Group {
  id: string
  name: string
  totalFen: number
  count: number
}
const paid = new Set<OrderStatus>([OrderStatus.ToShip, OrderStatus.Shipped, OrderStatus.Completed])

/** Display-only summary of the orders already authorized by the server. */
export function paidSummary(orders: readonly Order[], byOwner: boolean) {
  const groups = new Map<string, Group>()
  let totalFen = 0
  let count = 0
  for (const order of orders) {
    if (!paid.has(order.status)) continue
    const id = byOwner ? order.salesId : order.customerId
    const name = byOwner ? order.salesName : order.customerName
    const group = groups.get(id) ?? { id, name, totalFen: 0, count: 0 }
    group.totalFen += order.totalFen
    group.count++
    groups.set(id, group)
    totalFen += order.totalFen
    count++
  }
  const rows = [...groups.values()].sort((a, b) => b.totalFen - a.totalFen).slice(0, RECENT_LIMIT)
  return { rows, totalFen, count }
}
