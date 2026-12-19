import { expect, test, type Page } from '@playwright/test'
import { wakePointer } from './pointer-helpers'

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
    const w = window as unknown as { pointerAt: [number, number] | null; movedOnto: string | null }
    w.pointerAt = null
    w.movedOnto = null
    window.addEventListener(
      'mousemove',
      (e) => {
        w.pointerAt = [e.screenX, e.screenY]
        w.movedOnto = (e.target as Element).closest?.('[data-key]')?.getAttribute('data-key') ?? null
      },
      true,
    )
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
  await wakePointer(page)
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect.poll(() => focusedKey(page)).toBe(key)
  await expect(page.getByTestId('log')).toContainText('Click')
  expect(await scrolled(page)).toEqual([])
})

const arrowHidden = (page: Page) => page.evaluate(() => document.documentElement.getAttribute('data-pointer') === 'off')

test('after an arrow button the mouse sleeps: the page sliding under it and a trembling hand change nothing', async ({ page }) => {
  await open(page)
  // The hand brings the mouse over the rows and leaves it there (on a tile fully on screen: the half one at
  // the right edge lies under the row's page arrow).
  const pointed = await pointAt(page, 3)
  const rest = (await top10(page, 3).boundingBox())!
  const x = rest.x + rest.width / 2
  const y = rest.y + rest.height / 2
  expect(await arrowHidden(page)).toBe(false)

  // Down, down with the arrow buttons: every row lands where the buttons say, though each step slides
  // other tiles under the mouse.
  // Ends on the row of posters, whose tiles all stay the same width (a tile that widens when selected
  // moves its neighbours, and the last check below wants a tile that stays where it is).
  for (const arrow of ['ArrowDown', 'ArrowDown', 'ArrowUp']) {
    const before = await rowOf(page)
    await page.keyboard.press(arrow)
    await page.waitForTimeout(500)
    const row = await rowOf(page)
    expect(row).not.toBe(before)
    expect(await arrowHidden(page)).toBe(true)
    const landed = await focusedKey(page)
    // A hand on a mouse never lies quite still.
    for (const [dx, dy] of [[2, 1], [-3, 2], [4, -3]]) {
      await page.mouse.move(x + dx, y + dy)
      await page.waitForTimeout(80)
    }
    expect(await focusedKey(page)).toBe(landed)
    expect(await rowOf(page)).toBe(row)
  }
  expect(await focusedKey(page)).not.toBe(pointed)

  expect(await rowOf(page)).toBe('row-popular')
  const byButtons = await focusedKey(page)
  // Moved for real, into the row the buttons are on: the arrow is back and the tile under it is selected.
  // (Which tile that is cannot be told beforehand: the selected tile of this row is wide, so the tiles
  // shift when the selection changes.)
  // (So the tile asked about is the one the pointer's last movement came onto, as the browser reported it.)
  const to = await page.evaluate(() => {
    const row = document.querySelector('[data-focused]')!.closest('[data-testid^="row-"]')!
    const r = (row.querySelectorAll('[data-key]')[2] as HTMLElement).getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  })
  await page.mouse.move(to.x, to.y, { steps: 6 })
  await expect.poll(() => arrowHidden(page)).toBe(false)
  await page.waitForTimeout(600)
  // Then a little way along the row, onto a plain tile beside the wide selected one: a selected tile widens
  // to the right from where it begins, so the one the pointer comes onto stays under it.
  const beside = await page.evaluate((avoid) => {
    const sel = document.querySelector('[data-focused]')!
    const s = sel.getBoundingClientRect()
    const tiles = Array.from(sel.closest('[data-testid^="row-"]')!.querySelectorAll('[data-key]'))
      .map((el) => ({ key: el.getAttribute('data-key'), r: el.getBoundingClientRect() }))
      .filter((t) => t.r.left >= 0 && t.r.right <= window.innerWidth && t.key !== avoid)
    const left = tiles.filter((t) => t.r.right <= s.left).pop()
    const right = tiles.find((t) => t.r.left >= s.right)
    const r = (left ?? right)!.r
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  }, byButtons)
  await page.mouse.move(beside.x, beside.y, { steps: 3 })
  await page.waitForTimeout(600)
  const under = await page.evaluate(() => (window as unknown as { movedOnto: string | null }).movedOnto)
  expect(under).not.toBeNull()
  expect(await focusedKey(page)).toBe(under)
  expect(under).not.toBe(byButtons)
  expect(await rowOf(page)).toBe('row-popular')
})

test('a click with a mouse that sleeps only selects; the next click opens', async ({ page }) => {
  await open(page)
  // With the buttons to the row of posters, so it stands where the buttons put a row.
  for (let i = 0; i < 6 && (await rowOf(page)) !== 'row-popular'; i++) {
    await page.keyboard.press('ArrowDown')
    await page.waitForTimeout(400)
  }
  expect(await rowOf(page)).toBe('row-popular')
  const posters = page.locator('[data-testid="row-popular"] [data-key]')
  const third = (await posters.nth(3).boundingBox())!
  const x = third.x + third.width / 2
  const y = third.y + third.height / 2
  await page.mouse.move(x - 120, y - 80)
  await page.mouse.move(x, y, { steps: 5 })
  await expect.poll(() => focusedKey(page)).toBe(await posters.nth(3).getAttribute('data-key'))
  // The buttons take over: the row slides a whole number of tiles, so another poster lies under the mouse.
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(700)
  const byButtons = await focusedKey(page)
  const under = await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.closest('[data-key]')?.getAttribute('data-key') ?? null, [x, y])
  expect(under).not.toBeNull()
  expect(under).not.toBe(byButtons)
  expect(await arrowHidden(page)).toBe(true)
  await page.getByTestId('log').evaluate((el) => (el.textContent = ''))
  // A click where the mouse lies, with its arrow put away: it only comes back and selects.
  await page.mouse.down()
  await page.mouse.up()
  await expect.poll(() => focusedKey(page)).toBe(under)
  await page.waitForTimeout(300)
  expect(await page.getByTestId('log').textContent()).not.toContain('Click')
  expect(await arrowHidden(page)).toBe(false)
  await page.mouse.down()
  await page.mouse.up()
  await expect(page.getByTestId('log')).toContainText('Click')
})

/** Keys of the tiles of [row] that lie fully on screen. */
const shown = (page: Page, row: string) =>
  page.evaluate((id) => {
    const w = window.innerWidth
    return Array.from(document.querySelectorAll(`[data-testid="${id}"] [data-key]`))
      .filter((el) => {
        const r = el.getBoundingClientRect()
        return r.left >= 0 && r.right <= w && r.width > 0
      })
      .map((el) => el.getAttribute('data-key'))
  }, row)

test('a row under the pointer has page arrows: on turns it a page, back turns it back, and the pointer stays', async ({ page }) => {
  await open(page)
  await wakePointer(page)
  // The Top 10: on screen, and longer than the screen.
  const row = 'row-top10-movies'
  const tiles = page.locator(`[data-testid="${row}"] [data-key]`)
  const box = (await tiles.nth(1).boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 })
  const on = page.locator(`[data-testid="${row}"] [data-page="on"]`)
  const back = page.locator(`[data-testid="${row}"] [data-page="back"]`)
  // At its start the row only goes on.
  await expect(on).toBeVisible()
  await expect(back).toHaveCount(0)
  const first = await shown(page, row!)
  await on.click()
  // The first tile past the right edge is selected and comes to the front; what was on screen has gone left.
  await expect.poll(async () => first.indexOf(await focusedKey(page)), { timeout: 5_000 }).toBe(-1)
  await page.waitForTimeout(400)
  const second = await shown(page, row!)
  expect(second).toContain(await focusedKey(page))
  expect(second.filter((k) => first.indexOf(k) >= 0).length).toBeLessThanOrEqual(1)
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-pointer'))).toBeNull()
  await expect(back).toBeVisible()
  await back.click()
  await page.waitForTimeout(500)
  expect(first).toContain(await focusedKey(page))
  await expect(back).toHaveCount(0)
  expect(await scrolled(page)).toEqual([])
})

test('a right click is holding OK (the tile menu); the mouse back button is Back', async ({ page }) => {
  await open(page)
  await wakePointer(page)
  const tile = page.locator('[data-key="k1"]').first()
  await tile.scrollIntoViewIfNeeded()
  await tile.click({ button: 'right' })
  await expect(page.getByTestId('side-panel')).toBeVisible()
  await page.mouse.move(300, 300, { steps: 3 })
  // The fourth button of a mouse: Back, as Esc. The pointer stays in use.
  await page.evaluate(() => window.dispatchEvent(new MouseEvent('mouseup', { button: 3, bubbles: true })))
  await expect(page.getByTestId('side-panel')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-pointer'))).toBeNull()
})
