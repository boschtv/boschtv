import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { devices, expect, test, type Page } from '@playwright/test'
import { shots } from './shots'

// A match that is on more than one channel (#bench/live?match=1): the button to switch, and what happens when the
// provider refuses the channel that was asked for.

const SHOTS = shots('other-channels')
const BUILT = existsSync(fileURLToPath(new URL('../dist/phone/index.html', import.meta.url)))
const { defaultBrowserType: _webkit, ...iphone } = devices['iPhone 14']

/** Every address of [channel] answers 403; gives how often it was asked for. */
async function refuse(page: Page, channel: number): Promise<() => number> {
  let asked = 0
  await page.route(new RegExp(`live(/|%2F)demo(/|%2F)demo(/|%2F)${channel}\\.`), (route) => {
    asked++
    return route.fulfill({ status: 403, headers: { 'access-control-allow-origin': '*' }, body: '' })
  })
  return () => asked
}

const plays = (page: Page) =>
  expect.poll(() => page.evaluate(() => {
    const v = document.querySelector('[data-testid="live-video"] video') as HTMLVideoElement | null
    return !!v && v.currentTime > 0.5 && v.videoWidth > 0
  }), { timeout: 30_000 }).toBe(true)

test.describe('on a TV', () => {
  const focused = (page: Page) => page.locator('[data-testid="live-bar"] [data-focused]')

  test('the bar leads with the match, and its other channels are one press away', async ({ page }) => {
    await page.goto('/#bench/live?channel=2003&match=1')
    await plays(page)
    await page.keyboard.press('Enter')
    await expect(focused(page)).toHaveAttribute('aria-label', 'Pause')
    await page.waitForTimeout(400)
    const labels = await page.getByTestId('live-bar').locator('[aria-label]').evaluateAll((all) => all.map((it) => it.getAttribute('aria-label')))
    const at = (name: string) => labels.indexOf(name)
    expect(at('Match stats')).toBeGreaterThanOrEqual(0)
    expect(at('Other channels')).toBe(at('Match stats') + 1)
    expect(at('TV guide')).toBeGreaterThan(at('Other channels'))
    expect(at('Channels')).toBe(at('TV guide') + 1)
    expect(at('Settings')).toBeGreaterThan(at('Channels'))
    expect(at('Search')).toBe(-1)
    await page.keyboard.press('ArrowDown')
    await expect(focused(page)).toHaveAttribute('aria-label', 'Match stats')
    await page.keyboard.press('ArrowRight')
    await expect(focused(page)).toHaveAttribute('aria-label', 'Other channels')
    await page.waitForTimeout(500)
    await page.screenshot({ path: SHOTS + 'bar.png' })
    await page.keyboard.press('Enter')
    const panel = page.getByTestId('live-others')
    await expect(panel).toContainText('Other channels with this match')
    await expect(panel).toContainText('May show this match', { ignoreCase: true })
    await expect(panel).not.toContainText('Fractal Sport')
    await expect(panel.locator('[data-focused]')).toContainText('Signal One')
    await page.waitForTimeout(600)
    await page.screenshot({ path: SHOTS + 'panel.png' })
    await page.keyboard.press('Enter')
    await expect(panel).toHaveCount(0)
    await plays(page)
  })

  test('before kick-off the match is there too, and says when the line-ups come', async ({ page }) => {
    await page.route(/api\.espn\.com/, (route) => route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '' }))
    await page.goto('/#bench/live?channel=2003&match=before')
    await plays(page)
    await page.keyboard.press('Enter')
    await expect(focused(page)).toHaveAttribute('aria-label', 'Pause')
    await page.keyboard.press('ArrowDown')
    await expect(focused(page)).toHaveAttribute('aria-label', 'Match stats')
    await page.keyboard.press('Enter')
    await expect(page.getByText('Line-ups usually come in about an hour before kick-off', { exact: false })).toBeVisible({ timeout: 15_000 })
    await page.waitForTimeout(600)
    await page.screenshot({ path: SHOTS + 'before.png' })
  })

  test('two commentaries on one channel: said once at Version, then a button away', async ({ page }) => {
    await page.goto('/#bench/live?channel=2001')
    await plays(page)
    const settings = page.getByTestId('live-settings')
    const versions = async () => {
      // The green button opens the versions.
      await page.evaluate(() => {
        for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { keyCode: 404, bubbles: true } as KeyboardEventInit))
      })
      await expect(settings).toContainText('Which language do you hear?', { ignoreCase: true })
      await page.waitForTimeout(600)
    }
    const pick = async (text: RegExp) => {
      for (let i = 0; i < 8 && !text.test((await settings.locator('[data-focused]').textContent()) ?? ''); i++) {
        await page.keyboard.press('ArrowDown')
        await page.waitForTimeout(150)
      }
      await expect(settings.locator('[data-focused]')).toContainText(text)
      await page.keyboard.press('Enter')
      await page.waitForTimeout(500)
    }
    await versions()
    await page.screenshot({ path: SHOTS + 'version.png' })
    await expect(settings.getByText('English')).toHaveCount(1)
    await pick(/^English/)
    // Said of this one: from now on the version itself carries it, and what plays went on.
    await expect(settings.getByText('English')).toHaveCount(2)
    await page.screenshot({ path: SHOTS + 'version-said.png' })
    // To the other version: the first has a button of its own there.
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowUp')
    await page.waitForTimeout(300)
    if (((await settings.locator('[data-focused]').textContent()) ?? '').indexOf('English') >= 0) await page.keyboard.press('ArrowDown')
    await expect(settings.locator('[data-focused]')).not.toContainText('English')
    await page.keyboard.press('Enter')
    await expect(settings).toHaveCount(0)
    await plays(page)
    await page.waitForTimeout(1_500)
    await page.keyboard.press('Enter')
    await expect(focused(page)).toHaveAttribute('aria-label', 'Pause')
    await page.keyboard.press('ArrowDown')
    for (let i = 0; i < 6 && (await focused(page).getAttribute('aria-label')) !== 'Other channels'; i++) {
      await page.keyboard.press('ArrowRight')
      await page.waitForTimeout(150)
    }
    await expect(focused(page)).toHaveAttribute('aria-label', 'Other channels')
    await page.keyboard.press('Enter')
    const panel = page.getByTestId('live-others')
    await expect(panel.locator('[data-focused]')).toContainText('English')
    await page.waitForTimeout(600)
    await page.screenshot({ path: SHOTS + 'commentary.png' })
    await page.keyboard.press('Enter')
    await expect(panel).toHaveCount(0)
    await plays(page)
  })

  test('a refused channel is left alone, and the other channels open by themselves', async ({ page }) => {
    const asked = await refuse(page, 2007)
    await page.goto('/#bench/live?channel=2007&match=1')
    const panel = page.getByTestId('live-others')
    await expect(panel).toBeVisible({ timeout: 25_000 })
    await expect(panel).toContainText('Try again')
    await expect(panel.locator('[data-focused]')).toContainText('Signal One')
    await page.waitForTimeout(600)
    await page.screenshot({ path: SHOTS + 'refused.png' })
    const before = asked()
    expect(before).toBeLessThanOrEqual(6)
    await page.waitForTimeout(10_000)
    expect(asked()).toBe(before)
    await page.keyboard.press('Enter')
    await expect(panel).toHaveCount(0)
    await plays(page)
  })

  test('a refused channel without a match only offers to try again', async ({ page }) => {
    await refuse(page, 2007)
    await page.goto('/#bench/live?channel=2007')
    const panel = page.getByTestId('live-others')
    await expect(panel).toBeVisible({ timeout: 25_000 })
    await expect(panel.locator('[data-focused]')).toContainText('Try again')
    await page.waitForTimeout(600)
    await page.screenshot({ path: SHOTS + 'refused-alone.png' })
    await page.keyboard.press('Escape')
    await expect(panel).toHaveCount(0)
  })
})

test.describe('on a phone', () => {
  test.use({ ...iphone, baseURL: `http://127.0.0.1:${Number(process.env.PHONE_PORT ?? 5196)}`, locale: 'en-US' })
  test.skip(!BUILT, 'npm run build -- phone')

  test('the other channels from the player, small and full screen', async ({ page }) => {
    await page.goto('/#bench/live?channel=2003&match=1&app=1')
    await expect(page.getByTestId('live-video')).toHaveCount(1, { timeout: 30_000 })
    // The controls hide by themselves: a tap on the picture brings them back.
    const tap = (id: string) =>
      expect(async () => {
        const button = page.getByTestId(id)
        const reached = await button.evaluateAll((all) => {
          const b = all[0]?.getBoundingClientRect()
          return !!b && !!all[0].contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))
        })
        if (!reached) {
          const b = (await page.getByTestId('live-video').boundingBox())!
          await page.touchscreen.tap(b.x + 24, b.y + b.height / 2)
        }
        await button.tap({ timeout: 1_500 })
      }).toPass({ timeout: 20_000 })
    const panel = page.getByTestId('phone-others')
    // Small: behind its options.
    await tap('phone-options')
    await page.waitForTimeout(600)
    await page.screenshot({ path: SHOTS + 'phone-menu.png' })
    await page.getByTestId('phone-options-sheet').getByText('Other channels').tap()
    await expect(panel.getByTestId('option-other')).toHaveCount(3)
    await page.waitForTimeout(600)
    await page.screenshot({ path: SHOTS + 'phone.png' })
    await panel.getByTestId('option-other').first().tap()
    await expect(panel).toHaveCount(0)
    // Full screen: in the row of buttons.
    await tap('phone-big')
    await page.waitForTimeout(800)
    await tap('action-others')
    await expect(panel.getByTestId('option-other').first()).toBeVisible()
    await page.waitForTimeout(600)
    await page.screenshot({ path: SHOTS + 'phone-big.png' })
  })

  test('two commentaries on one channel, said at Version and listed with the other channels', async ({ page }) => {
    await page.goto('/#bench/live?channel=2001&app=1')
    await expect(page.getByTestId('live-video')).toHaveCount(1, { timeout: 30_000 })
    await plays(page)
    const sheet = page.getByTestId('phone-options-sheet')
    const menu = (line: string) =>
      expect(async () => {
        if (!(await sheet.isVisible())) {
          const b = (await page.getByTestId('live-video').boundingBox())!
          await page.touchscreen.tap(b.x + 24, b.y + b.height / 2)
          await page.getByTestId('phone-options').tap({ timeout: 1_500 })
        }
        await sheet.getByTestId(line).tap({ timeout: 1_500 })
      }).toPass({ timeout: 20_000 })
    const versions = page.getByTestId('phone-versions')
    await menu('menu-versions')
    await versions.getByTestId('option-spoken').filter({ hasText: 'English' }).tap()
    await expect(versions.getByTestId('option-version').filter({ hasText: 'English' })).toHaveCount(1)
    await page.waitForTimeout(600)
    await page.screenshot({ path: SHOTS + 'phone-version.png' })
    await versions.getByTestId('option-version').filter({ hasNotText: 'English' }).first().tap()
    await expect(versions).toHaveCount(0)
    await plays(page)
    await menu('menu-others')
    const panel = page.getByTestId('phone-others')
    await expect(panel.getByTestId('option-commentary')).toContainText('English')
    await page.waitForTimeout(600)
    await page.screenshot({ path: SHOTS + 'phone-commentary.png' })
  })

  test('before kick-off: the match, and when its line-ups come', async ({ page }) => {
    await page.route(/api\.espn\.com/, (route) => route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '' }))
    await page.goto('/#bench/live?channel=2003&match=before&app=1')
    await expect(page.getByTestId('live-video')).toHaveCount(1, { timeout: 30_000 })
    const button = page.getByText('Match stats').first()
    await expect(async () => {
      if (!(await button.isVisible())) {
        const b = (await page.getByTestId('live-video').boundingBox())!
        await page.touchscreen.tap(b.x + 24, b.y + b.height / 2)
        await page.getByTestId('phone-options').tap({ timeout: 1_500 })
      }
      await button.tap({ timeout: 1_500 })
    }).toPass({ timeout: 20_000 })
    await expect(page.getByTestId('phone-sport')).toContainText('Line-ups usually come in about an hour before kick-off', { timeout: 15_000 })
    await page.waitForTimeout(600)
    await page.screenshot({ path: SHOTS + 'phone-before.png' })
  })

  test('the other channels open by themselves when one is refused', async ({ page }) => {
    await refuse(page, 2007)
    await page.goto('/#bench/live?channel=2007&match=1&app=1')
    const panel = page.getByTestId('phone-others')
    await expect(panel.getByTestId('option-again')).toBeVisible({ timeout: 40_000 })
    await page.waitForTimeout(600)
    await page.screenshot({ path: SHOTS + 'phone-refused.png' })
    await panel.getByTestId('option-other').first().tap()
    await expect(panel).toHaveCount(0)
  })
})
