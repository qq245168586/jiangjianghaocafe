export const Role = { Admin: 'ADMIN', Sales: 'SALES', OrderManager: 'ORDER_MANAGER', Buyer: 'BUYER' } as const
export type Role = typeof Role[keyof typeof Role]

export const OrderStatus = {
  Unpaid: 'UNPAID',
  ToShip: 'TO_SHIP',
  Shipped: 'SHIPPED',
  Completed: 'COMPLETED',
  Closed: 'CLOSED',
} as const
export type OrderStatus = typeof OrderStatus[keyof typeof OrderStatus]

export const CustomerType = { Company: 'COMPANY', SoleTrader: 'SOLE_TRADER' } as const
export type CustomerType = typeof CustomerType[keyof typeof CustomerType]

export interface User {
  id: string
  name: string
  role: Role
}
export interface Session {
  token: string
  user: User
}
export interface Customer {
  id: string
  name: string
  salesId: string
  salesName: string
  contact: string
  phone: string
  address: string
  version: number
}
export interface CreateCustomer {
  type: CustomerType
  name: string
  operatorName?: string
  creditCode: string
  licenseRef: string
  contact: string
  phone: string
  address: string
  salesId?: string
}
export interface ProductAttribute {
  name: string
  value: string
}
export interface ProductMetadata {
  categoryId?: string
  description?: string
  attributes?: ProductAttribute[]
  tags?: string[]
}
export interface Product extends ProductMetadata {
  productId?: string
  id: string
  name: string
  origin: string
  category?: string
  process?: string
  artworkKey?: string
  featured?: boolean
  roast: string
  flavor: string
  weightGrams: number
  priceFen: number
  available: number
  unlimited?: boolean
  specName?: string
  specCode?: string
  specVersion?: number
  threshold?: number
}
export interface PlaceOrder {
  customerVersion: number
  items: { skuId: string; quantity: number; expectedPriceFen: number }[]
}
export interface OrderLine {
  specName?: string
  artworkKey?: string
  skuId: string
  name: string
  quantity: number
  priceFen: number
  weightGrams: number
}
export interface Order {
  id: string
  customerId: string
  customerName: string
  salesId: string
  salesName: string
  totalFen: number
  status: OrderStatus
  createdAt: string
  items: OrderLine[]
  carrier?: string
  trackingNo?: string
}
export interface Message {
  read?: boolean
  id: string
  orderId: string
  customerName: string
  totalFen: number
  createdAt: string
}
export interface Revocation { id: string; state: string; version: number }
export interface ClientRequest {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE'
  path: string
  headers: Record<string, string>
  body?: unknown
}
export interface ClientResponse<T = unknown> {
  status: number
  data: T
  // Minimal platform-neutral subset of the Fetch headers contract.
  headers?: { get(name: string): string | null }
}
export type Transport = (request: ClientRequest) => Promise<ClientResponse>
