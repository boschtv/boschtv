import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { devices, expect, test } from '@playwright/test'

// Another channel tapped on the page while one plays small, with a made-up app shell. Every channel is played by the
// same player: the screen that goes must not take the picture off the one that came for it.

const BUILT = existsSync(fileURLToPath(new URL('../dist/phone/index.html', import.meta.url)))
const { defaultBrowserType: _webkit, ...iphone } = devices['iPhone 14']
test.use({ ...iphone, baseURL: `http://127.0.0.1:${Number(process.env.PHONE_PORT ?? 5196)}`, locale: 'en-US' })

test('another channel tapped while one plays has its picture, small and full screen', async ({ page }) => {
  test.skip(!BUILT, 'npm run build -- phone')
  test.setTimeout(120_000)
  await page.addInitScript(() => {
    const ears: Record<string, (e: unknown) => void> = {}
    const film = { id: 0, gen: -1, time: 0, shown: 0, on: false, url: '' }
    const box = { w: 0, h: 0 }
    setInterval(() => {
      if (!film.on) return
      film.time += 250
      film.shown += 6
      ears.tick?.({ id: film.id, gen: film.gen, time: film.time, length: 0, playing: true, paused: false, seekable: false, shown: film.shown, decoded: 0, lost: 0, read: 0, bitrate: 0, pip: 'ready' })
    }, 250)
    Object.assign(window, {
      __film: film,
      __box: box,
      Capacitor: {
        isNativePlatform: () => true,
        isPluginAvailable: (n: string) => n === 'BoschPlayer',
        addListener: (_p: string, event: string, to: (e: unknown) => void) => void (ears[event] = to),
        nativePromise: async (_p: string, m: string, o: Record<string, unknown> = {}) => {
          if (m === 'downloads') return { items: [], free: 61e9, mobileData: false, held: false }
          if (m !== 'call') return {}
          if (o.do === 'open') Object.assign(film, { id: o.id, gen: o.gen, time: 0, shown: 0, on: true, url: o.url })
          else if (o.do === 'stop' && o.id === film.id) film.on = false
          else if (o.do === 'place') Object.assign(box, { w: o.w, h: o.h })
          return {}
        },
      },
    })
  })
  type W = { __film: { on: boolean; url: string }; __box: { w: number; h: number } }
  const plays = () => page.evaluate(() => (window as unknown as W).__film)
  const width = () => page.evaluate(() => (window as unknown as W).__box.w)
  await page.route(/opensubtitles/i, (route) => route.fulfill({ status: 503, body: '' }))
  await page.goto('/')
  await page.getByTestId('login-server').fill('http://127.0.0.1:8189')
  await page.getByTestId('login-username').fill('demo')
  await page.getByTestId('login-password').fill('demo')
  await page.getByTestId('login-submit').tap()
  await page.getByRole('button', { name: 'Continue' }).tap()
  await expect(page.locator('nav')).toBeVisible({ timeout: 60_000 })
  await page.getByRole('button', { name: 'Live TV' }).tap()
  const channels = page.locator('[data-tab="live"] [data-testid^="live-row-g/"] [data-key^="c/"]')
  await expect(channels.nth(1)).toBeVisible({ timeout: 30_000 })

  let before = ''
  for (const n of [0, 1, 0]) {
    // By its own click: the bar with the tabs may lie over a part of it.
    await channels.nth(n).evaluate((it: HTMLElement) => (it.querySelector<HTMLElement>('button') ?? it).click())
    await expect.poll(async () => { const f = await plays(); return f.on && f.url !== before }, { timeout: 15_000 }).toBe(true)
    before = (await plays()).url
    await page.waitForTimeout(800)
    // The film's box has its place, and the page lets it through.
    expect(await width(), `channel ${n}`).toBeGreaterThan(300)
    await expect(page.locator('body'), `channel ${n}`).toHaveAttribute('data-see-through')
    await expect(page.getByTestId('live-video')).toHaveCount(1)
  }
  await page.getByTestId('phone-big').evaluate((b: HTMLElement) => b.click())
  await expect(page.locator('.phone-player-big')).toHaveCount(1)
  await expect.poll(width).toBeGreaterThan(600)
  await expect(page.locator('body')).toHaveAttribute('data-see-through')
})
