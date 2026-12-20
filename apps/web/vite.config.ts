import { fileURLToPath, URL } from 'node:url'
import { isIPv4 } from 'node:net'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import plugin from '@vitejs/plugin-react'

const resolve = (path: string) => fileURLToPath(new URL(path, import.meta.url))

function previewConfig(mode: string, command: string): Plugin | false {
  if (mode !== 'ip-test' && mode !== 'preview-https') return false
  const origin = loadEnv(mode, process.cwd()).VITE_API_BASE_URL ?? ''
  const domain = process.env.CAFE_TEST_DOMAIN ?? ''
  const validName = domain.length <= 253 && /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)
  if (mode === 'preview-https') {
    if (command !== 'build' || !validName || origin !== 'https://' + domain) {
      throw new Error('preview-https requires CAFE_TEST_DOMAIN and its exact HTTPS origin in VITE_API_BASE_URL')
    }
    // Use the shared native Web Crypto implementation, without the HTTP fallback.
    return false
  }
  const allowed = domain
    ? validName && domain.split('.').length >= 3 && origin === 'http://' + domain
    : origin.startsWith('http://') && isIPv4(origin.slice('http://'.length))
  if (command !== 'build' || !allowed) {
    throw new Error('ip-test requires a canonical HTTP IPv4 origin or a pinned test subdomain on port 80')
  }
  return {
    name: 'ip-test-envelope',
    enforce: 'pre',
    resolveId(id, importer) {
      if (importer === resolve('../../packages/client/index.ts') && id === './envelope') {
        return resolve('./src/ip-test.ts')
      }
    },
  }
}

export default defineConfig(({mode, command}) => ({
  plugins: [plugin(), previewConfig(mode, command)],
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: {
      '@client': resolve('../../packages/client/index.ts'),
      '@staff': resolve('../../packages/staff'),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    fs: { allow: [resolve('.'), resolve('../../packages'), resolve('../../brand')] },
  },
}))
