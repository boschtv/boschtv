import { expect, test, type Page } from '@playwright/test'

// The shell and Home against the demo provider (tools/demo-provider, 8189): MainActivity as the app
// starts it (#bench/main), one home page on its own (#bench/home) and the logo (#bench/splash).
// 1 dp is 2 px on the 1920 x 1080 stage.

const SHOTS = '/private/tmp/claude-501/s/720333156715/scratchpad/shots/shell-home/'
const DP = 2

function watchErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => {
    // A picture or stream the network did not give is not an error of the app.
    if (m.type() === 'error' && m.text().indexOf('Failed to load resource') < 0) errors.push(m.text())
  })
  return errors
}

const focused = (page: Page) => page.locator('[data-focused]')
const focusedKey = (page: Page) => focused(page).getAttribute('data-key')
const focusedTestId = (page: Page) => focused(page).getAttribute('data-testid')

async function openMain(page: Page): Promise<void> {
  await page.goto('/#bench/main')
  await expect(page.locator('[data-testid="home-rows"] [data-row]').first()).toBeVisible({ timeout: 30_000 })
  await expect(focused(page)).toHaveCount(1, { timeout: 10_000 })
  await expect.poll(() => focusedKey(page)).toBeTruthy()
  // The stored rows are replaced by fresh ones a moment later, and the remote put on their first tile.
  await page.waitForTimeout(1500)
}

async function box(page: Page, selector: string) {
  const b = await page.locator(selector).first().boundingBox()
  if (!b) throw new Error('not on screen: ' + selector)
  return b
}

test('opens on Home with rows of real films; sizes of the top bar and the hero', async ({ page }) => {
  const errors = watchErrors(page)
  await openMain(page)
  await page.waitForTimeout(1200)
  await page.screenshot({ path: SHOTS + 'home.png' })
  expect(await page.locator('[data-testid="home-rows"] [data-key]').count()).toBeGreaterThan(3)
  await expect(page.locator('[data-tab="HOME"]')).toBeVisible()

  // Top bar: Row(padding(start = 48, end = 48, top = 20)); the logo button 48 dp high.
  const scope = await box(page, '[data-testid="scope-button"]')
  expect(scope.x).toBeCloseTo(48 * DP, -1)
  expect(scope.height).toBeCloseTo(48 * DP, 0)
  expect(scope.y + scope.height / 2).toBeCloseTo((20 + 24) * DP, -1)
  const profile = await box(page, '[data-testid="profile-button"]')
  expect(profile.width).toBeCloseTo(40 * DP, 0)
  expect(profile.x + profile.width).toBeCloseTo(1920 - 48 * DP, -1)
  // The shade behind the bar: 104 dp.
  const shade = await page.locator('[data-testid="top-bar"] > div').first().boundingBox()
  expect(shade!.height).toBeCloseTo(104 * DP, 0)

  // Hero: the text 48 dp in and 84 dp down, 456 dp wide; the picture the right 66 % and top 66.5 %.
  const text = await box(page, '[data-testid="hero-text"]')
  expect(text.x).toBeCloseTo(48 * DP, 0)
  expect(text.y).toBeCloseTo(84 * DP, 0)
  expect(text.width).toBeCloseTo(456 * DP, 0)
  const pic = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="hero"] > div:nth-child(2)') as HTMLElement
    const r = el.getBoundingClientRect()
    return { x: r.x, w: r.width, h: r.height }
  })
  expect(pic.x).toBeCloseTo(1920 * 0.34, -1)
  expect(pic.h).toBeCloseTo(1080 * 0.665, -1)
  // The rows start 51.5 % down while the bar shows (fillMaxHeight(0.485f) at the bottom).
  const firstRow = await box(page, '[data-testid="home-rows"] [data-row]')
  expect(firstRow.y).toBeCloseTo(1080 * (1 - 0.485), -1)
  // The hero is about the tile the remote is on.
  await expect.poll(() => page.locator('[data-testid="hero-text"]').getAttribute('data-key')).toBe(await focusedKey(page))
  expect(errors).toEqual([])
})

test('Left/Right slides the row and the hero follows; Up reaches the bar and Down comes back to the same tile', async ({ page }) => {
  const errors = watchErrors(page)
  await openMain(page)
  const first = await focusedKey(page)
  const firstX = (await focused(page).boundingBox())!.x
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => focusedKey(page)).not.toBe(first)
  await page.keyboard.press('ArrowRight')
  const third = await focusedKey(page)
  // The row slides under a ring that stays put.
  await page.waitForTimeout(400)
  expect((await focused(page).boundingBox())!.x).toBeCloseTo(firstX, -1)
  await expect.poll(() => page.locator('[data-testid="hero-text"]').getAttribute('data-key'), { timeout: 3000 }).toBe(third)
  await page.screenshot({ path: SHOTS + 'home-moved.png' })

  await page.keyboard.press('ArrowUp')
  await expect.poll(() => focusedTestId(page)).toBe('tab-HOME')
  await page.keyboard.press('ArrowDown')
  await expect.poll(() => focusedKey(page)).toBe(third)
  // Down into the second row: the bar steps aside and the rows move up into its room.
  await page.keyboard.press('ArrowDown')
  await page.waitForTimeout(600)
  await expect(page.locator('[data-testid="top-bar"]')).toHaveCount(0)
  await page.screenshot({ path: SHOTS + 'home-deep.png' })
  // Back deep in the rows goes to the top row first, and the bar comes back.
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-testid="top-bar"]')).toHaveCount(1)
  expect(errors).toEqual([])
})

test('the tabs: OK on a bar item cross-fades to its page; Back returns to Home', async ({ page }) => {
  const errors = watchErrors(page)
  await openMain(page)
  await page.keyboard.press('ArrowUp')
  await expect.poll(() => focusedTestId(page)).toBe('tab-HOME')
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => focusedTestId(page)).toBe('tab-MOVIES')
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-tab="MOVIES"]')).toHaveCount(1)
  await page.waitForTimeout(60)
  const mid = await page.locator('[data-tab="MOVIES"]').evaluate((el) => Number(getComputedStyle(el).opacity))
  await page.screenshot({ path: SHOTS + 'tab-fade.png' })
  expect(mid).toBeLessThan(1)
  await expect.poll(() => page.locator('[data-tab="MOVIES"]').evaluate((el) => getComputedStyle(el).opacity)).toBe('1')
  await expect(page.locator('[data-testid="home-rows"] [data-row]').first()).toBeVisible({ timeout: 20_000 })
  await page.screenshot({ path: SHOTS + 'tab-movies.png' })
  // The new page puts the remote on its first tile (HomeScreen, as in Kotlin); Back goes Home.
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-tab="HOME"]')).toHaveCount(1)
  expect(errors).toEqual([])
})

test('OK on a tile opens the title over Home; Back closes it with the remote on the same tile', async ({ page }) => {
  const errors = watchErrors(page)
  await openMain(page)
  await page.keyboard.press('ArrowRight')
  const key = await focusedKey(page)
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-testid="layer"][data-layer="detail"]')).toHaveCount(1)
  await page.waitForTimeout(800)
  await page.screenshot({ path: SHOTS + 'layer-open.png' })
  // (Which element has the remote inside the page is the page's own business: DetailScreen asks for it.)
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-testid="layer"]')).toHaveCount(0)
  await expect.poll(() => focusedKey(page)).toBe(key)
  expect(errors).toEqual([])
})

test('the scope picker opens from the logo and narrows Home; Back leaves the app after a second press', async ({ page }) => {
  const errors = watchErrors(page)
  await openMain(page)
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await expect.poll(() => focusedTestId(page)).toBe('scope-button')
  await page.screenshot({ path: SHOTS + 'scope-focused.png' })
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-testid="scope-picker"]')).toBeVisible()
  await expect.poll(() => focusedTestId(page)).toBe('scope-everything')
  await page.waitForTimeout(400)
  await page.screenshot({ path: SHOTS + 'scope-picker.png' })
  const services = page.locator('[data-testid="scope-picker"] [data-testid^="scope-"]:not([data-testid="scope-everything"])')
  const n = await services.count()
  if (n > 0) {
    const name = (await services.first().getAttribute('data-testid'))!.slice('scope-'.length)
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Enter')
    await expect(page.locator('[data-testid="scope-picker"]')).toHaveCount(0)
    await page.waitForTimeout(1500)
    await page.screenshot({ path: SHOTS + 'scope-' + name + '.png' })
    // Back on a service's home page returns to everything.
    await page.keyboard.press('Escape')
  } else {
    // Back closes it without changing anything.
    await page.keyboard.press('Escape')
    await expect(page.locator('[data-testid="scope-picker"]')).toHaveCount(0)
  }
  await page.waitForTimeout(300)
  // Back with nothing left: the first only says so, the second leaves.
  await page.keyboard.press('Escape')
  await expect(page.getByText(/again/i)).toBeVisible()
  await page.waitForTimeout(400)
  await page.screenshot({ path: SHOTS + 'back-again.png' })
  await page.keyboard.press('Escape')
  await expect.poll(() => page.evaluate(() => window.__shellLeft === true)).toBe(true)
  expect(errors).toEqual([])
})

test('the splash', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/#bench/splash')
  await expect(page.locator('[data-testid="splash"]')).toBeVisible({ timeout: 30_000 })
  await page.waitForTimeout(900)
  await page.screenshot({ path: SHOTS + 'splash.png' })
  const mark = await box(page, '[data-testid="splash"] svg')
  expect(mark.width).toBeCloseTo(84 * DP, -1)
  expect(errors).toEqual([])
})

test('a home page of films on its own (#bench/home?kind=0)', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/#bench/home?kind=0')
  await expect(page.locator('[data-testid="home-rows"] [data-row]').first()).toBeVisible({ timeout: 30_000 })
  await page.waitForTimeout(800)
  await page.screenshot({ path: SHOTS + 'home-films.png' })
  expect(errors).toEqual([])
})

test('resting on a tile starts its preview in the hero; opening its page stops it', async ({ page }) => {
  const errors = watchErrors(page)
  await openMain(page)
  // 2.5 s of rest, then the film itself (archive.org through the preview's proxy), fading in on its first picture.
  await expect(page.locator('[data-testid="hero-preview"]')).toHaveCount(1, { timeout: 8000 })
  await expect.poll(() => page.locator('[data-testid="hero-preview"] video').evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 20_000 }).toBeGreaterThan(200)
  await page.waitForTimeout(800)
  await page.screenshot({ path: SHOTS + 'preview.png' })
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-testid="hero-preview"]')).toHaveCount(0)
  expect(errors).toEqual([])
})
