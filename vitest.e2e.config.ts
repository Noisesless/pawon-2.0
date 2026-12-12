import { defineConfig } from 'vitest/config'
import path from 'path'

/**
 * Konfigurasi khusus suite E2E LIVE (DB MariaDB nyata + gateway WA nyata).
 * Dipakai terpisah agar `npm test` tetap murni mock dan tidak menyentuh DB/kuota WA.
 *
 * Jalankan: npm run test:e2e
 */
export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    include: ['src/__tests__/**/*.e2e.ts'],
    testTimeout: 60000,
    hookTimeout: 60000,
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
})