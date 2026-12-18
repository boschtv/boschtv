import { expect, test } from '@playwright/test'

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
  const m = await page.evaluate(() => {
    const plot = Array.from(document.querySelectorAll('div')).find((e) => /plot/i.test(e.className) && e.children.length === 0) as HTMLElement
    const header = plot.parentElement!.parentElement!
    const r = header.getBoundingClientRect()
    const p = plot.getBoundingClientRect()
    return { headerH: r.height, plotTop: p.top - r.top, shown: plot.getClientRects().length > 0, opacity: getComputedStyle(plot).opacity }
  })
  // Collapsed: 134 dp. The plot box starts inside it, but nothing of it may be drawn.
  expect(m.headerH).toBeCloseTo(268, 0)
  expect(m.plotTop).toBeLessThan(m.headerH)
  expect(m.opacity).toBe('0')
  await page.screenshot({ path: '/private/tmp/claude-501/s/720333156715/scratchpad/shots/seams/series-collapsed.png' })
  // Back on the play button the full header returns, plot visible.
  await page.keyboard.press('ArrowUp')
  await page.waitForTimeout(800)
  const back = await page.evaluate(() => {
    const plot = Array.from(document.querySelectorAll('div')).find((e) => /plot/i.test(e.className) && e.children.length === 0) as HTMLElement
    return { opacity: getComputedStyle(plot).opacity, h: plot.parentElement!.parentElement!.getBoundingClientRect().height }
  })
  expect(back.opacity).toBe('1')
  expect(back.h).toBeCloseTo(608, 0)
})
