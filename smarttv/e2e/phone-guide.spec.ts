import { existsSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { devices, expect, test } from '@playwright/test'

// The TV guide opened before there is one: it says so, and fills by itself once the free guide is in.

const BUILT = existsSync(fileURLToPath(new URL('../dist/phone/index.html', import.meta.url)))
const { defaultBrowserType: _webkit, ...iphone } = devices['iPhone 14']
test.use({ ...iphone, baseURL: `http://127.0.0.1:${Number(process.env.PHONE_PORT ?? 5196)}`, locale: 'en-US' })

const stamp = (at: number) => new Date(at).toISOString().replace(/\D/g, '').slice(0, 14) + ' +0000'

test('the guide page fills once the guide is in', async ({ page }, info) => {
  test.skip(!BUILT, 'npm run build -- phone')
  test.setTimeout(120_000)
  let letIn = () => {}
  const wait = new Promise<void>((r) => (letIn = r))
  const hour = Math.floor(Date.now() / 3600_000) * 3600_000
  let names: string[] = []
  const xml = () => `<?xml version="1.0"?><tv>${names.map((n, i) => `<channel id="c${i}"><display-name>${n}</display-name></channel>`).join('')}${names
    .map((_, i) => [-2, -1, 0, 1, 2, 3].map((h) => `<programme start="${stamp(hour + h * 3600_000)}" stop="${stamp(hour + (h + 1) * 3600_000)}" channel="c${i}"><title>Free ${h}</title></programme>`).join(''))
    .join('')}</tv>`
  await page.route(/opensubtitles/i, (route) => route.fulfill({ status: 503, body: '' }))
  await page.route(/get_simple_data_table|xmltv\.php/, (route) => route.fulfill({ json: { epg_listings: [] } }))
  await page.route(/epg_ripper/, async (route) => {
    await wait
    await route.fulfill({ contentType: 'application/octet-stream', headers: { 'access-control-allow-origin': '*' }, body: gzipSync(xml()) }).catch(() => {})
  })
  await page.goto('/')
  await page.getByTestId('login-server').fill('http://127.0.0.1:8189')
  await page.getByTestId('login-username').fill('demo')
  await page.getByTestId('login-password').fill('demo')
  await page.getByTestId('login-submit').tap()
  await page.getByRole('button', { name: 'Continue' }).tap()
  await expect(page.locator('nav')).toBeVisible({ timeout: 60_000 })
  await page.getByRole('button', { name: 'Live TV' }).tap()
  await page.getByRole('button', { name: 'TV guide' }).first().tap()
  const grid = page.getByTestId('guide-grid')
  await expect(grid.getByText('No guide for this channel.').first()).toBeInViewport({ timeout: 30_000 })
  await page.screenshot({ path: info.outputPath('before.png') })
  names = await grid.locator('button[aria-label]').evaluateAll((l) => l.map((b) => b.getAttribute('aria-label') as string))
  letIn()
  await expect(grid.getByText('Free 0').first()).toBeInViewport({ timeout: 30_000 })
  await page.screenshot({ path: info.outputPath('after.png') })
})
