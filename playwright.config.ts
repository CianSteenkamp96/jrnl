import { defineConfig, devices } from '@playwright/test';

// Not Vite's own 4173, which other projects use too.
const PORT = Number(process.env.E2E_PORT ?? 4617);

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  timeout: 20_000,
  expect: { timeout: 4000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    ...devices['Pixel 7'],
    baseURL: `http://localhost:${PORT}`,
    actionTimeout: 4000,
    trace: 'retain-on-failure',
    // The same day everywhere, wherever the tests run.
    timezoneId: 'Europe/Amsterdam',
    locale: 'en-GB',
  },
  webServer: {
    command: `npm run build && npx vite preview --port ${PORT} --strictPort`,
    port: PORT,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
