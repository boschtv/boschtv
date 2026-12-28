import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { devices, expect, test } from '@playwright/test'

// Picture in picture, with a made-up app shell: the film goes on when the app goes off screen with it, and stops
// when it could not.

const BUILT = existsSync(fileURLToPath(new URL('../dist/phone/index.html', import.meta.url)))
const { defaultBrowserType: _webkit, ...iphone } = devices['iPhone 14']
test.use({ ...iphone, baseURL: `http://127.0.0.1:${Number(process.env.PHONE_PORT ?? 5196)}`, locale: 'en-US' })

test('a film goes on in the small window, and otherwise stops where it was', async ({ page }) => {
  test.skip(!BUILT, 'npm run build -- phone')
  test.setTimeout(120_000)
  await page.addInitScript(() => {
    // The app shell, as far as this needs it: a player that runs and says a small window is possible.
    const ears: Record<string, (e: unknown) => void> = {}
    const calls: Array<Record<string, unknown>> = []
    const film = { id: 0, gen: -1, time: 0, shown: 0, on: false, paused: false, pip: 'ready' }
    const tick = () => {
      if (!film.on) return
      if (!film.paused) {
        film.time += 250
        film.shown += 6
      }
      ears.tick?.({ id: film.id, gen: film.gen, time: film.time, length: 600_000, playing: !film.paused, paused: film.paused, seekable: true, shown: film.shown, decoded: 0, lost: 0, read: 0, bitrate: 0, pip: film.pip })
    }
    setInterval(tick, 250)
    let hidden = false
    Object.defineProperty(document, 'hidden', { get: () => hidden })
    Object.assign(window, {
      __calls: calls,
      __film: film,
      __tell: (event: string, more: object) => ears[event]?.({ id: film.id, gen: film.gen, ...more }),
      __hide: (on: boolean) => {
        hidden = on
        document.dispatchEvent(new Event('visibilitychange'))
      },
      Capacitor: {
        isNativePlatform: () => true,
        isPluginAvailable: (n: string) => n === 'BoschPlayer',
        addListener: (_p: string, event: string, to: (e: unknown) => void) => void (ears[event] = to),
        nativePromise: async (_p: string, m: string, o: Record<string, unknown> = {}) => {
          if (m === 'downloads') return { items: [], free: 61e9, mobileData: false, held: false }
          if (m !== 'call' || o.do === 'place') return {}
          calls.push(o)
          if (o.do === 'open') Object.assign(film, { id: o.id, gen: o.gen, time: o.value, shown: 0, on: true, paused: false, pip: o.smallWindow ? 'ready' : 'no' })
          else if (o.id !== film.id) return {}
          else if (o.do === 'stop') film.on = false
          else if (o.do === 'play' || o.do === 'pause') film.paused = o.do === 'pause'
          else if (o.do === 'pip') film.pip = o.value ? 'on' : 'ready'
          return {}
        },
      },
    })
  })
  type W = { __calls: Array<{ do: string; value?: number }>; __film: { time: number; on: boolean; pip: string }; __hide(on: boolean): void; __tell(event: string, more: object): void }
  const done = () => page.evaluate(() => (window as unknown as W).__calls.splice(0).map((c) => c.do))
  const hide = (on: boolean) => page.evaluate((it) => (window as unknown as W).__hide(it), on)
  await page.route(/opensubtitles/i, (route) => route.fulfill({ status: 503, body: '' }))
  await page.goto('/')
  await page.getByTestId('login-server').fill('http://127.0.0.1:8189')
  await page.getByTestId('login-username').fill('demo')
  await page.getByTestId('login-password').fill('demo')
  await page.getByTestId('login-submit').tap()
  await page.getByRole('button', { name: 'Continue' }).tap()
  await expect(page.locator('nav')).toBeVisible({ timeout: 60_000 })
  await page.getByRole('button', { name: 'Search' }).tap()
  await page.locator('[data-tab="search"] input').fill('Sintel')
  await page.locator('[data-tab="search"]').getByRole('button', { name: 'Sintel' }).first().tap()
  await page.locator('[data-page="detail"]').getByRole('button', { name: /^Play/ }).first().tap()
  const button = page.getByTestId('phone-window')
  await expect(button).toHaveCount(1, { timeout: 20_000 })
  const press = () => button.evaluate((b: HTMLElement) => b.click())

  // The button opens the window, and closes it.
  await press()
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  await page.screenshot({ path: 'test-results/shots/phone-window/window.png' })
  await press()
  await expect(button).toHaveAttribute('aria-pressed', 'false')

  // Off screen in the window: nothing stops or opens, also not when back.
  await page.waitForTimeout(600)
  await done()
  await hide(true)
  await page.waitForTimeout(500)
  await hide(false)
  await page.waitForTimeout(500)
  expect(await done()).toEqual([])

  // No window came: the shell stopped the film, and back in the app it opens where it was.
  await hide(true)
  await page.evaluate(() => {
    const w = window as unknown as W
    w.__film.on = false
    w.__tell('left', { time: 123_000 })
  })
  await page.waitForTimeout(300)
  expect(await done()).toEqual(['stop'])
  await hide(false)
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__calls.find((c) => c.do === 'open')?.value)).toBe(123_000)

  // The same, told only when the page woke up with the app.
  await page.waitForTimeout(1000)
  await done()
  await hide(true)
  await hide(false)
  await page.evaluate(() => {
    const w = window as unknown as W
    w.__film.on = false
    w.__tell('left', { time: 200_000 })
  })
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__calls.find((c) => c.do === 'open')?.value)).toBe(200_000)

  // Paused there is paused here.
  await page.waitForTimeout(1000)
  await page.evaluate(() => (window as unknown as W).__tell('wanted', { on: false }))
  await expect(page.getByTestId('phone-play')).toHaveAttribute('aria-label', 'Play')
})
