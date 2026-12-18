import type {
  ClientRequest, CreateCustomer, Customer, Message, Order, PlaceOrder, Product,
  Revocation, Session, Transport, User,
} from './models'
import { ApiError, ErrorCode } from './locale'
export * from './models'
export * from './locale'

const version = '/api/v1'
const staff = version + '/staff'
const mini = version + '/mini'
const paths = {
  logout: version + '/common/sessions/current',
  staffLogin: staff + '/sessions',
  miniLogin: mini + '/sessions',
  products: mini + '/products',
  customer: mini + '/customer',
  miniOrders: mini + '/orders',
  staffOrders: staff + '/orders',
  customers: staff + '/customers',
  messages: staff + '/messages',
  sales: staff + '/sales',
} as const
const headers = { json: 'Content-Type', auth: 'Authorization', retry: 'Idempotency-Key' } as const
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
  async function request<T>(path: string, method: ClientRequest['method'] = http.read,
    body?: unknown, key?: string, credential: string | null = token): Promise<T> {
    const requestHeaders: Record<string, string> = {}
    if (body !== undefined) requestHeaders[headers.json] = mediaType
    if (credential) requestHeaders[headers.auth] = authScheme + credential
    if (key) requestHeaders[headers.retry] = key
    const { status, data } = await transport({ path, method, body, headers: requestHeaders })
    if (status < http.ok || status >= http.redirect) {
      const code = (data as {code?: unknown} | null)?.code
      throw new ApiError(typeof code === 'string' ? code : ErrorCode.InternalError, status)
    }
    return data as T
  }
  async function login(path: string, body: object): Promise<Session> {
    setToken('')
    const attempt = generation
    const session = await request<Session>(path, http.create, body, undefined, null)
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
  return { setToken, request, login, logout }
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

export function createStaffClient(transport: Transport) {
  const { setToken, request, login, logout } = connection(transport)
  return {
    setToken, logout,
    staffLogin: (account: string, password: string) => login(paths.staffLogin, { account, password }),
    staffOrders: () => request<Order[]>(paths.staffOrders),
    staffOrder: (id: string) => request<Order>(resource(paths.staffOrders, id)),
    messages: () => request<Message[]>(paths.messages),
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
