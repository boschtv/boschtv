import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { devices, expect, test, type Page } from '@playwright/test'
import { shots } from './shots'

// "New episodes of your series" on the phone's Home: an episode that is out but that the provider did not have yet
// says so, and no longer does once it is in, whoever found that out: the series' own page, or the app coming back.

const BUILT = existsSync(fileURLToPath(new URL('../dist/phone/index.html', import.meta.url)))
const { defaultBrowserType: _webkit, ...iphone } = devices['iPhone 14']
test.use({ ...iphone, baseURL: `http://127.0.0.1:${Number(process.env.PHONE_PORT ?? 5196)}`, locale: 'en-US' })
const SHOTS = shots('phone-episodes')
const CORS = { 'access-control-allow-origin': '*' }

/** Logged in, Pioneer One on My List, and its newest episode out today but not at the provider until [late.here]. */
async function waiting(page: Page): Promise<{ late: { here: boolean }; later: (hours: number) => Promise<void> }> {
  const late = { here: false }
  // It is eight in the morning, so that a few hours later is still the same day.
  await page.addInitScript(() => {
    const real = Date.now.bind(Date)
    const eight = new Date().setHours(8, 0, 0, 0)
    const w = window as unknown as { hours: number }
    w.hours = 0
    const start = real()
    Date.now = () => eight + (real() - start) + w.hours * 3600_000
  })
  await page.route(/opensubtitles|tvmaze/i, (route) => route.fulfill({ status: 503, body: '' }))
  let last = 0
  await page.route(/get_series_info/, async (route) => {
    const answer = await route.fetch()
    const json = (await answer.json()) as { episodes: Record<string, unknown[]> }
    const list = json.episodes['1']!
    last = list.length
    if (!late.here) json.episodes['1'] = list.slice(0, -1)
    await route.fulfill({ response: answer, json })
  })
  const day = new Date()
  const air_date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
  await page.route(/api\.themoviedb\.org\/3\/tv\/\d+\?/, (route) =>
    route.fulfill({ headers: CORS, json: { id: 1, name: 'Pioneer One', last_episode_to_air: { season_number: 1, episode_number: last, air_date }, next_episode_to_air: null } }))
  await page.route(/api\.themoviedb\.org\/3\/tv\/\d+\/season\//, (route) =>
    route.fulfill({ headers: CORS, json: { episodes: Array.from({ length: last }, (_, i) => ({ episode_number: i + 1, name: 'E' + (i + 1), air_date: i + 1 === last ? air_date : '2010-06-16' })) } }))

  await page.goto('/')
  await page.getByTestId('login-server').fill('http://127.0.0.1:8189')
  await page.getByTestId('login-username').fill('demo')
  await page.getByTestId('login-password').fill('demo')
  await page.getByTestId('login-submit').tap()
  await page.getByRole('button', { name: 'Continue' }).tap()
  await expect(page.locator('nav')).toBeVisible({ timeout: 60_000 })
  await open(page)
  await page.locator('[data-page="detail"]').getByRole('button', { name: 'My List' }).first().tap()
  await page.goBack()
  await page.getByRole('button', { name: 'Home' }).tap()
  await expect(home(page).getByText('Not here yet')).toBeVisible({ timeout: 20_000 })
  // Past the look the app takes by itself just after it opened.
  await page.waitForTimeout(5000)
  return {
    late,
    later: (hours) => page.evaluate((hours) => {
      const w = window as unknown as { hours: number }
      w.hours += hours
    }, hours),
  }
}

const home = (page: Page) => page.locator('[data-tab="home"]')

async function open(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Search' }).tap()
  await page.locator('[data-tab="search"] input').fill('pioneer')
  await page.locator('[data-tab="search"]').getByRole('button', { name: 'Pioneer One' }).first().tap()
  await expect(page.locator('[data-page="detail"] li').first()).toBeAttached({ timeout: 20_000 })
}

test.describe('phone new episodes', () => {
  test.skip(!BUILT, 'npm run build -- phone')
  test.setTimeout(120_000)

  test('opening the series that got its episode updates Home', async ({ page }) => {
    const { late, later } = await waiting(page)
    await home(page).getByText('Not here yet').scrollIntoViewIfNeeded()
    // Not to be watched yet: its picture is darker than the others, as on the TV.
    await expect(home(page).locator('[class*="wideShade"]')).toHaveCount(1)
    await page.screenshot({ path: SHOTS + 'before.png' })
    late.here = true
    await later(7)
    await open(page)
    await page.goBack()
    await page.getByRole('button', { name: 'Home' }).tap()
    await expect(home(page).getByText('Not here yet')).toHaveCount(0, { timeout: 10_000 })
    await expect(home(page).locator('[class*="wideShade"]')).toHaveCount(0)
    await page.screenshot({ path: SHOTS + 'after.png' })
  })

  test('so does coming back to the app', async ({ page }) => {
    const { late, later } = await waiting(page)
    late.here = true
    await later(2)
    await page.evaluate(() => {
      const show = (hidden: boolean) => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') })
        document.dispatchEvent(new Event('visibilitychange'))
      }
      show(true)
      setTimeout(() => show(false), 500)
    })
    await expect(home(page).getByText('Not here yet')).toHaveCount(0, { timeout: 15_000 })
  })
})
