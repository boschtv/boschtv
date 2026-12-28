import { existsSync } from 'node:fs'
import { defineConfig } from '@playwright/test'

// The tests drive the built app (dist/web) with the keyboard as the remote, on a 1080p screen.
// `npm run build -- web` first. With a sync server in local.properties: `SYNC_URL= npm run build -- web phone`, or the
// whole-app tests log in on the real one (devices.spec.ts has its own, and says how its phone app is built).
// PORT (and OUT_DIR for the build) let two test runs go side by side: see vite.config.ts.
const port = Number(process.env.PORT ?? 5184)
// The phone app (e2e/phone.spec.ts) is a build of its own, served beside the web app when it has been built
// (`npm run build -- phone`).
const phonePort = Number(process.env.PHONE_PORT ?? 5196)
const phone = existsSync('dist/phone/index.html')

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  workers: 1,
  reporter: [['list']],
  webServer: [
    // Serves dist/web with the development proxy, for tests that talk to the demo provider.
    {
      command: 'npx vite preview',
      url: `http://127.0.0.1:${port}`,
      reuseExistingServer: true,
      timeout: 30_000,
    },
    ...(phone
      ? [
          {
            command: 'npx vite preview --bypass-lock',
            env: { PLATFORM: 'phone', PORT: String(phonePort) },
            url: `http://127.0.0.1:${phonePort}`,
            reuseExistingServer: true,
            timeout: 30_000,
          },
        ]
      : []),
    // The provider the tests log in to (tools/provider: the demo provider plus the subtitle test film).
    // Its first start makes its test videos with ffmpeg, which takes a minute or two.
    {
      command: 'python3 tools/provider/serve.py 8189',
      url: 'http://127.0.0.1:8189/player_api.php?username=demo&password=demo',
      reuseExistingServer: true,
      timeout: 300_000,
    },
  ],
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    channel: 'chrome',
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    screenshot: 'only-on-failure',
  },
})
