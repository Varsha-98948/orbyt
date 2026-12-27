import { defineConfig, devices } from '@playwright/test'

const PORT = 4173

/** Runs against the production build, with a local database and sign-in server. Never contacts Neon. */
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 4,
  // GitHub's machines have no graphics card and share few processors.
  timeout: process.env.CI ? 60_000 : 30_000,
  expect: { timeout: process.env.CI ? 15_000 : 7000 },
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    // Uses the installed Chrome locally; CI installs Playwright's own browser.
    channel: process.env.CI ? undefined : 'chrome',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chrome', use: { ...devices['Desktop Chrome'], channel: process.env.CI ? undefined : 'chrome' } }],
  webServer: { command: 'node tests/e2e/server.mjs', url: `http://localhost:${PORT}/api/ready`, reuseExistingServer: !process.env.CI, timeout: 120_000 },
})
