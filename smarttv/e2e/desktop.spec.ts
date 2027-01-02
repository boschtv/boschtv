import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { wakePointer } from './pointer-helpers'
import { shots } from './shots'

// The desktop app itself (platforms/desktop): Electron with the desktop build (`npm run build -- desktop`),
// against the demo provider on 8189, every call to it through the main process's relay. Skipped where the
// desktop app is not set up (`npm install` in platforms/desktop) or not built.

const SHOTS = shots('desktop')
const DIR = fileURLToPath(new URL('../platforms/desktop/', import.meta.url))
const BUILT = fileURLToPath(new URL('../dist/desktop/index.html', import.meta.url))
const ready = existsSync(join(DIR, 'node_modules', 'electron')) && existsSync(BUILT)

async function launch(): Promise<{ app: ElectronApplication; page: Page }> {
  const executablePath = createRequire(join(DIR, 'package.json'))('electron') as string
  const app = await electron.launch({
    executablePath,
    args: [DIR],
    env: { ...process.env, BOSCHTV_USER_DATA: mkdtempSync(join(tmpdir(), 'boschtv-desktop-')) },
    // English, as the browser tests: a film with English sound never looks for subtitles online then.
    locale: 'en-US',
  })
  const page = await app.firstWindow()
  // And should it look: no OpenSubtitles from a test (an answer, not a refusal, so it does not go round
  // through the relay either).
  await page.route(/opensubtitles/i, (route) => route.fulfill({ status: 503, body: '' }))
  await page.setViewportSize({ width: 1280, height: 720 })
  return { app, page }
}

/** Opens one of the benches (src/workbench.tsx) in the app's own page. */
async function bench(page: Page, name: string): Promise<void> {
  // Through a blank page: from the app's own page, a new #bench/… alone would not load it again.
  await page.goto('about:blank')
  await page.goto('boschtv://app/index.html#bench/' + name, { waitUntil: 'domcontentloaded' })
}

/** What the page gets for [address], asked through the relay of the main process (or directly). */
const ask = (page: Page, address: string, relay: boolean) =>
  page.evaluate(
    ([a, r]) =>
      fetch(r ? 'boschtv-relay://fetch/?url=' + encodeURIComponent(a) : a).then(
        (res) => 'status ' + res.status,
        (e: Error) => 'refused: ' + e.message,
      ),
    [address, relay] as const,
  )

test.describe('desktop app', () => {
  test.skip(!ready, 'the desktop app is not set up or not built')

  test('opens on Home with the provider\u2019s films, asked through the relay', async () => {
    test.setTimeout(90_000)
    const { app, page } = await launch()
    try {
      await bench(page, 'main')
      await expect(page.locator('[data-testid="home-rows"] [data-row]').first()).toBeVisible({ timeout: 45_000 })
      await expect(page.locator('[data-focused]')).toHaveCount(1, { timeout: 10_000 })
      await page.waitForTimeout(2000)
      await page.screenshot({ path: SHOTS + 'home.png' })
      // The demo provider sends no CORS headers, like a real one: the page may not read it directly, the
      // relay passes its answer on with them.
      expect(page.url()).toMatch(/^boschtv:\/\/app\//)
      const api = 'http://127.0.0.1:8189/player_api.php?username=demo&password=demo'
      expect(await ask(page, api, false)).toMatch(/^refused/)
      expect(await ask(page, api, true)).toBe('status 200')
      expect(await ask(page, 'http://127.0.0.1:1/x', true)).toBe('status 502')
    } finally {
      await app.close()
    }
  })

  test('the mouse: passing over lights up, a click opens, a swipe is one row; in a film it brings the controls and a click pauses', async () => {
    test.setTimeout(120_000)
    const { app, page } = await launch()
    const focusedKey = () => page.evaluate(() => document.querySelector('[data-focused]')?.getAttribute('data-key') ?? null)
    const heroKey = () => page.locator('[data-testid="hero-text"]').first().getAttribute('data-key')
    const focusedRow = () => page.evaluate(() => document.querySelector('[data-row]:has([data-focused])')?.getAttribute('data-testid') ?? null)
    try {
      await bench(page, 'main')
      await expect(page.locator('[data-testid="home-rows"] [data-row]').first()).toBeVisible({ timeout: 45_000 })
      await page.keyboard.press('ArrowDown')
      await expect.poll(focusedKey, { timeout: 10_000 }).not.toBe(null)
      await page.waitForTimeout(1000)
      const first = await focusedKey()
      const hero = await heroKey()
      // Over another tile of the row: it lights up, the selection and the big title stay.
      await wakePointer(page)
      const other = page.locator('[data-row]:has([data-focused]) [data-key]:not([data-focused])').nth(1)
      const box = (await other.boundingBox())!
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 })
      await expect(other).toHaveAttribute('data-hover', '')
      await page.waitForTimeout(600)
      expect(await focusedKey()).toBe(first)
      expect(await heroKey()).toBe(hero)
      await page.screenshot({ path: SHOTS + 'mouse-hover.png' })
      // One swipe of a trackpad, with its run-out: one row down, however far it goes.
      const row = await focusedRow()
      const swipe = [4, 12, 30, 60, 80, 70]
      for (let s = 50; s > 1; s *= 0.88) swipe.push(Math.round(s))
      for (const d of swipe) {
        await page.mouse.wheel(0, d)
        await page.waitForTimeout(12)
      }
      await page.waitForTimeout(800)
      const rows = await page.locator('[data-testid="home-rows"] [data-row]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')))
      expect(rows.indexOf(await focusedRow())).toBe(rows.indexOf(row) + 1)
      // The arrow at the end of a row: one tile along for each click, as the arrow keys.
      const rowKeys = () => page.locator('[data-row]:has([data-focused]) [data-key]').evaluateAll((els) => els.map((el) => el.getAttribute('data-key')))
      const along = await rowKeys()
      const at = along.indexOf(await focusedKey())
      await wakePointer(page)
      const sel = (await page.locator('[data-focused]').boundingBox())!
      await page.mouse.move(sel.x + sel.width / 2, sel.y + sel.height / 2, { steps: 4 })
      const arrow = page.locator('[data-row]:has([data-focused]) [data-arrow="on"]')
      await arrow.click()
      await expect.poll(focusedKey).toBe(along[at + 1])
      await arrow.click()
      await expect.poll(focusedKey).toBe(along[at + 2])
      await page.locator('[data-row]:has([data-focused]) [data-arrow="back"]').click()
      await expect.poll(focusedKey).toBe(along[at + 1])
      // A click on a tile opens it at once.
      await page.mouse.move(box.x + 30, box.y + 30, { steps: 3 })
      const tile = page.locator('[data-row]:has([data-focused]) [data-key]').nth(1)
      await wakePointer(page)
      await tile.click()
      await expect(page.locator('[data-testid="layer"][data-layer="detail"]')).toHaveCount(1, { timeout: 10_000 })

      // A film: the mouse brings the controls, a click on the picture pauses and plays.
      await bench(page, 'vod?name=Surround')
      const video = page.locator('video').first()
      await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 45_000 }).toBeGreaterThan(1)
      await expect(page.locator('[data-testid="vod-controls"]')).toBeHidden({ timeout: 15_000 })
      await page.mouse.move(400, 300)
      await page.mouse.move(640, 330, { steps: 5 })
      await expect(page.locator('[data-testid="vod-controls"]')).toBeVisible()
      await page.mouse.click(640, 330)
      await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true)
      await page.screenshot({ path: SHOTS + 'mouse-paused.png' })
      await page.mouse.click(640, 330)
      await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(false)
    } finally {
      await app.close()
    }
  })

  test('plays a film with Dolby sound through ffmpeg: its sound, both sound tracks, exact seeks', async () => {
    test.setTimeout(120_000)
    const { app, page } = await launch()
    try {
      // The player lab with the platform's engine; "Surround test" (tools/provider/serve.py) has an E-AC-3 5.1 and
      // an AC-3 track, neither of which Chromium plays itself. Through the provider's redirect, as the catalog.
      await page.goto('about:blank')
      await page.goto('boschtv://app/index.html#player-lab', { waitUntil: 'domcontentloaded' })
      await expect(page.getByTestId('lab-state')).toHaveText('idle', { timeout: 30_000 })
      await wakePointer(page)
      const num = async (id: string) => Number(await page.getByTestId(id).textContent())
      const button = (label: string | RegExp) => page.locator('[data-testid^="lab-btn-"]', { hasText: label })
      await page.getByTestId('lab-url').fill('http://127.0.0.1:8189/movie/demo/demo/1098.mkv')
      await button('Open').click()
      await expect(page.getByTestId('lab-state')).toHaveText('ready', { timeout: 30_000 })
      await expect.poll(() => num('lab-position'), { timeout: 20_000 }).toBeGreaterThan(1500)
      const video = page.locator('video').first()
      const sound = () => video.evaluate((v: HTMLVideoElement & { webkitAudioDecodedByteCount?: number }) => v.webkitAudioDecodedByteCount ?? 0)
      // Sound is decoded (Chromium decodes none of the file's own), the film has its full length.
      await expect.poll(sound, { timeout: 10_000 }).toBeGreaterThan(0)
      expect(await num('lab-duration')).toBe(120_000)
      // The file's own weight, which names its version.
      await expect(page.getByTestId('lab-format')).toHaveText(/^1280×720 .*h264 \d+ kbps$/)
      expect(await video.evaluate((v: HTMLVideoElement) => v.src)).toMatch(/^blob:/)
      // Both tracks, in their languages, the file's default playing; the other one plays from where it was.
      await expect(page.getByTestId('lab-audio')).toContainText(/^eng.*selected \| dut/)
      const before = await num('lab-position')
      await button('Sound').click()
      await expect(page.getByTestId('lab-audio')).toContainText(/^eng[^|]*\| dut.*selected$/)
      await expect(page.getByTestId('lab-state')).toHaveText('ready', { timeout: 20_000 })
      await expect.poll(() => num('lab-position'), { timeout: 20_000 }).toBeGreaterThan(before + 1000)
      expect(await num('lab-position')).toBeLessThan(before + 8000)
      // A seek past what is loaded lands where it was asked (not on the keyframe before it), and plays on.
      await page.getByTestId('lab-seek').fill('83300')
      await button('Seek to').click()
      await expect(page.getByTestId('lab-state')).toHaveText('ready', { timeout: 20_000 })
      expect(await num('lab-position')).toBeGreaterThanOrEqual(83_300)
      expect(await num('lab-position')).toBeLessThan(85_000)
      await expect.poll(() => num('lab-position'), { timeout: 20_000 }).toBeGreaterThan(84_500)
      await expect.poll(sound, { timeout: 10_000 }).toBeGreaterThan(0)
      // The file's own subtitles (a line every 5 seconds that names its second): chosen here, right after that seek.
      await expect(page.getByTestId('lab-text')).toContainText(/^eng[^|]*\| dut/)
      await button('Subtitles').click()
      const cue = async () => {
        const at = await num('lab-position')
        const said = /English\D*(\d+)/.exec((await page.getByTestId('subtitles').allTextContents()).join(' '))
        return said === null ? null : at - Number(said[1]) * 1000
      }
      await expect.poll(cue, { timeout: 15_000 }).not.toBeNull()
      const late = await cue()
      if (late !== null) expect(late).toBeGreaterThan(-400)
      if (late !== null) expect(late).toBeLessThan(4600)
      // Back into what is loaded: the element's own seek.
      await page.getByTestId('lab-seek').fill('84000')
      await button('Seek to').click()
      await expect(page.getByTestId('lab-state')).toHaveText('ready', { timeout: 10_000 })
      expect(await num('lab-position')).toBeGreaterThanOrEqual(84_000)
      await page.screenshot({ path: SHOTS + 'dolby.png' })
      await expect(page.getByTestId('lab-error')).toHaveText('none')
    } finally {
      await app.close()
    }
  })

  test('a live channel with Dolby sound plays again through ffmpeg, which stops with the player', async () => {
    test.setTimeout(90_000)
    const { app, page } = await launch()
    // The app's own ffmpeg (not the test provider's) reading this channel.
    const converting = () => execFileSync('ps', ['-axo', 'command']).toString().split('\n').filter((l) => l.indexOf('ffmpeg-static') >= 0 && l.indexOf('dolby-live') >= 0).length
    try {
      await page.goto('about:blank')
      await page.goto('boschtv://app/index.html#player-lab', { waitUntil: 'domcontentloaded' })
      await expect(page.getByTestId('lab-state')).toHaveText('idle', { timeout: 30_000 })
      await wakePointer(page)
      const button = (label: string | RegExp) => page.locator('[data-testid^="lab-btn-"]', { hasText: label })
      // E-AC-3 5.1 in a live MPEG-TS stream: mpegts.js cannot add it, the engine opens the channel again
      // through the transcoder, sound as AAC.
      await page.getByTestId('lab-url').fill('http://127.0.0.1:8189/testmedia/dolby-live.ts')
      await button('Live: off').click()
      await button('Open').click()
      await expect(page.getByTestId('lab-state')).toHaveText('ready', { timeout: 30_000 })
      const video = page.locator('video').first()
      await expect.poll(() => video.evaluate((v: HTMLVideoElement & { webkitAudioDecodedByteCount?: number }) => v.webkitAudioDecodedByteCount ?? 0), { timeout: 15_000 }).toBeGreaterThan(0)
      await expect(page.getByTestId('lab-audio')).toContainText('mp4a.40.2')
      await expect(page.getByTestId('lab-error')).toHaveText('none')
      // One ffmpeg for the channel (the first attempt's connection is closed before it starts).
      await expect.poll(converting, { timeout: 5_000 }).toBe(1)
      await button('Stop').click()
      await expect.poll(converting, { timeout: 5_000 }).toBe(0)
    } finally {
      await app.close()
    }
  })

  test('a Dolby film from the catalog plays with its sound in the film player', async () => {
    test.setTimeout(120_000)
    const { app, page } = await launch()
    try {
      await bench(page, 'vod?name=Surround')
      const video = page.locator('video').first()
      await expect(video).toBeAttached({ timeout: 45_000 })
      await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 30_000 }).toBeGreaterThan(3)
      expect(await video.evaluate((v: HTMLVideoElement & { webkitAudioDecodedByteCount?: number }) => v.webkitAudioDecodedByteCount ?? 0)).toBeGreaterThan(0)
      // The two sound tracks in the player's "Subtitles and audio" panel, as on Google TV.
      await page.keyboard.press('Enter')
      await page.waitForTimeout(800)
      await page.screenshot({ path: SHOTS + 'dolby-player.png' })
      await wakePointer(page)
      await page.getByLabel('Subtitles and audio').first().click()
      await page.waitForTimeout(1200)
      await page.screenshot({ path: SHOTS + 'dolby-panel.png' })
      await expect(page.getByText('English', { exact: true }).first()).toBeVisible()
      await page.getByText('Dutch', { exact: true }).first().click()
      await expect(page.getByTestId('subtitles').first()).toContainText('Nederlands', { timeout: 15_000 })
      await page.screenshot({ path: SHOTS + 'dolby-subtitles.png' })
    } finally {
      await app.close()
    }
  })

  test('the Version panel has the playing file’s own Mbps', async () => {
    test.setTimeout(90_000)
    const { app, page } = await launch()
    try {
      await bench(page, 'vod?name=Surround&versions=1')
      const video = page.locator('video').first()
      await expect(video).toBeAttached({ timeout: 45_000 })
      await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 30_000 }).toBeGreaterThan(3)
      await page.keyboard.press('Enter')
      await page.waitForTimeout(800)
      await wakePointer(page)
      await page.getByLabel(/subtitles/i).first().click()
      await page.getByText('Version', { exact: true }).first().click()
      await page.waitForTimeout(600)
      await page.screenshot({ path: SHOTS + 'version-panel.png' })
      // The test film is 372 kbit/s; its provider says nothing about that.
      await expect(page.getByText('0.4 Mbps', { exact: false }).first()).toBeVisible()
    } finally {
      await app.close()
    }
  })

  test('plays a live channel through the relay, and lets go of it when the player closes', async () => {
    test.setTimeout(90_000)
    const { app, page } = await launch()
    try {
      // "Single Line" (2009) refuses a second connection while one is open, as a line for one stream does.
      await bench(page, 'live?channel=2009')
      const video = page.locator('video').first()
      const at = () => video.evaluate((v: HTMLVideoElement) => v.currentTime)
      await expect(video).toBeAttached({ timeout: 30_000 })
      // Plays: the position moves on.
      await expect.poll(at, { timeout: 30_000 }).toBeGreaterThan(2)
      await page.screenshot({ path: SHOTS + 'live.png' })
      // To the next channel and back: only plays again when the relay let go of the first connection.
      await page.keyboard.press('PageUp')
      await page.waitForTimeout(4000)
      await page.screenshot({ path: SHOTS + 'live-next.png' })
      await page.keyboard.press('PageDown')
      await page.waitForTimeout(1000)
      const back = await at()
      await expect.poll(at, { timeout: 30_000 }).toBeGreaterThan(back + 2)
      await expect(page.getByText('Single Line').first()).toBeAttached()
    } finally {
      await app.close()
    }
  })
})
