import { spawnSync } from 'node:child_process'
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { wakePointer } from './pointer-helpers'

// Plays short sample files in the player lab of the built app (dist/web through `vite preview`, whose
// proxy fetches plain-HTTP addresses for the page, as a provider's would be).
//
// The samples are made with ffmpeg on the first run (test picture and tones, a few hundred kB) in a
// git-ignored cache, and served with Range support by a small server inside this test:
//   film.mp4      H.264 + two AAC sound tracks (English, Dutch) + an English subtitle track, 60 s
//   hls/index.m3u8  the same picture as HLS in 2 s pieces
//   film.ts       the same as one MPEG-TS file

const MEDIA = fileURLToPath(new URL('../node_modules/.cache/boschtv-player-media/', import.meta.url))
const PORT = 8197
const BASE = `http://127.0.0.1:${PORT}`
const SECONDS = 60

function ffmpeg(args: string[]): void {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { cwd: MEDIA })
  if (r.status !== 0) throw new Error('ffmpeg failed: ' + String(r.stderr))
}

/** The samples, made once. A version file makes a change here rebuild them. */
function makeMedia(): void {
  const VERSION = '2'
  const stamp = join(MEDIA, 'version')
  if (existsSync(stamp) && readFileSync(stamp, 'utf8') === VERSION) return
  mkdirSync(join(MEDIA, 'hls'), { recursive: true })
  writeFileSync(join(MEDIA, 'subs.srt'), '1\n00:00:01,000 --> 00:00:04,000\nHello <i>there</i>\n\n2\n00:00:05,000 --> 00:00:09,000\nSecond line\n')
  const picture = ['-f', 'lavfi', '-i', `testsrc2=size=640x360:rate=24:duration=${SECONDS}`]
  const toneEn = ['-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000:duration=${SECONDS}`]
  const toneNl = ['-f', 'lavfi', '-i', `sine=frequency=660:sample_rate=48000:duration=${SECONDS}`]
  const h264 = ['-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-g', '24', '-b:v', '400k']
  const aac = ['-c:a', 'aac', '-b:a', '64k', '-ac', '2']
  ffmpeg([
    ...picture, ...toneEn, ...toneNl, '-i', 'subs.srt',
    '-map', '0:v', '-map', '1:a', '-map', '2:a', '-map', '3:s',
    ...h264, ...aac, '-c:s', 'mov_text',
    '-metadata:s:a:0', 'language=eng', '-metadata:s:a:0', 'title=English',
    '-metadata:s:a:1', 'language=nld', '-metadata:s:a:1', 'title=Nederlands',
    '-metadata:s:s:0', 'language=eng',
    '-disposition:a:0', 'default', '-disposition:a:1', '0',
    '-movflags', '+faststart', 'film.mp4',
  ])
  ffmpeg([...picture, ...toneEn, '-map', '0:v', '-map', '1:a', ...h264, ...aac, '-f', 'hls', '-hls_time', '2', '-hls_playlist_type', 'vod', '-hls_segment_filename', 'hls/piece%03d.ts', 'hls/index.m3u8'])
  ffmpeg([...picture, ...toneEn, '-map', '0:v', '-map', '1:a', ...h264, ...aac, '-f', 'mpegts', 'film.ts'])
  writeFileSync(stamp, VERSION)
}

const TYPES: Record<string, string> = { '.mp4': 'video/mp4', '.ts': 'video/mp2t', '.m3u8': 'application/vnd.apple.mpegurl' }

/** Serves the samples with Range support, as a provider does (a 404 for anything else). */
function serve(): Server {
  return createServer((req, res) => {
    const path = normalize(decodeURIComponent((req.url ?? '/').split('?')[0]!)).replace(/^(\.\.[/\\])+/, '')
    const file = join(MEDIA, path)
    if (!file.startsWith(MEDIA) || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404)
      return res.end()
    }
    const size = statSync(file).size
    const type = TYPES[extname(file)] ?? 'application/octet-stream'
    const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? '')
    if (range) {
      const start = range[1] ? Number(range[1]) : 0
      const end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1
      res.writeHead(206, { 'content-type': type, 'content-length': end - start + 1, 'content-range': `bytes ${start}-${end}/${size}`, 'accept-ranges': 'bytes' })
      return createReadStream(file, { start, end }).pipe(res)
    }
    res.writeHead(200, { 'content-type': type, 'content-length': size, 'accept-ranges': 'bytes' })
    createReadStream(file).pipe(res)
  })
}

// Chrome lists a file's sound and picture tracks only with this switch, as TVs do by default.
test.use({ launchOptions: { args: ['--enable-blink-features=AudioVideoTracks', '--autoplay-policy=no-user-gesture-required'] } })
test.describe.configure({ timeout: 90_000 })

let server: Server | null = null

test.beforeAll(async () => {
  test.setTimeout(120_000)
  makeMedia()
  server = serve()
  await new Promise<void>((resolve, reject) => {
    server!.once('error', reject)
    server!.listen(PORT, '127.0.0.1', () => resolve())
  })
})

test.afterAll(async () => {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()))
})

const num = async (page: Page, id: string) => Number(await page.getByTestId(id).textContent())
const button = (page: Page, label: string | RegExp) => page.locator('[data-testid^="lab-btn-"]', { hasText: label })

async function open(page: Page, url: string): Promise<string[]> {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto('/#player-lab')
  await expect(page.getByTestId('lab-state')).toHaveText('idle')
  // This test presses the lab's buttons with the mouse.
  await wakePointer(page)
  await page.getByTestId('lab-url').fill(url)
  await button(page, 'Open').click()
  await expect(page.getByTestId('lab-state')).toHaveText('ready', { timeout: 30_000 })
  await expect.poll(() => num(page, 'lab-position'), { timeout: 20_000 }).toBeGreaterThan(1000)
  return errors
}

/** Pause holds the position; a seek lands where it was asked; playing goes on from there. */
async function pauseAndSeek(page: Page, to: number): Promise<void> {
  await button(page, /^Pause$/).click()
  await expect(page.getByTestId('lab-playing')).toHaveText('false')
  const held = await num(page, 'lab-position')
  await page.waitForTimeout(1200)
  expect(await num(page, 'lab-position')).toBe(held)

  await page.getByTestId('lab-seek').fill(String(to))
  await button(page, 'Seek to').click()
  await expect.poll(() => num(page, 'lab-position'), { timeout: 20_000 }).toBeGreaterThanOrEqual(to - 1000)
  expect(await num(page, 'lab-position')).toBeLessThan(to + 1500)
  await expect(page.getByTestId('lab-state')).toHaveText('ready', { timeout: 20_000 })
  await button(page, /^Play$/).click()
  await expect.poll(() => num(page, 'lab-position'), { timeout: 20_000 }).toBeGreaterThan(to + 800)
}

test('MP4: plays, pauses, seeks, lists and switches sound tracks, sits in the preview box', async ({ page }) => {
  const errors = await open(page, `${BASE}/film.mp4`)
  await expect(page.getByTestId('lab-frames')).not.toHaveText('0')
  expect(await num(page, 'lab-duration')).toBeGreaterThan((SECONDS - 1) * 1000)

  // Two sound tracks in their languages, the English one playing; the picture with its size.
  // (Chrome names MP4 tracks by their handler, not by the title the file gives them.)
  await expect(page.getByTestId('lab-audio')).toContainText(/^eng.* selected \| nld/)
  await expect(page.getByTestId('lab-videotracks')).toContainText('640×360 selected')
  await expect(page.getByTestId('lab-format')).toContainText('640×360')
  await button(page, 'Sound').click()
  await expect(page.getByTestId('lab-audio')).toContainText(/^eng[^|]*\| nld.*selected$/)
  // Frame callbacks measure the frame rate.
  await expect(page.getByTestId('lab-format')).toContainText('24 fps', { timeout: 10_000 })

  await pauseAndSeek(page, 30_000)

  // The preview rectangle: the picture moves into the box at the top right, the page stays on top.
  await button(page, 'Preview').click()
  const box = await page.getByTestId('lab-video').boundingBox()
  expect(box?.x).toBeGreaterThan(600)
  expect(Math.round(box?.width ?? 0)).toBe(1267)

  await expect(page.getByTestId('lab-error')).toHaveText('none')
  expect(errors).toEqual([])
})

test('HLS through hls.js: plays, pauses, seeks, lists the picture', async ({ page }) => {
  const errors = await open(page, `${BASE}/hls/index.m3u8`)
  await expect(page.getByTestId('lab-videotracks')).toContainText('640×360')
  await expect(page.getByTestId('lab-audio')).not.toHaveText('none')
  await pauseAndSeek(page, 40_000)
  await expect(page.getByTestId('lab-error')).toHaveText('none')
  expect(errors).toEqual([])
})

test('MPEG-TS through mpegts.js: plays, pauses, seeks, lists the tracks', async ({ page }) => {
  const errors = await open(page, `${BASE}/film.ts`)
  await expect(page.getByTestId('lab-videotracks')).toContainText(/avc1.*640×360 selected/)
  await expect(page.getByTestId('lab-audio')).toContainText(/mp4a.*2 ch selected/)
  await pauseAndSeek(page, 20_000)
  await expect(page.getByTestId('lab-error')).toHaveText('none')
  expect(errors).toEqual([])
})

test('a missing film is an error with its HTTP status', async ({ page }) => {
  await page.goto('/#player-lab')
  await page.getByTestId('lab-url').fill(`${BASE}/nothing/here.mp4`)
  await wakePointer(page)
  await button(page, 'Open').click()
  await expect(page.getByTestId('lab-state')).toHaveText('error', { timeout: 30_000 })
  await expect(page.getByTestId('lab-error')).toContainText('http 404')
})
