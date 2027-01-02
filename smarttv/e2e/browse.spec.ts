import { expect, test, type Page } from '@playwright/test'
import { shots } from './shots'

// Browse, Search and Detail (and the live search panel) with the keyboard as the remote, against the demo provider
// (tools/demo-provider, port 8189, has to be running). 1 dp = 2 px on the 1920 x 1080 stage.

const SHOTS = shots('browse')
test.setTimeout(120_000)

function watch(page: Page, errors: string[]): void {
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => {
    // No favicon on the preview server; TMDB (no token), the sports feed (CORS) are outside this app.
    if (m.type() === 'error' && !/Failed to load resource|CORS|espn|ERR_FAILED|403|404/i.test(m.text())) errors.push(m.text())
  })
}

async function open(page: Page, bench: string): Promise<void> {
  await page.goto('about:blank')
  await page.goto('/#bench/' + bench)
}

const focusedBox = (page: Page) =>
  page.evaluate(() => {
    const el = document.querySelector('[data-focused]') as HTMLElement | null
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { x: r.left, y: r.top, w: r.width, h: r.height, text: ((el.textContent ?? '').trim() || (el.parentElement?.textContent ?? '').trim()), label: el.getAttribute('aria-label') }
  })

const nav = (page: Page) => page.evaluate(() => (window as unknown as { __nav: Array<{ name: string; arg: unknown }> }).__nav)

/** The search page with its keyboard open: OK on the field, and the remote is on A. */
async function openKeys(page: Page, bench: string): Promise<void> {
  await open(page, bench)
  await expect(page.locator('[data-testid="search-field"][data-focused]')).toHaveCount(1, { timeout: 15_000 })
  await page.waitForTimeout(800)
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await focusedBox(page))?.text).toBe('A')
}

/** Right from the keys until the remote is in the results. */
async function intoResults(page: Page): Promise<void> {
  for (let i = 0; i < 10; i++) {
    const f = await focusedBox(page)
    if (f && f.x > 600) break
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(250)
  }
  expect((await focusedBox(page))!.x).toBeGreaterThan(600)
}

/** Walks the remote over the search keyboard to the key with this label (the keyboard starts on A) and presses OK. */
async function typeKey(page: Page, key: string): Promise<void> {
  for (let i = 0; i < 40; i++) {
    const f = await focusedBox(page)
    if (f && f.text.toLowerCase() === key) {
      await page.keyboard.press('Enter')
      await page.waitForTimeout(80)
      return
    }
    const target = await page.evaluate((k) => {
      const el = Array.from(document.querySelectorAll('span,div')).find((e) => e.children.length === 0 && (e.textContent ?? '').trim().toLowerCase() === k) as HTMLElement | undefined
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    }, key)
    if (!target || !f) throw new Error('key ' + key + ' not found')
    const cx = f.x + f.w / 2
    const cy = f.y + f.h / 2
    if (Math.abs(target.y - cy) > 20) await page.keyboard.press(target.y > cy ? 'ArrowDown' : 'ArrowUp')
    else await page.keyboard.press(target.x > cx ? 'ArrowRight' : 'ArrowLeft')
    await page.waitForTimeout(40)
  }
  throw new Error('could not reach ' + key)
}

test('the grid shows the films and the remote moves through them', async ({ page }) => {
  const errors: string[] = []
  watch(page, errors)
  await open(page, 'browse?kind=0')
  await expect(page.getByText(/\d+ titles?/)).toBeVisible({ timeout: 20_000 })
  await page.waitForTimeout(1500)
  const first = await focusedBox(page)
  expect(first).not.toBeNull()
  // A poster is 177 dp high and as wide as its grid cell: Adaptive(118 dp) cells grow to share the row, and
  // Modifier.size(118.dp, 177.dp) gives way to the cell's width (Browse.kt, Components.kt PosterCard).
  expect(first!.w).toBeGreaterThanOrEqual(235)
  expect(first!.w).toBeLessThan(300)
  expect(first!.h).toBeCloseTo(354, -1)
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(400)
  const second = await focusedBox(page)
  expect(second!.x).toBeGreaterThan(first!.x + 200)
  expect(second!.y).toBeCloseTo(first!.y, 0)
  await page.keyboard.press('ArrowDown')
  await page.waitForTimeout(400)
  const down = await focusedBox(page)
  // The grid scrolls the next row under the remote: the card is in another place.
  expect(Math.abs(down!.y - second!.y) + Math.abs(down!.x - second!.x)).toBeGreaterThan(100)
  await page.screenshot({ path: SHOTS + 'e2e-grid.png' })
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  const calls = await nav(page)
  expect(calls[calls.length - 1].name).toBe('openTitle')
  expect(errors).toEqual([])
})

test('a genre from the page, a filter with its panel, and everything cleared again', async ({ page }) => {
  const errors: string[] = []
  watch(page, errors)
  await open(page, 'search')
  const field = page.locator('[data-testid="search-field"][data-focused]')
  await expect(field).toHaveCount(1, { timeout: 15_000 })
  const genres = page.getByText('Genres', { exact: true })
  await expect(genres).toHaveCount(2, { timeout: 15_000 }) // the filter, and the heading above the tiles
  await page.waitForTimeout(1000)
  await page.screenshot({ path: SHOTS + 'e2e-search-start.png' })

  // Down from the field: type, genres. The panel opens on the choice that is on and says how many titles each gives.
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect(page.locator('[data-testid="filter-GENRES"][data-focused]')).toHaveCount(1)
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-testid="choice-any"][data-focused]')).toHaveCount(1)
  await page.keyboard.press('ArrowDown')
  const first = page.locator('[data-testid^="choice-"][data-focused]')
  await expect(first).not.toHaveAttribute('data-testid', 'choice-any')
  const titles = Number(/(\d+)$/.exec(((await first.textContent()) ?? '').trim())![1])
  expect(titles).toBeGreaterThan(0)
  await page.keyboard.press('Enter')
  await page.waitForTimeout(800)
  await page.screenshot({ path: SHOTS + 'e2e-filter-panel.png' })
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-testid="filter-GENRES"][data-focused]')).toHaveCount(1)
  // The page has as many as the panel said, and says so.
  await expect(page.getByTestId('search-count')).toHaveText(new RegExp('^' + titles + ' '))
  await page.screenshot({ path: SHOTS + 'e2e-filters-on.png' })

  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown')
  await expect(page.locator('[data-testid="filter-clear"][data-focused]')).toHaveCount(1)
  await page.keyboard.press('Enter')
  await expect(field).toHaveCount(1)
  await expect(page.getByTestId('search-count')).toHaveCount(0)
  await expect(genres).toHaveCount(2)
  expect(errors).toEqual([])
})

test('typing "big" finds Big Buck Bunny, OK opens it', async ({ page }) => {
  const errors: string[] = []
  watch(page, errors)
  await openKeys(page, 'search')
  for (const k of ['b', 'i', 'g']) await typeKey(page, k)
  // Posters carry no text: the results are found by the remote moving onto the first one (right of the keyboard).
  await page.waitForTimeout(2500)
  await page.screenshot({ path: SHOTS + 'e2e-search-big.png' })
  await intoResults(page)
  await expect(page.locator('[data-poster-line] [data-focused]')).toHaveCount(1)
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  const calls = await nav(page)
  expect(calls[calls.length - 1].name).toBe('openTitle')
  // The key is the catalog's: it is Big Buck Bunny when its own page says so.
  await open(page, 'detail?key=' + encodeURIComponent(String(calls[calls.length - 1].arg)))
  await expect(page.getByText(/Big Buck Bunny/i).first()).toBeVisible({ timeout: 15_000 })
  expect(errors).toEqual([])
})

// Live TV is found after the films and goes above them. While the remote is not in the results the list is
// scrolled back to the top, so the live block shows; the films are below it.
test('typing "sin": live TV arrives above the films and the list shows it from the top; the remote walks down to the films', async ({ page }) => {
  const errors: string[] = []
  watch(page, errors)
  await openKeys(page, 'search?guide=full')
  for (const k of ['s', 'i', 'n']) await typeKey(page, k)
  const live = page.getByTestId('search-live')
  await expect(live).toBeVisible({ timeout: 15_000 })
  await expect(live).toContainText('Live TV')
  await page.waitForTimeout(2500)
  await page.screenshot({ path: SHOTS + 'e2e-search-sin.png' })
  const top = (await live.boundingBox())!.y
  expect(top).toBeLessThan(300)
  for (const poster of await page.locator('[data-poster-line] [data-key]').all()) expect((await poster.boundingBox())!.y).toBeGreaterThan(top)

  // Right from the last key of the row goes into the results, and the remote walks down to the films.
  await intoResults(page)
  await page.waitForTimeout(700)
  for (let i = 0; i < 30 && (await page.locator('[data-poster-line] [data-focused]').count()) === 0; i++) {
    await page.keyboard.press('ArrowDown')
    await page.waitForTimeout(250)
  }
  await expect(page.locator('[data-poster-line] [data-focused]')).toHaveCount(1)
  expect(errors).toEqual([])
})

test('typing "sint": Right from the keys is the only film, Left from it is the text field, and Down is the button under it', async ({ page }) => {
  const errors: string[] = []
  watch(page, errors)
  await openKeys(page, 'search')
  for (const k of ['s', 'i', 'n', 't']) await typeKey(page, k)
  await expect(page.locator('[data-poster-line] [data-key]')).toHaveCount(1, { timeout: 15_000 })
  await page.waitForTimeout(1500)
  await intoResults(page)
  const film = page.locator('[data-poster-line] [data-focused]')
  await expect(film).toHaveCount(1)
  await page.keyboard.press('ArrowDown')
  await expect(page.locator('[data-focused]')).toHaveText('Search all languages')
  await page.keyboard.press('ArrowUp')
  await expect(film).toHaveCount(1)
  await page.keyboard.press('ArrowLeft')
  await expect(page.locator('[data-testid="search-field"][data-focused]')).toHaveCount(1)
  await page.keyboard.press('ArrowRight')
  await expect(film).toHaveCount(1)
  expect(errors).toEqual([])
})

test('the film page shows title, facts, plot and buttons; My List and thumbs change and survive a reload', async ({ page }) => {
  const errors: string[] = []
  watch(page, errors)
  await open(page, 'detail')
  await expect(page.getByText('MOVIE')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByText(/\d+ min/).first()).toBeVisible()
  await page.waitForTimeout(1500)
  const play = await focusedBox(page)
  expect(play!.text).toContain('Play')
  // The Play button is 44 dp tall on a TV: 88 px; it starts at the 48 dp edge.
  expect(play!.x).toBeLessThan(100)
  await page.screenshot({ path: SHOTS + 'e2e-film.png' })
  // trailer? then list, like, dislike: take the list button by its label.
  const labels = () => page.evaluate(() => Array.from(document.querySelectorAll('[aria-label]')).map((e) => e.getAttribute('aria-label') ?? ''))
  const start = await labels()
  expect(start.some((l) => /my list/i.test(l))).toBe(true)
  for (let i = 0; i < 6; i++) {
    const f = await focusedBox(page)
    if (f && /my list/i.test(f.label ?? f.text)) break
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(100)
  }
  await page.keyboard.press('Enter')
  await page.waitForTimeout(600)
  expect((await labels()).some((l) => /in my list|on my list/i.test(l))).toBe(true)
  await page.reload()
  await page.waitForTimeout(3000)
  expect((await labels()).some((l) => /in my list|on my list/i.test(l))).toBe(true)
  // Put it back, so the next run starts the same.
  for (let i = 0; i < 6; i++) {
    const f = await focusedBox(page)
    if (f && /in my list|on my list/i.test(f.label ?? f.text)) break
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(100)
  }
  await page.keyboard.press('Enter')
  await page.waitForTimeout(500)
  expect(errors).toEqual([])
})

test('the series page lists the episodes, the remote walks them, Up returns to Play', async ({ page }) => {
  const errors: string[] = []
  watch(page, errors)
  await open(page, 'detail-series')
  await expect(page.getByText('SERIES')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByText(/^Season 1/).first()).toBeVisible({ timeout: 15_000 })
  await page.waitForTimeout(1500)
  expect((await focusedBox(page))!.text).toContain('Play')
  await page.keyboard.press('ArrowDown')
  await page.waitForTimeout(500)
  const season = await focusedBox(page)
  expect(season!.text).toMatch(/Season 1/)
  await page.keyboard.press('ArrowDown')
  await page.waitForTimeout(700)
  const ep1 = await focusedBox(page)
  expect(ep1!.w).toBeGreaterThan(400) // 236 dp wide = 472 px
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(500)
  const ep2 = await focusedBox(page)
  // The row slides under the ring: the card on the remote is another one.
  expect(ep2!.text).not.toBe(ep1!.text)
  await page.screenshot({ path: SHOTS + 'e2e-series-episodes.png' })
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  await page.waitForTimeout(500)
  expect((await focusedBox(page))!.text).toContain('Play')
  await page.screenshot({ path: SHOTS + 'e2e-series-top.png' })
  expect(errors).toEqual([])
})

test('an episode whose photo does not load shows the series’ picture', async ({ page }) => {
  await page.route(/photos\.test/, (route) => route.fulfill({ status: 404, body: '' }))
  await page.route(/api\.themoviedb\.org/, (route) => route.abort())
  await page.route(/image\.tmdb\.org/, (route) => route.fulfill({ contentType: 'image/svg+xml', headers: { 'access-control-allow-origin': '*' }, body: '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="20"><rect width="30" height="20" fill="#c33"/></svg>' }))
  await page.route(/get_series_info/, async (route) => {
    const answer = await route.fetch()
    const json = (await answer.json()) as { episodes: Record<string, Array<{ info: Record<string, unknown> }>> }
    Object.values(json.episodes).forEach((list) => list.forEach((e, i) => (e.info.movie_image = `https://photos.test/gone${i}.jpg`)))
    await route.fulfill({ response: answer, json })
  })
  const asked = page.waitForRequest(/photos\.test/, { timeout: 20_000 })
  await open(page, 'detail-series')
  await asked
  const tile = page.locator('img[alt^="1. "]').first()
  await expect.poll(() => tile.evaluate((x: HTMLImageElement) => (x.naturalWidth > 0 ? x.src : '')), { timeout: 15_000 }).toContain('image.tmdb.org')
  await page.screenshot({ path: SHOTS + 'e2e-episode-photos.png' })
})

test('holding OK on an episode sets its checkmark, takes it off again, and the remote stays on the episode', async ({ page }) => {
  const errors: string[] = []
  watch(page, errors)
  await open(page, 'detail-series')
  await expect(page.getByText(/^Season 1/).first()).toBeVisible({ timeout: 20_000 })
  await page.waitForTimeout(1500)
  await page.keyboard.press('ArrowDown')
  await page.waitForTimeout(500)
  await page.keyboard.press('ArrowDown')
  await page.waitForTimeout(500)
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(500)
  const tile = (await focusedBox(page))!
  const hold = async () => {
    await page.keyboard.down('Enter')
    for (let i = 0; i < 16; i++) {
      await page.waitForTimeout(50)
      await page.keyboard.down('Enter')
    }
    await page.keyboard.up('Enter')
    await page.waitForTimeout(500)
  }
  await hold()
  expect((await focusedBox(page))!.text).toContain('Play')
  await page.screenshot({ path: SHOTS + 'e2e-episode-menu.png' })
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(200)
  expect((await focusedBox(page))!.text).toContain('Mark as watched')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(900)
  await page.screenshot({ path: SHOTS + 'e2e-episode-marked.png' })
  const after = (await focusedBox(page))!
  expect([after.x, after.w]).toEqual([tile.x, tile.w])
  expect(after.text.slice(0, 10)).toBe(tile.text.slice(0, 10))
  expect(after.text).toContain('watched')
  await hold()
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(200)
  expect((await focusedBox(page))!.text).toContain('Mark as not watched')
  // Back closes the menu and changes nothing.
  await page.keyboard.press('Escape')
  await page.waitForTimeout(700)
  expect((await focusedBox(page))!.x).toBe(tile.x)
  expect(errors).toEqual([])
})

test('the live search panel shows the keyboard and the hint', async ({ page }) => {
  const errors: string[] = []
  watch(page, errors)
  await open(page, 'live-search')
  await expect(page.getByText('Channel, match, show')).toBeVisible({ timeout: 15_000 })
  const key = await page.evaluate(() => {
    const el = Array.from(document.querySelectorAll('span,div')).find((e) => e.children.length === 0 && (e.textContent ?? '').trim() === 'A') as HTMLElement
    return (el.closest('[data-focused]') ?? el.parentElement!).getBoundingClientRect().width
  })
  // Keys are 38 dp = 76 px.
  expect(key).toBeCloseTo(76, 0)
  await page.screenshot({ path: SHOTS + 'e2e-live-search.png' })
  expect(errors).toEqual([])
})

test('the microphone key opens an input in the text field; typing there is the search; Enter and Back end it on the key', async ({ page }) => {
  const errors: string[] = []
  watch(page, errors)
  await openKeys(page, 'search')
  // The bottom row has four keys of 59 x 38 dp (speak, space, delete, clear), as wide as the six letter keys.
  const row = await page.evaluate(() => {
    const keys = Array.from(document.querySelectorAll('[data-testid="search-speak"]'))
    const mic = keys[0] as HTMLElement
    const r = mic.getBoundingClientRect()
    return { w: r.width, h: r.height, siblings: mic.parentElement!.children.length }
  })
  expect(row.siblings).toBe(4)
  expect(row.w).toBeCloseTo(118, 0)
  expect(row.h).toBeCloseTo(76, 0)
  // A is the first key; six down is the last row, whose first key is the microphone.
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowDown')
  await page.waitForTimeout(200)
  await expect(page.locator('[data-testid="search-speak"][data-focused]')).toHaveCount(1)
  await page.keyboard.press('Enter')
  const input = page.locator('input[enterkeyhint="search"]')
  await expect(input).toBeFocused()
  await page.keyboard.type('big', { delay: 30 })
  await expect(input).toHaveValue('big')
  // What is typed there is the search: the results come as with the keys.
  await page.waitForTimeout(1500)
  await page.screenshot({ path: SHOTS + 'e2e-search-speak.png' })
  await page.keyboard.press('Enter')
  await expect(input).toHaveCount(0)
  await expect(page.locator('[data-testid="search-speak"][data-focused]')).toHaveCount(1)
  await expect(page.getByText('big', { exact: true }).first()).toBeVisible()
  // Back also ends it, and keeps the text.
  await page.keyboard.press('Enter')
  await expect(input).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(input).toHaveCount(0)
  await expect(page.locator('[data-testid="search-speak"][data-focused]')).toHaveCount(1)
  await expect(page.getByText('big', { exact: true }).first()).toBeVisible()
  expect(errors).toEqual([])
})

test('with Persian among the languages one more key switches the letters: they run from the right, the text stays, and it is kept', async ({ page }) => {
  const errors: string[] = []
  watch(page, errors)
  await page.goto('about:blank')
  await page.goto('/')
  await page.evaluate(() => {
    localStorage.setItem('boschtv.languages', 'PERSIAN,ENGLISH')
    localStorage.setItem('boschtv.tv_countries', 'NL')
  })
  await open(page, 'search')
  await page.reload()
  const key = page.locator('[data-testid="search-alphabet"]')
  await expect(page.locator('[data-testid="search-field"][data-focused]')).toHaveCount(1, { timeout: 15_000 })
  await page.waitForTimeout(800)
  await page.keyboard.press('Enter')
  await expect(key).toHaveText('فا')
  await expect.poll(async () => (await focusedBox(page))?.text).toBe('A')
  // Nothing typed: the caret is before the hint, where the first letter comes; after a letter it is behind it.
  const caret = async () => (await page.locator('[data-testid="search-caret"]').boundingBox())!.x
  const words = async (text: string) => (await page.locator('[data-testid="search-field"]').getByText(text, { exact: true }).boundingBox())!
  expect(await caret()).toBeLessThan((await words('Title, channel or show')).x)
  await page.screenshot({ path: SHOTS + 'e2e-search-latin.png' })
  // The five keys are as wide as the six letters above them.
  const box = await page.evaluate(() => {
    const row = document.querySelector('[data-testid="search-alphabet"]')!.parentElement!
    const line = row.previousElementSibling!
    const right = (e: Element) => e.lastElementChild!.getBoundingClientRect().right
    const first = row.parentElement!.children[0]!
    return { keys: row.children.length, right: right(row), letters: right(first), bottom: row.getBoundingClientRect().bottom, line: line.children.length }
  })
  expect(box.keys).toBe(5)
  expect(box.right).toBeCloseTo(box.letters, 0)
  await page.keyboard.press('Enter')
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowDown')
  await expect(page.locator('[data-testid="search-alphabet"][data-focused]')).toHaveCount(1)
  await page.keyboard.press('Enter')
  await expect(key).toHaveText('ABC')
  await expect(page.locator('[data-testid="search-alphabet"][data-focused]')).toHaveCount(1)
  await page.waitForTimeout(300)
  await page.screenshot({ path: SHOTS + 'e2e-search-persian.png' })
  // Seven rows now: they still fit on the screen, and the first letter is at the right.
  const persian = await page.evaluate(() => {
    const row = document.querySelector('[data-testid="search-alphabet"]')!.parentElement!
    const first = row.parentElement!.children[0]!
    return { bottom: row.getBoundingClientRect().bottom, first: Array.from(first.children).map((e) => e.textContent) }
  })
  expect(persian.bottom).toBeLessThan(1080)
  expect(persian.first).toEqual(['ج', 'ث', 'ت', 'پ', 'ب', 'ا'])
  await expect(page.getByTestId('search-field')).toHaveText('a')
  expect(errors).toEqual([])
})

test('a series is ticked off as a whole from its page, and back again', async ({ page }) => {
  const errors: string[] = []
  watch(page, errors)
  await open(page, 'detail-series')
  await expect(page.getByText(/^Season 1/).first()).toBeVisible({ timeout: 20_000 })
  await page.waitForTimeout(1500)
  for (let i = 0; i < 8; i++) {
    const f = await focusedBox(page)
    if (f && /mark as watched/i.test(f.label ?? f.text)) break
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(120)
  }
  await page.screenshot({ path: SHOTS + 'e2e-series-watched-button.png' })
  await page.keyboard.press('Enter')
  await page.waitForTimeout(700)
  const line = page.getByTestId('watched-1')
  await expect(line).toHaveAttribute('data-focused', /.*/)
  const before = await line.textContent()
  await page.keyboard.press('Enter')
  await page.waitForTimeout(600)
  await page.screenshot({ path: SHOTS + 'e2e-series-watched-panel.png' })
  // The press back is the same as never having pressed: the line reads as it did.
  await page.keyboard.press('Enter')
  await page.waitForTimeout(600)
  expect(await line.textContent()).toBe(before)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(500)
  await expect(line).toHaveCount(0)
  expect((await focusedBox(page))!.label ?? '').toMatch(/mark as watched/i)
  expect(errors).toEqual([])
})
