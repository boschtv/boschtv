import { expect, test } from '@playwright/test'

/**
 * The height of a text is Android's: one line is as tall as its font, the lines of a longer text are a whole
 * number of pixels apart, and a text cut after a number of lines ends inside a word, with an ellipsis
 * (kit/Lines, gen/theme.css, PORTING.md "Text: the height of a line"). The numbers are those measured on the
 * Android TV emulator at 1080p. tools/engines runs the same bench in the browsers of old TVs.
 */
interface Measured { height: number; lineHeight: string; head: string | null; last: string | null; cut: boolean }

test('texts are as tall as Android makes them, and cut the way Android cuts them', async ({ page }) => {
  await page.goto('/#bench/lines?login=no')
  await page.waitForFunction(() => (window as unknown as { __probeDone?: boolean }).__probeDone === true)
  const m = await page.evaluate(() => (window as unknown as { __probe: Record<string, Measured> }).__probe)

  // One line: the font's own height (bodyLarge 30 + 9, not its line height of 44).
  expect(m.one.height).toBe(39)
  expect(m.short.height).toBe(39)
  // Android's own font for the styles the theme leaves alone (titleSmall: 26 + 7).
  expect(m.roboto.height).toBe(33)
  // A line with the rating star is as tall as the star's font, as on Android.
  expect(m.star.height).toBe(41)
  // More lines: 30 above the first, 44 from line to line, 9 under the last.
  expect(m.all.height).toBe(30 + 3 * 44 + 9)
  expect(m.three.height).toBe(30 + 2 * 44 + 9)
  // A big title: its font (68 + 20) is taller than its line height (76).
  expect(m.title.height).toBe(68 + 76 + 20)

  // Cut after three lines: the last line starts where the third line started and is cut where the room ends.
  expect(m.three.cut).toBe(true)
  // With Android's letter widths (TEXT_GRID, "Text: the width of a line" in PORTING.md) "whom" no longer fits on
  // the first line (915.2 of 912 px), so the second line ends at "adult" ("adult dragon," would be 955.8 px).
  expect(m.three.head).toMatch(/adult\s*$/)
  expect(m.three.last).toMatch(/^dragon, Sintel d/)
  expect(m.title.cut).toBe(true)
  // A text that fits is left alone.
  expect(m.short.last).toBeNull()
})

/**
 * A Persian text reads from the right, as in Compose (kit/textDirection, global.css): it starts at the right
 * edge of its box, and a text cut on its line shows its beginning and is cut at its end, on the left. A
 * Latin text stays as it was. tools/engines runs the same bench in the browsers of old TVs, which need the
 * dir="auto" to cut at the right end.
 */
const PERSIAN =
  'زنی جوان و تنها به نام سینتل با اژدهایی دوست می‌شود و نامش را اسکیلز می‌گذارد. اما وقتی اژدهای بالغی او را ' +
  'می‌رباید، سینتل تصمیم می‌گیرد به سفری خطرناک برود تا دوست گمشده‌اش را پیدا کند (2010)!'

interface Placed { dir: string | null; direction: string; boxLeft: number; boxRight: number; firstLeft: number; firstRight: number; cut: boolean }

async function placed(page: import('@playwright/test').Page, text: string | null): Promise<Record<string, Placed>> {
  // A new page each time: a change of the part after # alone would not load the bench again.
  await page.goto('about:blank')
  await page.goto('/#bench/lines?login=no' + (text === null ? '' : '&text=' + encodeURIComponent(text)))
  await page.waitForFunction(() => (window as unknown as { __probeDone?: boolean }).__probeDone === true)
  return page.evaluate(() => {
    const out: Record<string, Placed> = {}
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('[data-lines]'))) {
      const first = el.firstChild as Text
      const range = document.createRange()
      range.setStart(first, 0)
      range.setEnd(first, 1)
      const box = el.getBoundingClientRect()
      out[el.dataset.lines as string] = {
        dir: el.getAttribute('dir'),
        direction: getComputedStyle(el).direction,
        boxLeft: box.left,
        boxRight: box.right,
        firstLeft: range.getBoundingClientRect().left,
        firstRight: range.getBoundingClientRect().right,
        cut: el.scrollWidth > el.clientWidth + 1,
      }
    }
    return out
  })
}

test('a Persian text reads from the right and is cut at its end, as on Android', async ({ page }) => {
  const m = await placed(page, PERSIAN)
  for (const name of ['one', 'three', 'title', 'all', 'roboto']) {
    // The direction of its first letter...
    expect(m[name].direction, name).toBe('rtl')
    // ...so its first letter stands at the right edge of its box.
    expect(Math.abs(m[name].firstRight - m[name].boxRight), name).toBeLessThan(2)
  }
  // A text on one line that does not fit: its beginning shows, the end (on the left) is cut.
  expect(m.one.cut).toBe(true)
  // A Latin text in the same bench stays left to right.
  expect(m.short.direction).toBe('ltr')
  expect(m.star.dir).toBeNull()

  const latin = await placed(page, null)
  for (const name of ['one', 'three', 'title', 'all', 'roboto', 'short', 'star']) {
    expect(latin[name].direction, name).toBe('ltr')
    expect(Math.abs(latin[name].firstLeft - latin[name].boxLeft), name).toBeLessThan(2)
  }
  // Only Persian letters bring a dir: a text that is not in Lines keeps its element as it was.
  expect(latin.all.dir).toBeNull()
})
