import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    projects: [
      {
        test: { name: 'server', include: ['tests/server/**/*.test.js'], environment: 'node', testTimeout: 20_000, hookTimeout: 60_000 },
      },
      {
        plugins: [react()],
        test: { name: 'client', include: ['tests/client/**/*.test.{ts,tsx}'], environment: 'jsdom' },
      },
    ],
  },
})
