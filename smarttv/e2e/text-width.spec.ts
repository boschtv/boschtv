import { expect, test } from '@playwright/test'

/**
 * Text is as wide as Android makes it: every letter a whole number of pixels at its size, kerning as it is,
 * the box the next whole pixel (one more with letter spacing). The fonts made per weight and size and the
 * families that pick them (TEXT_GRID: scripts/gen/fonts.mjs, scripts/postcss-weight.mjs, PORTING.md "Text: the
 * width of a line"). The widths are those measured on the Android TV emulator at 1080p. A build with
 * TEXT_GRID=0 fails this test by design.
 */
interface Probe { families: Record<string, string>; widths: Array<[string, number, number]>; boxes: Array<[string, string, number]> }

test('a text takes the font of its own weight and size, wherever each was set', async ({ page }) => {
  await page.goto('/#bench/textwidth?login=no')
  await page.waitForFunction(() => (window as unknown as { __probeDone?: boolean }).__probeDone === true)
  const p = await page.evaluate(() => (window as unknown as { __probe: Probe }).__probe)
  expect(p.families).toEqual({
    'weight-parent size-own': 'Geist W700 Z30',
    'size-parent weight-own': 'Geist W700 Z30',
    'two-classes': 'Geist W700 Z30',
    'both-inherited': 'Geist W700 Z30',
    // `inherit` takes the parent's part again: the parent is 11sp (22 px) and 600.
    'inherit-after-weight': 'Geist W600 Z22',
    'inherit-after-size': 'Geist W600 Z22',
    roboto: 'Roboto W500 Z28',
    // A weight inside a Roboto text switches it to Geist, as before (PORTING.md, "Fonts").
    'weight-in-roboto': 'Geist W700 Z28',
    'size-in-code': 'Geist W700 Z30',
    'bold-in-style': 'Geist W700 Z22',
  })
})

test('texts are as wide as on Android', async ({ page }) => {
  await page.goto('/#bench/textwidth?login=no')
  await page.waitForFunction(() => (window as unknown as { __probeDone?: boolean }).__probeDone === true)
  const p = await page.evaluate(() => (window as unknown as { __probe: Probe }).__probe)
  for (const [text, web, android] of p.widths) expect(`${text}: ${web}`).toBe(`${text}: ${android}`)
})

test('a label with useTextBox gets the box Android gives it: the next whole pixel, one more with letter spacing', async ({ page }) => {
  await page.goto('/#bench/textwidth?login=no')
  await page.waitForFunction(() => (window as unknown as { __probeDone?: boolean }).__probeDone === true)
  const p = await page.evaluate(() => (window as unknown as { __probe: Probe }).__probe)
  expect(p.boxes.length).toBe(7)
  for (const [text, web, android] of p.boxes) expect(`${text}: ${web}`).toBe(`${text}: ${android}px`)
})

/** The boxes of the elements that hold exactly these texts and start above [maxY], as [x, width] in stage pixels. */
const boxesOf = (page: import('@playwright/test').Page, texts: string[], maxY: number) =>
  page.evaluate(
    ([wanted, top]) => {
      const out: Record<string, [number, number]> = {}
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      let n: Node | null
      while ((n = walk.nextNode())) {
        const el = n.parentElement
        const text = (el?.textContent ?? '').trim()
        if (!el || (wanted as string[]).indexOf(text) < 0) continue
        const r = el.getBoundingClientRect()
        // Only above [maxY]: the page under a film page holds the same facts, further down.
        if (r.width > 0 && r.top < (top as number)) out[text] = [r.left, r.width]
      }
      return out
    },
    [texts, maxY] as [string[], number],
  )

test('the tabs of the top bar stand where Android puts them: every label a whole number of pixels wide', async ({ page }) => {
  await page.goto('/#bench/main')
  await page.waitForSelector('[data-focused]', { timeout: 30_000 })
  await page.waitForTimeout(2500)
  // Measured on the Android TV emulator (uiautomator, 1080p): x and width of each label.
  expect(await boxesOf(page, ['Home', 'Movies', 'Series', 'Genres', 'My List', 'Live TV'], 120)).toEqual({
    Home: [384, 86],
    Movies: [534, 104],
    Series: [702, 92],
    Genres: [858, 104],
    'My List': [1026, 105],
    'Live TV': [1422, 106],
  })
})

test('the facts of a film stand where Android puts them, and its plot is 948 px wide', async ({ page }) => {
  await page.goto('/#bench/main')
  await page.waitForSelector('[data-focused]', { timeout: 30_000 })
  await page.waitForTimeout(2500)
  await page.keyboard.press('Enter')
  await expect(page.getByText('With Halina Reijn, Thom Hoffman')).toBeVisible({ timeout: 15_000 })
  await page.waitForTimeout(1200)
  // Sintel on the Android TV emulator: "2010 • 14 min • ★ 7.3 • Adventure, Fantasy, Animation" at y 261.
  expect(await boxesOf(page, ['2010', '14 min', '\u2605 7.3', 'Adventure, Fantasy, Animation'], 300)).toEqual({
    '2010': [96, 72],
    '14 min': [208, 92],
    '\u2605 7.3': [340, 74],
    'Adventure, Fantasy, Animation': [454, 436],
  })
  // fillMaxWidth(0.52f) of 1824 px is 948.48: Compose lays it out 948 wide, and so does whole() in the CSS.
  const plot = await page.evaluate(() => {
    const el = Array.from(document.querySelectorAll('[class*="Detail_plot"]')).find((e) => e.getBoundingClientRect().width > 0)
    return el ? el.getBoundingClientRect().width : null
  })
  expect(plot).toBe(948)
})

