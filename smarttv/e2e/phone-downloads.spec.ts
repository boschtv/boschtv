import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { devices, expect, test, type Page } from '@playwright/test'
import { shots } from './shots'

// Downloads and the app without internet, with a made-up app shell on the page (as Downloads.swift answers).

const BUILT = existsSync(fileURLToPath(new URL('../dist/phone/index.html', import.meta.url)))
const { defaultBrowserType: _webkit, ...iphone } = devices['iPhone 14']
test.use({ ...iphone, baseURL: `http://127.0.0.1:${Number(process.env.PHONE_PORT ?? 5196)}`, locale: 'en-US' })
const SHOTS = shots('phone-downloads')

interface Fake { items: Array<{ key: string; info: string; state: string; bytes: number; total: number }>; calls: Array<Record<string, unknown>>; set(i: number, state: string, bytes: number): void }

async function shell(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const ears: Array<(l: unknown) => void> = []
    const fake = { items: [] as Fake['items'], calls: [] as Fake['calls'], mobileData: false, set(i: number, state: string, bytes: number) { Object.assign(fake.items[i]!, { state, bytes, total: 2.4e9 }); tell() } }
    const list = () => JSON.parse(JSON.stringify({ items: fake.items, free: 61e9, mobileData: fake.mobileData, held: false }))
    const tell = () => ears.forEach((f) => f(list()))
    Object.assign(window, {
      __fake: fake,
      Capacitor: {
        isNativePlatform: () => true,
        isPluginAvailable: (n: string) => n === 'BoschPlayer',
        addListener: (_p: string, e: string, f: (l: unknown) => void) => { if (e === 'downloads') ears.push(f) },
        nativePromise: async (_p: string, m: string, o: Record<string, unknown> = {}) => {
          if (m === 'downloads') return list()
          if (m === 'call') fake.calls.push(o)
          if (m === 'download') {
            if (o.do === 'add') fake.items.push({ key: String(o.key), info: String(o.info), state: 'waiting', bytes: 0, total: 0 })
            if (o.do === 'remove') fake.items = fake.items.filter((x) => x.key !== o.key)
            if (o.do === 'mobileData') fake.mobileData = o.on === true
            tell()
          }
          return {}
        },
      },
    })
  })
}
const fake = <T>(page: Page, f: (x: Fake) => T) => page.evaluate(`(${f.toString()})(window.__fake)`) as Promise<T>

test.describe('phone downloads', () => {
  test.skip(!BUILT, 'npm run build -- phone')

  test('keeps a film and a season, and plays them without internet', async ({ page, context }) => {
    test.setTimeout(120_000)
    await shell(page)
    await page.route(/opensubtitles/i, (route) => route.fulfill({ status: 503, body: '' }))
    await page.goto('/')
    await page.getByTestId('login-server').fill('http://127.0.0.1:8189')
    await page.getByTestId('login-username').fill('demo')
    await page.getByTestId('login-password').fill('demo')
    await page.getByTestId('login-submit').tap()
    await page.getByRole('button', { name: 'Continue' }).tap()
    await expect(page.locator('nav')).toBeVisible({ timeout: 60_000 })
    const search = page.locator('[data-tab="search"]')
    const open = async (name: string) => {
      await page.getByRole('button', { name: 'Search', exact: true }).tap()
      await search.locator('input').fill(name)
      await search.getByRole('button', { name }).first().tap()
      await expect(page.locator('[data-page="detail"]')).toBeVisible()
    }

    // A film: its button follows the download.
    await open('Sintel')
    const film = page.getByTestId('download-film')
    await film.tap()
    await page.getByTestId('download-choice').tap()
    await expect.poll(() => fake(page, (x) => x.items.length)).toBe(1)
    expect(await fake(page, (x) => x.items[0]!.key)).toMatch(/^movie-\d+-\d+\.\w+$/)
    await fake(page, (x) => x.set(0, 'loading', 0.9e9))
    await expect(film).toContainText('37%')
    await page.screenshot({ path: SHOTS + 'film.png' })
    await fake(page, (x) => x.set(0, 'done', 2.4e9))
    await expect(film).toContainText('Downloaded')
    await page.goBack()

    // A season, in order.
    await open('Pioneer One')
    await page.getByRole('button', { name: /Download season/ }).tap()
    await page.getByTestId('download-choice').tap()
    await expect.poll(() => fake(page, (x) => x.items.length)).toBe(7)
    expect(await fake(page, (x) => x.items.slice(1).map((i) => JSON.parse(i.info).number))).toEqual([1, 2, 3, 4, 5, 6])
    await fake(page, (x) => x.set(1, 'done', 0.4e9))
    await fake(page, (x) => x.set(2, 'loading', 1.1e9))
    await page.getByTestId('download-film').count()
    await page.screenshot({ path: SHOTS + 'season.png' })
    await page.goBack()

    // My List leads to them; one taken away is gone.
    await page.getByRole('button', { name: 'My List' }).last().tap()
    await page.screenshot({ path: SHOTS + 'my-list.png' })
    await page.getByTestId('downloads-card').tap()
    const list = page.locator('[data-page="downloads"]')
    await expect(list.getByTestId('download-done')).toHaveCount(2)
    await page.waitForTimeout(400)
    await page.screenshot({ path: SHOTS + 'list.png' })
    await list.locator('li').last().getByRole('button').last().tap()
    await page.getByTestId('download-remove').tap()
    await expect.poll(() => fake(page, (x) => x.items.length)).toBe(6)

    // Without internet: only what is here, and it plays from the phone.
    await context.setOffline(true)
    const offline = page.locator('[data-page="offline"]')
    await expect(offline).toBeVisible({ timeout: 10_000 })
    await expect(offline).toContainText('You are offline')
    await page.waitForTimeout(400)
    await page.screenshot({ path: SHOTS + 'offline.png' })
    for (const i of [0, 1]) {
      await offline.getByTestId('download-done').nth(i).tap()
      const key = await fake(page, (x) => x.items.map((it) => it.key))
      await expect.poll(() => fake(page, (x) => x.calls.filter((o) => o.do === 'open').map((o) => o.file).pop() ?? null)).toBe(key[i])
      await expect(page.locator('.phone-player')).toBeVisible()
      await page.goBack()
      await expect(page.locator('.phone-player')).toBeHidden()
    }
    await context.setOffline(false)
    await expect(offline).toHaveCount(0)
  })
})
