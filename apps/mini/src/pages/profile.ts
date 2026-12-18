import { presentCustomer } from '../presentation'
import { image, icons, Route, tab } from '../resources'
import { client, baseView, loadScreen, hideScreen } from '../service'
import { updateBadge } from '../cart'

Page({
  data: {
    ...baseView,
    image,
    chevron: icons.ChevronRight,
    customer: null as ReturnType<typeof presentCustomer> | null,
  },
  onShow() {
    return this.reload()
  },
  onHide() {
    hideScreen(this)
    this.setData({ customer: null })
  },
  onUnload() {
    this.onHide()
  },
  reload() {
    this.setData({ customer: null })
    return loadScreen(this, async (active) => {
      updateBadge()
      const customer = presentCustomer(await client.customer())
      if (active()) this.setData({ customer })
    })
  },
  orders() {
    tab(Route.Orders)
  },
})
