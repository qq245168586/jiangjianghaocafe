import { OrderStatus, Role, CustomerType, statusText } from '@client'
import type { CreateCustomer, Customer, Message, Order, Parcel, PayState, User } from '@client'
import { RECENT_LIMIT, SHANGHAI_OFFSET_MS } from './config'
import { zh } from './zh'
import { Draft } from './fields'

export const Tab = { Home: 0, Orders: 1, Customers: 2, Messages: 3 } as const
export type Tab = typeof Tab[keyof typeof Tab]
export const Tool = { Catalog: 'catalog', Knowledge: 'knowledge', Reports: 'reports', Team: 'staffTeam' } as const
export type Tool = typeof Tool[keyof typeof Tool]
export const Panel = { Order: 0, Customer: 1, Create: 2 } as const
export type Panel = typeof Panel[keyof typeof Panel]
export const statuses = Object.values(OrderStatus)
export const kinds = Object.values(CustomerType)
const commonFields = [Draft.CreditCode, Draft.LicenseRef, Draft.Contact, Draft.Phone, Draft.Address] as const
const companyFields = [Draft.Name, ...commonFields] as const
const soleFields = [Draft.Name, Draft.OperatorName, ...commonFields] as const
type DraftField = typeof soleFields[number]
export const fieldsFor = (type: CustomerType): readonly DraftField[] =>
  type === CustomerType.SoleTrader ? soleFields : companyFields

export function shortTime(raw: string): string {
  const time = Date.parse(raw)
  if (!Number.isFinite(time)) return zh.dash
  return new Date(time + SHANGHAI_OFFSET_MS).toISOString().slice(5, 16).replace('T', ' ')
}

export interface Snapshot {
  orders: Order[]
  customers: Customer[]
  messages: Message[]
  sales: User[]
}

export interface Inputs {
  account: string
  password: string
  query: string
  status: OrderStatus | undefined
  filter: string
  assignedTo: string
  carrier: string
  trackingNo: string
}

export interface State extends Snapshot, Inputs {
  user?: User
  tab: Tab
  tool?: Tool
  panel?: Panel
  busy: boolean
  offline: boolean
  error: string
  notice: string
  order?: Order
  payment?: PayState
  parcel?: Parcel
  customer?: Customer
  linked?: Pick<Customer, 'id' | 'name'>
  draft: CreateCustomer
}

export const closedPanel = (salesId = '') => ({
  panel: undefined, order: undefined, payment: undefined, parcel: undefined, customer: undefined, error: '',
  assignedTo: '', carrier: '', trackingNo: '',
  draft: {
    type: CustomerType.Company, name: '', operatorName: '', creditCode: '',
    licenseRef: '', contact: '', phone: '', address: '', salesId,
  },
})

export const emptyFilters = { query: '', filter: '', status: undefined, linked: undefined }

export function initialState(): State {
  return {
    ...closedPanel(), ...emptyFilters, user: undefined, tool: undefined, account: '', password: '',
    busy: false, offline: false, notice: '', tab: Tab.Home,
    orders: [], customers: [], messages: [], sales: [],
  }
}

export const isAdmin = (s: State) => s.user?.role === Role.Admin
export const isDispatcher = (s: State) => s.user?.role === Role.OrderManager
export function canShip(s: State) {
  const { order, payment } = s
  if (order?.status !== OrderStatus.ToShip) return false
  return (isAdmin(s) || isDispatcher(s)) && payment?.orderId === order.id && payment.status === order.status &&
    !payment.verifying && Boolean(payment.paidAt?.trim()) && payment.paidFen === order.totalFen && payment.paidFen > 0
}
const titles = [zh.detail, zh.customerDetail, zh.addCustomer]

export function select(s: State) {
  const admin = isAdmin(s)
  const dispatch = isDispatcher(s)
  const tabs = [admin ? zh.home : zh.workspace, zh.orders, zh.customers, zh.messages]
  const title = s.panel === undefined ? tabs[s.tab] : titles[s.panel]
  const matchesSales = (item: Customer | Order) => !s.filter || item.salesId === s.filter
  const query = s.query.trim().toLowerCase()
  const contains = (...parts: string[]) => parts.join(' ').toLowerCase().includes(query)
  const scoped = dispatch ? s.orders : s.orders.filter(matchesSales)
  const visibleOrders = scoped.filter(item =>
    (!s.status || item.status === s.status) &&
    (!s.linked || item.customerId === s.linked.id) &&
    (dispatch ? contains(item.customerName, item.id, item.trackingNo ?? '', item.carrier ?? '') :
      contains(item.customerName, item.id, item.salesName)))
  const visibleCustomers = s.customers.filter(item =>
    matchesSales(item) && contains(item.name, item.salesName))
  const recent = dispatch ? [] : scoped.slice(0, RECENT_LIMIT)
  const metrics = dispatch ? [] : [
    { title: zh.orderCount, count: scoped.length, tab: Tab.Orders, status: undefined },
    ...[OrderStatus.Unpaid, OrderStatus.ToShip].map(status => ({
      title: statusText(status), count: scoped.filter(item => item.status === status).length,
      tab: Tab.Orders, status,
    })),
    { title: zh.customerCount, count: s.customers.filter(matchesSales).length, tab: Tab.Customers, status: undefined },
  ]
  return { admin, dispatch, tabs, title, visibleOrders, visibleCustomers, recent, metrics,
    canShip: canShip(s), fields: fieldsFor(s.draft.type) }
}
