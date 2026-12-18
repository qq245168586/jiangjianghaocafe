import { ApiError, ErrorCode, money } from '@client'
import { baseView, client, loadScreen } from '../service'
import { add } from '../cart'
import { presentProduct } from '../presentation'
import { Route, tab, icons, quantityAllowed, directCheckout } from '../resources'

Page({
  data: {
    ...baseView,
    id: '',
    item: null as ReturnType<typeof presentProduct> | null,
    quantity: 1,
    amount: '',
    bagIcon: icons.ShoppingBag,
  },
  onLoad(options) {
    this.setData({ id: options.id || '' })
  },
  onShow() {
    return this.reload()
  },
  reload() {
    this.setData({ item: null, amount: '' })
    return loadScreen(
      this,
      async () => {
        const item = (await client.products()).find((p) => p.id === this.data.id)
        if (!item) throw new ApiError(ErrorCode.NotFound)
        this.setData({
          item: presentProduct(item),
          amount: money(item.priceFen * this.data.quantity),
        })
      },
      false
    )
  },
  change(event: WechatMiniprogram.CustomEvent<{ value: number }>) {
    const quantity = event.detail.value
    const { item } = this.data
    if (item && quantityAllowed(quantity, item.available)) {
      this.setData({ quantity, amount: money(item.priceFen * quantity) })
    }
  },
  cart() {
    tab(Route.Cart)
  },
  addItem() {
    const { item, quantity } = this.data
    if (item && quantityAllowed(quantity, item.available)) add(item, quantity)
  },
  buy() {
    const { item, quantity } = this.data
    if (item && quantityAllowed(quantity, item.available)) directCheckout(item.id, quantity)
  },
})
