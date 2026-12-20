import type { Product, OrderLine, PlaceOrder } from '@client'
import { notify, t, quantityAllowed, quantityLimit } from './resources'

const cartKey = __STORAGE_PREFIX__ + 'bag.v1'
const pendingKey = __STORAGE_PREFIX__ + 'pending.v1.'
const cartTabIndex = 1
const maxBadge = 99
// SKU codes are data even when their names overlap with built-in JS properties.
const skuCode = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/
const copyCounts = (source?: Record<string, number>): Record<string, number> =>
  Object.assign(Object.create(null), source)
let counts = copyCounts()
function isId(value: unknown): value is string {
  return typeof value === 'string' && skuCode.test(value)
}
const cached: unknown = wx.getStorageSync(cartKey)
if (cached && typeof cached === 'object' && !Array.isArray(cached)) {
  for (const [id, value] of Object.entries(cached)) {
    if (isId(id) && typeof value === 'number' && Number.isSafeInteger(value) && value > 0)
      counts[id] = value
  }
}
const count = () => Object.values(counts).reduce((a, b) => a + b, 0)

export function updateBadge() {
  const quantity = count()
  // Non-tab pages have no badge. Refresh when the next tab becomes visible.
  const ignoreMissingTab = () => undefined
  if (quantity)
    wx.setTabBarBadge({
      fail: ignoreMissingTab,
      index: cartTabIndex,
      text: quantity > maxBadge ? maxBadge + '+' : String(quantity),
    })
  else wx.removeTabBarBadge({ fail: ignoreMissingTab, index: cartTabIndex })
}

function persist(next: Record<string, number>) {
  try {
    wx.setStorageSync(cartKey, next)
  } catch {
    notify(t.saveError)
    return false
  }
  counts = copyCounts(next)
  updateBadge()
  return true
}
export function change(id: string, value: number) {
  if (!isId(id) || !Number.isSafeInteger(value)) return false
  const next = copyCounts(counts)
  if (value > 0) next[id] = value
  else delete next[id]
  return persist(next)
}

export function add(p: Product, amount = 1) {
  const next = (counts[p.id] || 0) + amount
  if (!quantityAllowed(amount, quantityLimit(p)) || !quantityAllowed(next, quantityLimit(p)))
    return notify(t.noStock)
  if (change(p.id, next)) notify(t.added)
}

export interface DirectPurchase {
  id: string
  quantity: number
}

export function lines(products: Product[], direct?: DirectPurchase) {
  const quantities = direct ? { [direct.id]: direct.quantity } : counts
  return Object.entries(quantities).map(([skuId, quantity]) => {
    const p = products.find((p) => p.id === skuId)
    return {
      skuId,
      quantity,
      artworkKey: p?.artworkKey,
      name: p?.name ?? t.removed,
      priceFen: p?.priceFen ?? 0,
      weightGrams: p?.weightGrams ?? 0,
      available: p ? quantityLimit(p) : 0,
      specName: p?.specName,
    }
  })
}
export const totals = (items: OrderLine[]) =>
  items.reduce(
    (sum, l) => ({
      grams: sum.grams + l.weightGrams * l.quantity,
      amount: sum.amount + l.quantity * l.priceFen,
    }),
    { grams: 0, amount: 0 }
  )

export function reorder(items: OrderLine[], products: Product[]) {
  let unavailable = false
  const proposed = copyCounts(counts)
  for (const item of items) {
    const product = products.find((p) => p.id === item.skuId)
    if (
      !product ||
      !quantityLimit(product) ||
      !isId(item.skuId) ||
      !Number.isSafeInteger(item.quantity) ||
      item.quantity < 1
    ) {
      unavailable = true
      continue
    }
    const next = (proposed[item.skuId] || 0) + item.quantity
    proposed[item.skuId] = next
    if (next > quantityLimit(product)) unavailable = true
  }
  if (!persist(proposed)) return t.saveError
  return unavailable ? t.stale : t.again
}

export interface Attempt {
  fromBag: boolean
  key: string
  data: PlaceOrder
}
const nonceBytes = 16
const hexBase = 16
const hexWidth = 2
const keyPrefix = 'mini-v2-'
export async function newAttempt(
  customerVersion: number,
  items: OrderLine[]
): Promise<Omit<Attempt, 'fromBag'>> {
  const { randomValues } = await wx.getRandomValues({ length: nonceBytes })
  if (randomValues.byteLength !== nonceBytes) throw Error()
  const key =
    keyPrefix +
    Array.from(new Uint8Array(randomValues), (byte) =>
      byte.toString(hexBase).padStart(hexWidth, '0')
    ).join('')
  return {
    key,
    data: {
      customerVersion,
      items: items.map((l) => ({
        skuId: l.skuId,
        quantity: l.quantity,
        expectedPriceFen: l.priceFen,
      })),
    },
  }
}
const maxLines = 100
const submissionKey = /^mini-[a-z0-9]+-[a-z0-9]+$/
function exactKeys(value: unknown, expected: object) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const keys = Object.keys(expected)
  return (
    Object.keys(value).length === keys.length &&
    keys.every((k) => Object.prototype.hasOwnProperty.call(value, k))
  )
}
// Stored values are untrusted. Don't forward extra fields or generate another key after corruption.
function validate(value: unknown): Attempt {
  const attempt = value as Attempt
  const { key, fromBag, data } = attempt
  if (
    !exactKeys(attempt, { key, fromBag, data }) ||
    typeof key !== 'string' ||
    !submissionKey.test(key) ||
    typeof fromBag !== 'boolean' ||
    !data
  )
    throw Error()
  const { customerVersion, items } = data
  if (
    !exactKeys(data, { customerVersion, items }) ||
    !Number.isSafeInteger(customerVersion) ||
    customerVersion < 1 ||
    !Array.isArray(items) ||
    !quantityAllowed(items.length, maxLines)
  )
    throw Error()
  for (const row of items) {
    const { skuId, quantity, expectedPriceFen } = row
    if (
      !exactKeys(row, { skuId, quantity, expectedPriceFen }) ||
      !isId(skuId) ||
      !Number.isSafeInteger(quantity) ||
      quantity < 1 ||
      !Number.isSafeInteger(expectedPriceFen) ||
      expectedPriceFen < 1
    )
      throw Error()
  }
  return attempt
}
export function findAttempt(user: string): Attempt | undefined {
  const value: unknown = wx.getStorageSync(pendingKey + user)
  if (value === undefined || value === '') return
  return validate(value)
}
export function saveAttempt(user: string, attempt?: Attempt) {
  if (attempt) wx.setStorageSync(pendingKey + user, validate(attempt))
  else wx.removeStorageSync(pendingKey + user)
}
export function deduct(data: PlaceOrder) {
  const next = copyCounts(counts)
  for (const l of data.items) {
    const rem = (next[l.skuId] || 0) - l.quantity
    if (rem > 0) next[l.skuId] = rem
    else delete next[l.skuId]
  }
  return persist(next)
}
