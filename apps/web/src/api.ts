import { createStaffClient, type Transport } from '@client'
import { apiUrl } from './config'
import { TIMEOUT_MS } from '@staff/config'

const transport: Transport = async ({ path, method, headers, body }) => {
  const response = await fetch(apiUrl(path), {
    credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer',
    method, headers, body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  return { status: response.status, headers: response.headers, data: await response.json() }
}
export const makeStaffClient = () => createStaffClient(transport)
