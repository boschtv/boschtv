import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { devices, expect, test, type Page } from '@playwright/test'
import { shots } from './shots'

// A match that is over while the guide still has it on: "Finished" with what comes next in the place of LIVE, on the
// TV's Live TV page and on the phone. The scoreboard is a recorded one put at today's time, the guide is made here.

const SHOTS = shots('finished')
const BUILT = existsSync(fileURLToPath(new URL('../dist/phone/index.html', import.meta.url)))
const MIN = 60_000
const stamp = (at: number) => new Date(at).toISOString().replace(/\D/g, '').slice(0, 14) + ' +0000'
const recorded = JSON.parse(readFileSync(fileURLToPath(new URL('../src/data/sport/fixtures/champions-league.json', import.meta.url)), 'utf8')) as { events: Array<Record<string, any>> } // eslint-disable-line @typescript-eslint/no-explicit-any

/** Arsenal - Real Madrid, begun 115 minutes ago: over ([state] post) or still played (in). The guide has it on for 40 minutes more. */
async function match(page: Page, state: 'post' | 'in'): Promise<void> {
  const start = Math.floor(Date.now() / MIN) * MIN - 115 * MIN
  const e = structuredClone(recorded.events.find((it) => it.id === '401915367')!)
  const date = new Date(start).toISOString().slice(0, 16) + 'Z'
  const type = { ...e.status.type, state, completed: state === 'post' }
  e.date = date
  e.status = { ...e.status, type }
  e.competitions.forEach((c: Record<string, unknown>) => Object.assign(c, { date, startDate: date, status: { ...(c.status as object), type } }))
  await page.route(/api\.espn\.com/, (route) =>
    route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: /soccer\/(all|uefa\.champions)\/scoreboard/.test(decodeURIComponent(route.request().url())) ? { events: [e] } : { events: [] } }))
  const shows: Array<[number, number, string, string]> = [
    [-180, -125, 'Studio', ''], [-125, 40, 'Arsenal - Real Madrid', 'UEFA Champions League'], [40, 100, "World's Strongest Man", ''], [100, 160, 'Late News', ''],
  ]
  const now = start + 115 * MIN
  // The provider's guide, and the free one: a phone reads that first, the provider's only after a minute.
  const guide = (channels: string[][]) => `<?xml version="1.0"?><tv>${channels.map(([id, name]) => `<channel id="${id}"><display-name>${name}</display-name></channel>`).join('')}${channels.map(([id, name]) => shows.map(([from, to, title, sub]) => {
    const sport = name === 'Fractal Sport'
    return `<programme start="${stamp(now + from * MIN)}" stop="${stamp(now + to * MIN)}" channel="${id}"><title>${sport ? title : 'Show ' + from}</title>${sport && sub !== '' ? `<sub-title>${sub}</sub-title>` : ''}<category>${sport ? 'Sports' : 'News'}</category></programme>`
  }).join('')).join('')}</tv>`
  const cors = { 'access-control-allow-origin': '*' }
  await page.route(/xmltv\.php/, (route) =>
    route.fulfill({ contentType: 'text/xml', headers: cors, body: guide([['fractal.demo', 'Fractal Sport'], ['signal1.demo', 'Signal One HD'], ['plasma.demo', 'Plasma Film']]) }))
  await page.route(/epg_ripper/, (route) =>
    route.fulfill({ contentType: 'application/octet-stream', headers: cors, body: gzipSync(guide([['f', 'Fractal Sport'], ['s', 'Signal One HD'], ['p', 'Plasma Film']])) }))
  await page.route(/get_simple_data_table/, (route) => route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { epg_listings: [] } }))
}

for (const state of ['post', 'in'] as const) {
  test('TV: a match the guide still has on, ' + (state === 'post' ? 'over' : 'still played'), async ({ page }) => {
    test.setTimeout(90_000)
    await match(page, state)
    await page.goto('/#bench/live-home')
    await expect(page.locator('[data-row]').first()).toBeVisible({ timeout: 60_000 })
    await expect(page.getByText('Arsenal').first()).toBeVisible({ timeout: 30_000 })
    await page.waitForTimeout(1500)
    await page.screenshot({ path: `${SHOTS}tv-${state}.png` })
    const line = page.getByText(/Next\s+\d\d?:\d\d.*World's Strongest Man/)
    if (state === 'post') await expect(line.first()).toBeVisible()
    else await expect(line).toHaveCount(0)
  })
}

const { defaultBrowserType: _webkit, ...iphone } = devices['iPhone 14']
test.describe('phone', () => {
  test.use({ ...iphone, baseURL: `http://127.0.0.1:${Number(process.env.PHONE_PORT ?? 5196)}`, locale: 'en-US' })
  test('a match the guide still has on, over', async ({ page }) => {
    test.skip(!BUILT, 'npm run build -- phone')
    test.setTimeout(120_000)
    await match(page, 'post')
    await page.route(/opensubtitles/i, (route) => route.fulfill({ status: 503, body: '' }))
    await page.goto('/')
    await page.getByTestId('login-server').fill('http://127.0.0.1:8189')
    await page.getByTestId('login-username').fill('demo')
    await page.getByTestId('login-password').fill('demo')
    await page.getByTestId('login-submit').tap()
    await page.getByRole('button', { name: 'Continue' }).tap()
    await expect(page.locator('nav')).toBeVisible({ timeout: 60_000 })
    await page.getByRole('button', { name: 'Live TV' }).tap()
    // The scores were matched before the guide was in, and are again a minute later: opened again, it is at once.
    await expect(page.getByRole('heading', { name: 'Arsenal - Real Madrid' })).toBeVisible({ timeout: 30_000 })
    await page.waitForTimeout(1000)
    await page.reload()
    await page.getByRole('button', { name: 'Live TV' }).tap()
    await expect(page.getByText(/Next\s+\d\d?:\d\d.*World's Strongest Man/).first()).toBeVisible({ timeout: 20_000 })
    await page.screenshot({ path: `${SHOTS}phone.png` })
    await page.getByRole('button', { name: 'TV guide' }).first().tap()
    await page.waitForTimeout(1500)
    await page.screenshot({ path: `${SHOTS}phone-guide.png` })
  })
})
