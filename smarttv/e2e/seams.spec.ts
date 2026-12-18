import { expect, test } from '@playwright/test'
import { shots } from './shots'

// Seams between screens (round 2): the collapsed header of a series page, against the demo provider
// (tools/demo-provider, port 8189, has to be running). 1 dp = 2 px on the 1920 x 1080 stage.
test.setTimeout(120_000)

test('the collapsed header of a series page shows no cut-off line under its meta line', async ({ page }) => {
  await page.goto('about:blank')
  await page.goto('/#bench/detail-series')
  await expect(page.getByText('SERIES')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByText(/^Season 1/).first()).toBeVisible({ timeout: 15_000 })
  await page.waitForTimeout(1500)
  await page.keyboard.press('ArrowDown')
  await page.waitForTimeout(1200)
  const measure = () =>
    page.evaluate(() => {
      const plot = Array.from(document.querySelectorAll('div')).find((e) => /plot/i.test(e.className)) as HTMLElement
      const header = plot.parentElement!.parentElement!
      const r = header.getBoundingClientRect()
      return { headerH: r.height, plotTop: plot.getBoundingClientRect().top - r.top, clips: getComputedStyle(header).overflow }
    })
  const m = await measure()
  // Collapsed: 134 dp, as in Detail.kt. The header cuts off what does not fit, and the plot starts under
  // it: at 273 px below a title of one line (80 + 28 + 12 + 88 + 12 + 41 + 12, Android's numbers). A header
  // only a line taller would show the plot's first line cut in half.
  expect(m.headerH).toBeCloseTo(268, 0)
  expect(m.clips).toBe('hidden')
  expect(m.plotTop).toBeCloseTo(273, 0)
  await page.screenshot({ path: shots('seams') + 'series-collapsed.png' })
  // Back on the play button the full header returns, with the plot in it.
  await page.keyboard.press('ArrowUp')
  await page.waitForTimeout(800)
  const back = await measure()
  expect(back.headerH).toBeCloseTo(608, 0)
  expect(back.plotTop).toBeCloseTo(273, 0)
})
