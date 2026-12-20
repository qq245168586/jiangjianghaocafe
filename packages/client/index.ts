import { CredentialPurpose, sealCredentials, type LoginChallenge } from './envelope'
import type {
  ClientRequest, ClientResponse, CreateCustomer, Customer, Message, Order, PlaceOrder, Product,
  Revocation, Session, Transport, User,
} from './models'
import type {
  Folder, FolderInput, Article, ArticleInput, KnowledgeIndex, KnowledgeHit,
  Bean, BeanDetail, CategoryInput, ProductCategory, Export, FileLink, InventoryChange, Invitation, InviteLink,
  LicenseData, Movement, Parcel, PayState, Publish, Receipt, Report, ReportQuery,
  Settings, Spec, StaffInvite, StockLedger, Upload, UploadTicket,
} from './management'
import { ApiError, ErrorCode } from './locale'
export * from './models'
export * from './management'
export * from './locale'

const version = '/api/v1'
const staff = version + '/staff'
const mini = version + '/mini'
const knowledge = staff + '/knowledge'
const paths = {
  knowledge, folders: knowledge + '/folders', articles: knowledge + '/articles', searchKnowledge: knowledge + '/search',
  logout: version + '/common/sessions/current',
  loginChallenge: staff + '/login-challenge',
  staffLogin: staff + '/sessions',
  miniLogin: mini + '/sessions',
  products: mini + '/products',
  customer: mini + '/customer',
  miniOrders: mini + '/orders',
  staffOrders: staff + '/orders',
  customers: staff + '/customers',
  messages: staff + '/messages',
  sales: staff + '/sales',
  catalog: staff + '/catalog',
  categories: staff + '/categories',
  sku: staff + '/skus',
  reports: staff + '/reports/sales',
  employees: staff + '/employees',
  settings: staff + '/settings',
  exports: staff + '/exports',
  files: version + '/common/files',
  print: version + '/web/orders',
} as const
const headers = {
  json: 'Content-Type', auth: 'Authorization', retry: 'Idempotency-Key', stockVersion: 'X-Stock-Version',
} as const
const authScheme = 'Bearer '
const mediaType = 'application/json'
const http = { read: 'GET', create: 'POST', replace: 'PUT', remove: 'DELETE', ok: 200, redirect: 300 } as const
function resource(collection: string, id: string): string {
  if (!id || id === '.' || id === '..') throw new ApiError(ErrorCode.InvalidInput)
  return collection + '/' + encodeURIComponent(id)
}

/** Each client owns one session. The caller injects its platform transport. */
function connection(transport: Transport) {
  let token = ''
  let generation = 0
  const setToken = (next: string) => { token = next; generation++ }
  async function exchange<T>(path: string, method: ClientRequest['method'] = http.read,
    body?: unknown, key?: string, credential: string | null = token): Promise<ClientResponse<T>> {
    const requestHeaders: Record<string, string> = {}
    if (body !== undefined) requestHeaders[headers.json] = mediaType
    if (credential) requestHeaders[headers.auth] = authScheme + credential
    if (key) requestHeaders[headers.retry] = key
    const result = await transport({ path, method, body, headers: requestHeaders })
    const { status, data } = result
    if (status < http.ok || status >= http.redirect) {
      const code = (data as {code?: unknown} | null)?.code
      throw new ApiError(typeof code === 'string' ? code : ErrorCode.InternalError, status)
    }
    return result as ClientResponse<T>
  }
  async function request<T>(...args: Parameters<typeof exchange>): Promise<T> {
    return (await exchange<T>(...args)).data
  }
  async function login(path: string, body: object): Promise<Session> {
    setToken('')
    const attempt = generation
    let wire = body
    if (path === paths.staffLogin) {
      const challenge = await request<LoginChallenge>(paths.loginChallenge, http.read, undefined, undefined, null)
      if (generation !== attempt) throw new ApiError(ErrorCode.Unauthorized)
      try {
        wire = await sealCredentials(challenge, body, CredentialPurpose.login)
      } catch {
        throw new ApiError(ErrorCode.InvalidInput)
      }
      if (generation !== attempt) throw new ApiError(ErrorCode.Unauthorized)
    }
    const session = await request<Session>(path, http.create, wire, undefined, null)
    if (typeof session?.token !== 'string' || !session.token.trim()) throw new ApiError(ErrorCode.Unauthorized)
    if (generation !== attempt) {
      // Never restore an obsolete login or send the active user's token to revoke it.
      if (session.token !== token) {
        void request<Revocation>(paths.logout, http.remove, undefined, undefined, session.token)
          .catch(() => undefined)
      }
      throw new ApiError(ErrorCode.Unauthorized)
    }
    setToken(session.token)
    return session
  }
  function logout(): Promise<Revocation> {
    // request captures its own headers synchronously before awaiting the transport.
    const pending = request<Revocation>(paths.logout, http.remove)
    setToken('')
    return pending
  }
  return { setToken, request, exchange, login, logout }
}

export function createMiniClient(transport: Transport) {
  const { setToken, request, login, logout } = connection(transport)
  return {
    setToken, logout,
    miniLogin: (code: string) => login(paths.miniLogin, { code }),
    products: () => request<Product[]>(paths.products, http.read, undefined, undefined, null),
    customer: () => request<Customer>(paths.customer),
    miniOrders: () => request<Order[]>(paths.miniOrders),
    miniOrder: (id: string) => request<Order>(resource(paths.miniOrders, id)),
    placeOrder: (input: PlaceOrder, key: string) => request<Order>(paths.miniOrders, http.create, input, key),
  }
}

function salesQuery({ from, to, salesId }: ReportQuery): string {
  const range = salesId === undefined ? { from, to } : { from, to, salesId }
  return Object.entries(range).map(([key, value]) => key + '=' + encodeURIComponent(value)).join('&')
}

const ledgerPath = (skuId: string) => resource(paths.sku, skuId) + '/movements'

export function createStaffClient(transport: Transport) {
  const { setToken, request, exchange, login, logout } = connection(transport)

  // Reservations and cancellations append movements but do not advance the manual revision.
  // Always read rows and revision together. A missing or corrupt revision must prevent editing.
  async function stockLedger(skuId: string): Promise<StockLedger> {
    const { data, headers: responseHeaders } = await exchange<Movement[]>(ledgerPath(skuId))
    const revision = responseHeaders?.get(headers.stockVersion)
    if (!revision || !/^[1-9][0-9]*$/.test(revision) || !Number.isSafeInteger(Number(revision))) {
      throw new ApiError(ErrorCode.InvalidStatus)
    }
    return { movements: data, version: Number(revision) }
  }

  return {
    setToken, logout,
    knowledge: () => request<KnowledgeIndex>(paths.knowledge),
    article: (id: string) => request<Article>(resource(paths.articles, id)),
    searchKnowledge: (query: string) => request<{hits: KnowledgeHit[]}>(paths.searchKnowledge, http.create, {query}),
    createFolder: (input: FolderInput) => request<Folder>(paths.folders, http.create, input),
    updateFolder: (id: string, input: FolderInput) => request<Folder>(resource(paths.folders, id), http.replace, input),
    deleteFolder: (id: string, version: number) => request<{id:string}>(resource(paths.folders, id) + '/delete', http.create, {version}),
    createArticle: (input: ArticleInput) => request<Article>(paths.articles, http.create, input),
    updateArticle: (id: string, input: ArticleInput) => request<Article>(resource(paths.articles, id), http.replace, input),
    deleteArticle: (id: string, version: number) => request<{id:string}>(resource(paths.articles, id) + '/delete', http.create, {version}),
    staffLogin: (account: string, password: string) => login(paths.staffLogin, { account, password }),
    staffOrders: () => request<Order[]>(paths.staffOrders),
    staffOrder: (id: string) => request<Order>(resource(paths.staffOrders, id)),
    messages: () => request<Message[]>(paths.messages),
    markRead: (id: string) => request<Receipt>(resource(paths.messages, id) + '/read', http.replace),
    staffPayment: (id: string) => request<PayState>(resource(paths.staffOrders, id) + '/payment'),
    staffParcel: (id: string) => request<Parcel>(resource(paths.staffOrders, id) + '/parcel'),
    printCopy: (id: string) => request<Order>(resource(paths.print, id) + '/print'),
    employees: () => request<User[]>(paths.employees),
    inviteStaff: (input: StaffInvite) => request<Receipt>(paths.employees, http.create, input),
    settings: () => request<Settings>(paths.settings),
    updateSettings: (input: Settings) => request<Receipt>(paths.settings, http.replace, input),
    reports: (query: ReportQuery) => request<Report[]>(paths.reports + '?' + salesQuery(query)),
    newExport: (input: Export) => request<Receipt>(paths.exports, http.create, input),
    getExport: (id: string) => request<FileLink>(resource(paths.exports, id)),
    upload: (input: Upload) => request<UploadTicket>(paths.files, http.create, input),
    readFile: (id: string) => request<FileLink>(resource(paths.files, id) + '/link'),
    ocr: (id: string) => request<LicenseData>(resource(paths.files, id) + '/ocr', http.create),
    catalog: () => request<BeanDetail[]>(paths.catalog),
    categories: () => request<ProductCategory[]>(paths.categories),
    createCategory: (input: CategoryInput) => request<ProductCategory>(paths.categories, http.create, input),
    updateCategory: (id: string, input: CategoryInput) =>
      request<ProductCategory>(resource(paths.categories, id), http.replace, input),
    deleteCategory: (id: string) => request<Receipt>(resource(paths.categories, id), http.remove),
    createBean: (input: Bean) => request<BeanDetail>(paths.catalog, http.create, input),
    updateBean: (id: string, input: Bean) => request<BeanDetail>(resource(paths.catalog, id), http.replace, input),
    publish: (id: string, input: Publish) =>
      request<Receipt>(resource(paths.catalog, id) + '/visibility', http.replace, input),
    editSku: (id: string, skuId: string, input: Spec) =>
      request<Product>(resource(resource(paths.catalog, id) + '/skus', skuId), http.replace, input),
    stockLedger,
    movements: (skuId: string) => request<Movement[]>(ledgerPath(skuId)),
    adjustStock: (skuId: string, input: InventoryChange, key: string) =>
      request<Movement>(ledgerPath(skuId), http.create, input, key),
    invite: (id: string, input: Invitation) =>
      request<InviteLink>(resource(paths.customers, id) + '/invitations', http.create, input),
    customers: () => request<Customer[]>(paths.customers),
    sales: () => request<User[]>(paths.sales),
    createCustomer: (input: CreateCustomer) => request<Customer>(paths.customers, http.create, input),
    transfer: (id: string, salesId: string, version: number) =>
      request<Customer>(resource(paths.customers, id) + '/sales', http.replace, { salesId, version }),
    ship: (id: string, carrier: string, trackingNo: string) =>
      request<Order>(resource(paths.staffOrders, id) + '/shipment', http.create, { carrier, trackingNo }),
  }
}
export type StaffClient = ReturnType<typeof createStaffClient>
export type MiniClient = ReturnType<typeof createMiniClient>
