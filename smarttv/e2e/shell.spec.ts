import { expect, test, type Page } from '@playwright/test'
import { shots } from './shots'

// The shell and Home against the demo provider (tools/demo-provider, 8189): MainActivity as the app
// starts it (#bench/main), one home page on its own (#bench/home) and the logo (#bench/splash).
// 1 dp is 2 px on the 1920 x 1080 stage.

const SHOTS = shots('shell')
const DP = 2

function watchErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => {
    // A picture or stream the network did not give is not an error of the app.
    // The scoreboards are asked from the browser too, which a desktop browser blocks (CORS).
    if (/site\.api\.espn\.com.*CORS policy|no scoreboard could be reached/.test(m.text())) return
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

// A second request for the page's remote put it on another tile of a row that is not full.
test('Back to a short row: the remote is on the tile it left from and stays there', async ({ page }) => {
  const errors = watchErrors(page)
  await openMain(page)
  const row = () => focused(page).evaluate((e) => e.closest('[data-row]')?.getAttribute('data-row') ?? '')
  for (let i = 0; i < 12 && (await row()) !== 'genre-DRAMA'; i++) {
    await page.keyboard.press('ArrowDown')
    await page.waitForTimeout(600)
  }
  expect(await row()).toBe('genre-DRAMA')
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(300)
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(300)
  const key = await focusedKey(page)
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-testid="layer"][data-layer="detail"]')).toHaveCount(1)
  await page.waitForTimeout(800)
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-testid="layer"]')).toHaveCount(0)
  await page.waitForTimeout(500)
  expect(await focusedKey(page)).toBe(key)
  expect(errors).toEqual([])
})

// Android (seen on the emulator, 2.32.3): the menu closes, the page opens; Back from the page gives the remote
// back to the tile the menu was opened on. (MainActivity asks Home's column for the remote again when the
// last page closes: the column holds it already, so nothing moves.)
test('holding OK on a tile, More info, Back: the remote is on that tile again and stays there', async ({ page }) => {
  const errors = watchErrors(page)
  await openMain(page)
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(400)
  const key = await focusedKey(page)
  await page.keyboard.down('Enter')
  await page.waitForTimeout(900)
  await page.keyboard.up('Enter')
  await expect(page.getByTestId('card-menu-0')).toHaveAttribute('data-focused', '')
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('card-menu-1')).toHaveAttribute('data-focused', '')
  await expect(page.getByTestId('card-menu-1')).toContainText('More info')
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-testid="layer"][data-layer="detail"]')).toHaveCount(1)
  await page.waitForTimeout(800)
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-testid="layer"]')).toHaveCount(0)
  await expect.poll(() => focusedKey(page)).toBe(key)
  // Still there after everything that asks for the remote when a page closes has had its turn.
  await page.waitForTimeout(700)
  expect(await focusedKey(page)).toBe(key)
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
  // An LG TV asks first. After "cancel" the app is still there, and the remote still moves.
  const stayed = await focusedKey(page)
  expect(stayed).not.toBe(null)
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => focusedKey(page)).not.toBe(stayed)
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

// 2.32.1 to 2.32.3: the pictures of the rows below and above, and of the tiles left and right of the
// selection, are fetched before they come on screen; each is asked of the network once.
test('pictures are fetched ahead: the row below before it is reached, and none twice', async ({ page }) => {
  test.setTimeout(90_000)
  const errors = watchErrors(page)
  const asked: string[] = []
  page.on('request', (r) => {
    if (r.resourceType() === 'image' && r.url().indexOf('image.tmdb.org') >= 0) asked.push(r.url())
  })
  // Chrome lets go of a picture it no longer shows and reads it from its own disk when it comes back: a request
  // as well, but not one of the network.
  const fetched: string[] = []
  const devtools = await page.context().newCDPSession(page)
  await devtools.send('Network.enable')
  devtools.on('Network.responseReceived', ({ response }) => {
    if (response.url.indexOf('image.tmdb.org') >= 0 && !response.fromDiskCache) fetched.push(response.url)
  })
  await openMain(page)
  await page.waitForTimeout(1500)
  // The posters of the second row (w342), as many as fit across, were asked for before the remote went there.
  const second = page.locator('[data-testid="home-rows"] [data-row]').nth(1)
  const posters = await second.evaluate((row) =>
    Array.from(row.querySelectorAll('[data-key] img')).map((i) => (i as HTMLImageElement).getAttribute('src') ?? '').filter((s) => s.indexOf('/w342/') >= 0).slice(0, 5))
  expect(posters.length).toBeGreaterThan(0)
  for (const p of posters) expect(asked).toContain(p)
  // Right along the row, back left, down two rows and back up.
  for (let i = 0; i < 9; i++) await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(800)
  for (let i = 0; i < 9; i++) await page.keyboard.press('ArrowLeft')
  await page.waitForTimeout(800)
  for (const k of ['ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowRight', 'ArrowUp', 'ArrowUp']) {
    await page.keyboard.press(k)
    await page.waitForTimeout(400)
  }
  await page.waitForTimeout(1500)
  const twice = fetched.filter((u, i) => fetched.indexOf(u) !== i)
  expect(fetched.length).toBeGreaterThan(0)
  expect(twice).toEqual([])
  expect(errors).toEqual([])
})

// 2.32.0: a film series row, on Home and on a film's page. The demo provider's films are in no film series at
// TMDB, so the benches store a made-up one (Home.bench.tsx madeUpFilmSeries) as TMDB's answer would be stored.
test('a film series row: further down on Home, on a film page above More like this', async ({ page }) => {
  test.setTimeout(90_000)
  const errors = watchErrors(page)
  await page.goto('/#bench/home-series')
  const row = page.locator('[data-row^="col-"]')
  const first = page.locator('[data-row="continue"] [data-key]').first()
  await expect(first).toBeVisible({ timeout: 30_000 })
  const cont = await first.getAttribute('data-key')
  await page.waitForTimeout(1500)
  // Below the other rows, and only built once the remote comes near.
  for (let i = 0; i < 16 && (await row.count()) === 0; i++) {
    await page.keyboard.press('ArrowDown')
    await page.waitForTimeout(400)
  }
  await expect(row).toHaveCount(1)
  await expect(row).toHaveAttribute('data-row', 'col-4242')
  await expect(row.locator('[data-key]')).toHaveCount(4)
  // Its own order: the film half watched first, though it is in Continue watching above as well.
  const keys = await row.locator('[data-key]').evaluateAll((els) => els.map((e) => e.getAttribute('data-key')))
  expect(keys[0]).toBe(cont)
  // A poster row like every other: title 26 dp, tiles 118 x 177 dp.
  const tile = await row.locator('[data-key]').nth(1).boundingBox()
  expect(tile!.width).toBeCloseTo(118 * DP, 0)
  expect(tile!.height).toBeCloseTo(177 * DP, 0)

  await page.goto('about:blank')
  await page.goto('/#bench/detail-collection')
  await expect(focused(page)).toHaveCount(1, { timeout: 30_000 })
  await page.waitForTimeout(2500)
  // Down from the buttons: the film series (the cast only shows after the Cast button).
  const series = page.locator('[data-row="series"]')
  for (let i = 0; i < 4 && !(await series.isVisible()); i++) {
    await page.keyboard.press('ArrowDown')
    await page.waitForTimeout(500)
  }
  await expect(series).toBeVisible()
  await expect(series.locator('[data-key]')).toHaveCount(3)
  await expect(series).toContainText('Open Movie Collection')
  // More like this, when the list has built it yet, lies below.
  const similar = page.locator('[data-row="similar"]')
  if ((await similar.count()) > 0) expect((await similar.boundingBox())!.y).toBeGreaterThan((await series.boundingBox())!.y)
  await page.screenshot({ path: SHOTS + 'detail-collection.png' })
  expect(errors).toEqual([])
})

// 2.34.2: the cast only after the Cast button. Nothing is asked of TMDB before; pressed, the row comes first,
// right under the buttons; pressed again it goes. Needs TMDB (the token of local.properties); without it there is no button.
test('the cast shows only after the Cast button, right under the buttons', async ({ page }) => {
  test.setTimeout(90_000)
  const errors = watchErrors(page)
  const credits: string[] = []
  page.on('request', (r) => {
    if (/\/(movie|tv)\/\d+\/(aggregate_)?credits/.test(r.url())) credits.push(r.url())
  })
  await page.goto('/#bench/detail')
  await expect(focused(page)).toHaveCount(1, { timeout: 30_000 })
  await page.waitForTimeout(2500)
  const button = page.locator('[aria-label="Cast"]')
  test.skip((await button.count()) === 0, 'TMDB is off: no Cast button')
  const row = page.locator('[data-row="cast"]')
  await expect(row).toHaveCount(0)
  expect(credits).toEqual([])
  for (let i = 0; i < 6 && (await focused(page).getAttribute('aria-label')) !== 'Cast'; i++) {
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(250)
  }
  await expect(focused(page)).toHaveAttribute('aria-label', 'Cast')
  await page.keyboard.press('Enter')
  await expect(row).toBeVisible({ timeout: 15_000 })
  expect(credits.length).toBe(1)
  // Right under the buttons, above every other row.
  const under = (await button.boundingBox())!
  const top = (await row.boundingBox())!.y
  expect(top).toBeGreaterThan(under.y + under.height)
  for (const other of await page.locator('[data-row]:not([data-row="cast"])').all()) {
    if (await other.isVisible()) expect((await other.boundingBox())!.y).toBeGreaterThan(top)
  }
  await page.screenshot({ path: SHOTS + 'detail-cast.png' })
  // Pressed again: gone, and not asked again when it comes back.
  await page.keyboard.press('Enter')
  await expect(row).toHaveCount(0)
  await page.keyboard.press('Enter')
  await expect(row).toBeVisible()
  expect(credits.length).toBe(1)
  expect(errors).toEqual([])
})

// 2.35.1: Back from a page opened over a title's page (an actor's films, a film in a row) left the remote
// nowhere: every arrow went to the page underneath, which may not take it, and only Back still did anything.
// Back now gives the remote to the tile that opened the page. Needs TMDB for the cast, as above.
test('an actor from the cast, Back: the remote is on that actor again and the arrows work', async ({ page }) => {
  test.setTimeout(90_000)
  const errors = watchErrors(page)
  await openMain(page)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-testid="layer"][data-layer="detail"]')).toHaveCount(1)
  await page.waitForTimeout(2500)
  const button = page.locator('[data-layer="detail"] [aria-label="Cast"]')
  test.skip((await button.count()) === 0, 'TMDB is off: no Cast button')
  for (let i = 0; i < 6 && (await focused(page).getAttribute('aria-label')) !== 'Cast'; i++) {
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(250)
  }
  await page.keyboard.press('Enter')
  const row = page.locator('[data-row="cast"]')
  await expect(row).toBeVisible({ timeout: 15_000 })
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowRight')
  const onActor = row.locator('[data-focused]')
  await expect(onActor).toHaveCount(1)
  const actor = await onActor.boundingBox()
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-testid="layer"][data-layer="browse"]')).toHaveCount(1)
  await page.waitForTimeout(1500)
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-testid="layer"]')).toHaveCount(1)
  await expect(onActor).toHaveCount(1)
  expect((await onActor.boundingBox())!.x).toBeCloseTo(actor!.x, 0)
  await page.waitForTimeout(700)
  await expect(onActor).toHaveCount(1)
  // The arrows work: Left to the actor before, Up to the buttons.
  await page.keyboard.press('ArrowLeft')
  await expect.poll(async () => (await onActor.boundingBox())?.x ?? 0).toBeLessThan(actor!.x)
  await page.keyboard.press('ArrowUp')
  await expect(page.locator('[data-layer="detail"] [data-focused]')).toHaveCount(1)
  await expect(onActor).toHaveCount(0)
  expect(errors).toEqual([])
})

// The same for a title opened from a title's page: Back lands on its tile in the row.
test('a film from a row on a title page, Back: the remote is on that film again and the arrows work', async ({ page }) => {
  test.setTimeout(90_000)
  const errors = watchErrors(page)
  await openMain(page)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-testid="layer"][data-layer="detail"]')).toHaveCount(1)
  await page.waitForTimeout(3000)
  const rows = page.locator('[data-layer="detail"] [data-row="similar"], [data-layer="detail"] [data-row="series"]')
  test.skip((await rows.count()) === 0, 'no row of other titles on this page')
  for (let i = 0; i < 8 && (await rows.locator('[data-focused]').count()) === 0; i++) {
    await page.keyboard.press('ArrowDown')
    await page.waitForTimeout(400)
  }
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(300)
  const key = await focusedKey(page)
  expect(key).toBeTruthy()
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-testid="layer"][data-layer="detail"]')).toHaveCount(2)
  await page.waitForTimeout(1500)
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-testid="layer"]')).toHaveCount(1)
  await expect.poll(() => focusedKey(page)).toBe(key)
  await page.waitForTimeout(700)
  expect(await focusedKey(page)).toBe(key)
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => focusedKey(page)).not.toBe(key)
  expect(errors).toEqual([])
})

test('rows built again draw their new cards; a row that comes back slid along lands on the tile it was on', async ({ page }) => {
  test.setTimeout(90_000)
  await openMain(page)
  // Put the first film on My List from the tile menu (hold OK): the rows are built again, the titles seen
  // in the rows above move to the back of "Recently added", and the remote stays on the place (Kotlin keys
  // the tiles of an endless row by place), now on another film. The hero and the tile under the ring agree.
  const first = await focusedKey(page)
  await page.keyboard.down('Enter')
  await page.waitForTimeout(900)
  await page.keyboard.up('Enter')
  await page.waitForTimeout(800)
  for (const k of ['ArrowRight', 'ArrowRight', 'Enter', 'Escape']) {
    await page.keyboard.press(k)
    await page.waitForTimeout(500)
  }
  await page.waitForTimeout(2000)
  const now = await focusedKey(page)
  expect(now).not.toBe(first)
  await expect(page.locator('[data-testid="hero-text"]')).toHaveAttribute('data-key', now!)

  // Two tiles along, five rows down and back up: the row keeps its scroll and its position (RingRowState.Saver),
  // so the remote lands on the tile it was on, not one further.
  await page.goto('about:blank')
  await openMain(page)
  const row1 = page.locator('[data-testid="home-rows"] [data-row]').first()
  const keys = await row1.locator('[data-key]').evaluateAll((els) => els.map((e) => e.getAttribute('data-key')))
  for (const k of ['ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowUp']) {
    await page.keyboard.press(k)
    await page.waitForTimeout(450)
  }
  await page.waitForTimeout(800)
  expect(await focusedKey(page)).toBe(keys[2])
})

test('Live TV from the bar: Down lands on the first tile, and so does the wheel', async ({ page }) => {
  const errors = watchErrors(page)
  await openMain(page)
  await page.keyboard.press('ArrowUp')
  await expect.poll(() => focusedTestId(page)).toBe('tab-HOME')
  for (let i = 0; i < 6 && (await focusedTestId(page)) !== 'tab-LIVE'; i++) {
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(150)
  }
  expect(await focusedTestId(page)).toBe('tab-LIVE')
  await page.keyboard.press('Enter')
  const live = page.locator('[data-testid="live-home"]')
  await expect(live.locator('[data-row]').first()).toBeVisible({ timeout: 60_000 })
  await page.waitForTimeout(1000)
  const inLive = () => focused(page).evaluate((el) => el.closest('[data-testid="live-home"]') !== null)
  const row = () => focused(page).evaluate((el) => el.closest('[data-row]')?.getAttribute('data-row') ?? null)
  if (await inLive()) await page.keyboard.press('ArrowUp')
  await expect.poll(() => focusedTestId(page)).toBe('tab-LIVE')
  await page.keyboard.press('ArrowDown')
  await expect.poll(inLive).toBe(true)
  const first = await row()
  expect(first).toBe(await live.locator('[data-row]').first().getAttribute('data-row'))

  await page.mouse.move(900, 800)
  await page.mouse.move(960, 840, { steps: 5 })
  await page.waitForTimeout(300)
  const before = await row()
  await page.mouse.wheel(0, 120)
  await expect.poll(row).not.toBe(before)
  expect(await inLive()).toBe(true)
  expect(errors).toEqual([])
})

test('the page of a film series is made like Home, and opens at the film you are at', async ({ page }) => {
  const errors = watchErrors(page)
  // Two of its four films have been watched.
  await page.goto('/#bench/film-series?at=2')
  const row = page.getByTestId('row-film-series')
  await expect(row).toContainText('Open Movie · 4 films', { timeout: 30_000 })
  const tiles = row.locator('[data-key]')
  await expect(tiles).toHaveCount(4)
  const keys = await tiles.evaluateAll((els) => els.map((e) => e.getAttribute('data-key')))
  await expect.poll(() => focusedKey(page)).toBe(keys[2])
  // The film the remote is on is the large one, and the big area is about it.
  const hero = page.getByTestId('film-series')
  await expect.poll(async () => (await tiles.nth(2).boundingBox())!.width).toBeGreaterThan(250 * DP)
  expect((await tiles.nth(1).boundingBox())!.width).toBeCloseTo(118 * DP, 0)
  await expect(hero).not.toContainText('watched')
  await page.waitForTimeout(900)
  await page.screenshot({ path: SHOTS + 'film-series.png' })
  await page.keyboard.press('ArrowLeft')
  await expect.poll(() => focusedKey(page)).toBe(keys[1])
  await expect(hero).toContainText('watched')
  // It has a first and a last film: it does not go round.
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(250)
  }
  expect(await focusedKey(page)).toBe(keys[3])
  await page.waitForTimeout(900)
  await page.screenshot({ path: SHOTS + 'film-series-last.png' })
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-bench-log]')).toHaveText('open ' + keys[3])
  expect(errors).toEqual([])
})

test('Remove from Continue watching: the title is gone at once, and still gone after a restart', async ({ page }) => {
  test.setTimeout(90_000)
  // A film half watched (Home.bench.tsx), then the app itself.
  await page.goto('/#bench/home-series')
  const tiles = page.locator('[data-row="continue"] [data-key]')
  await expect(tiles.first()).toBeVisible({ timeout: 30_000 })
  await page.goto('about:blank')
  await openMain(page)
  await expect(tiles.first()).toBeVisible({ timeout: 30_000 })
  const count = await tiles.count()
  const key = await tiles.first().getAttribute('data-key')
  for (let i = 0; i < 6 && (await focusedKey(page)) !== key; i++) {
    await page.keyboard.press('ArrowDown')
    await page.waitForTimeout(250)
  }
  expect(await focusedKey(page)).toBe(key)
  await page.keyboard.down('Enter')
  await page.waitForTimeout(900)
  await page.keyboard.up('Enter')
  await expect(page.getByTestId('card-menu-0')).toHaveAttribute('data-focused', '')
  for (let i = 0; i < 12 && !/Remove from Continue watching/.test(await focused(page).innerText()); i++) {
    await page.keyboard.press('ArrowDown')
    await page.waitForTimeout(120)
  }
  await expect(focused(page)).toContainText('Remove from Continue watching')
  await page.keyboard.press('Enter')
  await expect(tiles).toHaveCount(count - 1, { timeout: 3000 })
  await expect(focused(page)).toHaveCount(1)

  // What was done is written down 3 s later (Store.ts), or when the app is left, which a page torn away is not.
  await page.waitForTimeout(4000)
  await page.goto('about:blank')
  await openMain(page)
  await page.waitForTimeout(2000)
  await expect(tiles).toHaveCount(count - 1)
})
