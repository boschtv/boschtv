import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { devices, expect, test, type Page } from '@playwright/test'

// The phone app (src/phone, `npm run build -- phone`) on an iPhone-sized screen with touch, against the demo
// provider on 8189. Its build is served on PHONE_PORT (playwright.config.ts). Skipped when it is not built.

const BUILT = existsSync(fileURLToPath(new URL('../dist/phone/index.html', import.meta.url)))
const PORT = Number(process.env.PHONE_PORT ?? 5196)
// Chrome with an iPhone's screen, touch and pixel density (the device's own browser is WebKit).
const { defaultBrowserType: _webkit, ...iphone } = devices['iPhone 14']

test.use({ ...iphone, baseURL: `http://127.0.0.1:${PORT}`, locale: 'en-US' })

async function logIn(page: Page): Promise<void> {
  // No OpenSubtitles from a test (an answer, not a refusal).
  await page.route(/opensubtitles/i, (route) => route.fulfill({ status: 503, body: '' }))
  await page.goto('/')
  await page.getByTestId('login-server').fill('http://127.0.0.1:8189')
  await page.getByTestId('login-username').fill('demo')
  await page.getByTestId('login-password').fill('demo')
  await page.getByTestId('login-submit').tap()
  await page.getByRole('button', { name: 'Continue' }).tap()
  await expect(page.locator('nav')).toBeVisible({ timeout: 120_000 })
}

/** The player layer over the screens: shown while a player is open. */
const player = (page: Page) => page.locator('.phone-player')

test.describe('phone app', () => {
  test.skip(!BUILT, 'the phone app is not built (npm run build -- phone)')

  test('finds a film, plays it over its page, and the phone\u2019s Back closes the player, then the page', async ({ page }) => {
    test.setTimeout(180_000)
    await logIn(page)
    const home = page.locator('[data-tab="home"]')
    await expect(home.getByRole('button', { name: 'Play' }).first()).toBeVisible()

    await page.getByRole('button', { name: 'Search' }).tap()
    const search = page.locator('[data-tab="search"]')
    await search.locator('input[type="search"]').fill('sintel')
    await search.getByRole('button', { name: 'Sintel' }).first().tap()

    const detail = page.locator('[data-page="detail"]')
    await expect(detail).toBeVisible()
    await expect(detail.getByRole('button', { name: 'Play', exact: true })).toBeVisible({ timeout: 20_000 })
    await detail.getByRole('button', { name: 'Play', exact: true }).tap()
    await expect(player(page)).toBeVisible()
    await expect(page.getByTestId('vod-player')).toBeVisible()

    // Held upright it plays small at the top, where the title's picture was; the page's Play is its Pause.
    const video = page.locator('.phone-player video')
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 30_000 }).toBeGreaterThan(0.5)
    const viewport = page.viewportSize()!
    const box = (await page.locator('.phone-player').boundingBox())!
    expect(box.height).toBeLessThan(viewport.height / 2)
    await expect(detail.getByRole('button', { name: 'Pause', exact: true })).toBeInViewport()
    await expect(page.getByTestId('vod-controls')).toBeHidden()

    // The phone's controls follow the player's: they go by themselves while it plays; a tap on the film
    // brings them, a tap beside the buttons puts them away; neither pauses it. The play button does.
    const controls = page.getByTestId('phone-controls')
    const tapFilm = async () => {
      const b = (await page.locator('.phone-player-box').boundingBox())!
      await page.touchscreen.tap(b.x + 24, b.y + b.height / 2)
    }
    await expect(controls).not.toHaveClass(/shown/, { timeout: 15_000 })
    await tapFilm()
    await expect(controls).toHaveClass(/shown/)
    await tapFilm()
    await expect(controls).not.toHaveClass(/shown/)
    expect(await video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(false)
    await tapFilm()
    await page.getByTestId('phone-play').tap()
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true)
    // Paused, they stay; the page's Pause is Play again.
    await page.waitForTimeout(4000)
    await expect(controls).toHaveClass(/shown/)
    await expect(detail.getByRole('button', { name: 'Play', exact: true })).toBeVisible()

    // Its options: a sheet with the speeds (and subtitles, audio, versions where the film has them); the
    // phone's Back closes the sheet, not the film.
    await page.getByTestId('phone-options').tap()
    const sheet = page.getByTestId('phone-options-sheet')
    await expect(sheet).toBeVisible()
    await expect(sheet.getByRole('button', { name: 'Normal' })).toBeVisible()
    await page.goBack()
    await expect(sheet).toBeHidden()
    await expect(player(page)).toBeVisible()

    // Full screen: the same controls, larger; back to small with the button at the top right.
    if (!(await controls.getAttribute('class'))!.includes('shown')) await tapFilm()
    await page.getByTestId('phone-big').tap()
    await expect(page.locator('.phone-player-big')).toHaveCount(1)
    if (!(await controls.getAttribute('class'))!.includes('shown')) await tapFilm()
    await expect(page.getByTestId('phone-play')).toBeVisible()
    await expect(page.getByTestId('vod-controls')).toBeHidden()
    await page.getByTestId('phone-small').tap()
    await expect(page.locator('.phone-player-small')).toHaveCount(1)
    if (!(await controls.getAttribute('class'))!.includes('shown')) await tapFilm()
    await page.getByTestId('phone-play').tap()
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(false)

    // Back (the phone's gesture): the player goes, and the title page is still there.
    await page.goBack()
    await expect(player(page)).toBeHidden()
    await expect(detail).toBeVisible()
    // Back again: the title page goes, and Search is where it was.
    await page.goBack()
    await expect(detail).toHaveCount(0)
    await expect(search.locator('input[type="search"]')).toHaveValue('sintel')
  })

  test('Live TV has the TV\u2019s rows; a tap plays a channel, holding one opens its menu', async ({ page }) => {
    test.setTimeout(180_000)
    await logIn(page)
    await page.getByRole('button', { name: 'Live TV' }).tap()
    const live = page.locator('[data-tab="live"]')
    // The TV's rows (useLiveRows): Browse first, then the channel groups, with the first one big on top.
    await expect(live.getByTestId('live-row-browse')).toBeVisible({ timeout: 30_000 })
    await expect(live.getByTestId('live-featured')).toBeVisible()
    const channel = live.locator('[data-testid^="live-row-g/"] [data-key^="c/"]').first()
    await expect(channel).toBeVisible()

    // Holding a tile: the TV's menu as a sheet; the phone's Back closes only the sheet.
    await channel.scrollIntoViewIfNeeded()
    const box = (await channel.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3)
    await page.mouse.down()
    await page.waitForTimeout(800)
    await page.mouse.up()
    await expect(page.getByTestId('menu-line').first()).toBeVisible()
    await page.goBack()
    await expect(page.getByTestId('menu-line')).toHaveCount(0)
    await expect(live).toBeVisible()

    await channel.tap()
    await expect(player(page)).toBeVisible()
    await expect(page.getByTestId('live-screen')).toBeVisible()
    // Small on top, Live TV still under it; the ✕ of the phone's controls closes it.
    await expect(live.getByTestId('live-row-browse')).toBeInViewport()
    await page.getByTestId('phone-close').tap()
    await expect(player(page)).toBeHidden()
    await expect(live).toBeVisible()

    // Turned sideways it fills the screen; Back closes it.
    await channel.tap()
    await expect(page.getByTestId('live-screen')).toBeVisible()
    const upright = page.viewportSize()!
    await page.setViewportSize({ width: upright.height, height: upright.width })
    await expect(page.locator('.phone-player-small')).toHaveCount(0)
    await page.goBack()
    await expect(player(page)).toBeHidden()
    await page.setViewportSize(upright)
  })

  test('profiles and settings open from Home, and Back closes them', async ({ page }) => {
    test.setTimeout(150_000)
    await logIn(page)
    await page.getByRole('button', { name: 'Switch profile' }).tap()
    await expect(page.locator('[data-page="profiles"]').getByText('Who\u2019s watching?').or(page.locator('[data-page="profiles"]').getByText("Who's watching?"))).toBeVisible()
    await page.goBack()
    await expect(page.locator('[data-page="profiles"]')).toHaveCount(0)
    await page.getByRole('button', { name: 'Settings' }).tap()
    const settings = page.locator('[data-page="settings"]')
    await expect(settings.getByText('Log out')).toBeVisible()
    await settings.getByRole('button', { name: 'Back' }).tap()
    await expect(settings).toHaveCount(0)
  })
})
