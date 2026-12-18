import { OrderStatus, statusText } from '@client'
import { t, Route, open, tab, icons } from '../resources'
import { buyer, client, baseView, loadScreen, hideScreen } from '../service'
import { findAttempt, updateBadge } from '../cart'
import { presentOrder } from '../presentation'

const allKey = ''
const filters = [
  { key: allKey, label: t.all },
  ...Object.values(OrderStatus).map((key) => ({ key, label: statusText(key) })),
]
type Row = ReturnType<typeof presentOrder>
const visible = (rows: Row[], status: string) =>
  rows.filter((row) => !status || row.status === status)

Page({
  data: {
    ...baseView,
    chosen: allKey,
    filters,
    pending: false,
    shown: [] as Row[],
    chevron: icons.ChevronRight,
  },
  rows: [] as Row[],
  onShow() {
    return this.reload()
  },
  clear() {
    this.rows = []
    this.setData({ shown: [], pending: false })
  },
  onHide() {
    hideScreen(this)
    this.clear()
  },
  onUnload() {
    this.onHide()
  },
  reload() {
    this.clear()
    return loadScreen(this, async (active) => {
      updateBadge()
      const user = await buyer()
      let pending = true
      try {
        pending = !!findAttempt(user)
      } catch {
        // A malformed local record must not prevent reconciliation against server history.
      }
      const rows = (await client.miniOrders()).map((order) => presentOrder(order))
      if (!active()) return
      this.rows = rows
      this.setData({ pending, shown: visible(this.rows, this.data.chosen) })
    })
  },
  choose(event: WechatMiniprogram.TouchEvent) {
    const chosen = event.currentTarget.dataset.status
    if (!filters.some((f) => f.key === chosen)) return
    this.setData({ chosen, shown: visible(this.rows, chosen) })
  },
  shop() {
    tab(Route.Catalog)
  },
  retryOrder() {
    if (this.data.pending) open(Route.Checkout)
  },
  detail(event: WechatMiniprogram.TouchEvent) {
    const { id } = event.currentTarget.dataset
    if (this.data.shown.some((row) => row.id === id)) open(Route.Receipt, id)
  },
})
