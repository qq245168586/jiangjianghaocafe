import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import plugin from '@vitejs/plugin-react'

const resolve = (path: string) => fileURLToPath(new URL(path, import.meta.url))

export default defineConfig({
  plugins: [plugin()],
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
})
