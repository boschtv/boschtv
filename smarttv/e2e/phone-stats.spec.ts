import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { devices, expect, test, type Locator, type Page } from '@playwright/test'
import { shots } from './shots'

// Standings and results on the phone (src/phone/SportStats.tsx) with the recorded tables of the TV's page, the
// notifications, an alert that comes in while browsing, and the sheets in the colour of what they are about.

const SHOTS = shots('phone-stats')
const BUILT = existsSync(fileURLToPath(new URL('../dist/phone/index.html', import.meta.url)))
const { defaultBrowserType: _webkit, ...iphone } = devices['iPhone 14']
test.skip(!BUILT, 'npm run build -- phone')
test.use({ ...iphone, baseURL: `http://127.0.0.1:${Number(process.env.PHONE_PORT ?? 5196)}`, locale: 'en-US' })

const log = (page: Page) => page.evaluate(() => window.__alerts?.log ?? [])
/** The colour a page or sheet has, as numbers. */
const colourOf = (page: Page, selector: string, property: string) =>
  page.locator(selector).last().evaluate((el, property) => getComputedStyle(el).getPropertyValue(property), property)

async function open(page: Page, bench: string, id: string): Promise<string[]> {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto('/#bench/' + bench)
  await expect(page.getByTestId(id)).toBeVisible({ timeout: 20_000 })
  await page.waitForTimeout(400)
  // Nothing sticks out sideways.
  expect(await page.locator('[data-scroller]').first().evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  return errors
}

test('stats: a row of cards per sport, each leading to its page', async ({ page }) => {
  const errors = await open(page, 'sport-stats?phone=1&follow=1', 'sport-stats')
  const at = page.getByTestId('sport-stats')
  await expect(at).toContainText('World Darts Championship')
  await expect(page.getByTestId('stats-eng.1')).toContainText('PSV')
  await page.screenshot({ path: SHOTS + 'stats.png' })
  await page.getByTestId('stats-bout').first().tap()
  await page.getByTestId('stats-uefa.champions').tap()
  await page.getByTestId('stats-drivers').tap()
  expect(await log(page)).toEqual(['open darts', 'open league', 'open season'])
  expect(errors).toEqual([])
})

test('stats: a league switched on is on the page at once', async ({ page }) => {
  await open(page, 'sport-stats?phone=1', 'sport-stats')
  await expect(page.getByTestId('stats-ned.1')).toHaveCount(0)
  await page.getByTestId('stats-choose-FOOTBALL').evaluate((el) => (el as HTMLElement).click())
  const sheet = page.getByTestId('choose-leagues')
  await sheet.getByRole('button', { name: 'Eredivisie' }).tap()
  await expect(sheet.getByRole('button', { name: 'Eredivisie' })).toHaveAttribute('aria-pressed', 'true')
  await page.waitForTimeout(350)
  await page.screenshot({ path: SHOTS + 'choose.png' })
  await expect(page.getByTestId('stats-ned.1')).toHaveCount(1)
})

test('stats: a league has its table, its results and what is coming, and a match opens', async ({ page }) => {
  const errors = await open(page, 'sport-stats?phone=1&follow=1&page=ned.1', 'league-page')
  const at = page.getByTestId('league-page')
  await expect(page.getByRole('heading', { name: 'Eredivisie' })).toBeVisible()
  await expect(at.getByTestId('league-table')).toContainText('PSV Eindhoven')
  await expect(at).toContainText('Next round')
  // The page has the colour of its league.
  expect(await colourOf(page, '[data-page]', '--phone-page')).not.toBe('rgb(10, 13, 34)')
  await page.screenshot({ path: SHOTS + 'league.png' })
  await page.getByRole('button', { name: 'Results' }).tap()
  await expect(at.getByTestId('league-table')).toHaveCount(0)
  await expect(at.getByTestId('league-match').first()).toContainText('–')
  await page.screenshot({ path: SHOTS + 'league-results.png' })
  await at.getByTestId('league-match').first().tap()
  expect(await log(page)).toEqual(['open match'])
  await page.getByRole('button', { name: 'Upcoming matches' }).tap()
  await expect(at.getByTestId('league-match').first()).toContainText('20:00')
  expect(errors).toEqual([])
})

test('stats: the season of Formula 1: drivers, teams and the next race', async ({ page }) => {
  const errors = await open(page, 'sport-stats?phone=1&page=season', 'season-page')
  const at = page.getByTestId('season-page')
  await expect(at).toContainText('Kimi Antonelli')
  await page.screenshot({ path: SHOTS + 'drivers.png' })
  await page.getByRole('button', { name: 'Teams' }).tap()
  await expect(at).toContainText('McLaren')
  await expect(at).not.toContainText('Kimi Antonelli')
  await page.getByRole('button', { name: 'Next race' }).tap()
  await expect(at).toContainText('Practice 1')
  await page.screenshot({ path: SHOTS + 'weekend.png' })
  expect(errors).toEqual([])
})

test('stats: a match of darts opens on that match', async ({ page }) => {
  const errors = await open(page, 'sport-stats?phone=1&page=darts', 'sport-page')
  await expect(page.getByTestId('sport-page')).toContainText('Cullen')
  await expect(page.getByTestId('sport-page').getByRole('button', { name: 'Averages' })).toBeVisible()
  await page.screenshot({ path: SHOTS + 'darts.png' })
  expect(errors).toEqual([])
})

test('notifications: what is on, what came in, and an alert while browsing that goes away under a finger', async ({ page }) => {
  const errors = await open(page, 'phone-banner', 'notifications')
  const on = page.getByTestId('switched-on')
  await expect(on).toHaveText(/Feyenoord - FC Twente/)
  await expect(on).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('notice')).toHaveCount(2)
  const banner = page.getByTestId('banner-alert')
  await expect(banner).toContainText('2 – 1')
  await page.waitForTimeout(450)
  await page.screenshot({ path: SHOTS + 'banner.png' })
  await banner.evaluate((el) => {
    const touch = (type: string, y: number) => {
      const t = new Touch({ identifier: 1, target: el, clientX: 150, clientY: y })
      el.dispatchEvent(new TouchEvent(type, { bubbles: true, touches: type === 'touchend' ? [] : [t], changedTouches: [t] }))
    }
    touch('touchstart', 60)
    touch('touchmove', 20)
    touch('touchend', 20)
  })
  await expect(banner).toHaveCount(0)
  await on.tap()
  await expect(on).toHaveAttribute('aria-pressed', 'false')
  await page.getByRole('button', { name: 'Clear the list' }).tap()
  await expect(page.getByTestId('notice')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('Live TV: its stats and notifications open, and a tile held has its picture, buttons and lines', async ({ page }) => {
  test.setTimeout(90_000)
  await page.route(/opensubtitles/i, (route) => route.fulfill({ status: 503, body: '' }))
  await page.goto('/')
  await page.getByTestId('login-server').fill('http://127.0.0.1:8189')
  await page.getByTestId('login-username').fill('demo')
  await page.getByTestId('login-password').fill('demo')
  await page.getByTestId('login-submit').tap()
  await page.getByRole('button', { name: 'Continue' }).tap()
  await page.getByRole('button', { name: 'Live TV' }).tap({ timeout: 60_000 })
  const live = page.locator('[data-tab="live"]')
  await live.locator('[data-key="s/stats"]').tap({ timeout: 30_000 })
  await expect(page.getByTestId('sport-stats')).toBeVisible()
  await page.goBack()
  await expect(page.getByTestId('sport-stats')).toHaveCount(0)
  await live.getByTestId('open-notifications').tap()
  await expect(page.getByTestId('notifications')).toBeVisible()
  await page.goBack()
  await expect(page.getByTestId('notifications')).toHaveCount(0)

  const channel = live.locator('[data-testid^="live-row-g/"] [data-key^="c/"]').first()
  await channel.scrollIntoViewIfNeeded()
  await page.waitForTimeout(400)
  const box = (await channel.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3)
  await page.mouse.down()
  await page.waitForTimeout(800)
  await page.mouse.up()
  const sheet = page.getByRole('dialog')
  await expect(sheet.getByTestId('sheet-picture')).toBeVisible()
  const star = sheet.getByRole('button', { name: 'Favorite' })
  await expect(star).toHaveAttribute('aria-pressed', 'false')
  await star.tap()
  await expect(star).toHaveAttribute('aria-pressed', 'true')
  await page.waitForTimeout(450)
  await page.screenshot({ path: SHOTS + 'tile.png' })
})

/** Logged in, on Live TV, with the recorded table for every league. */
async function liveTv(page: Page): Promise<void> {
  test.setTimeout(90_000)
  await page.route(/opensubtitles/i, (route) => route.fulfill({ status: 503, body: '' }))
  const table = readFileSync(fileURLToPath(new URL('../src/data/sport/fixtures/eredivisie-table.json', import.meta.url)))
  const match = readFileSync(fileURLToPath(new URL('../src/data/sport/fixtures/champions-league.json', import.meta.url)))
  const answer = (body: Buffer) => ({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body })
  await page.route(/espn\.com\/.*standings/, (route) => route.fulfill(answer(table)))
  await page.route(/espn\.com\/.*soccer.*scoreboard/, (route) => route.fulfill(answer(match)))
  await page.goto('/')
  await page.getByTestId('login-server').fill('http://127.0.0.1:8189')
  await page.getByTestId('login-username').fill('demo')
  await page.getByTestId('login-password').fill('demo')
  await page.getByTestId('login-submit').tap()
  await page.getByRole('button', { name: 'Continue' }).tap()
  await page.getByRole('button', { name: 'Live TV' }).tap({ timeout: 60_000 })
}

/** Opens what [tile] is, wherever it is: rows come in above it and glide, which a tap would miss. */
const press = (tile: Locator) => tile.evaluate((el) => (el as HTMLElement).click(), undefined, { timeout: 30_000 })

test('a league opens without scrolling the app sideways', async ({ page }) => {
  // Safari moves all of it, Chrome hardly (so not measured here): nothing on a page that slides in may ask for it.
  await page.addInitScript(() => {
    const asked: string[] = []
    Object.assign(window, { __asked: asked })
    Element.prototype.scrollIntoView = function () {
      asked.push(this.className)
    }
  })
  await liveTv(page)
  await press(page.locator('[data-tab="live"] [data-key="s/stats"]'))
  await press(page.getByTestId('stats-uefa.champions'))
  await expect(page.getByTestId('league-page')).toBeVisible()
  await page.getByTestId('league-page').locator('..').getByRole('button', { name: 'Upcoming matches' }).tap()
  await page.waitForTimeout(500)
  expect(await page.evaluate(() => (window as unknown as { __asked: string[] }).__asked)).toEqual([])
})

test('Back closes each page once, also when the browser takes two steps as one, as Safari does', async ({ page }) => {
  await page.addInitScript(() => {
    const go = history.go.bind(history)
    let asked = false
    history.go = (n) => {
      if (asked) return
      asked = true
      setTimeout(() => {
        asked = false
        go(n)
      }, 30)
    }
  })
  await liveTv(page)
  const league = page.locator('[data-page="league"]')
  const match = page.locator('[data-page="match"]')
  const stats = page.locator('[data-page="stats"]')
  await press(page.locator('[data-tab="live"] [data-key="s/stats"]'))
  await press(page.getByTestId('stats-uefa.champions'))
  await league.getByRole('button', { name: 'Results' }).tap()
  for (let i = 0; i < 3; i++) {
    await press(league.getByTestId('league-match').first())
    await expect(match).toHaveCount(1)
    await page.waitForTimeout(350)
    if (i === 1) await page.goBack()
    else await match.getByRole('button', { name: 'Back', exact: true }).tap()
    await expect(match).toHaveCount(0)
    await expect(league).toHaveCount(1)
  }
  // A page and the one under it, right after each other.
  await page.waitForTimeout(300)
  await league.getByRole('button', { name: 'Back', exact: true }).tap()
  await stats.getByRole('button', { name: 'Back', exact: true }).tap()
  await expect(stats).toHaveCount(0)
  await press(page.locator('[data-tab="live"] [data-key="s/stats"]'))
  await expect(stats).toHaveCount(1)
  await page.waitForTimeout(300)
  await page.goBack()
  await expect(stats).toHaveCount(0)
})

test('the back button of a page closes that page, not the small player over it', async ({ page }) => {
  await liveTv(page)
  await page.locator('[data-tab="live"] [data-testid^="live-row-g/"] [data-key^="c/"]').first().tap({ timeout: 30_000 })
  const player = page.locator('.phone-player')
  await expect(player).toBeVisible()
  if (await player.evaluate((el) => el.classList.contains('phone-player-big'))) await page.getByTestId('phone-small').evaluate((el) => (el as HTMLElement).click())
  await expect(page.locator('.phone-player-small')).toBeVisible()
  await page.waitForTimeout(700) // it has come to its place
  const stats = page.locator('[data-page="stats"]')
  const open = async () => {
    await press(page.locator('[data-tab="live"] [data-key="s/stats"]'))
    await expect(stats).toHaveCount(1)
    await page.waitForTimeout(350)
  }
  await open()
  await stats.getByRole('button', { name: 'Back', exact: true }).tap()
  await expect(stats).toHaveCount(0)
  await expect(player).toBeVisible()
  // The phone's Back: the page, which is the newest, then the player.
  await open()
  await page.goBack()
  await expect(stats).toHaveCount(0)
  await expect(player).toBeVisible()
  await page.goBack()
  await expect(player).toBeHidden()
})

test('stats: today and the followed clubs come first, and a club has its results, matches to come and squad', async ({ page }) => {
  const errors = await open(page, 'sport-stats?phone=1&follow=1&today=1', 'sport-stats')
  await page.screenshot({ path: SHOTS + 'today.png' })
  await page.getByTestId('stats-match-eng.14').tap()
  await page.locator('[data-testid^="stats-FOOTBALL:"]').tap()
  expect(await log(page)).toEqual(['open match', 'open club'])
  expect(errors).toEqual([])
})

test('stats: a followed club on a page of its own', async ({ page }) => {
  const errors = await open(page, 'sport-stats?phone=1&follow=1&page=club', 'club-page')
  const at = page.getByTestId('club-page')
  await page.screenshot({ path: SHOTS + 'club-results.png' })
  await page.getByText('Upcoming matches', { exact: true }).tap()
  await page.getByText('Squad', { exact: true }).tap()
  await expect(at).toContainText('Tolu Arokodare')
  await page.waitForTimeout(350)
  await page.screenshot({ path: SHOTS + 'club-squad.png' })
  expect(errors).toEqual([])
})
