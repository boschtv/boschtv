import { expect, test } from '@playwright/test'

/**
 * Text is as wide as Android makes it: every letter a whole number of pixels at its size, kerning as it is,
 * the box the next whole pixel (one more with letter spacing). The fonts made per weight and size and the
 * families that pick them (TEXT_GRID: scripts/gen/fonts.mjs, scripts/postcss-weight.mjs, PORTING.md "Text: the
 * width of a line"). The widths are those measured on the Android TV emulator at 1080p. A build with
 * TEXT_GRID=0 fails this test by design.
 */
interface Probe { families: Record<string, string>; widths: Array<[string, number, number]> }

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
