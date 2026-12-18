import type { Product } from '@client'
import { baseView, client, loadScreen } from '../service'
import { open, Route, tab, icons, quantityAllowed } from '../resources'
import { change, updateBadge } from '../cart'
import { presentBasket, publicProduct } from '../presentation'

Page({
  data: { ...baseView, ...presentBasket([]), products: [] as Product[], bag: icons.ShoppingBag },
  onShow() {
    return this.reload()
  },
  reload() {
    return loadScreen(
      this,
      async () => {
        updateBadge()
        const products = (await client.products()).map(publicProduct)
        this.setData({ products, ...presentBasket(products) })
      },
      false
    )
  },
  shop() {
    tab(Route.Catalog)
  },
  remove(event: WechatMiniprogram.TouchEvent) {
    if (
      this.data.busy ||
      this.data.error ||
      !this.data.items.some((row) => row.skuId === event.currentTarget.dataset.id)
    )
      return
    change(event.currentTarget.dataset.id, 0)
    this.setData(presentBasket(this.data.products))
  },
  adjust(event: WechatMiniprogram.CustomEvent<{ value: number }>) {
    const row = this.data.items.find((r) => r.skuId === event.currentTarget.dataset.id)
    if (
      this.data.busy ||
      this.data.error ||
      !row ||
      !quantityAllowed(event.detail.value, Math.max(row.available, row.quantity - 1))
    )
      return
    change(event.currentTarget.dataset.id, event.detail.value)
    this.setData(presentBasket(this.data.products))
  },
  checkout() {
    if (!this.data.busy && !this.data.error && this.data.valid) open(Route.Checkout)
  },
})
