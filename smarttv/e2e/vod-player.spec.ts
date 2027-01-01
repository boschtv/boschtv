import { expect, test, type Page } from '@playwright/test'
import { shots } from './shots'

// The film player (PlayerActivity.kt) with the keyboard as the remote (Escape = Back, Enter = OK), against the
// demo provider (tools/demo-provider, port 8189, has to be running; its films come from the internet).
// Sizes are PlayerActivity.kt's: the screen is 1080 px high here, so 1 dp = 2 px.
// The bench gives the film a second version ("4K", another demo film's file), as the demo has one file per film.

const SHOTS = shots('vod-player')

function watch(page: Page, errors: string[]): void {
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => {
    // The preview server has no favicon; the skip time service refuses this page's address (CORS).
    if (m.type() === 'error' && m.text().indexOf('Failed to load resource') < 0 && m.text().indexOf('introdb') < 0) errors.push(m.text())
  })
}

/** A bench address from scratch: a change of the # alone would not start the page again. */
async function open(page: Page, bench: string): Promise<void> {
  await page.goto('about:blank')
  await page.goto('/#bench/' + bench)
}

const rect = (page: Page, selector: string) =>
  page.evaluate((sel) => {
    const r = (document.querySelector(sel) as HTMLElement).getBoundingClientRect()
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height }
  }, selector)

const videoTime = (page: Page) => page.evaluate(() => (document.querySelector("video") as HTMLVideoElement | null)?.currentTime ?? 0)
const paused = (page: Page) => page.evaluate(() => (document.querySelector("video") as HTMLVideoElement | null)?.paused ?? null)
const focusedText = (page: Page) => page.evaluate(() => (document.querySelector('[data-focused]') as HTMLElement | null)?.innerText ?? null)
const focusedLabel = (page: Page) => page.evaluate(() => (document.querySelector('[data-focused]') as HTMLElement | null)?.getAttribute('aria-label') ?? null)

/** Remembers the last address the page asked the video for (the engine may hand the element a blob). */
async function traceFetches(page: Page): Promise<string[]> {
  const urls: string[] = []
  page.on('request', (r) => {
    if (r.url().indexOf('/assets/') < 0) urls.push(r.url())
  })
  return urls
}

test.describe('the film player', () => {
  test('plays, pauses, skips by holding right, opens the panels on the right line, switches version, Back leaves', async ({ page }) => {
    test.setTimeout(120_000)
    const errors: string[] = []
    watch(page, errors)
    const requests = await traceFetches(page)
    await open(page, 'vod?restart=1&versions=1')

    // It plays: the clock moves, the curtain has gone, the controls are hidden after their 4.5 s.
    await expect.poll(() => videoTime(page), { timeout: 30_000 }).toBeGreaterThan(1)
    await expect(page.locator('[data-testid="vod-curtain"]')).toHaveCount(0)
    expect(requests.some((u) => /movie%2Fdemo%2Fdemo%2F\d+\.mp4/.test(u))).toBe(true)
    const firstFile = requests.filter((u) => u.indexOf('movie%2F') >= 0)[0]
    await page.screenshot({ path: SHOTS + '1-playing.png' })

    // The controls show at the start and hide after 4.5 s; then a key shows them with Play/Pause under the remote.
    await expect(page.locator('[data-testid="vod-controls"]')).toHaveCount(0, { timeout: 10_000 })
    await page.keyboard.press('ArrowDown')
    await expect(page.locator('[data-testid="vod-controls"]')).toBeVisible()
    await page.waitForTimeout(400)
    await page.screenshot({ path: SHOTS + '2-controls.png' })
    // Kotlin: the title at start 48 dp, top 36 dp; the bottom block 48 dp in and 32 dp up; the bar 18 dp high.
    const heading = await page.evaluate(() => {
      const h = document.querySelector('[data-testid="vod-controls"] > div') as HTMLElement
      const r = h.getBoundingClientRect()
      return { left: r.left, top: r.top }
    })
    expect(heading).toEqual({ left: 96, top: 72 })
    const bar = await rect(page, '[data-testid="vod-bar"]')
    expect(bar.height).toBe(36)
    const buttons = await rect(page, '[data-testid="vod-buttons"]')
    expect(buttons.left).toBe(96)
    expect(1080 - buttons.bottom).toBeCloseTo(64, 0)

    // OK pauses, OK plays again.
    await page.keyboard.press('Enter')
    await expect.poll(() => paused(page)).toBe(true)
    // The button turns into Play.
    await expect.poll(() => focusedLabel(page)).toBe('Play')
    await page.screenshot({ path: SHOTS + '3-paused.png' })
    await page.keyboard.press('Enter')
    await expect.poll(() => paused(page)).toBe(false)
    // Playing again (Back only hides the controls while the film plays).
    const resumed = await videoTime(page)
    await expect.poll(() => videoTime(page), { timeout: 15_000 }).toBeGreaterThan(resumed + 0.5)

    // Back hides the controls; then holding right skips, faster the longer it is held, and jumps when let go.
    await page.keyboard.press('Escape')
    await expect(page.locator('[data-testid="vod-controls"]')).toHaveCount(0, { timeout: 2000 })
    const before = await videoTime(page)
    await page.keyboard.down('ArrowRight')
    for (let i = 0; i < 7; i++) {
      await page.waitForTimeout(60)
      await page.keyboard.down('ArrowRight')
    }
    await page.keyboard.up('ArrowRight')
    await expect(page.locator('[data-testid="vod-target"]')).toBeVisible()
    // Four 10 s steps, then 30 s steps: 4 × 10 + 4 × 30 = 160 s ahead of where the skipping began (the
    // difference is counted from the moving position, so a second or two less by now).
    await expect(page.locator('[data-testid="vod-target"]')).toContainText(/\+2:(3[5-9]|40)/)
    await page.screenshot({ path: SHOTS + '4-skipping.png' })
    // The knob and the thick bar while skipping: 8 dp track, 18 dp knob.
    const big = await page.evaluate(() => {
      const bar = document.querySelector('[data-testid="vod-bar"]') as HTMLElement
      const fill = document.querySelector('[data-testid="vod-fill"]') as HTMLElement
      const knob = bar.lastElementChild as HTMLElement
      return { track: fill.getBoundingClientRect().height, knob: knob.getBoundingClientRect().width }
    })
    expect(big).toEqual({ track: 16, knob: 36 })
    await expect.poll(() => videoTime(page), { timeout: 20_000 }).toBeGreaterThan(before + 150)
    await expect(page.locator('[data-testid="vod-target"]')).toHaveCount(0)

    // Down from the bar goes to the buttons; Subtitles opens the panel on the right, its line under the remote.
    // (Hidden by now, the first Down only brings the controls back with Play/Pause under the remote.)
    await page.keyboard.press('ArrowDown')
    await page.waitForTimeout(250)
    if ((await focusedLabel(page)) !== 'Start over') await page.keyboard.press('ArrowDown')
    await expect.poll(() => focusedLabel(page)).toBe('Start over')
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => focusedLabel(page)).toBe('Subtitles, audio and version')
    await page.keyboard.press('Enter')
    const panel = page.locator('[data-testid="vod-tracks"]')
    await expect(panel).toBeVisible()
    await page.waitForTimeout(400)
    await page.screenshot({ path: SHOTS + '5-tracks-panel.png' })
    // floatingPanel(360.dp): 28 dp from the right edge, 360 dp wide.
    const box = await page.evaluate(() => {
      const holder = document.querySelector('[data-testid="vod-tracks"]') as HTMLElement
      const p = holder.firstElementChild as HTMLElement
      const r = p.getBoundingClientRect()
      return { right: r.right, width: r.width }
    })
    expect(1920 - box.right).toBe(56)
    expect(box.width).toBe(720)
    // The remote is on the panel, on the version playing now.
    expect(await page.evaluate(() => !!document.querySelector('[data-testid="vod-tracks"] [data-focused]'))).toBe(true)
    const current = await focusedText(page)
    expect(current).not.toContain('4K')

    // Back closes the panel and the remote goes back to Play/Pause (PlayerActivity.kt's focus rule does the same).
    await page.keyboard.press('Escape')
    await expect(panel).toHaveCount(0)
    await expect.poll(() => focusedLabel(page)).toBe('Pause')

    // Open again and take the second version: the other file opens at the same moment.
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => focusedLabel(page)).toBe('Subtitles, audio and version')
    await page.keyboard.press('Enter')
    await expect(panel).toBeVisible()
    await page.waitForTimeout(300)
    const at = await videoTime(page)
    await page.keyboard.press('ArrowDown')
    await expect.poll(() => focusedText(page)).toContain('4K')
    await page.keyboard.press('Enter')
    await expect.poll(() => requests.filter((u) => u.indexOf('movie%2F') >= 0 && u !== firstFile).length, { timeout: 15_000 }).toBeGreaterThan(0)
    await expect.poll(() => videoTime(page), { timeout: 30_000 }).toBeGreaterThan(at - 2)
    await page.waitForTimeout(500)
    await page.screenshot({ path: SHOTS + '6-second-version.png' })

    // The speed panel: from the buttons, the speed glyph ("1×") is the last one.
    await page.keyboard.press('ArrowDown')
    await page.waitForTimeout(250)
    if ((await focusedLabel(page)) !== 'Start over') await page.keyboard.press('ArrowDown')
    await expect.poll(() => focusedLabel(page)).toBe('Start over')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => focusedLabel(page)).toBe('Speed')
    await page.keyboard.press('Enter')
    await expect(page.locator('[data-testid="vod-speed"]')).toBeVisible()
    await page.waitForTimeout(400)
    await page.screenshot({ path: SHOTS + '7-speed-panel.png' })
    await page.keyboard.press('Escape')
    await expect(page.locator('[data-testid="vod-speed"]')).toHaveCount(0)

    // Back with nothing open hides the controls, then Back leaves the player for the bench's empty screen.
    for (let i = 0; i < 4 && (await page.locator('[data-testid="vod-player"]').count()) > 0; i++) {
      await page.keyboard.press('Escape')
      await page.waitForTimeout(300)
    }
    await expect(page.locator('[data-testid="vod-player"]')).toHaveCount(0)
    expect(errors).toEqual([])
  })

  test('Audio lists what you can hear, Version the copies of it, and both follow the choice', async ({ page }) => {
    test.setTimeout(90_000)
    const errors: string[] = []
    watch(page, errors)
    const requests = await traceFetches(page)
    await open(page, 'vod?restart=1&dub=1&made=en')
    const panel = page.locator('[data-testid="vod-tracks"]')
    const openPanel = async (label: string) => {
      await page.keyboard.press('ArrowDown')
      await page.waitForTimeout(250)
      if ((await focusedLabel(page)) !== 'Start over') await page.keyboard.press('ArrowDown')
      await expect.poll(() => focusedLabel(page)).toBe('Start over')
      await page.keyboard.press('ArrowRight')
      await expect.poll(() => focusedLabel(page)).toBe(label)
      await page.keyboard.press('Enter')
      await expect(panel).toBeVisible()
      await page.waitForTimeout(400)
    }
    await expect.poll(() => videoTime(page), { timeout: 30_000 }).toBeGreaterThan(0.5)
    // One copy with the original sound: no choice of version, the dub under Audio.
    await openPanel('Subtitles and audio')
    await expect(panel).toContainText('Audio')
    await expect(panel).toContainText('English (original)')
    await expect(panel).not.toContainText(/version/i)
    // Left of the subtitles is the tab with what you can hear.
    await page.keyboard.press('ArrowLeft')
    await expect.poll(() => focusedText(page)).toContain('Audio')
    await expect(panel).toContainText('Persian (dubbed)')
    await page.screenshot({ path: SHOTS + '10-audio.png' })
    const before = requests.length
    for (let i = 0; i < 4 && !(await focusedText(page))?.includes('Persian (dubbed)'); i++) await page.keyboard.press('ArrowDown')
    await expect.poll(() => focusedText(page)).toContain('Persian (dubbed)')
    await page.keyboard.press('Enter')
    await expect(panel).toHaveCount(0)
    await expect.poll(() => requests.slice(before).some((u) => u.indexOf('movie%2F') >= 0), { timeout: 15_000 }).toBe(true)
    const start = await videoTime(page)
    await expect.poll(() => videoTime(page), { timeout: 30_000 }).not.toBe(start)
    await page.waitForTimeout(5_000)
    // The dub plays: its two copies are the versions.
    await openPanel('Subtitles, audio and version')
    await expect(panel).toContainText(/version/i)
    await page.keyboard.press('ArrowLeft')
    await expect.poll(() => focusedText(page)).toContain('Persian (dubbed)')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => focusedText(page)).toMatch(/^Version/)
    await expect(panel).toContainText('720p')
    await expect(panel).toContainText('4K')
    await page.screenshot({ path: SHOTS + '11-version-of-the-dub.png' })
    expect(errors).toEqual([])
  })

  test('subtitles in the picture stand under Subtitles, and Off says so when there is no version without them', async ({ page }) => {
    test.setTimeout(120_000)
    const errors: string[] = []
    watch(page, errors)
    await open(page, 'vod?restart=1&dub=1&made=en')
    const panel = page.locator('[data-testid="vod-tracks"]')
    const openPanel = async () => {
      await page.keyboard.press('ArrowDown')
      await page.waitForTimeout(250)
      if ((await focusedLabel(page)) !== 'Start over') await page.keyboard.press('ArrowDown')
      await expect.poll(() => focusedLabel(page)).toBe('Start over')
      await page.keyboard.press('ArrowRight')
      await expect.poll(() => focusedLabel(page)).toContain('Subtitles')
      await page.keyboard.press('Enter')
      await expect(panel).toBeVisible()
      await page.waitForTimeout(400)
    }
    await expect.poll(() => videoTime(page), { timeout: 30_000 }).toBeGreaterThan(0.5)
    await openPanel()
    await expect(panel).toContainText('Persian (burned in)')
    await page.screenshot({ path: SHOTS + '12-subtitles-in-the-picture.png' })
    for (let i = 0; i < 6 && (await focusedText(page)) !== 'Off'; i++) await page.keyboard.press('ArrowUp')
    await expect.poll(() => focusedText(page)).toBe('Off')
    await page.keyboard.press('Enter')
    // Neither dub has the original sound: back to where it was, and the line says it stays.
    await expect(page.locator('[data-testid="vod-player"]')).toContainText('Persian subtitles stay on', { timeout: 40_000 })
    await page.waitForTimeout(3_000)
    await openPanel()
    await expect(panel).toContainText('English (original)')
    await expect(panel).toContainText("Can't be turned off with this audio")
    await page.screenshot({ path: SHOTS + '13-no-version-without.png' })
    expect(errors).toEqual([])
  })

  test('a film with nothing to choose itself still offers subtitles online', async ({ page }) => {
    test.setTimeout(90_000)
    const errors: string[] = []
    watch(page, errors)
    await open(page, 'vod?restart=1&online=1')
    await expect.poll(() => videoTime(page), { timeout: 30_000 }).toBeGreaterThan(0.5)
    await page.keyboard.press('ArrowDown')
    await page.waitForTimeout(250)
    if ((await focusedLabel(page)) !== 'Start over') await page.keyboard.press('ArrowDown')
    await expect.poll(() => focusedLabel(page)).toBe('Start over')
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => focusedLabel(page)).toBe('Subtitles and audio')
    await page.keyboard.press('Enter')
    await expect(page.locator('[data-testid="vod-tracks"]')).toContainText(/audio.*original.*subtitles.*off/i)
    await expect.poll(() => focusedText(page)).toContain('Search online')
    await page.waitForTimeout(400)
    await page.screenshot({ path: SHOTS + '9-search-online.png' })
    // The answer comes in a pill per language, and the remote is on the best match.
    await page.keyboard.press('Enter')
    const tabs = page.locator('[data-testid="vod-online-tabs"]')
    await expect(tabs).toBeVisible()
    await expect.poll(() => focusedText(page)).toContain('Sintel.2010')
    expect(await focusedText(page)).toContain('Best match')
    await page.waitForTimeout(400)
    await page.screenshot({ path: SHOTS + '12-online-tabs.png' })
    await page.keyboard.press('ArrowUp')
    await expect.poll(() => focusedText(page)).toMatch(/^English · 3$/)
    // Back goes to the tabs, on the line it came from; Back again closes the panel.
    await page.keyboard.press('Escape')
    await expect.poll(() => focusedText(page)).toContain('Search online')
    await page.keyboard.press('Escape')
    await expect(page.locator('[data-testid="vod-tracks"]')).toHaveCount(0)
    expect(errors).toEqual([])
  })

  test('the series player: skip intro offered over the picture, OK skips it', async ({ page }) => {
    test.setTimeout(90_000)
    const errors: string[] = []
    watch(page, errors)
    await open(page, 'vod-series?restart=1&skips=1')
    await expect.poll(() => videoTime(page), { timeout: 30_000 }).toBeGreaterThan(0.5)
    // The stand-in intro runs from 0:05 to 0:40: the offer shows by itself, bottom right.
    const over = page.locator('[data-testid="vod-over"]')
    await expect(over).toBeVisible({ timeout: 20_000 })
    await expect(over).toContainText('Skip intro')
    await page.waitForTimeout(400)
    await page.screenshot({ path: SHOTS + '8-skip-intro.png' })
    const r = await rect(page, '[data-testid="vod-over"]')
    expect(r.height).toBeGreaterThanOrEqual(68)
    expect(1920 - r.right).toBeLessThanOrEqual(96 + 4)
    // OK on it jumps to the end of the intro.
    await page.keyboard.press('Enter')
    await expect.poll(() => videoTime(page), { timeout: 20_000 }).toBeGreaterThan(39)
    await expect(over).toHaveCount(0)
    expect(errors).toEqual([])
  })
})
