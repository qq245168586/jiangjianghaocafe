import { ApiError, ErrorCode, money } from '@client'
import { baseView, client, loadScreen } from '../service'
import { add } from '../cart'
import { presentProduct } from '../presentation'
import { Route, tab, icons, quantityAllowed, directCheckout } from '../resources'

Page({
  data: {
    ...baseView,
    id: '',
    variants: [] as ReturnType<typeof presentProduct>[],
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
    this.setData({ item: null, variants: [], amount: '' })
    return loadScreen(
      this,
      async () => {
        const products = await client.products()
        const item = products.find((p) => p.id === this.data.id)
        if (!item) throw new ApiError(ErrorCode.NotFound)
        this.setData({
          item: presentProduct(item),
          variants: item.productId
            ? products.filter((other) => other.productId === item.productId).map(presentProduct)
            : [],
          amount: money(item.priceFen * this.data.quantity),
        })
      },
      false
    )
  },
  switchSpec(event: WechatMiniprogram.TouchEvent) {
    if (this.data.busy || this.data.error) return
    const item = this.data.variants.find((row) => row.id === event.currentTarget.dataset.id)
    if (item && item.id !== this.data.id)
      this.setData({ item, id: item.id, quantity: 1, amount: money(item.priceFen) })
  },
  change(event: WechatMiniprogram.CustomEvent<{ value: number }>) {
    const quantity = event.detail.value
    const { item } = this.data
    if (item && quantityAllowed(quantity, item.limit)) {
      this.setData({ quantity, amount: money(item.priceFen * quantity) })
    }
  },
  cart() {
    tab(Route.Cart)
  },
  addItem() {
    const { item, quantity } = this.data
    if (item && quantityAllowed(quantity, item.limit)) add(item, quantity)
  },
  buy() {
    const { item, quantity } = this.data
    if (item && quantityAllowed(quantity, item.limit)) directCheckout(item.id, quantity)
  },
})
