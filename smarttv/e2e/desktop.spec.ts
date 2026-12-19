import { existsSync, mkdtempSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { shots } from './shots'

// The desktop app itself (platforms/desktop): Electron with the desktop build (`npm run build -- desktop`),
// against the demo provider on 8189, every call to it through the main process's relay. Skipped where the
// desktop app is not set up (`npm install` in platforms/desktop) or not built.

const SHOTS = shots('desktop')
const DIR = fileURLToPath(new URL('../platforms/desktop/', import.meta.url))
const BUILT = fileURLToPath(new URL('../dist/desktop/index.html', import.meta.url))
const ready = existsSync(join(DIR, 'node_modules', 'electron')) && existsSync(BUILT)

async function launch(): Promise<{ app: ElectronApplication; page: Page }> {
  const executablePath = createRequire(join(DIR, 'package.json'))('electron') as string
  const app = await electron.launch({
    executablePath,
    args: [DIR],
    env: { ...process.env, BOSCHTV_USER_DATA: mkdtempSync(join(tmpdir(), 'boschtv-desktop-')) },
  })
  const page = await app.firstWindow()
  await page.setViewportSize({ width: 1280, height: 720 })
  return { app, page }
}

/** Opens one of the benches (src/workbench.tsx) in the app's own page. */
async function bench(page: Page, name: string): Promise<void> {
  // Through a blank page: from the app's own page, a new #bench/… alone would not load it again.
  await page.goto('about:blank')
  await page.goto('boschtv://app/index.html#bench/' + name, { waitUntil: 'domcontentloaded' })
}

/** What the page gets for [address], asked through the relay of the main process (or directly). */
const ask = (page: Page, address: string, relay: boolean) =>
  page.evaluate(
    ([a, r]) =>
      fetch(r ? 'boschtv-relay://fetch/?url=' + encodeURIComponent(a) : a).then(
        (res) => 'status ' + res.status,
        (e: Error) => 'refused: ' + e.message,
      ),
    [address, relay] as const,
  )

test.describe('desktop app', () => {
  test.skip(!ready, 'the desktop app is not set up or not built')

  test('opens on Home with the provider\u2019s films, asked through the relay', async () => {
    test.setTimeout(90_000)
    const { app, page } = await launch()
    try {
      await bench(page, 'main')
      await expect(page.locator('[data-testid="home-rows"] [data-row]').first()).toBeVisible({ timeout: 45_000 })
      await expect(page.locator('[data-focused]')).toHaveCount(1, { timeout: 10_000 })
      await page.waitForTimeout(2000)
      await page.screenshot({ path: SHOTS + 'home.png' })
      // The demo provider sends no CORS headers, like a real one: the page may not read it directly, the
      // relay passes its answer on with them.
      expect(page.url()).toMatch(/^boschtv:\/\/app\//)
      const api = 'http://127.0.0.1:8189/player_api.php?username=demo&password=demo'
      expect(await ask(page, api, false)).toMatch(/^refused/)
      expect(await ask(page, api, true)).toBe('status 200')
      expect(await ask(page, 'http://127.0.0.1:1/x', true)).toBe('status 502')
    } finally {
      await app.close()
    }
  })

  test('plays a live channel through the relay, and lets go of it when the player closes', async () => {
    test.setTimeout(90_000)
    const { app, page } = await launch()
    try {
      // "Single Line" (2009) refuses a second connection while one is open, as a line for one stream does.
      await bench(page, 'live?channel=2009')
      const video = page.locator('video').first()
      const at = () => video.evaluate((v: HTMLVideoElement) => v.currentTime)
      await expect(video).toBeAttached({ timeout: 30_000 })
      // Plays: the position moves on.
      await expect.poll(at, { timeout: 30_000 }).toBeGreaterThan(2)
      await page.screenshot({ path: SHOTS + 'live.png' })
      // To the next channel and back: only plays again when the relay let go of the first connection.
      await page.keyboard.press('PageUp')
      await page.waitForTimeout(4000)
      await page.screenshot({ path: SHOTS + 'live-next.png' })
      await page.keyboard.press('PageDown')
      await page.waitForTimeout(1000)
      const back = await at()
      await expect.poll(at, { timeout: 30_000 }).toBeGreaterThan(back + 2)
      await expect(page.getByText('Single Line').first()).toBeAttached()
    } finally {
      await app.close()
    }
  })
})
