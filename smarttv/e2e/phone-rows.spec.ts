import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { devices, expect, test, type CDPSession, type Locator, type Page } from '@playwright/test'

// A row of tiles under a finger (src/phone/rowSwipe.ts), on an iPhone-sized screen with real touches.

const BUILT = existsSync(fileURLToPath(new URL('../dist/phone/index.html', import.meta.url)))
const { defaultBrowserType: _webkit, ...iphone } = devices['iPhone 14']
test.use({ ...iphone, baseURL: `http://127.0.0.1:${Number(process.env.PHONE_PORT ?? 5196)}`, locale: 'en-US' })

/** The finger's own clock (seconds): how fast it goes does not depend on how busy this computer is. */
let clock = 0
async function finger(cdp: CDPSession, y: number, from: number, to: number, ms: number, rest = 0, dy = 0): Promise<void> {
  const steps = Math.max(4, Math.round(ms / 16))
  clock = Math.max(clock + 1, Date.now() / 1000)
  const send = (type: string, touchPoints: { x: number; y: number }[]) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchMove', touchPoints, timestamp: clock })
  await send('touchStart', [{ x: from, y }])
  for (let i = 1; i <= steps; i++) {
    clock += ms / steps / 1000
    await send('touchMove', [{ x: from + ((to - from) * i) / steps, y: y + (dy * i) / steps }])
  }
  clock += rest / 1000 + 0.008
  await send('touchEnd', [])
}

/** How many tiles are before the front one, which has to lie exactly at the row's start. */
const front = (row: Locator) => row.evaluate((el) => {
  const left = [...el.firstElementChild!.children].map((it) => it.getBoundingClientRect().left)
  return left.findIndex((x) => Math.abs(x - 16) < 0.6)
})

async function start(page: Page): Promise<{ row: Locator; y: number; cdp: CDPSession }> {
  await page.route(/opensubtitles/i, (route) => route.fulfill({ status: 503, body: '' }))
  await page.goto('/')
  await page.getByTestId('login-server').fill('http://127.0.0.1:8189')
  await page.getByTestId('login-username').fill('demo')
  await page.getByTestId('login-password').fill('demo')
  await page.getByTestId('login-submit').tap()
  await page.getByRole('button', { name: 'Continue' }).tap()
  await expect(page.locator('nav')).toBeVisible({ timeout: 120_000 })
  const rows = page.locator('[data-tab="home"] [data-row]')
  await expect(rows.first()).toBeAttached({ timeout: 30_000 })
  // The first row with enough posters for two sets and more.
  let at = -1
  await expect.poll(async () => (at = await rows.evaluateAll((all) => all.findIndex((el) => el.firstElementChild!.children.length >= 8 && el.firstElementChild!.children[0]!.getBoundingClientRect().width < 130))), { timeout: 30_000 }).toBeGreaterThanOrEqual(0)
  const row = rows.nth(at)
  await row.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await page.waitForTimeout(500)
  const box = (await row.boundingBox())!
  return { row, y: box.y + box.height / 2, cdp: await page.context().newCDPSession(page) }
}

test.describe('a row on the phone', () => {
  test.skip(!BUILT, 'the phone app is not built (npm run build -- phone)')

  test('a swipe is one set of posters, a slow drag the nearest one; neither opens a title', async ({ page }) => {
    test.setTimeout(150_000)
    const { row, y, cdp } = await start(page)
    const sheet = page.locator('[data-page], [data-sheet]')

    await finger(cdp, y, 300, 180, 120)
    await expect.poll(() => front(row)).toBe(3)
    // Very hard: still one set, and back again.
    await finger(cdp, y, 100, 370, 50)
    await expect.poll(() => front(row)).toBe(0)
    // Slowly, and at rest before it lets go.
    await finger(cdp, y, 300, 190, 600, 200)
    await expect.poll(() => front(row)).toBe(1)
    await finger(cdp, y, 300, 280, 400, 200)
    await page.waitForTimeout(700)
    expect(await front(row)).toBe(1)
    await expect(sheet).toHaveCount(0)

    // A tap still opens what is there now.
    const name = await row.evaluate((el) => el.firstElementChild!.children[1]!.getAttribute('aria-label'))
    await page.touchscreen.tap(60, y)
    await expect(page.locator('[data-page="detail"]')).toBeVisible()
    // Its name, or the picture of it.
    const detail = page.locator('[data-page="detail"]')
    await expect(detail.getByText(name!).or(detail.getByAltText(name!)).first()).toBeAttached()

    // From the edge of the phone a finger goes back, also over a row: that stays where it is.
    const other = detail.locator('[data-row]').first()
    await expect(other).toBeAttached({ timeout: 20_000 })
    await other.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await page.waitForTimeout(500)
    const box = (await other.boundingBox())!
    await finger(cdp, box.y + box.height / 2, 6, 300, 200)
    await expect(detail).toHaveCount(0)
    expect(await front(row)).toBe(1)
  })

  test('up and down over a row still scrolls the page, and holding a poster opens its menu', async ({ page }) => {
    test.setTimeout(150_000)
    const { row, y, cdp } = await start(page)
    const top = async () => (await row.boundingBox())!.y
    const before = await top()
    await finger(cdp, y, 200, 204, 200, 200, -120)
    await expect.poll(async () => before - (await top())).toBeGreaterThan(60)
    expect(await front(row)).toBe(0)
    await page.waitForTimeout(500)

    const now = (await row.boundingBox())!
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 60, y: now.y + now.height / 2 }] })
    await expect(page.locator('[data-sheet]')).toBeVisible()
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  })

  test('caught while it glides it goes on from there, and turned it still starts with a whole poster', async ({ page }) => {
    test.setTimeout(150_000)
    const { row, y, cdp } = await start(page)
    // Every place the row is drawn at, from the swipe until it lies still.
    await row.evaluate((el) => {
      const seen: number[] = ((window as unknown as { seen: number[] }).seen = [])
      const step = () => {
        seen.push(-new DOMMatrix(getComputedStyle(el.firstElementChild!).transform).m41)
        requestAnimationFrame(step)
      }
      step()
    })
    await finger(cdp, y, 300, 180, 60)
    await expect.poll(() => front(row)).toBe(3)
    const seen = await page.evaluate(() => (window as unknown as { seen: number[] }).seen)
    // Never back, and never past where it stops.
    const end = await row.evaluate((el) => -new DOMMatrix(getComputedStyle(el.firstElementChild!).transform).m41)
    for (let i = 1; i < seen.length; i++) expect(seen[i]!).toBeGreaterThanOrEqual(seen[i - 1]! - 0.1)
    expect(Math.max(...seen)).toBeLessThanOrEqual(end + 0.1)

    await finger(cdp, y, 100, 370, 60)
    await expect.poll(() => front(row)).toBe(0)
    await finger(cdp, y, 300, 200, 100)
    await finger(cdp, y, 300, 200, 100)
    const count = await row.evaluate((el) => el.firstElementChild!.children.length)
    if (count >= 10) await expect.poll(() => front(row)).toBe(6)
    await expect(page.locator('[data-page], [data-sheet]')).toHaveCount(0)

    await finger(cdp, y, 60, 330, 60)
    await page.waitForTimeout(800)
    const before = await front(row)
    expect(before).toBeGreaterThanOrEqual(0)
    await page.setViewportSize({ width: 844, height: 390 })
    await page.waitForTimeout(500)
    expect(await front(row)).toBe(before)
  })
})
