import { expect, test, type Page } from '@playwright/test'

// A mouse, a trackpad or LG's pointer remote over the gallery (#gallery). Pointing at a tile selects it
// where it lies; nothing slides by itself; the wheel steps the way the arrow buttons do.

const focusedKey = (page: Page) => page.evaluate(() => document.querySelector('[data-focused]')?.getAttribute('data-key') ?? null)

/** Where every list on the page is scrolled to: nothing may change here unless the viewer asks. */
const tracks = (page: Page) =>
  page.evaluate(() => Array.from(document.querySelectorAll('[data-track]')).map((t) => (t as HTMLElement).style.transform).join(' | '))

/** Boxes the browser scrolled by itself (nothing in the app scrolls the browser's way). */
const scrolled = (page: Page) =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll('*'))
      .filter((el) => el.scrollTop !== 0 || el.scrollLeft !== 0)
      .map((el) => (el.getAttribute('data-testid') ?? el.tagName) + ' ' + el.scrollLeft + ',' + el.scrollTop),
  )

const rowOf = (page: Page) =>
  page.evaluate(() => document.querySelector('[data-focused]')?.closest('[data-testid^="row-"]')?.getAttribute('data-testid') ?? null)

/** A tile of the Top 10 row: it lies fully on screen when the page opens. */
const top10 = (page: Page, n: number) => page.locator('[data-testid="row-top10-movies"] [data-key]').nth(n)

async function open(page: Page): Promise<void> {
  await page.goto('/#gallery')
  await expect(page.locator('[data-focused]')).toHaveCount(1)
  await page.waitForTimeout(400)
  // Remembers where the pointer last was on the screen, as the browser reports it.
  await page.evaluate(() => {
    const w = window as unknown as { pointerAt: [number, number] | null }
    w.pointerAt = null
    window.addEventListener('mousemove', (e) => (w.pointerAt = [e.screenX, e.screenY]), true)
  })
}

async function pointAt(page: Page, n: number): Promise<string> {
  const tile = top10(page, n)
  const box = (await tile.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 })
  const key = (await tile.getAttribute('data-key'))!
  await expect.poll(() => focusedKey(page)).toBe(key)
  return key
}

/** What a browser does when the page moves under a resting pointer: it reports the tile now under it, at the same place. */
async function reportUnderPointer(page: Page, n: number, dx: number): Promise<void> {
  await top10(page, n).evaluate((el, d) => {
    const at = (window as unknown as { pointerAt: [number, number] }).pointerAt
    el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, screenX: at[0] + d, screenY: at[1] }))
  }, dx)
}

test('pointing at a tile selects it without sliding its row, and a resting pointer changes nothing', async ({ page }) => {
  await open(page)
  const before = await tracks(page)

  const selected = await pointAt(page, 2)
  // Nothing slid: every list is where it was.
  await page.waitForTimeout(600)
  expect(await tracks(page)).toBe(before)
  // The row's one ring went to the tile (4.5 dp outside it), instead of the tile coming to the ring.
  const ring = await page.locator('[data-testid="row-top10-movies"] [data-ring]').boundingBox()
  const tile = await page.locator('[data-focused]').boundingBox()
  expect(ring!.x).toBe(tile!.x - 9)
  expect(ring!.width).toBe(tile!.width + 18)
  expect(tile!.x).toBeGreaterThan(900)
  // And it stays that way while the pointer rests: no tile after tile taking focus.
  await page.waitForTimeout(1200)
  expect(await focusedKey(page)).toBe(selected)
  expect(await tracks(page)).toBe(before)
})

test('a tile that comes to lie under a resting pointer is not selected; one the pointer moves onto is', async ({ page }) => {
  await open(page)
  const selected = await pointAt(page, 1)

  // The page moved under the pointer: the browser reports another tile, at the place the pointer already was.
  await reportUnderPointer(page, 3, 0)
  await page.waitForTimeout(200)
  expect(await focusedKey(page)).toBe(selected)

  // The pointer really moved (a pixel is enough): that tile is selected.
  await reportUnderPointer(page, 3, 1)
  await expect.poll(() => focusedKey(page)).toBe(await top10(page, 3).getAttribute('data-key'))
})

test('after a step of the remote the resting pointer does not take the selection back', async ({ page }) => {
  await open(page)
  const pointed = await pointAt(page, 2)

  // The row slides under the pointer now; whatever comes to lie under it is not selected.
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(700)
  const afterKey = await focusedKey(page)
  expect(afterKey).not.toBe(pointed)
  await page.waitForTimeout(800)
  expect(await focusedKey(page)).toBe(afterKey)
})

test('the wheel steps like the arrow buttons: sideways along a row, down to the next row', async ({ page }) => {
  await open(page)
  const start = await pointAt(page, 1)

  await page.mouse.wheel(120, 0)
  await expect.poll(() => focusedKey(page)).toBe(await top10(page, 2).getAttribute('data-key'))
  expect(await focusedKey(page)).not.toBe(start)

  await page.waitForTimeout(400)
  expect(await rowOf(page)).toBe('row-top10-movies')
  await page.mouse.wheel(0, 120)
  await expect.poll(() => rowOf(page)).toBe('row-popular')
  await page.mouse.wheel(0, -120)
  await expect.poll(() => rowOf(page)).toBe('row-top10-movies')
  // The page itself never scrolled.
  expect(await scrolled(page)).toEqual([])
})

test('a click selects and opens, like OK, and the browser scrolls nothing by itself', async ({ page }) => {
  await open(page)
  const tile = top10(page, 3)
  const key = await tile.getAttribute('data-key')
  const box = (await tile.boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect.poll(() => focusedKey(page)).toBe(key)
  await expect(page.getByTestId('log')).toContainText('Click')
  expect(await scrolled(page)).toEqual([])
})

test('in a poster row the pointed tile turns wide where it lies, and the next arrow step brings the row back to its ring', async ({ page }) => {
  await open(page)
  // Bring the poster row on screen the remote's way, then point at its fourth tile.
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await page.waitForTimeout(700)
  expect(await rowOf(page)).toBe('row-popular')
  const before = await tracks(page)
  const tile = page.locator('[data-testid="row-popular"] [data-key]').nth(3)
  const box = (await tile.boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y, { steps: 3 })
  const key = await tile.getAttribute('data-key')
  await expect.poll(() => focusedKey(page)).toBe(key)
  await page.waitForTimeout(500)
  expect(await tracks(page)).toBe(before)
  // Still under the pointer, wide now, with the ring around it.
  const wide = (await page.locator('[data-focused]').boundingBox())!
  expect(wide.x).toBeLessThanOrEqual(x)
  expect(wide.x + wide.width).toBeGreaterThanOrEqual(x)
  expect(wide.width).toBeGreaterThan(box.width)
  const ring = (await page.locator('[data-testid="row-popular"] [data-ring]').boundingBox())!
  expect(ring.x).toBe(wide.x - 9)
  expect(ring.width).toBe(wide.width + 18)

  // The remote again: the row slides the next tile to the ring's own place at the left.
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(700)
  const next = (await page.locator('[data-focused]').boundingBox())!
  expect(next.x).toBe(48 * 2)
  const ringAfter = (await page.locator('[data-testid="row-popular"] [data-ring]').boundingBox())!
  expect(ringAfter.x).toBe(next.x - 9)
})
