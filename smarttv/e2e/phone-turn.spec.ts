import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { devices, expect, test } from '@playwright/test'

// The full screen button in the app shell: the shell (a made-up one here) turns the screen, and the player follows it.

const BUILT = existsSync(fileURLToPath(new URL('../dist/phone/index.html', import.meta.url)))
const { defaultBrowserType: _webkit, ...iphone } = devices['iPhone 14']
test.use({ ...iphone, baseURL: `http://127.0.0.1:${Number(process.env.PHONE_PORT ?? 5196)}`, locale: 'en-US' })

test('full screen turns the phone’s screen itself, and only the player when that does not work', async ({ page }) => {
  test.skip(!BUILT, 'npm run build -- phone')
  test.setTimeout(120_000)
  await page.addInitScript(() => {
    const turns: string[] = []
    Object.assign(window, {
      __turns: turns,
      Capacitor: {
        isNativePlatform: () => true,
        isPluginAvailable: (n: string) => n === 'BoschPlayer',
        addListener: () => {},
        nativePromise: async (_p: string, m: string, o: { to?: string } = {}) => {
          if (m === 'turn') turns.push(o.to!)
          return m === 'downloads' ? { items: [], free: 61e9, mobileData: false, held: false } : {}
        },
      },
    })
  })
  const turns = () => page.evaluate(() => (window as unknown as { __turns: string[] }).__turns.splice(0))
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
  const [small, big, turned] = ['.phone-player-small', '.phone-player-big', '.phone-player-turned'].map((it) => page.locator(it)) as [ReturnType<typeof page.locator>, ReturnType<typeof page.locator>, ReturnType<typeof page.locator>]
  const upright = page.viewportSize()!
  const press = (id: string) => page.getByTestId(id).evaluate((b: HTMLElement) => b.click())
  // Play is the whole screen: the shell is asked to turn it, and the player never was small.
  await expect(big).toHaveCount(1)
  await expect.poll(turns).toContain('wide')
  await page.setViewportSize({ width: upright.height, height: upright.width })
  await expect(turned).toHaveCount(0)
  await expect(big).toHaveCount(1)
  await press('phone-small')
  expect(await turns()).toEqual(['upright'])
  await page.setViewportSize(upright)
  await expect(small).toBeVisible()

  // The shell is asked; the player waits for the screen and is never drawn turned.
  await press('phone-big')
  expect(await turns()).toEqual(['wide'])
  await page.waitForTimeout(300)
  await expect(small).toHaveCount(1)
  await page.setViewportSize({ width: upright.height, height: upright.width })
  await expect(big).toHaveCount(1)
  await page.waitForTimeout(1000)
  await expect(turned).toHaveCount(0)
  // Small again: upright.
  await press('phone-small')
  expect(await turns()).toEqual(['upright'])
  await page.setViewportSize(upright)
  await expect(small).toHaveCount(1)

  // A screen that stays as it is: the player turns by itself, and back.
  await press('phone-big')
  await expect(turned).toHaveCount(1, { timeout: 3000 })
  await turns()
  await press('phone-small')
  await expect(small).toHaveCount(1)
  expect(await turns()).toEqual(['free'])

  // Closed, the phone is held as it is again.
  await press('phone-close')
  await expect(page.locator('.phone-player')).toBeHidden()
  expect(await turns()).toContain('free')
})
