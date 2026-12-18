import { ApiError, ErrorCode, Role, createMiniClient, errorText, type Transport } from '@client'
import { t } from './resources'

const requestTimeoutMs = 12000
const transport: Transport = (request) =>
  new Promise((resolve, reject) => {
    if (!__API_ORIGIN__) return reject(new ApiError(ErrorCode.InternalError))
    wx.request({
      url: __API_ORIGIN__ + request.path,
      method: request.method,
      header: request.headers,
      data: request.body as Record<string, unknown> | undefined,
      timeout: requestTimeoutMs,
      success: (result) => resolve({ status: result.statusCode, data: result.data }),
      fail: () => reject(new ApiError(ErrorCode.Network)),
    })
  })
export const client = createMiniClient(transport)
let session: Promise<string> | undefined

async function code() {
  if (__BUYER_CODE__) return __BUYER_CODE__
  if (!__API_ORIGIN__) throw new ApiError(ErrorCode.InternalError)
  const credentials = await wx.login({})
  if (credentials.code) return credentials.code
  throw new ApiError(ErrorCode.Unauthorized)
}

export async function buyer() {
  session ??= code()
    .then(client.miniLogin)
    .then(({ token, user }) => {
      if (
        typeof token !== 'string' ||
        !token.trim() ||
        typeof user?.id !== 'string' ||
        !user.id.trim() ||
        user.role !== Role.Buyer
      ) {
        client.setToken('')
        throw new ApiError(ErrorCode.Unauthorized)
      }
      return user.id
    })
  try {
    return await session
  } catch (err) {
    session = undefined
    throw err
  }
}

export function failure(err: unknown) {
  if (err instanceof ApiError && err.code === ErrorCode.Unauthorized) {
    session = undefined
    client.setToken('')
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
