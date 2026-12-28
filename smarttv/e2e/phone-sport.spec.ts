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

test('a tournament: its results only once they are asked for', async ({ page }) => {
  const errors = await open(page, 'tournament?phone=1')
  const at = page.getByTestId('sport-page')
  await expect(at.getByTestId('sport-watch')).toHaveCount(1)
  await expect(at).toContainText('Joe Cullen')
  await expect(at).not.toContainText('97.0')
  await page.screenshot({ path: SHOTS + 'tournament.png' })
  await at.getByTestId('sport-results').click()
  await expect(at).toContainText('97.0')
  expect(errors).toEqual([])
})

test('a fight night: the main event leads the card', async ({ page }) => {
  const errors = await open(page, 'tournament?night=1&phone=1')
  await expect(page.getByTestId('sport-page')).toContainText('Main event')
  await page.screenshot({ path: SHOTS + 'fight-night.png' })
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
