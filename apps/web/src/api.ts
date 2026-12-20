import { createStaffClient, type Transport } from '@client'
import { API_BASE_URL, apiUrl } from './config'
import { TIMEOUT_MS } from '@staff/config'
import { allowRestore, createWebClient } from './web-session'

function transport(credentials:RequestCredentials):Transport {
  return async ({ path, method, headers, body }) => {
    const response = await fetch(apiUrl(path), {
      credentials, redirect:'error', cache:'no-store',
      referrerPolicy:credentials==='same-origin' ? 'strict-origin' : 'no-referrer',
      method, headers, body:JSON.stringify(body), signal:AbortSignal.timeout(TIMEOUT_MS),
    })
    return { status:response.status, headers:response.headers, data:await response.json() }
  }
}
export const makeStaffClient = () => {
  const send=transport('omit')
  return allowRestore(API_BASE_URL,window.location.origin)
    ? createWebClient(send,transport('same-origin'))
    : createStaffClient(send)
}
