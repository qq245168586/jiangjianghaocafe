import { zh } from '@staff/zh'

const loopback = new Set(['127.0.0.1', 'localhost', '[::1]'])
const localOrigin = 'http://127.0.0.1:8080'
const scheme = { secure: 'https:', local: 'http:' } as const

export function resolveOrigin(raw: string, development: boolean): string {
  const value = raw.trim() || (development ? localOrigin : '')
  if (!value) return ''
  try {
    const url = new URL(value)
    if (url.username || url.password || url.search || url.hash || url.pathname !== '/') return ''
    if (url.protocol === scheme.secure) return url.origin
    if (development && url.protocol === scheme.local && loopback.has(url.hostname)) return url.origin
  } catch {
    return ''
  }
  return ''
}

function tunnelOrigin(raw: string): string {
  const origin = resolveOrigin(raw, true)
  return origin && loopback.has(new URL(origin).hostname) ? origin : ''
}

const configured = import.meta.env.VITE_API_BASE_URL ?? ''
const pinnedPreview = import.meta.env.MODE === 'ip-test' || import.meta.env.MODE === 'preview-https'
export const API_BASE_URL = pinnedPreview
  ? (configured === window.location.origin ? configured : '')
  : import.meta.env.MODE === 'tunnel'
    ? tunnelOrigin(window.location.origin)
    : resolveOrigin(configured, import.meta.env.DEV)

export function apiUrl(path: string) {
  if (!API_BASE_URL) throw new Error(zh.apiMissing)
  return API_BASE_URL + path
}
