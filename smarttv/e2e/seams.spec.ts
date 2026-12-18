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

// The edge of the big picture in a window that scales the stage (a laptop browser, LG's Simulator, a 720p
// TV). There the picture's left and bottom edge fall inside a screen pixel. Its fades reach two pixels
// past that edge (pictureFades), so that no hairline of the picture shows along it.
test('no hairline along the big picture when the stage is drawn at another size', async ({ browser }, info) => {
  test.setTimeout(180_000)
  const base = info.project.use.baseURL!
  // A laptop window at two screen pixels per CSS pixel: the stage is scaled by 0.7875.
  const context = await browser.newContext({ viewport: { width: 1512, height: 860 }, deviceScaleFactor: 2 })
  const page = await context.newPage()
  const pages: Array<[string, string]> = [
    ['#bench/main', '[data-testid="hero"] > div:nth-child(2)'],
    ['#bench/detail', '[class*="Detail_backdrop"]'],
    ['#bench/live-home', '[data-testid="live-hero"] > div'],
  ]
  for (const [hash, picture] of pages) {
    await page.goto('about:blank')
    await page.goto(base + '/' + hash)
    await page.waitForSelector('[data-focused]', { timeout: 30_000 })
    await page.waitForTimeout(2500)
    const rect = await page.evaluate((sel) => {
      const r = document.querySelector(sel)!.getBoundingClientRect()
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
    }, picture)
    const look = async () => {
      const shot = await page.screenshot({ path: shots('seams') + 'scaled-' + hash.replace(/\W+/g, '-') + '.png' })
      return page.evaluate(
        async ({ b64, rect, dpr }) => {
          const img = new Image()
          img.src = 'data:image/png;base64,' + b64
          await img.decode()
          const c = document.createElement('canvas')
          c.width = img.width
          c.height = img.height
          const g = c.getContext('2d', { willReadFrequently: true })!
          g.drawImage(img, 0, 0)
          const d = g.getImageData(0, 0, c.width, c.height).data
          const at = (x: number, y: number) => {
            const i = (y * c.width + x) * 4
            return [d[i]!, d[i + 1]!, d[i + 2]!]
          }
          const far = (a: number[], b: number[]) => Math.max(Math.abs(a[0]! - b[0]!), Math.abs(a[1]! - b[1]!), Math.abs(a[2]! - b[2]!))
          // A hairline: a pixel unlike the pixels two before and two after it, which are like each other.
          const share = (get: (i: number) => number[][], from: number, to: number) => {
            let n = 0
            for (let i = from; i < to; i++) {
              const [a, m, b] = get(i) as [number[], number[], number[]]
              if (far(a, b) < 6 && far(m, a) > 6 && far(m, b) > 6) n++
            }
            return (n / Math.max(1, to - from)) * 100
          }
          const ex = Math.floor(rect.left * dpr)
          const ey = Math.floor(rect.bottom * dpr)
          const top = Math.ceil(rect.top * dpr)
          const right = Math.floor(rect.right * dpr)
          let left = 0
          let bottom = 0
          for (const o of [-1, 0, 1]) {
            left = Math.max(left, share((y) => [at(ex + o - 2, y), at(ex + o, y), at(ex + o + 2, y)], top + 4, ey - 6))
            bottom = Math.max(bottom, share((x) => [at(x, ey + o - 2), at(x, ey + o), at(x, ey + o + 2)], ex + 6, right - 4))
          }
          // Is there a picture at all? Its right half, well away from the fades, against the page left of it.
          const page = at(ex - 20, Math.round((top + ey) / 2))
          let picture = 0
          for (let i = 1; i < 40; i++) picture = Math.max(picture, far(at(Math.round(ex + ((right - ex) * (20 + i)) / 60), Math.round(top + ((ey - top) * (i % 9 + 2)) / 14)), page))
          return { left, bottom, picture }
        },
        { b64: shot.toString('base64'), rect, dpr: 2 },
      )
    }
    // The picture itself has to be there: without one there is nothing to show through.
    let found = await look()
    for (let i = 0; i < 10 && found.picture < 40; i++) {
      await page.waitForTimeout(1500)
      found = await look()
    }
    expect(found.picture, hash + ': no picture to test with').toBeGreaterThanOrEqual(40)
    // Percent of the edge with a line on it. With fades that ended on the picture's own edge it was 79 to
    // 90 on the left; a title or a tile that crosses the edge gives a percent or so.
    expect(found.left, hash + ', left edge').toBeLessThan(5)
    expect(found.bottom, hash + ', bottom edge').toBeLessThan(5)
  }
  await context.close()
})
