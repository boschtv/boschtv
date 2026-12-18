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
