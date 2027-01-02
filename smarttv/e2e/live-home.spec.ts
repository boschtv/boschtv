import { expect, test, type Page } from '@playwright/test'
import { shots } from './shots'

// The Live TV page (src/ui/LiveHome.tsx) and the programme page (src/ui/ProgrammePage.tsx) against the demo
// provider (tools/demo-provider on port 8189, which has to be running): nine channels with a guide from
// /xmltv.php. #bench/live-home shows the page; OK on a tile writes the Playback call down
// (window.__liveCalls) instead of opening the live player, which another part of the app draws.
// 1 dp = 2 px on the 1920 x 1080 stage.

const SHOTS = shots('live-home')

function watchErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => {
    // The match scoreboard is asked from the browser too, which a desktop browser blocks (CORS); a TV app is not held to that.
    if (m.type() === 'error' && !/Failed to load resource|CORS policy|no scoreboard could be reached/.test(m.text())) errors.push(m.text())
  })
  return errors
}

async function openLive(page: Page, query = ''): Promise<void> {
  await page.goto('/#bench/live-home' + query)
  await expect(page.locator('[data-row]').first()).toBeVisible({ timeout: 60_000 })
  await expect(page.locator('[data-focused]')).toHaveCount(1, { timeout: 10_000 })
}

const calls = (page: Page) => page.evaluate(() => (window as unknown as { __liveCalls?: string[] }).__liveCalls ?? [])
const focusedKey = (page: Page) => page.locator('[data-focused]').getAttribute('data-key')
const focusedRow = (page: Page) => page.locator('[data-focused]').evaluate((el) => el.closest('[data-row]')?.getAttribute('data-row') ?? null)
const box = async (page: Page, selector: string) => (await page.locator(selector).first().boundingBox())!

/** Down (or up) until the remote is in the row [id]. */
async function goToRow(page: Page, id: string): Promise<void> {
  const ids = await page.locator('[data-row]').evaluateAll((els) => els.map((e) => e.getAttribute('data-row')))
  for (let i = 0; i < 20; i++) {
    const at = await focusedRow(page)
    if (at === id) return
    const here = ids.indexOf(at)
    const there = ids.indexOf(id)
    await page.keyboard.press(there >= 0 && here > there ? 'ArrowUp' : 'ArrowDown')
    await page.waitForTimeout(120)
  }
  expect(await focusedRow(page)).toBe(id)
}

const re = (s: string) => new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')

test('the page shows rows of programmes, the hero follows the remote', async ({ page }) => {
  const errors = watchErrors(page)
  await openLive(page)
  const rows = await page.locator('[data-row]').evaluateAll((els) => els.map((e) => e.getAttribute('data-row')))
  // The channel watched last, then the shortcuts, then rows the page builds from the guide.
  expect(rows.indexOf('browse')).toBeLessThanOrEqual(1)
  expect(rows.length).toBeGreaterThan(2)
  await expect(page.getByTestId('live-row-browse')).toContainText('TV guide')
  await page.screenshot({ path: `${SHOTS}page.png` })

  // Into a row of channels: the hero names the channel the remote is on, and follows it to the right.
  await goToRow(page, 'popular')
  const names: string[] = []
  for (let i = 0; i < 3; i++) {
    const name = await page.locator('[data-focused]').evaluate((el) => el.parentElement?.querySelector('.text-titleMedium')?.textContent ?? '')
    names.push(name)
    await expect(page.getByTestId('live-hero-text')).toContainText(re(name))
    await page.keyboard.press('ArrowRight')
  }
  expect(new Set(names).size).toBe(3)
  await page.screenshot({ path: `${SHOTS}moved.png` })
  expect(errors).toEqual([])
})

test('sizes follow the Kotlin layout', async ({ page }) => {
  await openLive(page)
  // Measured at one instant: the page may still be sliding.
  const measured = (row: string) => page.getByTestId('live-row-' + row).evaluate((el) =>
    [...el.querySelectorAll('[data-key]')].slice(0, 2).map((it) => it.getBoundingClientRect()).map((r) => ({ x: r.x, width: r.width, height: r.height })))
  // The slim buttons 204 x 56 dp, tiles 236 x 133 dp, 16 dp apart.
  for (const [row, width, height] of [['browse', 408, 112], ['popular', 472, 266]] as const) {
    const [a, b] = await measured(row)
    expect([Math.round(a.width), Math.round(a.height)]).toEqual([width, height])
    expect(b.x - (a.x + a.width)).toBeCloseTo(32, 0)
  }
  // The picture: 66 % of the width, 66.5 % of the height, top right.
  const pic = await box(page, '[data-testid="live-hero"] > div')
  expect([Math.round(pic.x + pic.width), Math.round(pic.y), Math.round(pic.width), Math.round(pic.height)]).toEqual([1920, 0, 1267, 718])
  // Hero text 48 dp from the left, 84 dp from the top, 456 dp wide.
  const text = await box(page, '[data-testid="live-hero-text"]')
  expect([text.x, text.y, text.width]).toEqual([96, 168, 912])
  // The rows: the bottom 48.5 % while the bar shows (a 58.5 % box slid down by 10 %).
  const rails = await box(page, '[data-testid="live-rails"]')
  expect(Math.round(rails.y)).toBe(Math.round(1080 * (1 - 0.485)))
})

test('deep in the rows the bar hides and Back goes to the top', async ({ page }) => {
  await openLive(page)
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect(page.getByTestId('live-bench')).toHaveAttribute('data-deep', 'true')
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${SHOTS}deep.png` })
  const rails = await box(page, '[data-testid="live-rails"]')
  expect(Math.round(rails.y)).toBe(Math.round(1080 * (1 - 0.585)))
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('live-bench')).toHaveAttribute('data-deep', 'false')
  // On the first tile of the first row.
  const firstKey = await page.locator('[data-row]').first().locator('[data-key]').first().getAttribute('data-key')
  await expect.poll(() => focusedKey(page)).toBe(firstKey)
})

test('OK on tiles calls the right starter', async ({ page }) => {
  await openLive(page)
  // The TV guide shortcut opens the guide in the player.
  await goToRow(page, 'browse')
  expect(await focusedKey(page)).toBe('s/guide')
  await page.keyboard.press('Enter')
  await expect.poll(() => calls(page)).toEqual([expect.stringMatching(/^live (\d+|null) guide$/)])
  // The stats come second, the channels third.
  await page.keyboard.press('ArrowRight')
  expect(await focusedKey(page)).toBe('s/stats')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await calls(page))[1]).toMatch(/^live (\d+|null) channels$/)
  // A channel tile plays the channel.
  await goToRow(page, 'popular')
  const key = (await focusedKey(page))!
  expect(key.startsWith('c/')).toBe(true)
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await calls(page)).slice(-1)[0]).toMatch(/^live \d+$/)
})

test('the stats shortcut opens the Stats page, Back returns to its button', async ({ page }) => {
  await openLive(page)
  await goToRow(page, 'browse')
  await page.keyboard.press('ArrowRight')
  expect(await focusedKey(page)).toBe('s/stats')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('sport-stats')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('sport-stats')).toHaveCount(0)
  await expect.poll(() => focusedKey(page)).toBe('s/stats')
})

test('closing Your sports goes straight back to its button: no other one lights up on the way', async ({ page }) => {
  await openLive(page)
  await goToRow(page, 'browse')
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight')
  expect(await focusedKey(page)).toBe('s/clubs')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('clubs-panel')).toBeVisible()
  await page.waitForTimeout(400)
  await page.evaluate(() => {
    const seen: string[] = []
    ;(window as unknown as { seen: string[] }).seen = seen
    const look = () => document.querySelectorAll('[data-focused][data-key]').forEach((it) => seen.push(it.getAttribute('data-key')!))
    new MutationObserver(look).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-focused'] })
  })
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('clubs-panel')).toHaveCount(0)
  await expect.poll(() => focusedKey(page)).toBe('s/clubs')
  await page.waitForTimeout(300)
  const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen)
  expect(seen.filter((it) => it.startsWith('s/') && it !== 's/clubs')).toEqual([])
})

test('the search shortcut opens live search over the page, Back closes it', async ({ page }) => {
  await openLive(page)
  await goToRow(page, 'browse')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  expect(await focusedKey(page)).toBe('s/search')
  await page.keyboard.press('Enter')
  // The button has the same words below its name.
  const field = page.locator('[class*="Search_hint"]')
  await expect(field).toHaveText('Channel, match, show')
  await page.screenshot({ path: `${SHOTS}search.png` })
  await page.keyboard.press('Escape')
  await expect(field).toHaveCount(0)
  await expect.poll(() => focusedKey(page)).toBe('s/search')
})

test('holding OK opens the tile menu; About this show opens the programme page, Back returns to the row', async ({ page }) => {
  await openLive(page)
  await goToRow(page, 'popular')
  const firstInRow = await focusedKey(page)
  await page.keyboard.press('ArrowRight')
  const tileOpened = await focusedKey(page)
  expect(tileOpened).not.toBe(firstInRow)
  // A long press: OK held past 400 ms.
  await page.keyboard.down('Enter')
  await page.waitForTimeout(700)
  await page.keyboard.up('Enter')
  await expect(page.getByTestId('menu-line').first()).toBeVisible()
  await expect(page.getByTestId('menu-line').first()).toContainText('Watch')
  await page.screenshot({ path: `${SHOTS}menu.png` })
  // Favourite channel switches and stays in the panel.
  const fav = page.getByTestId('menu-line').filter({ hasText: 'Favorite' })
  await expect(fav).toHaveCount(1)
  const about = page.getByTestId('menu-line').filter({ hasText: 'About' })
  await expect(about).toHaveCount(1)
  // The buttons stand side by side: right to "About" and OK.
  const n = await page.getByTestId('menu-line').count()
  const aboutAt = await page.getByTestId('menu-line').evaluateAll((els) => els.findIndex((e) => (e.textContent ?? '').indexOf('About') >= 0))
  for (let i = 0; i < aboutAt; i++) await page.keyboard.press('ArrowRight')
  expect(n).toBeGreaterThan(aboutAt)
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('programme-page')).toBeVisible()
  await expect(page.getByTestId('live-bench')).toHaveAttribute('data-deep', 'true')
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${SHOTS}programme-from-menu.png` })
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('programme-page')).toHaveCount(0)
  // The remote goes back to the tile the menu came from, not to the first tile of its row (LiveHome.kt: the rows'
  // focus restorer falls back to `restore` while `restoreTo` is set).
  await expect.poll(() => focusedKey(page)).toBe(tileOpened)
  expect(await focusedRow(page)).toBe('popular')
})

test('typed channel numbers show large and play that channel', async ({ page }) => {
  await openLive(page)
  await page.keyboard.press('1')
  await expect(page.getByTestId('live-digits')).toHaveText('1')
  const d = await box(page, '[data-testid="live-digits"]')
  expect(Math.round(1920 - (d.x + d.width))).toBe(80)
  expect(Math.round(d.y)).toBe(80)
  await page.screenshot({ path: `${SHOTS}digits.png` })
  await expect.poll(async () => (await calls(page)).slice(-1)[0], { timeout: 5_000 }).toMatch(/^live \d+$/)
  await expect(page.getByTestId('live-digits')).toHaveCount(0)
})

test('the preview plays the channel in the big picture, silent', async ({ page }) => {
  test.setTimeout(90_000)
  const errors = watchErrors(page)
  await openLive(page)
  // The last channel (or the first) starts at once; a channel tile rested on for 2.5 s tunes to it.
  await expect
    .poll(async () => page.evaluate(() => {
      const v = document.querySelector('[data-testid="live-surface"] video') as HTMLVideoElement | null
      return v ? v.currentTime > 0.5 && v.videoWidth > 0 : false
    }), { timeout: 45_000 })
    .toBe(true)
  const muted = await page.evaluate(() => {
    const v = document.querySelector('[data-testid="live-surface"] video') as HTMLVideoElement | null
    return v ? v.muted || v.volume === 0 : null
  })
  expect(muted).toBe(true)
  await page.waitForTimeout(800)
  await page.screenshot({ path: `${SHOTS}preview.png` })
  expect(errors.filter((e) => e.indexOf('404') < 0)).toEqual([])
})

test('the programme page: buttons by state, Back closes it', async ({ page }) => {
  const errors = watchErrors(page)
  // On now on a channel with catch-up: Watch now, from the start, watch later, follow.
  await page.goto('/#bench/programme?channel=2003&at=now')
  await expect(page.getByTestId('programme-page')).toBeVisible({ timeout: 60_000 })
  await expect(page.locator('[data-focused]')).toHaveText(/Watch now/, { timeout: 5_000 })
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${SHOTS}programme-now.png` })
  const title = await box(page, '[data-testid="programme-title"]')
  expect([title.x]).toEqual([96])
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await calls(page)).slice(-1)[0]).toMatch(/^watch \d+$/)
  // The round "from the start" button next to it replays from the start.
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await calls(page)).slice(-1)[0]).toMatch(/^replay \d+ \d+$/)
  await page.keyboard.press('Escape')
  await expect.poll(async () => (await calls(page)).slice(-1)[0]).toBe('done')

  // Still to come: Remind me, which switches to Cancel reminder.
  // A new hash alone does not open another bench: load the page again.
  await page.goto('/#bench/programme?channel=2004&at=next')
  await page.reload()
  await expect(page.locator('[data-focused]')).toHaveText(/Remind me/, { timeout: 60_000 })
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-focused]')).toHaveText(/Cancel reminder/)
  await page.screenshot({ path: `${SHOTS}programme-next.png` })
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-focused]')).toHaveText(/Remind me/)
  // No catch-up on this channel: the note says so.
  await expect(page.getByTestId('programme-page')).toContainText('has no catch-up')

  // Over, in catch-up: Watch plays it from its start.
  // A new hash alone does not open another bench: load the page again.
  await page.goto('/#bench/programme?channel=2006&at=past')
  await page.reload()
  await expect(page.locator('[data-focused]')).toHaveText(/^Watch$/, { timeout: 60_000 })
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await calls(page)).slice(-1)[0]).toMatch(/^replay \d+ \d+$/)
  await page.screenshot({ path: `${SHOTS}programme-past.png` })
  expect(errors).toEqual([])
})

// 2.32.1 to 2.32.3: the pictures of the tiles along the row, and of the rows above and below, are fetched
// before they come on screen. A picture is asked of the network once, also a wide guide picture that is not there.
test('pictures are fetched ahead along the rows and asked for once', async ({ page }) => {
  test.setTimeout(90_000)
  const errors = watchErrors(page)
  const asked: string[] = []
  page.on('request', (r) => {
    if (r.resourceType() === 'image' && r.url().indexOf('data:') !== 0) asked.push(r.url())
  })
  await openLive(page)
  await page.waitForTimeout(1500)
  for (const k of ['ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'ArrowUp', 'ArrowUp']) {
    await page.keyboard.press(k)
    await page.waitForTimeout(350)
  }
  await page.waitForTimeout(1500)
  expect(asked.length).toBeGreaterThan(0)
  expect(asked.filter((u, i) => asked.indexOf(u) !== i)).toEqual([])
  expect(errors).toEqual([])
})
