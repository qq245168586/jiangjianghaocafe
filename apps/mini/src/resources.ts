import { OrderStatus, type Product } from '@client'
import * as copy from './zh-CN.json'

export const t = copy.t
export const Action = { retry: 'retry', change: 'change' } as const
// Bound a single order independently of whether the merchant tracks this SKU.
const maxUnitsPerOrder = 1_000_000
export const quantityLimit = (p: Product) => (p.unlimited ? maxUnitsPerOrder : p.available)
export const quantityAllowed = (value: number, available: number) =>
  Number.isSafeInteger(value) && value > 0 && Number.isSafeInteger(available) && value <= available

export const guidance: Record<OrderStatus, string> = {
  [OrderStatus.Unpaid]: copy.advice.Unpaid,
  [OrderStatus.ToShip]: copy.advice.ToShip,
  [OrderStatus.Shipped]: copy.advice.Shipped,
  [OrderStatus.Completed]: copy.advice.Completed,
  [OrderStatus.Closed]: copy.advice.Closed,
}
export const Route = {
  Catalog: '/pages/catalog',
  Cart: '/pages/cart',
  Orders: '/pages/orders',
  Product: '/pages/product',
  Checkout: '/pages/checkout',
  Receipt: '/pages/receipt',
} as const
export const tab = (url: string) => wx.switchTab({ url })
const Param = { id: '?id=', quantity: '&quantity=' } as const
export const byId = (route: string, id: string) => route + Param.id + encodeURIComponent(id)
export const directCheckout = (id: string, quantity: number) =>
  wx.navigateTo({ url: byId(Route.Checkout, id) + Param.quantity + quantity })
export const open = (url: string, id = '') => wx.navigateTo({ url: id ? byId(url, id) : url })
export const notify = (title: string) => wx.showToast({ title, icon: 'none' })
const icon = (name: string, tone = 'primary') => '/static/' + name + '-' + tone + '.png'
export const icons = {
  ShoppingBag: icon('ShoppingBag'),
  Search: icon('Search'),
  X: icon('X'),
  ArrowRight: icon('ArrowRight'),
  PlusWhite: icon('Plus', 'white'),
  Plus: icon('Plus'),
  Minus: icon('Minus'),
  ChevronRight: icon('ChevronRight'),
  RefreshCw: icon('RefreshCw'),
  MapPin: icon('MapPin'),
  Coffee: icon('Coffee'),
} as const
export const image = {
  brand: '/static/brand.png',
  icon: '/static/icon.png',
  ridge: '/static/ridge.png',
} as const
const artwork = __PRODUCT_ART__
export function styleFor(key?: string) {
  return typeof key === 'string' && Object.prototype.hasOwnProperty.call(artwork, key)
    ? { ...artwork[key] }
    : { tone: 'mist', src: image.brand }
}
export const describe = (p: Product) =>
  p.description || [p.roast, p.process].filter(Boolean).join(' · ')
const gramsPerKilo = 1000
export const weight = (grams: number) =>
  grams >= gramsPerKilo ? grams / gramsPerKilo + t.kilo : grams + t.gram

const chinaOffsetMs = 8 * 60 * 60 * 1000
const minutePrecision = 16
export function chinaTime(timestamp: string): string {
  const time = Date.parse(timestamp)
  return Number.isFinite(time)
    ? new Date(time + chinaOffsetMs).toISOString().slice(0, minutePrecision).replace('T', ' ')
    : timestamp
}
