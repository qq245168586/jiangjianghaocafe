import { lines, totals, type DirectPurchase } from './cart'
import {
  money,
  OrderStatus,
  statusText,
  type Customer,
  type Order,
  type OrderLine,
  type Product,
} from '@client'
import {
  describe,
  styleFor,
  weight,
  chinaTime,
  guidance,
  quantityLimit,
  quantityAllowed,
} from './resources'

const maskedPhone = '****'
const phonePattern = /^(\d{3})\d{4}(\d{4})$/
const alreadyMasked = /^\d{3}\*{4}\d{4}$/
export function presentCustomer({
  id,
  name,
  contact,
  address,
  phone,
  salesName,
  version,
}: Customer) {
  const label = alreadyMasked.test(phone)
    ? phone
    : phonePattern.test(phone)
      ? phone.replace(phonePattern, '$1' + maskedPhone + '$2')
      : maskedPhone
  return { id, name, contact, address, phone: label, salesName, version }
}
export function publicProduct({
  id,
  name,
  productId,
  categoryId,
  description,
  specName,
  attributes,
  tags,
  unlimited,
  origin,
  category,
  process,
  artworkKey,
  featured,
  roast,
  flavor,
  weightGrams,
  priceFen,
  available,
}: Product): Product {
  return {
    id,
    name,
    productId,
    categoryId,
    description,
    specName,
    unlimited,
    attributes: attributes?.map(({ name, value }) => ({ name, value })),
    tags,
    origin,
    category,
    process,
    artworkKey,
    featured,
    roast,
    flavor,
    weightGrams,
    priceFen,
    available,
  }
}
export function presentProduct(product: Product) {
  return {
    ...publicProduct(product),
    art: styleFor(product.artworkKey),
    description: describe(product),
    limit: quantityLimit(product),
    weightLabel: product.specName || weight(product.weightGrams),
    price: money(product.priceFen),
  }
}
export function presentLine(item: OrderLine) {
  const { skuId, name, quantity, priceFen, weightGrams, artworkKey } = item
  return {
    skuId,
    name,
    quantity,
    priceFen,
    weightGrams,
    artworkKey,
    art: styleFor(item.artworkKey),
    weightLabel: item.specName || weight(item.weightGrams),
    price: money(item.priceFen),
    amount: money(item.priceFen * item.quantity),
  }
}
export function presentOrder(order: Order, detailed = false) {
  const { id, status, salesName } = order
  return {
    id,
    status,
    salesName,
    ...(detailed
      ? { customerName: order.customerName, carrier: order.carrier, trackingNo: order.trackingNo }
      : {}),
    items: order.items.map(presentLine),
    time: chinaTime(order.createdAt),
    statusLabel: statusText(order.status),
    unpaid: order.status === OrderStatus.Unpaid,
    hint: guidance[order.status],
    amount: money(order.totalFen),
  }
}

export function presentBasket(products: Product[], direct?: DirectPurchase) {
  const raw = lines(products, direct)
  const summary = totals(raw)
  return {
    items: raw.map((line) => ({ ...presentLine(line), available: line.available })),
    count: raw.reduce((acc, item) => acc + item.quantity, 0),
    amount: money(summary.amount),
    weight: raw.length && raw.every((item) => item.weightGrams > 0) ? weight(summary.grams) : '',
    valid: raw.length > 0 && raw.every((item) => quantityAllowed(item.quantity, item.available)),
  }
}
