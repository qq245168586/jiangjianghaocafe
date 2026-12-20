import { Role, type OrderStatus, type Product, type ProductMetadata } from './models'

export interface Receipt {
  id: string
  state: string
  version: number
}
export interface CategoryAttributeOptions {
  name: string
  values: string[]
  multiple?: boolean
}
export interface CategoryInput {
  name: string
  description?: string
  attributeNames: string[]
  /** Omitting groups preserves matching suggestions on update. An empty array clears them. */
  attributeOptions?: CategoryAttributeOptions[]
  tags: string[]
  version?: number
}
export interface ProductCategory extends CategoryInput {
  id: string
  version: number
}
export interface Bean extends ProductMetadata {
  initialSpec?: Spec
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
  specName?: string
  stock?: number
  previousStock?: number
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

export interface FolderInput { name: string; parentId: string; version: number }
export interface Folder extends FolderInput { id: string }
export interface ArticleInput { title: string; folderId: string; version: number; content: string }
export interface ArticleSummary extends Omit<ArticleInput, 'content'> { id: string; updatedAt: string; updatedBy: string }
export interface Article extends ArticleSummary { content: string }
export interface KnowledgeIndex { folders: Folder[]; articles: ArticleSummary[] }
export interface KnowledgeHit extends ArticleSummary { snippet: string }
