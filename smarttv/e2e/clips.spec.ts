import { expect, test, type Page } from '@playwright/test'
import { shots } from './shots'

// Subtitles, the clip player and the trailer screen, with the keyboard as the remote (Escape = Back, Enter = OK).
// The clip plays from the demo provider's catch-up (tools/demo-provider, port 8189, has to be running).
// Sizes are Subtitles.kt's: letters 4.6% of the screen height, 8% margin (less a quarter letter) from the
// edge; the screen is 1080 px high here, so 1 dp = 2 px.

const SHOTS = shots('clips')

function watch(page: Page, errors: string[]): void {
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => {
    // The preview server has no favicon; YouTube's own page may complain about itself.
    if (m.type() === 'error' && m.text().indexOf('Failed to load resource') < 0) errors.push(m.text())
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

test.describe('subtitles', () => {
  test('a line at the bottom: letters 4.6% of the height, 8% from the edge less a quarter letter', async ({ page }) => {
    const errors: string[] = []
    watch(page, errors)
    await open(page, 'subtitles?case=bottom')
    const fill = page.locator('[data-testid="subtitles"] [style*="text-shadow"]:not([aria-hidden])')
    await expect(fill).toHaveText('A line at the bottom, like most of them')
    const letter = 1080 * 0.046
    const style = await fill.evaluate((el) => {
      const line = el.parentElement as HTMLElement
      const cs = getComputedStyle(line)
      return { size: parseFloat(cs.fontSize), height: parseFloat(cs.lineHeight), weight: cs.fontWeight, color: getComputedStyle(el).color, shadow: getComputedStyle(el).textShadow }
    })
    expect(style.size).toBeCloseTo(letter, 0)
    expect(style.height).toBeCloseTo(letter * 1.2, 0)
    expect(style.weight).toBe('500')
    expect(style.color).toBe('rgb(255, 255, 255)')
    // A sharp shadow (no blur), 6% right and 8% down of a letter, black at 90%.
    expect(style.shadow).toMatch(/rgba\(0, 0, 0, 0\.9\) 3px 4px 0px|rgba\(0, 0, 0, 0\.9\) 2\.[0-9]+px 4\.[0-9]+px 0px/)
    // The line's box (with the room for the shadow) ends 8% minus a quarter letter above the bottom edge.
    const box = await fill.evaluate((el) => {
      const r = (el.parentElement as HTMLElement).getBoundingClientRect()
      return { bottom: r.bottom, top: r.top }
    })
    expect(1080 - box.bottom).toBeCloseTo(1080 * (0.08 - 0.046 * 0.25), 0)
    const centre = await fill.evaluate((el) => {
      const r = (el.parentElement as HTMLElement).getBoundingClientRect()
      return (r.left + r.right) / 2
    })
    expect(centre).toBeCloseTo(960, 0)
    await page.screenshot({ path: SHOTS + 'subtitles-bottom.png' })
    expect(errors).toEqual([])
  })

  test('a sign at the top, two lines, italic bold and underline, both at once', async ({ page }) => {
    await open(page, 'subtitles?case=top')
    const fill = page.locator('[data-testid="subtitles"] [style*="text-shadow"]:not([aria-hidden])')
    await expect(fill).toHaveText('A sign, placed at the top')
    const top = await fill.evaluate((el) => (el.parentElement as HTMLElement).getBoundingClientRect().top)
    expect(top).toBeCloseTo(1080 * (0.08 - 0.046 * 0.25), 0)
    await page.screenshot({ path: SHOTS + 'subtitles-top.png' })

    await open(page, 'subtitles?case=two')
    const two = page.locator('[data-testid="subtitles"] [style*="text-shadow"]:not([aria-hidden])')
    await expect(two).toContainText('First of two lines')
    const height = await two.evaluate((el) => (el.parentElement as HTMLElement).getBoundingClientRect().height)
    // Two lines of 1.2 letters, plus the room above and below: a quarter letter each, and the half of
    // (font height 1.3 - line height 1.2) that Compose keeps above the first and below the last line
    // (SubtitleLayer's `trimmed`).
    expect(height).toBeCloseTo(1080 * 0.046 * (2 * 1.2 + 2 * (0.25 + (1.3 - 1.2) / 2)), 0)
    await page.screenshot({ path: SHOTS + 'subtitles-two.png' })

    await open(page, 'subtitles?case=italic')
    const styled = page.locator('[data-testid="subtitles"] [style*="text-shadow"]:not([aria-hidden])')
    await expect(styled.locator('i')).toContainText('Said over the phone,')
    await expect(styled.locator('b')).toHaveText('shouted')
    await expect(styled.locator('u')).toHaveText('underlined')
    expect(await styled.locator('i').evaluate((el) => getComputedStyle(el).fontStyle)).toBe('italic')
    await page.screenshot({ path: SHOTS + 'subtitles-italic.png' })

    await open(page, 'subtitles?case=both')
    const both = page.locator('[data-testid="subtitles"] [style*="text-shadow"]:not([aria-hidden])')
    await expect(both).toHaveCount(2)
    const tops = await both.evaluateAll((els) => els.map((el) => (el.parentElement as HTMLElement).getBoundingClientRect().top))
    expect(tops[0]).toBeLessThan(200)
    expect(tops[1]).toBeGreaterThan(800)
    await page.screenshot({ path: SHOTS + 'subtitles-both.png' })
  })

  test('a downloaded file shows the line for the film position with the viewer offset and the stretch', async ({ page }) => {
    // 10 s in, moved 2.5 s earlier: the file's 12.5 s, inside Line B (12 s to 14 s).
    await open(page, 'subtitles?case=online&position=10000&offset=-2500')
    const fill = page.locator('[data-testid="subtitles"] [style*="text-shadow"]:not([aria-hidden])')
    await expect(fill).toHaveText('Line B from the file')
    await expect(fill.locator('i')).toHaveText('Line B')
    // Without the offset the file's 10 s is Line A.
    await open(page, 'subtitles?case=online&position=10000')
    await expect(page.locator('[data-testid="subtitles"] [style*="text-shadow"]:not([aria-hidden])')).toHaveText('Line A')
    // Stretched by 1.04: the film's 10 s is the file's 9.6 s, still Line A; the film's 12.5 s is 12.0 s: Line B.
    await open(page, 'subtitles?case=online&position=12500&scale=1.04')
    await expect(page.locator('[data-testid="subtitles"] [style*="text-shadow"]:not([aria-hidden])')).toHaveText('Line B from the file')
    // Nothing at 20 s.
    await open(page, 'subtitles?case=online&position=20000')
    await expect(page.locator('[data-testid="subtitles"] [style*="text-shadow"]:not([aria-hidden])')).toHaveCount(0)
  })
})

test('a clip plays from catch-up, pauses, shows its label and closes on Back and at its end', async ({ page }) => {
  test.setTimeout(90_000)
  const errors: string[] = []
  watch(page, errors)
  await open(page, 'clip?channel=2001&ago=120')
  const badge = page.getByText('REPLAY', { exact: true })
  await expect(badge).toBeVisible({ timeout: 30_000 })
  // The football is a picture now (kit/Emoji: Android's own drawing), the rest of the label is text.
  const labelText = page.getByText("23' Bakker · Heracles 1–0 Ajax")
  await expect(labelText).toBeVisible()
  await expect(labelText.locator('img')).toHaveCount(1)
  await expect(page.getByText('◀ ▶ 10 s · OK pause · Back')).toBeVisible()

  // Sizes against ClipActivity.kt: the label card 40 dp from the corner, the replay badge 4 dp round, the bar 4 dp high.
  const label = await labelText.evaluate((el) => {
    const r = (el.parentElement as HTMLElement).getBoundingClientRect()
    return { left: r.left, top: r.top, radius: getComputedStyle(el.parentElement as HTMLElement).borderRadius }
  })
  expect(label.left).toBe(80)
  expect(label.top).toBe(80)
  expect(label.radius).toBe('16px')
  const keys = await rect(page, 'video')
  expect(keys.width).toBe(1920)
  expect(keys.height).toBe(1080)

  // It plays: the position moves on.
  const video = page.locator('video');
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 30_000 }).toBeGreaterThan(1)
  const start = await video.evaluate((v: HTMLVideoElement) => v.currentTime)
  // It started where the window starts (a second or two of margin before the moment), inside the list's few minutes.
  expect(start).toBeLessThan(200)
  await page.screenshot({ path: SHOTS + 'clip-playing.png' })

  // OK pauses and plays again.
  await page.keyboard.press('Enter')
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true)
  await page.keyboard.press('Enter')
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(false)

  // Skipping past the end of the clip closes it.
  for (let i = 0; i < 12 && (await badge.count()) > 0; i++) {
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(1200)
  }
  await expect(badge).toHaveCount(0)
  expect(errors).toEqual([])

  // Back closes it too.
  await open(page, 'clip?channel=2001&ago=180')
  await expect(badge).toBeVisible({ timeout: 30_000 })
  await page.keyboard.press('Escape')
  await expect(badge).toHaveCount(0)
})

/**
 * A stand-in for YouTube: an empty frame and a small IFrame Player API that records what the screen asks of
 * it and lets the test play YouTube's part (ready, playing, ended, error). Not depending on YouTube
 * streaming is the point: this checks our side of it.
 */
async function fakeYouTube(page: Page): Promise<void> {
  await page.route(/youtube\.com\/embed\//, (route) => route.fulfill({ contentType: 'text/html', body: '<html><body style="background:#123"></body></html>' }))
  await page.route(/youtube\.com\/iframe_api/, (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `
        window.__yt = { calls: [], state: -1, time: 30, opts: null };
        window.YT = { Player: function (el, opts) {
          var self = this; window.__yt.opts = opts;
          this.playVideo = function () { window.__yt.calls.push('play'); window.__yt.state = 1 };
          this.pauseVideo = function () { window.__yt.calls.push('pause'); window.__yt.state = 2 };
          this.getPlayerState = function () { return window.__yt.state };
          this.getCurrentTime = function () { return window.__yt.time };
          this.seekTo = function (s) { window.__yt.calls.push('seek ' + s) };
          this.destroy = function () { window.__yt.calls.push('destroy') };
          setTimeout(function () { opts.events.onReady({ target: self }) }, 50);
        } };
        if (window.onYouTubeIframeAPIReady) window.onYouTubeIframeAPIReady();`,
    }),
  )
}

const calls = (page: Page) => page.evaluate(() => (window as unknown as { __yt?: { calls: string[] } }).__yt?.calls ?? [])
const say = (page: Page, event: 'onStateChange' | 'onError', data: number) =>
  page.evaluate(([e, d]) => (window as unknown as { __yt: { opts: { events: Record<string, (x: { data: number }) => void> } } }).__yt.opts.events[e as string]({ data: d as number }), [event, data])

test('the trailer screen asks YouTube for the same player, shows the title meanwhile and steers it with the remote', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await fakeYouTube(page)
  await open(page, 'trailer?video=yUQM7H4Swgw&name=Big%20Buck%20Bunny')
  const frame = page.locator('iframe')
  await expect(frame).toHaveCount(1)
  const src = (await frame.getAttribute('src')) ?? ''
  expect(src).toContain('https://www.youtube.com/embed/yUQM7H4Swgw?')
  for (const p of ['autoplay=1', 'controls=0', 'rel=0', 'iv_load_policy=3', 'playsinline=1', 'fs=0', 'disablekb=1', 'enablejsapi=1', 'origin=http%3A%2F%2F127.0.0.1%3A' + (process.env.PORT ?? '5184')]) {
    expect(src).toContain(p)
  }
  // The title and "Trailer" stand in front until it plays, 48 dp from the corner.
  await expect(page.getByText('Big Buck Bunny', { exact: true })).toBeVisible()
  const note = await page.getByText('Trailer', { exact: true }).evaluate((el) => {
    const r = el.getBoundingClientRect()
    return { left: r.left, bottom: r.bottom }
  })
  expect(note.left).toBe(96)
  expect(1080 - note.bottom).toBe(96)
  await page.screenshot({ path: SHOTS + 'trailer-loading.png' })

  // Ready: it is told to play. Playing: the cover fades out after half a second.
  await expect.poll(() => calls(page)).toContain('play')
  await say(page, 'onStateChange', 1)
  await expect(page.getByText('Big Buck Bunny', { exact: true })).toBeHidden({ timeout: 3000 })
  await page.screenshot({ path: SHOTS + 'trailer-playing.png' })

  // The remote: OK pauses and plays, left and right skip 10 seconds.
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowLeft')
  expect((await calls(page)).slice(1)).toEqual(['pause', 'play', 'seek 40', 'seek 20'])
  // The remote's keys do not go into the page: the frame never has focus.
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('IFRAME')

  // Back closes it and lets the player go.
  await page.keyboard.press('Escape')
  await expect(frame).toHaveCount(0)
  expect(await calls(page)).toContain('destroy')
  expect(errors).toEqual([])
})

test('the trailer closes when it ends', async ({ page }) => {
  await fakeYouTube(page)
  await open(page, 'trailer?video=yUQM7H4Swgw&name=Big%20Buck%20Bunny')
  await expect.poll(() => calls(page)).toContain('play')
  await say(page, 'onStateChange', 0)
  await expect(page.locator('iframe')).toHaveCount(0)
})

test('when YouTube refuses the video the trailer closes with the note', async ({ page }) => {
  await fakeYouTube(page)
  await open(page, 'trailer?video=yUQM7H4Swgw&name=Big%20Buck%20Bunny')
  await expect.poll(() => calls(page)).toContain('play')
  // 150 / 153: the owner does not allow it in another page, or the page has no web address of its own.
  await say(page, 'onError', 153)
  await expect(page.getByText("This trailer can't be played here.")).toBeVisible()
  await expect(page.locator('iframe')).toHaveCount(0)
  await page.screenshot({ path: SHOTS + 'trailer-failed.png' })
})

test('when YouTube cannot be reached at all the trailer closes with the note', async ({ page }) => {
  await page.route(/youtube\.com/, (route) => route.abort())
  await open(page, 'trailer?video=yUQM7H4Swgw&name=Big%20Buck%20Bunny')
  await expect(page.getByText("This trailer can't be played here.")).toBeVisible({ timeout: 10_000 })
  await expect(page.locator('iframe')).toHaveCount(0)
})

test('a trailer without a valid video id closes at once', async ({ page }) => {
  await open(page, 'trailer?video=nope')
  await expect(page.locator('iframe')).toHaveCount(0)
})
