import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { shots } from './shots'

// The phone's pages behind the sport tiles (src/phone/Sport.tsx), with the recorded data of the TV's panels
// (src/ui/SportPanels.bench.tsx), at a phone's size.

const SHOTS = shots('phone-sport')

const BUILT = existsSync(fileURLToPath(new URL('../dist/phone/index.html', import.meta.url)))
test.skip(!BUILT, 'npm run build -- phone')
test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'en-US', baseURL: `http://127.0.0.1:${Number(process.env.PHONE_PORT ?? 5196)}` })

async function open(page: Page, bench: string): Promise<string[]> {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto('/#bench/' + bench)
  await expect(page.getByTestId('sport-page')).toBeVisible({ timeout: 20_000 })
  await page.waitForTimeout(500)
  // Nothing sticks out sideways.
  expect(await page.getByTestId('sport-page').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  return errors
}

test('a match: the numbers, and both line-ups', async ({ page }) => {
  const errors = await open(page, 'line-ups?phone=1')
  const at = page.getByTestId('sport-page')
  await expect(at).toContainText('Almere City')
  await page.screenshot({ path: SHOTS + 'match.png' })
  await at.getByText('Line-ups').click()
  await expect(at).toContainText('4-4-2')
  await expect(at).toContainText('Koeman')
  await page.screenshot({ path: SHOTS + 'line-ups.png' })
  await at.getByRole('button', { name: 'Willem II' }).click()
  await expect(at).toContainText('5-4-1')
  await expect(at).toContainText('Slory')
  expect(errors).toEqual([])
})

test('darts: its results without asking', async ({ page }) => {
  const errors = await open(page, 'tournament?phone=1')
  const at = page.getByTestId('sport-page')
  await expect(at.getByTestId('sport-watch')).toHaveCount(1)
  await expect(at).toContainText('Joe Cullen')
  await expect(at.getByTestId('sport-results')).toHaveCount(0)
  await expect(at).toContainText('97.0')
  await page.screenshot({ path: SHOTS + 'tournament.png' })
  expect(errors).toEqual([])
})

test('a played match: every page of the TV panel, and the title between the crests', async ({ page }) => {
  const errors = await open(page, 'football?phone=1')
  const at = page.getByTestId('match-stats')
  for (const [name, text] of [['Overview', 'Possession'], ['Numbers', 'Crosses'], ['Shots', 'Most shots'], ['Line-ups', 'On the bench']]) {
    await at.getByRole('button', { name, exact: true }).click()
    await expect(at.getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(at).toContainText(new RegExp(text!, 'i'))
    await page.screenshot({ path: SHOTS + 'football-' + name!.toLowerCase() + '.png' })
  }
  expect(errors).toEqual([])
})

for (const [of, page2, text] of [['nba', 'Players', 'D. Jenkins'], ['nfl', 'Players', 'Jahan Dotson'], ['nhl', 'Numbers', 'Shots'], ['rugby.sixnations', 'Line-ups', 'Gibson-Park']])
  test(`${of}: its own numbers, and nothing in the header over another`, async ({ page }) => {
    const errors = await open(page, `game?of=${of}&phone=1`)
    const at = page.getByTestId('match-stats')
    const score = (await at.getByText(/^\d+ – \d+$/).first().boundingBox())!
    for (const logo of await at.locator('img').all()) {
      const box = (await logo.boundingBox())!
      // The big faint crests behind it may; the two crests may not.
      if (box.width > 80 || box.y > score.y + score.height) continue
      expect(box.x + box.width <= score.x || box.x >= score.x + score.width).toBe(true)
    }
    await page.screenshot({ path: SHOTS + of + '.png' })
    await at.getByRole('button', { name: page2, exact: true }).click()
    await expect(at).toContainText(text!)
    expect(errors).toEqual([])
  })

test('a fight night: the main event leads, and who won only when asked', async ({ page }) => {
  const errors = await open(page, 'tournament?night=1&phone=1')
  const at = page.getByTestId('sport-page')
  await expect(at).toContainText('Main event')
  await expect(at.getByRole('button', { name: 'Numbers' })).toHaveCount(0)
  await expect(at).not.toContainText('decision')
  await at.getByTestId('sport-results').click()
  await expect(at).toContainText('Unanimous decision')
  await at.getByRole('button', { name: 'Numbers' }).click()
  await expect(at).toContainText('Takedowns')
  await at.getByRole('button', { name: 'Fight card' }).click()
  await page.screenshot({ path: SHOTS + 'fight-night.png' })
  await at.getByRole('button', { name: /Pereira/ }).click()
  await expect(at).toContainText('Heavyweight')
  expect(errors).toEqual([])
})

test('a race weekend: channels first, the standings on a page of their own', async ({ page }) => {
  const errors = await open(page, 'weekend?phone=1')
  const at = page.getByTestId('sport-page')
  await expect(at.getByTestId('sport-watch').first()).toBeVisible()
  await expect(at.getByTestId('race-stats')).toHaveCount(0)
  await page.screenshot({ path: SHOTS + 'weekend.png' })
  await at.getByRole('button', { name: 'Standings' }).click()
  await expect(at.getByTestId('race-stats')).toBeVisible()
  await page.waitForTimeout(800)
  await page.screenshot({ path: SHOTS + 'standings.png' })
  expect(errors).toEqual([])
})

test('a film series: its films in order, and one Play that goes on where you are', async ({ page }) => {
  await page.goto('/#bench/phone-film-series')
  await expect(page.getByRole('heading', { name: 'Open Movie', exact: true }).last()).toBeVisible({ timeout: 20_000 })
  await expect(page.getByRole('button', { name: /^Play/ })).toBeVisible()
  const films = page.locator('[data-key^="m:"]')
  await expect(films).toHaveCount(4)
  await page.waitForTimeout(800)
  await page.screenshot({ path: SHOTS + 'film-series.png' })
  await films.first().click()
  expect((await page.evaluate(() => window.__alerts?.log ?? []))[0]).toContain('title m:')
})

test('the episode calendar opens on today', async ({ page }) => {
  await page.goto('/#bench/phone-calendar')
  await expect(page.getByTestId('calendar-day')).toHaveCount(7, { timeout: 20_000 })
  await page.waitForTimeout(800)
  await page.screenshot({ path: SHOTS + 'calendar.png' })
  await expect(page.getByRole('heading', { name: /^Today/ })).toBeInViewport()
  await expect(page.getByTestId('calendar-day').first()).not.toBeInViewport()
  // Under the bar, not behind it: today's when it opens, the first day's at the top.
  const clear = async (heading: ReturnType<Page['getByRole']>) => (await heading.boundingBox())!.y - ((await page.locator('header').first().boundingBox())!.y + (await page.locator('header').first().boundingBox())!.height)
  expect(await clear(page.getByRole('heading', { name: /^Today/ }))).toBeGreaterThanOrEqual(0)
  await page.locator('[data-scroller]').evaluate((el) => el.scrollTo(0, 0))
  expect(await clear(page.getByTestId('calendar-day').first().getByRole('heading'))).toBeGreaterThanOrEqual(0)
})

test('an episode still to come tells when, and leads to its series', async ({ page }) => {
  await page.goto('/#bench/phone-calendar')
  const soon = page.getByRole('button', { name: 'Tomorrow' }).first()
  await soon.click({ timeout: 20_000 })
  const sheet = page.getByRole('dialog')
  await expect(sheet.getByTestId('episode-when')).toContainText('Tomorrow')
  expect(await page.evaluate(() => window.__alerts?.log ?? [])).toEqual([])
  await page.waitForTimeout(400)
  await page.screenshot({ path: SHOTS + 'episode-when.png' })
  await sheet.getByTestId('episode-series').click()
  await expect(sheet).toHaveCount(0)
  await expect.poll(async () => (await page.evaluate(() => window.__alerts?.log ?? []))[0]).toContain('title s:')
})

test('a series opens where you are, not on its first season', async ({ page }) => {
  await page.goto('/#bench/phone-series?season=9&number=3')
  const season = page.getByRole('button', { name: 'Season 9', exact: true })
  await expect(season).toHaveAttribute('aria-pressed', 'true', { timeout: 20_000 })
  await expect(season).toBeInViewport({ ratio: 1 })
  await expect(page.locator('[aria-current="true"]')).toContainText('Part 4')
  await expect(page.getByRole('button', { name: /S9.*E4/ })).toBeVisible()
  await page.screenshot({ path: SHOTS + 'series-at.png' })
})

test('a series seen to its end opens on its last season, and Play starts over', async ({ page }) => {
  await page.goto('/#bench/phone-series?season=12&number=6')
  await expect(page.getByRole('button', { name: 'Season 12', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 20_000 })
  await expect(page.locator('[aria-current="true"]')).toContainText('Part 6')
  await expect(page.getByRole('button', { name: 'Start over' })).toHaveCount(1)
  await page.screenshot({ path: SHOTS + 'series-seen.png' })
})

test('alerts: what to be told and how, of a club and of a match', async ({ page }) => {
  await page.goto('/#bench/phone-alerts')
  await page.getByRole('button', { name: 'FC Den Bosch' }).click({ timeout: 20_000 })
  const sheet = page.getByRole('dialog')
  await expect(sheet.getByTestId('alert-GOALS')).toHaveCount(0)
  // Alerts of a club are only ever switched on by yourself.
  await sheet.getByRole('button', { name: /^Alerts/ }).click()
  await expect(sheet.getByTestId('alert-GOALS')).toHaveAttribute('aria-pressed', 'true')
  await sheet.getByTestId('alert-GOALS').click()
  await expect(sheet.getByTestId('alert-GOALS')).toHaveAttribute('aria-pressed', 'false')
  await page.waitForTimeout(400)
  await page.screenshot({ path: SHOTS + 'alerts-club.png' })
  await page.mouse.click(195, 20)
  await expect(sheet).toHaveCount(0)
  await page.getByRole('button', { name: 'Alerts of a match' }).click()
  await expect(sheet).toContainText('Ajax - PSV')
  await expect(sheet.getByTestId('alert-on')).toHaveAttribute('aria-pressed', 'true')
  // It starts with what was chosen the last time.
  await expect(sheet.getByTestId('alert-GOALS')).toHaveAttribute('aria-pressed', 'false')
  await sheet.getByTestId('alert-LINE').click()
  await expect(sheet.getByTestId('alert-CARD')).toHaveAttribute('aria-pressed', 'false')
  await page.waitForTimeout(400)
  await page.screenshot({ path: SHOTS + 'alerts-match.png' })
  await sheet.getByTestId('alert-on').click()
  await expect(sheet.getByTestId('alert-LINE')).toHaveCount(0)
})
