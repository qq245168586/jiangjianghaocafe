import { ApiError, ErrorCode } from '@client'
import { buyer, baseView, client, failure, loadScreen, hideScreen } from '../service'
import { t, tab, Route, byId } from '../resources'
import {
  deduct,
  findAttempt,
  saveAttempt,
  newAttempt,
  type Attempt,
  type DirectPurchase,
} from '../cart'
import { presentBasket, presentCustomer } from '../presentation'

const definitiveFailures = new Set<string>([
  ErrorCode.InvalidInput,
  ErrorCode.CustomerChanged,
  ErrorCode.PriceChanged,
  ErrorCode.InsufficientStock,
  ErrorCode.Forbidden,
  ErrorCode.NotFound,
  ErrorCode.IdempotencyConflict,
])

Page({
  data: {
    ...baseView,
    ...presentBasket([]),
    customer: null as ReturnType<typeof presentCustomer> | null,
    pending: false,
    submitting: false,
    problem: '',
  },
  direct: undefined as DirectPurchase | undefined,
  user: '',
  onLoad(options) {
    if (options.id === undefined && options.quantity === undefined) return
    const quantity = /^[1-9]\d*$/.test(options.quantity ?? '') ? Number(options.quantity) : 0
    this.direct = {
      id: options.id ?? '',
      quantity: Number.isSafeInteger(quantity) && quantity > 0 ? quantity : 0,
    }
  },
  onShow() {
    return this.reload()
  },
  onHide() {
    hideScreen(this)
    this.user = ''
    this.setData({ customer: null, valid: false, pending: false, problem: '' })
  },
  onUnload() {
    this.onHide()
  },
  reload() {
    this.setData({ customer: null, valid: false, pending: false })
    return loadScreen(this, async (active) => {
      const user = await buyer()
      if (!active()) return
      this.user = user
      let pending = false
      try {
        pending = !!findAttempt(user)
      } catch {
        this.setData({ error: t.saveError })
        return
      }
      this.setData({ problem: '', pending })
      if (pending) return
      const [customer, products] = await Promise.all([client.customer(), client.products()])
      if (active())
        this.setData({
          customer: presentCustomer(customer),
          ...presentBasket(products, this.direct),
        })
    })
  },
  orders() {
    tab(Route.Orders)
  },
  cart() {
    tab(Route.Cart)
  },
  async place() {
    const { submitting, busy, customer, items, valid } = this.data
    const user = this.user
    if (submitting || busy || this.data.error || !user) return
    let previous: Attempt | undefined
    try {
      previous = findAttempt(user)
    } catch {
      this.setData({ problem: t.saveError })
      return
    }
    if (previous && !this.data.pending) {
      this.setData({ pending: true, customer: null, valid: false })
      return
    }
    if (!previous && (!valid || !customer)) return
    this.setData({ submitting: true, problem: '' })
    let request: Attempt
    try {
      request = previous ?? {
        ...(await newAttempt(customer!.version, items)),
        fromBag: !this.direct,
      }
      if (this.user !== user) {
        this.setData({ submitting: false })
        return
      }
      // Another checkout may have reserved the slot while the platform generated the key.
      if (!previous && findAttempt(user)) {
        this.setData({ submitting: false, pending: true, customer: null, valid: false })
        return
      }
      saveAttempt(user, request)
    } catch {
      this.setData({ submitting: false, problem: t.saveError })
      return
    }
    try {
      // An expired session may be replaced before a retry. Never replay another buyer's basket.
      if ((await buyer()) !== user) {
        this.setData({ submitting: false })
        if (this.user) await this.reload()
        return
      }
      const result = await client.placeOrder(request.data, request.key)
      saveAttempt(user)
      if (request.fromBag) deduct(request.data)
      if (this.user !== user) {
        this.setData({ submitting: false })
        return
      }
      wx.redirectTo({
        url: byId(Route.Receipt, result.id),
        fail: () => tab(Route.Orders),
      })
    } catch (err) {
      if (err instanceof ApiError && definitiveFailures.has(err.code)) {
        try {
          saveAttempt(user)
        } catch {
          this.setData({
            submitting: false,
            pending: true,
            problem: t.saveError,
            customer: null,
            valid: false,
          })
          return
        }
        if (this.user === user) await this.reload()
      } else {
        this.setData({ pending: true, customer: null, valid: false })
      }
      this.setData({ submitting: false, problem: failure(err) })
    }
  },
})
