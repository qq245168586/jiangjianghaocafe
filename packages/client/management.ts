import { Role, type OrderStatus, type Product } from './models'

export interface Receipt {
  id: string
  state: string
  version: number
}
export interface Bean {
  name: string
  origin: string
  category: string
  roast: string
  flavor: string
  mainImage: string
  specIds?: string[]
  version?: number
}
export interface BeanDetail {
  id: string
  bean: Bean
  visible: boolean
  skus: Product[]
}
export interface Publish {
  visible: boolean
  version: number
}
export interface Spec {
  code: string
  weightGrams: number
  priceFen: number
  threshold: number
  version?: number
}
export interface InventoryChange {
  quantityDelta: number
  reason: string
  batch?: string
  roastDate?: string
  version: number
}
export interface Movement {
  id: string
  skuId: string
  quantityDelta: number
  reason: string
  at: string
  operator: string
}
export interface StockLedger {
  movements: Movement[]
  version: number
}
export interface ReportQuery {
  from: string
  to: string
  salesId?: string
}
export interface Report {
  salesId?: string
  salesName?: string
  netFen: number
  paidOrders: number
  buyers: number
  averageFen?: number
  netGrams: number
  placed: number
}
export const ExportKind = { Sales: Role.Sales, Invoices: 'INVOICES', Orders: 'ORDERS' } as const
export type ExportKind = typeof ExportKind[keyof typeof ExportKind]
export interface Export extends ReportQuery {
  kind: ExportKind
}
export interface FileLink {
  url: string
  expiresAt: string
}
export const UploadKind = { License: 'LICENSE', Permit: 'PERMIT', Product: 'PRODUCT', Return: 'RETURN' } as const
export type UploadKind = typeof UploadKind[keyof typeof UploadKind]
export interface Upload {
  kind: UploadKind
  contentType: string
  bytes: number
  sha256: string
}
export interface UploadTicket {
  ref: string
  uploadUrl: string
  expiresAt: string
}
export interface LicenseData {
  creditCode?: string
  name?: string
  operatorName?: string
  confidence?: number
}
export interface StaffInvite {
  name: string
  phone: string
  role: typeof Role.Admin | typeof Role.Sales | typeof Role.OrderManager
  proof?: string
}
export interface Invitation {
  mobile: string
  version: number
}
export interface InviteLink extends FileLink {
  inviteId: string
}
export interface Settings {
  servicePhone: string
  returnAddress: string
  baseFreightFen: number
  regions: string[]
  version: number
}
export interface PayState {
  orderId: string
  status: OrderStatus
  verifying: boolean
  paidFen: number
  paidAt?: string
}
export interface TrackingEvent {
  at: string
  text: string
}
export interface Parcel {
  carrier: string
  trackingNo: string
  history: TrackingEvent[]
}
