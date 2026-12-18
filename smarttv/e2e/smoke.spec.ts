import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'

// The build must open straight from its files, the way a TV starts an app (no web server).
const INDEX = 'file://' + fileURLToPath(new URL(`../${process.env.OUT_DIR ?? 'dist/web'}/index.html`, import.meta.url))

test('opens from file:// and the remote moves over the tiles', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.goto(INDEX + '#sandbox')

  const focused = () => page.locator('[data-focused]')
  await expect(focused()).toHaveText('1.1')
  // The dp unit: a 118dp tile is 236 pixels wide on the 1080p stage (times 1.07 while focused).
  const box = await page.getByTestId('tile-1.2').boundingBox()
  expect(box?.width).toBe(236)

  await page.keyboard.press('ArrowRight')
  await expect(focused()).toHaveText('1.2')
  await page.keyboard.press('ArrowDown')
  await expect(focused()).toHaveText('2.2')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await expect(focused()).toHaveText('2.1')

  await page.keyboard.press('Enter')
  await expect(page.getByTestId('log')).toHaveText('Click 2.1')

  await page.keyboard.down('Enter')
  await page.waitForTimeout(600)
  await expect(page.getByTestId('log')).toHaveText('Long press 2.1')
  await page.keyboard.up('Enter')
  await expect(page.getByTestId('log')).toHaveText('Long press 2.1')

  await page.keyboard.press('Escape')
  await expect(page.getByTestId('log')).toHaveText('Back')

  // The app's own font is in use, loaded from the build's own files.
  const geist = await page.evaluate(() => document.fonts.check("600 30px 'Geist 600'"))
  expect(geist).toBe(true)
  // The star before a rating is not in Geist: it comes from the app's own small symbols font, not from the TV's.
  const symbols = await page.evaluate(() => document.fonts.load('30px Symbols', '★').then((faces) => faces.length))
  expect(symbols).toBeGreaterThan(0)
  expect(errors).toEqual([])
})

test('the app itself starts from file://: the container opens and the first screen is drawn', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.goto(INDEX)
  // Whatever the first screen is (login on a TV without a subscription), it is inside an activity.
  await expect(page.locator('[data-activity]').first()).toBeVisible()
  expect(errors).toEqual([])
})
