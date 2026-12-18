import { ApiError, ErrorCode } from '@client'
import { tab, Route, icons, notify } from '../resources'
import { client, failure, baseView, loadScreen, hideScreen } from '../service'
import { reorder } from '../cart'
import { presentOrder } from '../presentation'

Page({
  data: {
    ...baseView,
    id: '',
    order: null as ReturnType<typeof presentOrder> | null,
    adding: false,
    refreshIcon: icons.RefreshCw,
  },
  onLoad(options) {
    this.setData({ id: options.id || '' })
  },
  onShow() {
    return this.reload()
  },
  onHide() {
    hideScreen(this)
    this.setData({ order: null })
  },
  onUnload() {
    this.onHide()
  },
  reload() {
    this.setData({ order: null })
    return loadScreen(this, async (active) => {
      const order = await client.miniOrder(this.data.id)
      if (order.id !== this.data.id) throw new ApiError(ErrorCode.NotFound)
      if (active()) this.setData({ order: presentOrder(order, true) })
    })
  },
  shop() {
    tab(Route.Catalog)
  },
  orders() {
    tab(Route.Orders)
  },
  async again() {
    const { order, adding } = this.data
    if (!order || adding || order.unpaid) return
    this.setData({ adding: true })
    try {
      const products = await client.products()
      if (this.data.order !== order) return
      const result = reorder(order.items, products)
      wx.switchTab({ url: Route.Cart, success: () => notify(result) })
    } catch (err) {
      notify(failure(err))
    } finally {
      this.setData({ adding: false })
    }
  },
})
