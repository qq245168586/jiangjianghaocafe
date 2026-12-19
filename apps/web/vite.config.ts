import { fileURLToPath, URL } from 'node:url'
import { isIPv4 } from 'node:net'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import plugin from '@vitejs/plugin-react'

const resolve = (path: string) => fileURLToPath(new URL(path, import.meta.url))

// Restrict this compatibility layer to the explicitly configured test artifact.
function ipPreview(mode: string, command: string): Plugin | false {
  if (mode !== 'ip-test') return false
  const host = loadEnv(mode, process.cwd()).VITE_API_BASE_URL ?? ''
  if (command !== 'build' || !host.startsWith('http://') || !isIPv4(host.slice('http://'.length))) {
    throw new Error('ip-test requires a canonical HTTP IPv4 origin on port 80')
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
  plugins: [plugin(), ipPreview(mode, command)],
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
