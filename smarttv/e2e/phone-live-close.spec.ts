import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { devices, expect, test, type Page } from '@playwright/test'

// Live TV closed in the app, with a made-up app shell: there the film is under the page, which is see-through while
// one shows. Live TV keeps its player for the next channel, and the page must be back all the same.

const BUILT = existsSync(fileURLToPath(new URL('../dist/phone/index.html', import.meta.url)))
const { defaultBrowserType: _webkit, ...iphone } = devices['iPhone 14']
test.use({ ...iphone, baseURL: `http://127.0.0.1:${Number(process.env.PHONE_PORT ?? 5196)}`, locale: 'en-US' })

/** A finger straight down from [x], [y]. */
async function pullDown(page: Page, x: number, y: number, by: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
  for (let i = 1; i <= 12; i++) {
    await page.waitForTimeout(20)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + (by * i) / 12 }] })
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await cdp.detach()
}

test('live TV pulled down, closed or gone back from leaves the page it was opened from', async ({ page }) => {
  test.skip(!BUILT, 'npm run build -- phone')
  test.setTimeout(120_000)
  await page.addInitScript(() => {
    const ears: Record<string, (e: unknown) => void> = {}
    const film = { id: 0, gen: -1, time: 0, shown: 0, on: false }
    setInterval(() => {
      if (!film.on) return
      film.time += 250
      film.shown += 6
      ears.tick?.({ id: film.id, gen: film.gen, time: film.time, length: 0, playing: true, paused: false, seekable: false, shown: film.shown, decoded: 0, lost: 0, read: 0, bitrate: 0, pip: 'no' })
    }, 250)
    Object.assign(window, {
      Capacitor: {
        isNativePlatform: () => true,
        isPluginAvailable: (n: string) => n === 'BoschPlayer',
        addListener: (_p: string, event: string, to: (e: unknown) => void) => void (ears[event] = to),
        nativePromise: async (_p: string, m: string, o: Record<string, unknown> = {}) => {
          if (m === 'downloads') return { items: [], free: 61e9, mobileData: false, held: false }
          if (m === 'call' && o.do === 'open') Object.assign(film, { id: o.id, gen: o.gen, time: 0, shown: 0, on: true })
          else if (m === 'call' && o.do === 'stop' && o.id === film.id) film.on = false
          return {}
        },
      },
    })
  })
  await page.route(/opensubtitles/i, (route) => route.fulfill({ status: 503, body: '' }))
  await page.goto('/')
  await page.getByTestId('login-server').fill('http://127.0.0.1:8189')
  await page.getByTestId('login-username').fill('demo')
  await page.getByTestId('login-password').fill('demo')
  await page.getByTestId('login-submit').tap()
  await page.getByRole('button', { name: 'Continue' }).tap()
  await expect(page.locator('nav')).toBeVisible({ timeout: 60_000 })
  await page.getByRole('button', { name: 'Live TV' }).tap()
  const live = page.locator('[data-tab="live"]')
  const channel = live.locator('[data-testid^="live-row-g/"] [data-key^="c/"]').first()
  await expect(channel).toBeVisible({ timeout: 30_000 })

  const small = page.locator('.phone-player-small:not([hidden])')
  const ways: Array<[string, () => Promise<unknown>]> = [
    ['pulled down', () => pullDown(page, 195, 120, 260)],
    ['its button', () => page.getByTestId('phone-close').evaluate((b: HTMLElement) => b.click())],
    ['Back', () => page.goBack()],
  ]
  for (const [how, close] of ways) {
    await channel.tap()
    await expect(small, how).toHaveCount(1)
    await expect(page.locator('body'), how).toHaveAttribute('data-see-through')
    // On its way in it does not take the finger yet.
    await page.waitForTimeout(500)
    // Full screen is in the corner at the bottom right, however short or long the channel's name is.
    const at = (await page.getByTestId('phone-big').boundingBox())!
    const film = (await page.locator('.phone-player-box').boundingBox())!
    expect(film.x + film.width - (at.x + at.width), how).toBeCloseTo(10, 0)
    expect(film.y + film.height - (at.y + at.height), how).toBeCloseTo(4, 0)
    expect(at.width, how).toBe(44)
    await close()
    await expect(page.locator('.phone-player'), how).toBeHidden()
    await expect(page.locator('body'), how).not.toHaveAttribute('data-see-through')
    await expect(page.locator('nav'), how).toBeVisible()
    await expect(channel, how).toBeVisible()
  }
})
