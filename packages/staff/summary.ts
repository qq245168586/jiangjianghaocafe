import { OrderStatus, type Order } from '@client'
import { RECENT_LIMIT, SHANGHAI_OFFSET_MS, DAY_MS, MAX_PRICE_FEN, FEN_PER_YUAN } from './config'

interface Group {
  id: string
  name: string
  totalFen: number
  count: number
}
const paid = new Set<OrderStatus>([OrderStatus.ToShip, OrderStatus.Shipped, OrderStatus.Completed])

export const isPaidOrder = (status: OrderStatus) => paid.has(status)

/** Display-only summary of the orders already authorized by the server. */
export function paidSummary(orders: readonly Order[], byOwner: boolean) {
  const groups = new Map<string, Group>()
  let totalFen = 0
  let count = 0
  for (const order of orders) {
    if (!isPaidOrder(order.status)) continue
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

// Dashboard groups paid orders by placement day. Settled revenue is a separate server report.
const dayKey = (stamp: number) => new Date(stamp + SHANGHAI_OFFSET_MS).toISOString().slice(0, 10)
export function periodDays(days: number, now = Date.now()) {
  return { from: dayKey(now - (days - 1) * DAY_MS), to: dayKey(now) }
}
export function paidTimeline(orders: readonly Order[], days: number, now = Date.now()) {
  const entries = Array.from({length: days}, (_, index) => ({
    date: dayKey(now - (days - 1 - index) * DAY_MS), amount: 0, count: 0,
  }))
  const byDay = new Map(entries.map(item => [item.date, item]))
  for (const order of orders) {
    if (!isPaidOrder(order.status)) continue
    const stamp = Date.parse(order.createdAt)
    if (!Number.isFinite(stamp)) continue
    const day = byDay.get(dayKey(stamp))
    if (day) {
      day.amount += order.totalFen
      day.count++
    }
  }
  return entries
}

export function priceInFen(value: string): number | undefined {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) return undefined
  const [yuan, decimals = ''] = value.split('.')
  const fen = Number(yuan) * FEN_PER_YUAN + Number(decimals.padEnd(2, '0'))
  return fen <= MAX_PRICE_FEN ? fen : undefined
}
