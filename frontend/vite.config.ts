/// <reference types="vitest" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

/** Split large, rarely-changing dependencies into their own cached chunks. */
const vendorChunks: Array<[string, string[]]> = [
  ['react', ['react', 'react-dom', 'scheduler']],
  ['router', ['react-router', 'react-router-dom', '@remix-run/router']],
  ['query', ['@tanstack/']],
  ['icons', ['lucide-react']],
  ['forms', ['react-hook-form', '@hookform/', 'zod']],
  ['date', ['date-fns']],
  ['qrcode', ['qrcode', 'dijkstrajs', 'pngjs', 'encode-utf8']],
]

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true,
      },
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined
          const pkg = id.split(/node_modules[\\/]/).pop() ?? ''
          for (const [chunk, prefixes] of vendorChunks) {
            if (prefixes.some((p) => pkg.startsWith(p.endsWith('/') ? p : `${p}/`) || pkg.startsWith(`${p}\\`))) return chunk
          }
          return 'vendor'
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test/setup.ts'],
    restoreMocks: true,
  },
})
