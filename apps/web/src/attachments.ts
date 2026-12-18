import { ApiError, ErrorCode, type UploadKind } from '@client'
import { TIMEOUT_MS, uploadFormats } from '@staff/config'
import { API_BASE_URL } from './config'
import type { Operations } from './operations'

const files = '/mock-storage/'
const exportsPath = '/mock-exports/'
const put = 'PUT'
const digestAlgorithm = 'SHA-256'

// Signed URLs are one-use capabilities. Never send the API token, follow a redirect,
// persist the URL or allow it to select an unrelated origin.
async function attachment(raw: string, scope: string, file?: File) {
  const url = new URL(raw)
  if (url.origin !== API_BASE_URL || url.username || url.password || url.search || url.hash ||
      !url.pathname.startsWith(scope) || !/^[\w.-]+$/.test(url.pathname.slice(scope.length))) {
    throw new ApiError(ErrorCode.Forbidden)
  }
  const response = await fetch(url, {
    ...(file ? {method: put, body: file} : {}),
    credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!response.ok) throw new ApiError(file ? ErrorCode.InvalidInput : ErrorCode.NotFound)
  return response
}

export async function uploadImage(api: Operations, file: File, kind: UploadKind) {
  const bytes = await file.arrayBuffer()
  const digest = new Uint8Array(await crypto.subtle.digest(digestAlgorithm, bytes))
  const sha256 = Array.from(digest, byte => byte.toString(16).padStart(2,'0')).join('')
  const ticket = await api.upload({kind, contentType:file.type, bytes:file.size, sha256})
  await attachment(ticket.uploadUrl, files, file)
  return ticket.ref
}
export async function productImage(api: Operations, id: string) {
  const ticket = await api.readFile(id)
  const image = await (await attachment(ticket.url, files)).blob()
  if (!uploadFormats.includes(image.type)) throw new ApiError(ErrorCode.InvalidInput)
  return image
}
export async function downloadExport(raw: string) {
  return (await attachment(raw, exportsPath)).blob()
}
export function download(blob: Blob, name: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), TIMEOUT_MS)
}
