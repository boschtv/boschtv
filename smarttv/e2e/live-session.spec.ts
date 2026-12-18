import { expect, test, type Page } from '@playwright/test'

// The live session (src/player/LiveSession.ts) against the demo provider (tools/demo-provider on port
// 8189, which has to be running): #bench/live-session shows the session's picture and its state as text.
// Channels of the demo provider: 2001 plays (2002 is its second version), 2007 always answers 404,
// 2008 stalls after 10 seconds, 2001/2003/2006 have catch-up.

const SHOTS = '/private/tmp/claude-501/s/720333156715/scratchpad/shots/player-core'

const field = (page: Page, name: string) => page.getByTestId('ls-' + name)

async function open(page: Page, channel: number, errors: string[]): Promise<void> {
  page.on('pageerror', (e) => errors.push(String(e)))
  // A failed request is named by its address (the console only says "Failed to load resource").
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(`${r.status()} ${decodeURIComponent(r.url()).replace(/^.*\/__proxy\?url=/, '')}`)
  })
  page.on('console', (m) => {
    if (m.type() === 'error' && m.text().indexOf('Failed to load resource') < 0) errors.push(m.text())
  })
  await page.goto(`/#bench/live-session?channel=${channel}`)
  await expect(page.locator('[data-focused]')).toHaveCount(1, { timeout: 30_000 })
}

/** The picture really moves: the video element's time goes on and it has a size. */
async function playing(page: Page): Promise<void> {
  await expect
    .poll(async () => page.evaluate(() => {
      const v = document.querySelector('video')
      return v ? v.currentTime > 0.5 && v.videoWidth > 0 : false
    }), { timeout: 30_000 })
    .toBe(true)
}

test('2001 plays: a first frame, buffering ends, the state says what plays', async ({ page }) => {
  const errors: string[] = []
  await open(page, 2001, errors)
  await expect(field(page, 'opened')).not.toHaveText('0', { timeout: 30_000 })
  await expect(field(page, 'buffering')).toHaveText('false')
  await playing(page)
  await expect(field(page, 'channel')).toContainText('Signal One')
  await expect(field(page, 'problem')).toHaveText('-')
  await expect(field(page, 'stats')).toContainText('1280x720', { timeout: 10_000 })
  await page.screenshot({ path: `${SHOTS}/2001-playing.png` })
  expect(errors).toEqual([])
})

test('switching channel with up and down', async ({ page }) => {
  const errors: string[] = []
  await open(page, 2001, errors)
  await expect(field(page, 'buffering')).toHaveText('false', { timeout: 30_000 })
  const first = await field(page, 'channel').textContent()
  await page.keyboard.press('ArrowUp')
  await expect(field(page, 'channel')).not.toHaveText(first ?? '')
  await expect(field(page, 'buffering')).toHaveText('false', { timeout: 30_000 })
  await playing(page)
  await page.keyboard.press('ArrowDown')
  await expect(field(page, 'channel')).toHaveText(first ?? '')
  await expect(field(page, 'buffering')).toHaveText('false', { timeout: 30_000 })
  expect(errors.filter((e) => e.indexOf('404') < 0)).toEqual([])
})

test('2007 ends in a readable problem after the retries', async ({ page }) => {
  test.setTimeout(180_000)
  const errors: string[] = []
  await open(page, 2007, errors)
  // 900 + 1800 + 2700 … up to 8000 ms apart: the seventh failure says the channel is down. Each attempt is
  // itself about 10 s of the engine's retries (Engine.LoadRetry, as Media3's loader): about 90 s in all.
  await expect(field(page, 'problem')).toHaveText(/\w+/, { timeout: 150_000 })
  await expect(field(page, 'problem')).not.toHaveText('-')
  await page.screenshot({ path: `${SHOTS}/2007-down.png` })
})

test('pause, then resume after a while, plays from catch-up behind live', async ({ page }) => {
  test.setTimeout(90_000)
  const errors: string[] = []
  await open(page, 2001, errors)
  await expect(field(page, 'buffering')).toHaveText('false', { timeout: 30_000 })
  await page.keyboard.press('Enter')
  await expect(field(page, 'paused')).toHaveText('true')
  await expect(field(page, 'behind')).toHaveText('true')
  // More than 20 seconds: the stream has moved on, the channel's archive takes over.
  await page.waitForTimeout(22_000)
  await page.keyboard.press('Enter')
  await expect(field(page, 'paused')).toHaveText('false')
  await expect(field(page, 'behind')).toHaveText('true')
  await expect(field(page, 'buffering')).toHaveText('false', { timeout: 30_000 })
  await playing(page)
  await expect.poll(async () => Number(await field(page, 'lagMs').textContent()), { timeout: 5000 }).toBeGreaterThan(15_000)
  await page.screenshot({ path: `${SHOTS}/2001-behind.png` })
  // Stop: live again.
  await page.keyboard.press('s')
  await expect(field(page, 'behind')).toHaveText('false')
  await expect(field(page, 'buffering')).toHaveText('false', { timeout: 30_000 })
  expect(errors).toEqual([])
})

test('2008 stalls after 10 seconds and is opened again', async ({ page }) => {
  test.setTimeout(90_000)
  const errors: string[] = []
  await open(page, 2008, errors)
  await expect(field(page, 'opened')).toHaveText('1', { timeout: 30_000 })
  // Stuck loading for four seconds after it played: opened again (unstick), and it plays once more.
  await expect.poll(async () => Number(await field(page, 'opened').textContent()), { timeout: 45_000 }).toBeGreaterThan(1)
  await page.screenshot({ path: `${SHOTS}/2008-reopened.png` })
  await expect(field(page, 'problem')).toHaveText('-')
})
