import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { devices, expect, test, type Page, type Route } from '@playwright/test'

// Closed while it is still loading, the phone app goes on when it is opened again (src/phone/main.tsx).

const BUILT = existsSync(fileURLToPath(new URL('../dist/phone/index.html', import.meta.url)))
const PORT = Number(process.env.PHONE_PORT ?? 5196)
const { defaultBrowserType: _webkit, ...iphone } = devices['iPhone 14']

test.use({ ...iphone, baseURL: `http://127.0.0.1:${PORT}`, locale: 'en-US' })

async function logIn(page: Page): Promise<void> {
  await page.route(/opensubtitles/i, (route) => route.fulfill({ status: 503, body: '' }))
  await page.goto('/')
  await page.getByTestId('login-server').fill('http://127.0.0.1:8189')
  await page.getByTestId('login-username').fill('demo')
  await page.getByTestId('login-password').fill('demo')
  await page.getByTestId('login-submit').tap()
  await page.getByRole('button', { name: 'Continue' }).tap()
  await expect(page.locator('nav')).toBeVisible({ timeout: 120_000 })
}

/** A guide with one programme that is on now, on Plasma Film. */
function guide(): Buffer {
  const at = (ms: number) => new Date(ms).toISOString().replace(/[-:T]/g, '').slice(0, 14) + ' +0000'
  const now = Date.now()
  return gzipSync(
    `<?xml version="1.0"?><tv><channel id="Plasma.Film.us"><display-name>Plasma Film</display-name></channel>` +
      `<programme start="${at(now - 600_000)}" stop="${at(now + 3_600_000)}" channel="Plasma.Film.us"><title>Resumed Programme</title></programme></tv>`,
  )
}

/** When each country's guide was last read. */
const marks = (page: Page) =>
  page.evaluate(() => {
    const key = Object.keys(localStorage).find((it) => it.endsWith('free_guides'))
    return ((key && localStorage.getItem(key)) || '').split(',').map((it) => Number(it.split(':')[1]))
  })

const headers = { 'access-control-allow-origin': '*' }

test.describe('phone app closed while it loads', () => {
  test.skip(!BUILT, 'the phone app is not built (npm run build -- phone)')

  for (const how of ['closed halfway', 'failed in the background'] as const) {
    test(`the TV guide ${how} is fetched again when the app opens`, async ({ page }) => {
      test.setTimeout(180_000)
      let asked = 0
      let ready = false
      const held: Route[] = []
      await page.route(/epg_ripper/, async (route) => {
        asked++
        if (ready) return route.fulfill({ contentType: 'application/gzip', headers, body: guide() })
        if (how === 'closed halfway') held.push(route)
        else await route.abort()
      })
      await logIn(page)
      await expect.poll(() => asked, { timeout: 90_000 }).toBeGreaterThan(0)
      await page.waitForTimeout(500)
      ready = true
      const before = asked
      await page.reload()
      await expect(page.locator('nav')).toBeVisible({ timeout: 60_000 })
      // Soon after opening, not after ten minutes or an hour.
      await expect.poll(() => asked, { timeout: 20_000 }).toBeGreaterThan(before)
      await page.getByRole('button', { name: 'Live TV' }).tap()
      await expect(page.locator('[data-tab="live"]').getByText('Resumed Programme').first()).toBeVisible({ timeout: 30_000 })
      // Marked as read only once it is saved: it is there again after a close right then.
      await expect.poll(async () => (await marks(page)).some((at) => Date.now() - at < 60_000), { timeout: 20_000 }).toBe(true)
      await page.route(/epg_ripper/, (route) => route.abort())
      await page.reload()
      await page.getByRole('button', { name: 'Live TV' }).tap({ timeout: 60_000 })
      await expect(page.locator('[data-tab="live"]').getByText('Resumed Programme').first()).toBeVisible({ timeout: 30_000 })
    })
  }

  test('an update of the channels that was cut off is finished when the app opens', async ({ page }) => {
    test.setTimeout(240_000)
    await page.route(/epg_ripper/, (route) => route.abort())
    await logIn(page)
    await page.waitForTimeout(4000)
    // As the app leaves it when it is closed during an update.
    await page.evaluate(() => {
      localStorage.setItem(Object.keys(localStorage).find((it) => it.endsWith('sync_unfinished'))!, 'true')
    })
    let asked = 0
    page.on('request', (r) => {
      if (/get_live_streams/.test(r.url())) asked++
    })
    await page.reload()
    await expect.poll(() => asked, { timeout: 100_000 }).toBeGreaterThan(0)
    await expect
      .poll(() => page.evaluate(() => Object.keys(localStorage).filter((it) => it.endsWith('sync_unfinished')).map((it) => localStorage.getItem(it)).join()), { timeout: 60_000 })
      .not.toContain('true')
  })
})
