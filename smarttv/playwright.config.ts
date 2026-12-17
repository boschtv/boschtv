import { defineConfig } from '@playwright/test'

// The tests drive the built app (dist/web) with the keyboard as the remote, on a 1080p screen.
// `npm run build -- web` first.
// PORT (and OUT_DIR for the build) let two test runs go side by side: see vite.config.ts.
const port = Number(process.env.PORT ?? 5184)

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  workers: 1,
  reporter: [['list']],
  // Serves dist/web with the development proxy, for tests that talk to the demo provider.
  webServer: {
    command: 'npx vite preview',
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: true,
    timeout: 30_000,
  },
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    channel: 'chrome',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    screenshot: 'only-on-failure',
  },
})
