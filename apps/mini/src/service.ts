import {
  ApiError,
  ErrorCode,
  Role,
  createMiniClient,
  errorText,
  type Transport,
  type ClientResponse,
  type User,
} from '@client'
import { t } from './resources'

const requestTimeoutMs = 12000
const renewable = !__BUYER_CODE__ && /^https:/i.test(__API_ORIGIN__)
const renewalPath = '/api/v1/common/sessions/refresh'
const loginPath = '/api/v1/mini/sessions'
const refreshHeader = 'X-Refresh-Token'
const accessHeader = 'Authorization'
const sessionMode = { 'X-Session-Mode': 'mini' }
const bearer = 'Bearer '
const expired = 401
const successStatus = 200
const unauthorized = () => new ApiError(ErrorCode.Unauthorized, expired)

const send: Transport = (request) =>
  new Promise((resolve, reject) => {
    if (!__API_ORIGIN__) return reject(new ApiError(ErrorCode.InternalError))
    wx.request({
      url: __API_ORIGIN__ + request.path,
      method: request.method,
      header: request.headers,
      ...(request.body === undefined ? {} : { data: request.body as Record<string, unknown> }),
      timeout: requestTimeoutMs,
      success: (result) => {
        const headers = Object.entries(result.header ?? {})
        resolve({
          status: result.statusCode,
          data: result.data,
          headers: {
            get: (name) =>
              headers.find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1] ?? null,
          },
        })
      },
      fail: () => reject(new ApiError(ErrorCode.Network)),
    })
  })

// A lease exists only for this running mini program. A cold start uses a new
// wx.login code. Neither credential enters storage, page data or URLs.
interface Lease {
  userId: string
  access: string
  refresh: string
  pending?: Promise<void>
}
let active: Lease | undefined
let session: Promise<string> | undefined

function assertBuyer(user?: User): string {
  if (typeof user?.id !== 'string' || !user.id.trim() || user.role !== Role.Buyer)
    throw unauthorized()
  return user.id
}
function readLease(response: ClientResponse): Lease {
  if (response.status === expired) throw unauthorized()
  if (response.status !== successStatus)
    throw new ApiError(ErrorCode.InternalError, response.status)
  const userId = assertBuyer((response.data as { user?: User } | null)?.user)
  const auth = response.headers?.get(accessHeader)
  const refresh = response.headers?.get(refreshHeader)
  const access = auth?.startsWith(bearer) ? auth.slice(bearer.length) : ''
  if (!access || !refresh || /[\s,]/.test(access) || /[\s,]/.test(refresh)) throw unauthorized()
  return { userId, access, refresh }
}

function clearSession() {
  active = undefined
  session = undefined
  client.setToken('')
}
async function renew(lease: Lease) {
  try {
    const next = readLease(
      await send({
        path: renewalPath,
        method: 'POST',
        headers: { ...sessionMode, [refreshHeader]: lease.refresh },
      })
    )
    if (active !== lease || next.userId !== lease.userId) throw unauthorized()
    lease.access = next.access
    lease.refresh = next.refresh
    client.setToken(next.access)
  } catch (error) {
    if (active === lease && error instanceof ApiError && error.code === ErrorCode.Unauthorized)
      clearSession()
    throw error
  } finally {
    lease.pending = undefined
  }
}

const transport: Transport = async (request) => {
  const auth = request.headers[accessHeader]
  if (!renewable || !auth) return send(request)
  const lease = active
  if (!lease || auth !== bearer + lease.access) throw unauthorized()
  const response = await send(request)
  if (active !== lease) throw unauthorized()
  if (response.status !== expired) return response
  // A late 401 for the previous bearer must not consume a second refresh.
  if (auth === bearer + lease.access) await (lease.pending ??= renew(lease))
  if (active !== lease) throw unauthorized()
  // Only retry once, preserving the exact order body and idempotency key.
  const retry = await send({
    ...request,
    headers: { ...request.headers, [accessHeader]: bearer + lease.access },
  })
  if (active !== lease) throw unauthorized()
  if (retry.status === expired) {
    clearSession()
    throw unauthorized()
  }
  return retry
}
export const client = createMiniClient(transport)

async function login() {
  if (__BUYER_CODE__) return assertBuyer((await client.miniLogin(__BUYER_CODE__)).user)
  if (!renewable) throw new ApiError(ErrorCode.InternalError)
  const { code } = await wx.login({})
  if (!code) throw unauthorized()
  const lease = readLease(
    await send({
      path: loginPath,
      method: 'POST',
      headers: { ...sessionMode, 'Content-Type': 'application/json' },
      body: { code },
    })
  )
  active = lease
  client.setToken(lease.access)
  return lease.userId
}
export async function buyer() {
  const attempt = (session ??= login())
  try {
    return await attempt
  } catch (error) {
    if (session === attempt) clearSession()
    throw error
  }
}

export function failure(err: unknown) {
  if (err instanceof ApiError && err.code === ErrorCode.Unauthorized) {
    // HTTPS already invalidates just the failed lease. A stale view must not
    // sign out a buyer who has since obtained a different login.
    if (!renewable) clearSession()
    return t.unavailable
  }
  return errorText(err)
}
interface LoadState {
  busy: boolean
  error: string
}
interface Screen {
  data: LoadState
  setData: (updates: Partial<LoadState>) => void
}
export const baseView = { busy: false, error: '', t }
const requests = new WeakMap<Screen, object>()
export function hideScreen(page: Screen) {
  requests.delete(page)
  page.setData({ busy: false, error: '' })
}
export async function loadScreen(
  page: Screen,
  task: (active: () => boolean) => Promise<void>,
  auth = true
) {
  if (page.data.busy) return
  const ticket = {}
  requests.set(page, ticket)
  const active = () => requests.get(page) === ticket
  page.setData({ busy: true, error: '' })
  try {
    if (auth) await buyer()
    if (active()) await task(active)
  } catch (err) {
    if (active()) page.setData({ error: failure(err) })
  } finally {
    if (active()) {
      requests.delete(page)
      page.setData({ busy: false })
    }
  }
}
