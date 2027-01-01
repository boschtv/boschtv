import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'

// The shared components in the Gallery (#gallery), driven with the keyboard as the remote. The numbers
// are the Android app's (ui/Components.kt): a step slides in 180 ms LinearOutSlowIn (120 ms while an
// arrow is held), the ring moves in 160 ms FastOutSlowIn, held steps come at most every 150 ms (rows
// every 220 ms), a poster is 118 x 177 dp and the selected one turns 315 dp wide. 1 dp = 2 px here.

const REFERENCE = fileURLToPath(new URL('../.reference/web/', import.meta.url))

async function open(page: Page, errors: string[]): Promise<void> {
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => {
    // The preview server has no favicon; that is not the app's error.
    if (m.type() === 'error' && m.text().indexOf('Failed to load resource') < 0) errors.push(m.text())
  })
  await page.goto('/#gallery')
  await expect(page.locator('[data-focused]')).toHaveCount(1)
}

const focusedKey = (page: Page) => page.evaluate(() => document.querySelector('[data-focused]')?.getAttribute('data-key') ?? null)
const renders = (page: Page) => page.evaluate(() => ({ ...window.__gallery!.renders }))
const settle = (page: Page) => page.waitForTimeout(400)

/** The translateX of a row's track, in px, once it has come to rest. */
async function trackX(page: Page, row: string): Promise<number> {
  return page.evaluate((id) => {
    const t = document.querySelector('[data-testid="row-' + id + '"] [data-track]') as HTMLElement
    const m = /translate3d\((-?[\d.]+)px/.exec(t.style.transform)
    return m ? Number(m[1]) : 0
  }, row)
}

test('rows: focus, slide, ring, wide tile and render counts as on Android', async ({ page }) => {
  const errors: string[] = []
  await open(page, errors)
  mkdirSync(REFERENCE, { recursive: true })

  // Starts on the first tile of the first row (Continue watching).
  expect(await focusedKey(page)).toBe('k100')

  // Down to the Top 10, down again to the long poster row.
  await page.keyboard.press('ArrowDown')
  await settle(page)
  expect(await focusedKey(page)).toBe('k200')
  await page.keyboard.press('ArrowDown')
  await settle(page)
  expect(await focusedKey(page)).toBe('k1')

  // The selected poster is wide: 315 dp, the others 118 dp.
  const sel = await page.locator('[data-focused]').boundingBox()
  expect(sel!.width).toBe(630)
  expect(sel!.height).toBe(354)
  await page.screenshot({ path: REFERENCE + 'rows.png' })

  // Right: the tiles slide under a ring that stays at the left edge (48 dp).
  const before = await renders(page)
  await page.keyboard.press('ArrowRight')
  const t = await page.evaluate(() => (document.querySelector('[data-testid="row-popular"] [data-track]') as HTMLElement).style.transition)
  expect(t).toBe('transform 180ms cubic-bezier(0, 0, 0.2, 1)')
  await settle(page)
  expect(await focusedKey(page)).toBe('k2')
  expect(await trackX(page, 'popular')).toBe(-(118 + 12) * 2)
  const ring = await page.locator('[data-testid="row-popular"] [data-ring]').boundingBox()
  const tile = await page.locator('[data-focused]').boundingBox()
  // The ring sits 4.5 dp outside the tile on every side.
  expect(ring!.x).toBe(tile!.x - 9)
  expect(ring!.width).toBe(tile!.width + 18)
  expect(tile!.x).toBe(48 * 2)
  const ringStyle = await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="row-popular"] [data-ring]')!).transition)
  expect(ringStyle).toContain('transform 0.16s cubic-bezier(0.4, 0, 0.2, 1)')

  // Ten more steps: no tile that was already there is drawn again.
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(200)
  }
  await settle(page)
  expect(await focusedKey(page)).toBe('k12')
  const after = await renders(page)
  expect(after.rerenders - before.rerenders).toBe(0)
  // Only the tiles that came in were built, a few at a time.
  expect(after.renders - before.renders).toBeLessThanOrEqual(16)
  // Not more than the screen and its cache window are built.
  const built = await page.locator('[data-testid="row-popular"] [data-index]').count()
  expect(built).toBeLessThanOrEqual(20)

  // Round the end of the 40 (+ See all) and on: the row loops.
  for (let i = 0; i < 28; i++) {
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(170)
  }
  await settle(page)
  expect(await focusedKey(page)).toBe('k40')
  await page.keyboard.press('ArrowRight')
  await settle(page)
  await expect(page.locator('[data-focused]')).toContainText('See')
  await page.keyboard.press('ArrowRight')
  await settle(page)
  expect(await focusedKey(page)).toBe('k1')
  // Once round, left goes back across the seam.
  await page.keyboard.press('ArrowLeft')
  await settle(page)
  await expect(page.locator('[data-focused]')).toContainText('See')

  expect(errors).toEqual([])
})

test('rows: ends of a short row and of the first tile stay put; the ring moves along where the row cannot', async ({ page }) => {
  const errors: string[] = []
  await open(page, errors)
  // Left on the very first tile does nothing.
  await page.keyboard.press('ArrowLeft')
  await settle(page)
  expect(await focusedKey(page)).toBe('k100')
  // To the short row (fourth).
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('ArrowDown')
    await settle(page)
  }
  expect(await focusedKey(page)).toBe('k300')
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('ArrowRight')
    await settle(page)
  }
  // Six tiles, no loop: the last one stays. With the selected tile wide the row is 1061 dp long on a
  // 960 dp screen: it scrolls its last 101 dp, and the ring moves along for the rest (RingRow's rule).
  expect(await focusedKey(page)).toBe('k305')
  expect(await trackX(page, 'short')).toBe(-101 * 2)
  const ring = await page.locator('[data-testid="row-short"] [data-ring]').boundingBox()
  const tile = await page.locator('[data-focused]').boundingBox()
  expect(ring!.x).toBe(tile!.x - 9)
  expect(tile!.x).toBe((48 + 5 * 130 - 101) * 2)
  // Up and down again lands on the tile the row was left on.
  await page.keyboard.press('ArrowUp')
  await settle(page)
  await page.keyboard.press('ArrowDown')
  await settle(page)
  expect(await focusedKey(page)).toBe('k305')
  expect(errors).toEqual([])
})

test('holding an arrow: steps paced at 150 ms, quicker 120 ms slides', async ({ page }) => {
  const errors: string[] = []
  await open(page, errors)
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await settle(page)
  expect(await focusedKey(page)).toBe('k1')
  // A held button as a TV sends it: keydown repeats every 40 ms for 1.2 s.
  const steps = await page.evaluate(async () => {
    const seen: Array<{ t: number; key: string | null; transition: string }> = []
    const track = document.querySelector('[data-testid="row-popular"] [data-track]') as HTMLElement
    let last = document.querySelector('[data-focused]')?.getAttribute('data-key') ?? null
    const fire = (type: string) => window.dispatchEvent(new KeyboardEvent(type, { keyCode: 39, key: 'ArrowRight', bubbles: true } as KeyboardEventInit))
    const t0 = performance.now()
    fire('keydown')
    await new Promise((r) => setTimeout(r, 400))
    let sent = 0
    while (performance.now() - t0 < 1600) {
      if (performance.now() - sent >= 40) {
        sent = performance.now()
        fire('keydown')
      }
      const key = document.querySelector('[data-focused]')?.getAttribute('data-key') ?? null
      if (key !== last) {
        seen.push({ t: Math.round(performance.now() - t0), key, transition: track.style.transition })
        last = key
      }
      await new Promise((r) => setTimeout(r, 4))
    }
    fire('keyup')
    return seen
  })
  // 1.2 s at one step per 150 ms, whatever the pace of the repeats: 8 steps (a timer can be a little off).
  expect(steps.length).toBeGreaterThanOrEqual(6)
  expect(steps.length).toBeLessThanOrEqual(9)
  for (let i = 1; i < steps.length; i++) expect(steps[i].t - steps[i - 1].t).toBeGreaterThanOrEqual(135)
  expect(steps[steps.length - 1].transition).toBe('transform 120ms cubic-bezier(0, 0, 0.2, 1)')
  expect(await page.evaluate(() => window.__gallery!.holding.active)).toBe(false)
  expect(errors).toEqual([])
})

test('the page glides under a fixed row position; the grid has one sliding ring; screenshots', async ({ page }) => {
  const errors: string[] = []
  await open(page, errors)
  // Each step down puts the focused row at the same height (title + 8 dp from the top of the list).
  const tops: number[] = []
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('ArrowDown')
    await settle(page)
    tops.push((await page.locator('[data-focused]').boundingBox())!.y)
  }
  const column = await page.evaluate(() => (document.querySelector('[data-testid="gallery-column"] > [data-track]') as HTMLElement).style.transition)
  expect(column).toBe('transform 180ms cubic-bezier(0, 0, 0.2, 1)')
  expect(tops.slice(1), 'tops ' + tops.join(',')).toEqual([tops[1], tops[1], tops[1], tops[1]])
  expect(tops[1]).toBe(34 * 2)
  await page.screenshot({ path: REFERENCE + 'rows-deep.png' })
  // The services row: each tile its own ring, no sliding ring.
  await page.keyboard.press('ArrowUp')
  await settle(page)
  await page.keyboard.press('ArrowUp')
  await settle(page)
  await page.screenshot({ path: REFERENCE + 'services.png' })
  // Into the grid.
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('ArrowDown')
    await settle(page)
  }
  // From a wide selected tile (centre at 411 dp) the nearest poster below by Compose's rule is the second.
  expect(await focusedKey(page)).toBe('k601')
  await page.keyboard.press('ArrowRight')
  await settle(page)
  const ring = await page.locator('[data-testid="grid"] [data-visible]').boundingBox()
  const tile = await page.locator('[data-focused]').boundingBox()
  expect(Math.round(ring!.x)).toBe(Math.round(tile!.x - 9))
  expect(Math.round(ring!.y)).toBe(Math.round(tile!.y - 9))
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await settle(page)
  await page.screenshot({ path: REFERENCE + 'grid.png' })
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('ArrowDown')
    await settle(page)
  }
  await page.screenshot({ path: REFERENCE + 'controls.png' })
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('ArrowDown')
    await settle(page)
  }
  await page.screenshot({ path: REFERENCE + 'panel.png' })
  expect(errors).toEqual([])
})

test('holding OK on a tile opens the card menu; Back closes it and gives the tile back', async ({ page }) => {
  const errors: string[] = []
  await open(page, errors)
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await settle(page)
  await page.keyboard.down('Enter')
  await page.waitForTimeout(600)
  await page.keyboard.up('Enter')
  await expect(page.getByTestId('side-panel')).toBeVisible()
  await page.waitForTimeout(300)
  await expect(page.getByTestId('card-menu-0')).toHaveAttribute('data-focused', '')
  await page.screenshot({ path: REFERENCE + 'card-menu.png' })
  // My List switches on and the menu stays.
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  await expect(page.getByTestId('side-panel')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('side-panel')).toHaveCount(0)
  await page.waitForTimeout(200)
  expect(await focusedKey(page)).toBe('k1')
  expect(errors).toEqual([])
})
