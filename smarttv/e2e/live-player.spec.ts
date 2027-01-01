import { expect, test, type Page } from '@playwright/test'
import { raceOn } from './race'
import { shots } from './shots'

// The live player (src/player/LiveActivity.tsx) against the demo provider (tools/demo-provider on port
// 8189, which has to be running): #bench/live opens it as Playback.live does. Channels of the demo
// provider: 2001 plays (2002 is its second version), 2003 and 2006 have catch-up too, 2007 always
// answers 404. Arrows, Enter (OK), Escape (Back) and g (Guide) are the remote.

const SHOTS = shots('live-player')

/** Errors of the page, with failed requests named by their address (ESPN and TMDB are not reachable here). */
function watch(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(`${r.status()} ${decodeURIComponent(r.url()).replace(/^.*\/__proxy\?url=/, '')}`)
  })
  page.on('console', (m) => {
    if (m.type() === 'error' && m.text().indexOf('Failed to load resource') < 0 && m.text().indexOf('CORS') < 0) errors.push(m.text())
  })
  return errors
}

/** What may fail on this laptop: the sports feed (no CORS), pictures from outside, the 404 channel itself. */
const real = (errors: string[]) => errors.filter((e) => !/espn|no scoreboard could be reached|tmdb|image|favicon|logo|\.png|\.jpg|f1api|2007|Loader error|IOException/i.test(e))

async function open(page: Page, query: string): Promise<void> {
  await page.goto(`/#bench/live?${query}`)
  await expect(page.getByTestId('live-screen')).toHaveCount(1, { timeout: 30_000 })
}

/** The picture really moves: the video element's time goes on and it has a size. */
async function playing(page: Page): Promise<void> {
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const v = document.querySelector('[data-testid="live-video"] video') as HTMLVideoElement | null
          return v ? v.currentTime > 0.5 && v.videoWidth > 0 : false
        }),
      { timeout: 30_000 },
    )
    .toBe(true)
}

/** How many video elements have a stream: never more than one (the line allows one). */
async function streams(page: Page): Promise<number> {
  return page.evaluate(() => Array.from(document.querySelectorAll('video')).filter((v) => !!(v.currentSrc || v.src) && !v.paused).length)
}

async function box(page: Page, testId: string) {
  const b = await page.getByTestId(testId).first().boundingBox()
  if (!b) throw new Error('no box for ' + testId)
  return b
}

test('2001 plays with the banner at the bottom, Up and Down zap, Back leaves', async ({ page }) => {
  const errors = watch(page)
  await open(page, 'channel=2001')
  await playing(page)
  const banner = page.getByTestId('live-banner')
  await expect(banner).toBeVisible()
  await expect(page.getByTestId('banner-name')).toHaveText(/Signal One/)
  // Bottom of the screen, full width, 48 dp from the sides (96 px).
  const b = await box(page, 'live-banner')
  expect(Math.round(b.x)).toBe(0)
  expect(Math.round(b.width)).toBe(1920)
  expect(Math.round(b.y + b.height)).toBe(1080)
  await page.screenshot({ path: `${SHOTS}banner.png` })
  // Gone after 5 seconds.
  await expect(banner).toHaveCount(0, { timeout: 8_000 })

  // Down is the next channel in the list, Up the one before.
  await page.keyboard.press('ArrowDown')
  await expect(page.getByTestId('banner-name')).not.toHaveText(/Signal One/)
  const second = await page.getByTestId('banner-name').textContent()
  await playing(page)
  await page.keyboard.press('ArrowUp')
  await expect(page.getByTestId('banner-name')).toHaveText(/Signal One/)
  await playing(page)
  expect(second).not.toBe('')
  expect(await streams(page)).toBeLessThanOrEqual(1)

  // Back: the banner goes first, then the player.
  await page.keyboard.press('Escape')
  await expect(banner).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('live-screen')).toHaveCount(0)
  expect(real(errors)).toEqual([])
})

test('number keys tune 2003 and back to 2001', async ({ page }) => {
  const errors = watch(page)
  await open(page, 'channel=2001')
  await playing(page)
  await expect(page.getByTestId('banner-name')).toHaveText(/Signal One/)
  // The demo's channels by number: 1 is Fractal Sport (2003), 2 to 6 the race's broadcasts, 13 Signal One (2001).
  // Its cameras are not channels of the list: they come after all others.
  await page.keyboard.press('1')
  await expect(page.getByTestId('live-digits')).toHaveText('1')
  await expect(page.getByTestId('live-digits')).toHaveCount(0, { timeout: 4_000 })
  await expect(page.getByTestId('banner-name')).toHaveText(/Fractal Sport/)
  await playing(page)
  await page.screenshot({ path: `${SHOTS}channel-1.png` })
  await page.keyboard.press('1')
  await page.keyboard.press('3')
  await expect(page.getByTestId('banner-name')).toHaveText(/Signal One/, { timeout: 5_000 })
  await playing(page)
  expect(await streams(page)).toBeLessThanOrEqual(1)
  expect(real(errors)).toEqual([])
})

test('the channel list: OK on another channel tunes it, the schedule follows the remote', async ({ page }) => {
  const errors = watch(page)
  await open(page, 'channel=2001')
  await playing(page)
  await page.keyboard.press('ArrowLeft')
  const list = page.getByTestId('live-channels')
  await expect(list).toBeVisible()
  // The remote lands on the channel playing.
  await expect(page.locator('[data-testid="live-channels"] [data-focused][data-current="true"]')).toHaveCount(1, { timeout: 3_000 })
  // Tile 60 dp high (120 px), the list 390 dp wide.
  const tile = await page.locator('[data-testid="live-channels"] [data-focused]').evaluate((e) => (e as HTMLElement).offsetHeight)
  expect(tile).toBe(120)
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await page.waitForTimeout(600)
  await page.screenshot({ path: `${SHOTS}channels-moved.png` })
  const name = await page.locator('[data-testid="live-channels"] [data-focused] .text-titleMedium').nth(1).textContent()
  await page.keyboard.press('Enter')
  await expect(list).toHaveCount(0, { timeout: 2_000 })
  await expect(page.getByTestId('banner-name')).toHaveText(name ?? 'x')
  await playing(page)
  expect(real(errors)).toEqual([])
})

test('the guide: half hours, a now line, moving through time and channels, OK watches', async ({ page }) => {
  const errors = watch(page)
  // The whole guide first: a channel's own listing only goes back an hour (Epg.fetch), so when the
  // programme on now began over an hour ago nothing that already aired is known until the app's
  // background XMLTV load (Epg.fillAll) has run, on Android too.
  await open(page, 'channel=2001&guide=full')
  await playing(page)
  await page.keyboard.press('ArrowRight')
  const guide = page.getByTestId('timeline')
  await expect(guide).toBeVisible()
  await expect(page.getByTestId('guide-title')).not.toHaveText('', { timeout: 10_000 })
  await expect(page.getByTestId('guide-action')).toHaveText(/OK\s+watch/)
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${SHOTS}guide.png` })
  // The selected row is the channel playing.
  await expect(page.locator('[data-selected-row="true"] [class*="channelCell"]')).toContainText('Signal One')
  const first = await page.getByTestId('guide-title').textContent()
  // Right: the next programme, which is still to come.
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('guide-title')).not.toHaveText(first ?? '')
  await expect(page.getByTestId('guide-action')).toHaveText(/OK\s+remind/)
  // Left twice: back to now and into what already aired; this channel has catch-up.
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByTestId('guide-title')).toHaveText(first ?? '')
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByTestId('guide-action')).toHaveText(/beginning/)
  await page.screenshot({ path: `${SHOTS}guide-past.png` })
  // Up: the channel before (Signal One is last in the demo's list), at the same moment.
  await page.keyboard.press('ArrowUp')
  await expect(page.locator('[data-selected-row="true"] [class*="channelCell"]')).not.toContainText('Signal One')
  // Back closes the guide; Guide (g) opens it again at now, on the channel playing.
  await page.keyboard.press('Escape')
  await expect(guide).toHaveCount(0, { timeout: 2_000 })
  await page.keyboard.press('g')
  await expect(guide).toBeVisible()
  await expect(page.locator('[data-selected-row="true"] [class*="channelCell"]')).toContainText('Signal One')
  // OK on what is on now on another channel watches it and closes the guide.
  await page.keyboard.press('ArrowUp')
  await expect(page.getByTestId('guide-action')).toHaveText(/OK\s+watch|No guide|Loading/, { timeout: 10_000 })
  const row = await page.locator('[data-selected-row="true"] [class*="channelCell"]').textContent()
  await page.keyboard.press('Enter')
  await expect(guide).toHaveCount(0, { timeout: 2_000 })
  await expect(page.getByTestId('banner-name')).toBeVisible()
  expect(row).toContain((await page.getByTestId('banner-name').textContent()) ?? 'x')
  await playing(page)
  expect(real(errors)).toEqual([])
})

test('OK brings the playback bar; pause 22 seconds, resume behind live, Back goes live', async ({ page }) => {
  test.setTimeout(90_000)
  const errors = watch(page)
  await open(page, 'channel=2001')
  await playing(page)
  await page.keyboard.press('Enter')
  const bar = page.getByTestId('live-bar')
  await expect(bar).toBeVisible()
  await expect(page.locator('[data-testid="live-bar"] [data-focused]')).toHaveAttribute('aria-label', 'Pause', { timeout: 2_000 })
  await page.screenshot({ path: `${SHOTS}bar-live.png` })
  // OK on Pause.
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-testid="live-bar"] [data-focused]')).toHaveAttribute('aria-label', 'Play')
  await page.waitForTimeout(22_000)
  // Still there while paused.
  await expect(bar).toBeVisible()
  await expect(page.getByTestId('bar-behind')).toHaveText(/−0:2\d/)
  await page.screenshot({ path: `${SHOTS}bar-paused.png` })
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-testid="live-bar"] [data-focused]')).toHaveAttribute('aria-label', 'Pause')
  await playing(page)
  await expect(page.getByTestId('bar-behind')).toBeVisible()
  await page.screenshot({ path: `${SHOTS}bar-behind.png` })
  expect(await streams(page)).toBeLessThanOrEqual(1)
  // It goes away by itself and stays away, behind live too.
  await expect(bar).toHaveCount(0, { timeout: 10_000 })
  await page.waitForTimeout(2_500)
  await expect(bar).toHaveCount(0)
  // Back with the bar up only puts it away; the next Back is to live, with the banner.
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('bar-behind')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(bar).toHaveCount(0)
  await expect(page.getByTestId('live-banner')).toHaveCount(0)
  await page.waitForTimeout(500) // a Back counts once the screen shows what the one before it did
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('live-banner')).toBeVisible()
  await playing(page)
  expect(real(errors)).toEqual([])
})

test('a programme from catch-up plays with the seek bar; Right and Left skip 30 seconds', async ({ page }) => {
  test.setTimeout(60_000)
  const errors = watch(page)
  await open(page, 'channel=2001&ago=40')
  await playing(page)
  const bar = page.getByTestId('live-bar')
  // It went away by itself; OK brings it back, with the place in that programme (it began 40 minutes ago or more).
  await expect(bar).toHaveCount(0, { timeout: 10_000 })
  await page.waitForTimeout(2_500)
  await expect(bar).toHaveCount(0)
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('bar-behind')).toHaveText(/−(\d+:)?\d\d:\d\d/)
  await page.screenshot({ path: `${SHOTS}replay.png` })
  const time = () => page.evaluate(() => (document.querySelector('[data-testid="live-video"] video') as HTMLVideoElement).currentTime)
  const before = await time()
  // On Play, Right goes 30 seconds on and Left 30 seconds back.
  await page.keyboard.press('ArrowRight')
  await expect.poll(time, { timeout: 10_000 }).toBeGreaterThan(before + 20)
  const after = await time()
  await page.keyboard.press('ArrowLeft')
  await expect.poll(time, { timeout: 10_000 }).toBeLessThan(after - 20)
  await playing(page)
  expect(await streams(page)).toBeLessThanOrEqual(1)
  expect(real(errors)).toEqual([])
})

test('2007 shows the spinner while it retries, and its problem in plain words after the retries', async ({ page }) => {
  // As on Android: every attempt asks 13 times in about 10 s with the spinner up (Playback.player's loader
  // policy, Engine.LoadRetry), then LiveSession.retry() waits 0.9 s, 1.8 s, ... and the seventh failed attempt
  // says the channel is down: about 90 s (the reference emulator showed no message at 55 s).
  test.setTimeout(180_000)
  const errors = watch(page)
  await open(page, 'channel=2007')
  await expect(page.getByTestId('spinner')).toBeVisible({ timeout: 5_000 })
  await page.waitForTimeout(45_000)
  await expect(page.getByTestId('live-problem')).toHaveCount(0)
  await expect(page.getByTestId('live-problem')).toHaveText(/isn.t working/, { timeout: 90_000 })
  await page.screenshot({ path: `${SHOTS}2007.png` })
  expect(real(errors)).toEqual([])
})

test('settings and info panels on the right, Back closes them one level at a time', async ({ page }) => {
  const errors = watch(page)
  await open(page, 'channel=2001')
  await playing(page)
  // Menu (m on the keyboard).
  await page.keyboard.press('m')
  const settings = page.getByTestId('live-settings')
  await expect(settings).toBeVisible()
  await page.waitForTimeout(400)
  await expect(page.locator('[data-testid="live-settings"] [data-focused]')).toHaveCount(1)
  const b = await box(page, 'live-settings')
  // floatingPanel(360.dp): 720 px wide, 28 dp (56 px) from the right edge.
  expect(Math.round(b.width)).toBe(720)
  expect(Math.round(1920 - b.x - b.width)).toBe(56)
  await page.screenshot({ path: `${SHOTS}settings.png` })
  // Picture size opens its list; Back goes back to the main page, then closes.
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}settings-size.png` })
  await page.keyboard.press('Escape')
  await expect(settings).toBeVisible()
  // A Back counts once the screen shows what the one before it did (kit/BackGuard.ts).
  await page.waitForTimeout(300)
  await page.keyboard.press('Escape')
  await expect(settings).toHaveCount(0)
  // Info (i): what is on and the stream.
  await page.keyboard.press('i')
  await expect(page.getByTestId('live-info')).toBeVisible()
  await expect(page.getByTestId('info-line').first()).toBeVisible({ timeout: 5_000 })
  await page.waitForTimeout(1500)
  await page.screenshot({ path: `${SHOTS}info.png` })
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('live-info')).toHaveCount(0)
  expect(real(errors)).toEqual([])
})

test('the guide: another day with the arrows and OK only, and with a click', async ({ page }) => {
  const errors = watch(page)
  await open(page, 'channel=2001&guide=full')
  await playing(page)
  await page.keyboard.press('ArrowRight')
  const guide = page.getByTestId('timeline')
  const strip = page.getByTestId('day-strip')
  const day = strip.locator('[data-on]')
  await expect(guide).toBeVisible()
  await expect(day).toHaveText('Today')
  await expect(strip).not.toHaveAttribute('data-focused')
  // OK held goes to the days and leaves the programme alone.
  await page.keyboard.down('Enter')
  await expect(strip).toHaveAttribute('data-focused', 'true')
  await page.keyboard.up('Enter')
  await page.screenshot({ path: `${SHOTS}guide-days.png` })
  await page.keyboard.press('ArrowRight')
  await expect(day).toHaveText('Tomorrow')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await expect(day).toHaveText('Yesterday')
  // OK goes back to the channels, on that day; Back there closes the guide.
  await page.keyboard.press('Enter')
  await expect(strip).not.toHaveAttribute('data-focused')
  await expect(guide).toBeVisible()
  await expect(day).toHaveText('Yesterday')
  // Signal One is the last channel: Down goes on to the days, Up returns.
  await page.keyboard.press('ArrowDown')
  await expect(strip).toHaveAttribute('data-focused', 'true')
  await page.keyboard.press('ArrowUp')
  await expect(strip).not.toHaveAttribute('data-focused')
  await strip.getByText('Tomorrow').click()
  await expect(day).toHaveText('Tomorrow')
  await page.keyboard.press('Escape')
  await expect(guide).toHaveCount(0, { timeout: 2_000 })
  expect(real(errors)).toEqual([])
})

test('the guide: another list of channels with the arrows and OK only, and with a click', async ({ page }) => {
  const errors = watch(page)
  await open(page, 'channel=2001&guide=full')
  await playing(page)
  await page.keyboard.press('ArrowRight')
  const guide = page.getByTestId('timeline')
  const days = page.getByTestId('day-strip')
  const strip = page.getByTestId('list-strip')
  const list = strip.locator('[data-on]')
  await expect(guide).toBeVisible()
  // Only there with the remote on the strips: the grid keeps the room.
  await expect(strip).toHaveCount(0)
  // Down on the last channel: the days, and Down again the lists.
  await page.keyboard.press('ArrowDown')
  await expect(days).toHaveAttribute('data-focused', 'true')
  const names = await strip.locator('span').allTextContents()
  expect(names.length).toBeGreaterThan(1)
  const at = names.indexOf((await list.textContent()) ?? '')
  await page.keyboard.press('ArrowDown')
  await expect(strip).toHaveAttribute('data-focused', 'true')
  await expect(days).not.toHaveAttribute('data-focused')
  await page.waitForTimeout(800)
  await page.screenshot({ path: `${SHOTS}guide-lists.png` })
  const step = at + 1 < names.length ? 1 : -1
  await page.keyboard.press(step === 1 ? 'ArrowRight' : 'ArrowLeft')
  await expect(list).toHaveText(names[at + step]!)
  await page.waitForTimeout(800)
  await page.screenshot({ path: `${SHOTS}guide-other-list.png` })
  // Up is the days again; OK goes back to the channels.
  await page.keyboard.press('ArrowUp')
  await expect(days).toHaveAttribute('data-focused', 'true')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(strip).toHaveCount(0)
  await expect(page.getByTestId('guide-list')).toHaveText(names[at + step]!)
  // The mouse: the name above the channels opens the lists.
  await page.getByTestId('guide-list').click()
  await strip.getByText(names[at]!, { exact: true }).click()
  await expect(list).toHaveText(names[at]!)
  // Back: to the channels first, then out of the guide.
  await page.keyboard.press('Escape')
  await expect(strip).toHaveCount(0)
  await expect(guide).toBeVisible()
  await page.waitForTimeout(300)
  await page.keyboard.press('Escape')
  await expect(guide).toHaveCount(0, { timeout: 2_000 })
  expect(real(errors)).toEqual([])
})

test('opened from the Live TV page with a panel: the guide or the channel list is open at once', async ({ page }) => {
  const errors = watch(page)
  await open(page, 'channel=2001&panel=guide')
  await expect(page.getByTestId('timeline')).toBeVisible({ timeout: 10_000 })
  await playing(page)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('timeline')).toHaveCount(0)
  // A fresh page: changing only the address's # part opens no new bench.
  await page.goto('about:blank')
  await open(page, 'channel=2003&panel=channels')
  await expect(page.getByTestId('live-channels')).toBeVisible({ timeout: 10_000 })
  await expect(page.locator('[data-testid="live-channels"] [data-focused][data-current="true"]')).toHaveCount(1, { timeout: 3_000 })
  expect(await streams(page)).toBeLessThanOrEqual(1)
  expect(real(errors)).toEqual([])
})

// The stand-in provider's race (tools/provider/serve.py): 2101 the broadcast, 2102 the data channel, 2103
// the track map, 2104 and up the drivers, 2126 and up the same broadcast with other commentary. Who drives
// where comes from e2e/race.ts.
test('the cameras of a race: in the order they drive, one press to a driver, Up and Down, Back to the broadcast', async ({ page }) => {
  test.setTimeout(60_000)
  const errors = watch(page)
  await raceOn(page)
  await open(page, 'channel=2101')
  await playing(page)
  // Said once: OK opens them.
  await expect(page.getByTestId('live-note')).toBeVisible()
  await page.keyboard.press('Enter')
  const panel = page.getByTestId('cameras-panel')
  await expect(panel).toBeVisible()
  await expect(panel).toContainText('Abu Dhabi Grand Prix')
  await expect(panel).toContainText('Lap 34')
  await expect(panel.getByTestId('circuit')).toBeVisible()
  // Five broadcasts, the track map and the times, 22 drivers.
  await expect(panel.locator('[data-testid^="feed-"]')).toHaveCount(5)
  await expect(panel.locator('[data-testid^="camera-"]')).toHaveCount(24)
  await expect(panel.locator('[data-testid^="feed-"][data-focused]')).toHaveCount(1)
  await page.waitForTimeout(1500)
  await page.screenshot({ path: `${SHOTS}cameras.png` })
  // Down past the broadcasts and the extras to whoever leads: OK shows the camera, the panel stays.
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown')
  await expect(page.getByTestId('camera-VER')).toHaveAttribute('data-focused', /.*/)
  await page.keyboard.press('Enter')
  await playing(page)
  await expect(panel).toBeVisible()
  expect(await streams(page)).toBe(1)
  // Next to them the second, one down the fourth.
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('camera-NOR')).toHaveAttribute('data-focused', /.*/)
  await page.keyboard.press('ArrowDown')
  await expect(page.getByTestId('camera-LEC')).toHaveAttribute('data-focused', /.*/)
  await page.waitForTimeout(600)
  await page.screenshot({ path: `${SHOTS}cameras-driver.png` })
  // Nothing picked for a while: it leaves by itself.
  await expect(panel).toHaveCount(0, { timeout: 8000 })
  // Down: another driver. The banner has the driver, not a channel number.
  await page.keyboard.press('ArrowDown')
  await expect(page.getByTestId('banner-name')).toHaveText('Hadjar')
  await expect(page.getByTestId('live-banner')).toContainText('P5 · 188 pts')
  await page.waitForTimeout(1500)
  await playing(page)
  await page.screenshot({ path: `${SHOTS}cameras-banner.png` })
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('live-bar')).toBeVisible()
  await expect(page.getByTestId('bar-title')).toHaveText('Hadjar')
  await page.waitForTimeout(1200)
  await page.screenshot({ path: `${SHOTS}cameras-bar.png` })
  await page.waitForTimeout(6500)
  // Back: the broadcast, in one press.
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('banner-name')).toHaveText(/F1 TV PRO/i)
  await playing(page)
  expect(await streams(page)).toBe(1)
  expect(real(errors)).toEqual([])
})

test('the standings of a race, from the bar', async ({ page }) => {
  const errors = watch(page)
  await raceOn(page)
  await open(page, 'channel=2101')
  await playing(page)
  await expect(page.getByTestId('live-note')).toBeVisible()
  await expect(page.getByTestId('live-note')).toHaveCount(0, { timeout: 15_000 })
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('live-bar')).toBeVisible()
  const focused = page.locator('[data-testid="live-bar"] [data-focused]')
  await expect(focused).toHaveAttribute('aria-label', 'Pause')
  // The bar asks for the focus a moment after it opens; a remote is never that quick.
  await page.waitForTimeout(300)
  // Below the time line: TV guide, Channels, Search, Standings.
  await page.keyboard.press('ArrowDown')
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(1000)
  await expect(focused).toHaveAttribute('aria-label', 'Standings')
  await page.screenshot({ path: `${SHOTS}race-bar.png` })
  await page.keyboard.press('Enter')
  const panel = page.getByTestId('race-panel')
  await expect(panel).toBeVisible()
  await expect(panel.getByTestId('race-session')).toHaveText('RACE · LAP 34')
  await expect(panel.getByTestId('race-podium')).toContainText('Verstappen')
  await page.waitForTimeout(1500)
  await page.screenshot({ path: `${SHOTS}race-panel.png` })
  // Down reads on: the championships are below the order.
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('ArrowDown')
    await page.waitForTimeout(350)
  }
  await expect(panel).toContainText('McLaren')
  await page.screenshot({ path: `${SHOTS}race-panel-down.png` })
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  expect(real(errors)).toEqual([])
})

test('after a race: the gaps to the leader, and to the car ahead', async ({ page }) => {
  const errors = watch(page)
  await raceOn(page, true)
  await open(page, 'channel=2101')
  await playing(page)
  await expect(page.getByTestId('live-note')).toBeVisible()
  await expect(page.getByTestId('live-note')).toHaveCount(0, { timeout: 15_000 })
  await page.keyboard.press('Enter')
  const focused = page.locator('[data-testid="live-bar"] [data-focused]')
  await expect(focused).toHaveAttribute('aria-label', 'Pause')
  await page.waitForTimeout(300)
  await page.keyboard.press('ArrowDown')
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight')
  await expect(focused).toHaveAttribute('aria-label', 'Standings')
  await page.keyboard.press('Enter')
  const panel = page.getByTestId('race-panel')
  const on = panel.getByTestId('race-gaps').locator('[data-on]')
  await expect(on).toHaveText('To leader')
  await expect(panel.getByTestId('race-podium')).toContainText('+2.500')
  await page.waitForTimeout(1200)
  await page.screenshot({ path: `${SHOTS}race-gaps.png` })
  await page.keyboard.press('Enter')
  await expect(on).toHaveText('Interval')
  await expect(panel.getByTestId('race-podium')).not.toContainText('+2.500')
  await expect(panel.getByTestId('race-podium')).toContainText('+1.250')
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${SHOTS}race-interval.png` })
  await panel.getByTestId('race-gaps').getByText('To leader').click()
  await expect(on).toHaveText('To leader')
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  expect(real(errors)).toEqual([])
})

test('a camera opened on its own (from search) belongs to its race too', async ({ page }) => {
  const errors = watch(page)
  await raceOn(page)
  await open(page, 'channel=2104')
  await playing(page)
  await page.keyboard.press('ArrowDown')
  await expect(page.getByTestId('banner-name')).toHaveText('Hadjar')
  // Back: its broadcast, not out of the player.
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('banner-name')).toHaveText('F1 TV PRO')
  expect(real(errors)).toEqual([])
})

test('an ordinary channel has no cameras', async ({ page }) => {
  await open(page, 'channel=2001')
  await playing(page)
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('live-bar')).toBeVisible()
  await page.waitForTimeout(500)
  await expect(page.getByTestId('live-bar').getByText('Cameras')).toHaveCount(0)
})
