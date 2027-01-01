import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { devices, expect, test, type Page } from '@playwright/test'
import { deflateSync } from 'node:zlib'
import { shots } from './shots'

// What can be done with a title on the phone besides opening it: its menu, taking it out of Continue watching, the
// way its page grows out of its poster, and which of its files to download.

const BUILT = existsSync(fileURLToPath(new URL('../dist/phone/index.html', import.meta.url)))
const { defaultBrowserType: _webkit, ...iphone } = devices['iPhone 14']
test.use({ ...iphone, baseURL: `http://127.0.0.1:${Number(process.env.PHONE_PORT ?? 5196)}`, locale: 'en-US' })
const SHOTS = shots('phone-titles')

/** A PNG of one colour, 30 by 20. */
function png(r: number, g: number, b: number): Buffer {
  const part = (name: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(name), data])
    let c = 0xffffffff
    for (const x of body) {
      c ^= x
      for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1
    }
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE((c ^ 0xffffffff) >>> 0, body.length + 4)
    return out
  }
  const head = Buffer.from([0, 0, 0, 30, 0, 0, 0, 20, 8, 2, 0, 0, 0])
  const rows = Buffer.concat(Array.from({ length: 20 }, () => Buffer.concat([Buffer.from([0]), ...Array.from({ length: 30 }, () => Buffer.from([r, g, b]))])))
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', deflateSync(rows)), part('IEND', Buffer.alloc(0))])
}

async function logIn(page: Page): Promise<void> {
  await page.route(/opensubtitles/i, (route) => route.fulfill({ status: 503, body: '' }))
  await page.goto('/')
  await page.getByTestId('login-server').fill('http://127.0.0.1:8189')
  await page.getByTestId('login-username').fill('demo')
  await page.getByTestId('login-password').fill('demo')
  await page.getByTestId('login-submit').tap()
  await page.getByRole('button', { name: 'Continue' }).tap()
  await expect(page.locator('nav')).toBeVisible({ timeout: 60_000 })
}

/** Holds a finger on [selector] for as long as a menu takes. */
async function hold(page: Page, selector: string): Promise<void> {
  const at = page.locator(selector).first()
  await at.scrollIntoViewIfNeeded()
  await page.waitForTimeout(300)
  const send = (type: string) => at.evaluate((el, type) => {
    const r = el.getBoundingClientRect()
    el.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: r.left + 30, clientY: r.top + 30, pointerId: 1, isPrimary: true }))
  }, type)
  await send('pointerdown')
  await page.waitForTimeout(650)
  await send('pointerup')
}

test.describe('phone titles', () => {
  test.skip(!BUILT, 'npm run build -- phone')

  test('a page grows out of its poster and goes back into it', async ({ page }) => {
    await logIn(page)
    const poster = page.locator('[data-tab="home"] button[data-key]:not([data-tile] *)').first()
    await expect(poster).toBeVisible({ timeout: 20_000 })
    await poster.scrollIntoViewIfNeeded()
    await page.waitForTimeout(500)
    const box = (await poster.boundingBox())!
    // Slowed down, to see it halfway.
    await page.evaluate(() => {
      const real = Element.prototype.animate
      Element.prototype.animate = function (frames, how) {
        return real.call(this, frames, typeof how === 'object' ? { ...how, duration: Number(how.duration) * 5 } : how)
      }
    })
    await poster.tap()
    const detail = page.locator('[data-page="detail"]')
    await expect(detail).toHaveAttribute('data-grows', '')
    const early = (await detail.boundingBox())!
    expect(early.width).toBeLessThan(page.viewportSize()!.width)
    expect(early.x).toBeGreaterThan(0)
    expect(early.x).toBeLessThanOrEqual(box.x + 1)
    await page.screenshot({ path: SHOTS + 'grow-1.png' })
    await page.waitForTimeout(300)
    await page.screenshot({ path: SHOTS + 'grow-2.png' })
    await expect.poll(async () => (await detail.boundingBox())!.width, { timeout: 5000 }).toBe(page.viewportSize()!.width)
    await page.waitForTimeout(1500)
    await page.screenshot({ path: SHOTS + 'grown.png' })
    await page.goBack()
    await page.waitForTimeout(250)
    await page.screenshot({ path: SHOTS + 'shrink.png' })
    await expect(page.locator('[data-grows]')).toHaveCount(0, { timeout: 5000 })
    await expect(detail).toHaveCount(0)
  })

  test('a title’s page takes the colour of its picture, as on the TV', async ({ page }) => {
    // Only what the colour is read from (readPixels asks for the plain file).
    await page.route(/image\.tmdb\.org.*[?&]plain/, (route) => route.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: png(200, 40, 30) }))
    await logIn(page)
    await page.getByRole('button', { name: 'Search' }).tap()
    await page.locator('[data-tab="search"] input').fill('sintel')
    await page.locator('[data-tab="search"]').getByRole('button', { name: 'Sintel' }).first().tap()
    const detail = page.locator('[data-page="detail"]')
    const colour = () => detail.evaluate((el) => (getComputedStyle(el).backgroundColor.match(/\d+/g) ?? []).slice(0, 3).map(Number))
    // Red, and dark enough for white text.
    await expect.poll(async () => { const [r, g, b] = await colour(); return r! > 30 && r! < 60 && g! < 20 && b! < 20 }).toBe(true)
    // The film small at the top runs into the same colour.
    await detail.getByRole('button', { name: 'Play', exact: true }).tap()
    await page.getByTestId('phone-small').evaluate((b: HTMLElement) => b.click())
    await expect(page.locator('.phone-player-small')).toBeVisible()
    await expect.poll(() => page.evaluate(() => {
      const of = (what: string) => getComputedStyle(document.querySelector(what)!).backgroundColor
      return of('.phone-player-small') === of('[data-page="detail"]') && of('[data-page="detail"]') !== 'rgb(10, 13, 34)'
    })).toBe(true)
  })

  test('holding a poster opens its menu; the dots of Continue watching take a title out', async ({ page }) => {
    test.setTimeout(90_000)
    await logIn(page)
    const posters = '[data-tab="home"] button[data-key]:not([data-tile] *)'
    await expect(page.locator(posters).first()).toBeVisible({ timeout: 20_000 })
    await hold(page, posters)
    const sheet = page.getByRole('dialog')
    await expect(sheet).toBeVisible()
    await sheet.getByRole('button', { name: 'My List' }).tap()
    await expect(sheet.getByRole('button', { name: 'My List' })).toHaveAttribute('aria-pressed', 'true')
    await expect(sheet.getByTestId('remove-continue')).toHaveCount(0)
    await page.waitForTimeout(300)
    await page.screenshot({ path: SHOTS + 'menu.png' })
    await page.goBack()
    await expect(sheet).toHaveCount(0)
    await expect(page.locator('[data-page]')).toHaveCount(0)

    // Watched for a while: it is in Continue watching.
    await page.getByRole('button', { name: 'Search' }).tap()
    await page.locator('[data-tab="search"] input').fill('sintel')
    await page.locator('[data-tab="search"]').getByRole('button', { name: 'Sintel' }).first().tap()
    await page.locator('[data-page="detail"]').getByRole('button', { name: 'Play', exact: true }).tap()
    const video = page.locator('.phone-player video')
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 30_000 }).toBeGreaterThan(0.5)
    await video.evaluate((v: HTMLVideoElement) => void (v.currentTime = 200))
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 30_000 }).toBeGreaterThan(201)
    await page.goBack()
    await expect(page.locator('.phone-player')).toBeHidden()
    await page.goBack()
    await page.getByRole('button', { name: 'Home' }).tap()
    const dots = page.locator('[data-tab="home"]').getByTestId('tile-more')
    await expect(dots).toHaveCount(1, { timeout: 15_000 })
    await page.waitForTimeout(400)
    await page.screenshot({ path: SHOTS + 'continue.png' })
    await dots.tap()
    await page.waitForTimeout(400)
    await page.screenshot({ path: SHOTS + 'continue-menu.png' })
    await page.getByTestId('remove-continue').tap()
    await expect(dots).toHaveCount(0)
    await expect(sheet).toHaveCount(0)
    await page.reload()
    await expect(page.locator(posters).first()).toBeVisible({ timeout: 30_000 })
    await expect(dots).toHaveCount(0)
  })

  test('a series is ticked off from its menu, and its page knows', async ({ page }) => {
    await logIn(page)
    await page.getByRole('button', { name: 'Search' }).tap()
    await page.locator('[data-tab="search"] input').fill('pioneer')
    const found = page.locator('[data-tab="search"]').getByRole('button', { name: 'Pioneer One' }).first()
    await expect(found).toBeVisible({ timeout: 20_000 })
    await page.waitForTimeout(800) // the results settle while the last letters are searched
    await hold(page, '[data-tab="search"] button[data-key^="s:"]')
    await page.getByTestId('mark-watched').tap()
    const season = page.getByTestId('watched-1')
    await expect(season).toHaveAttribute('aria-pressed', 'false', { timeout: 20_000 })
    await season.tap()
    await expect(season).toHaveAttribute('aria-pressed', 'true')
    await page.waitForTimeout(400)
    await page.screenshot({ path: SHOTS + 'watched-sheet.png' })
    await page.goBack()
    await expect(season).toHaveCount(0)

    await found.tap()
    const button = page.locator('[data-page="detail"]').getByRole('button', { name: 'Mark as watched' })
    await expect(button).toHaveAttribute('aria-pressed', 'true', { timeout: 20_000 })
    await page.waitForTimeout(600)
    await page.screenshot({ path: SHOTS + 'watched-page.png' })
    // And back again, from the page itself.
    await button.tap()
    await season.tap()
    await expect(season).toHaveAttribute('aria-pressed', 'false')
    await page.goBack()
    await expect(button).toHaveAttribute('aria-pressed', 'false')
  })

  test('an episode whose photo does not load shows the series’ picture, then TMDB’s photo of it', async ({ page }) => {
    // The provider links to photos that are not there; one episode's photo is fine.
    const own = 'https://photos.test/fine.jpg'
    await page.route(/photos\.test\/gone/, (route) => route.fulfill({ status: 404, body: '' }))
    await page.route(/photos\.test\/fine/, (route) => route.fulfill({ contentType: 'image/png', body: png(20, 160, 60) }))
    await page.route(/image\.tmdb\.org/, (route) => route.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: png(200, 40, 30) }))
    let seasons = 0
    await page.route(/api\.themoviedb\.org.*\/season\//, (route) => {
      seasons++
      return route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { episodes: [1, 2, 3, 4, 5, 6].map((n) => ({ episode_number: n, name: 'E' + n, overview: 'o', still_path: `/still${n}.jpg` })) } })
    })
    await page.route(/get_series_info/, async (route) => {
      const answer = await route.fetch()
      const json = (await answer.json()) as { episodes: Record<string, Array<{ info: Record<string, unknown> }>> }
      Object.values(json.episodes).forEach((list) => list.forEach((e, i) => (e.info.movie_image = i === 1 ? own : `https://photos.test/gone${i}.jpg`)))
      await route.fulfill({ response: answer, json })
    })
    await logIn(page)
    await page.getByRole('button', { name: 'Search' }).tap()
    await page.locator('[data-tab="search"] input').fill('pioneer')
    await page.locator('[data-tab="search"]').getByRole('button', { name: 'Pioneer One' }).first().tap()
    const photos = page.locator('[data-page="detail"] li img')
    await expect(photos.nth(1)).toBeAttached({ timeout: 20_000 })
    // The pictures are replaced while the page settles: their rows stay.
    await page.locator('[data-page="detail"] li').first().scrollIntoViewIfNeeded()
    const first = () => photos.evaluateAll((all) => all.slice(0, 2).map((x) => ((x as HTMLImageElement).naturalWidth > 0 && getComputedStyle(x).visibility === 'visible' ? (x as HTMLImageElement).src : '')))
    await expect.poll(async () => (await first())[0], { timeout: 15_000 }).toContain('image.tmdb.org')
    expect((await first())[1]).toBe(own)
    await page.waitForTimeout(600)
    await page.screenshot({ path: SHOTS + 'episode-photos.png' })
    // Without a TMDB token (a build of your own) it stays the series' picture. With one: one request for the row.
    if (seasons > 0) {
      await expect.poll(async () => (await first())[0]).toContain('/still1.jpg')
      expect(seasons).toBeLessThanOrEqual(2)
    }
  })

  test('a title with several files asks which one to download', async ({ page }) => {
    const start = readFileSync(fileURLToPath(new URL('../tools/provider/.cache/subtitle-test.mkv', import.meta.url))).subarray(0, 256 * 1024)
    await page.addInitScript(() => {
      const items: Array<{ key: string; info: string; state: string; bytes: number; total: number }> = []
      Object.assign(window, {
        __items: items,
        Capacitor: {
          isNativePlatform: () => true,
          isPluginAvailable: (n: string) => n === 'BoschPlayer',
          addListener: () => undefined,
          nativePromise: async (_p: string, m: string, o: Record<string, unknown> = {}) => {
            if (m === 'downloads') return { items, free: 61e9, mobileData: false, held: false }
            if (m === 'download' && o.do === 'add') items.push({ key: String(o.key), info: String(o.info), state: 'waiting', bytes: 0, total: 0 })
            return {}
          },
        },
      })
    })
    // The provider has Sintel once more, sharper; its file tells its size and what is in it.
    await page.route(/get_vod_streams/, async (route) => {
      const answer = await route.fetch()
      const list = (await answer.json()) as Array<Record<string, unknown>>
      const film = list.find((x) => String(x.name).indexOf('Sintel') === 0)!
      await route.fulfill({ response: answer, json: list.concat([{ ...film, name: 'Sintel 4K', stream_id: 9001 }]) })
    })
    const asked: string[] = []
    await page.route(/\/movie\/demo\/|%2Fmovie%2Fdemo%2F/, async (route) => {
      const url = decodeURIComponent(route.request().url())
      asked.push((/(\d+)\.\w+$/.exec(url)?.[1] ?? '') + ' ' + route.request().headers().range)
      const all = url.indexOf('9001') > 0 ? 9_400_000_000 : 1_250_000_000
      await route.fulfill({ status: 206, headers: { 'content-range': `bytes 0-262143/${all}`, 'content-type': 'video/x-matroska', 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range' }, body: start })
    })
    await logIn(page)
    await page.getByRole('button', { name: 'Search' }).tap()
    await page.locator('[data-tab="search"] input').fill('sintel')
    await page.locator('[data-tab="search"]').getByRole('button', { name: 'Sintel' }).first().tap()
    await page.getByTestId('download-film').tap()
    const choices = page.getByTestId('download-choice')
    await expect(choices).toHaveCount(2)
    await expect(choices.filter({ hasText: '9.4 GB' })).toContainText('4K')
    const light = choices.filter({ hasText: '1.3 GB' })
    await expect(light).toContainText('Subtitles: English, Dutch')
    await page.waitForTimeout(300)
    await page.screenshot({ path: SHOTS + 'choose.png' })
    // One look at the start of each, no more.
    expect(asked.map((x) => x.split(' ')[1]), asked.join()).toHaveLength(2)
    expect(asked.every((x) => x.endsWith('bytes=0-262143'))).toBe(true)
    await light.tap()
    const kept = () => page.evaluate(() => (window as unknown as { __items: Array<{ key: string; info: string }> }).__items)
    await expect.poll(async () => (await kept()).length).toBe(1)
    const [one] = await kept()
    expect(one!.key).not.toContain('9001')
    expect((JSON.parse(one!.info) as { same: string[] }).same).toHaveLength(2)
  })

  for (const several of [false, true]) {
    test(several ? 'each version says how large it is, on the page and in the player' : 'a film with one version says how large it is before it plays', async ({ page }) => {
      await page.route(/get_vod_streams/, async (route) => {
        const answer = await route.fetch()
        const list = (await answer.json()) as Array<Record<string, unknown>>
        const film = list.find((x) => String(x.name).indexOf('Sintel') === 0)!
        await route.fulfill({ response: answer, json: several ? list.concat([{ ...film, name: 'Sintel 4K', stream_id: 9001 }]) : list })
      })
      // Sintel is 888 seconds long.
      await page.route(/get_vod_info/, async (route) => {
        const sharp = decodeURIComponent(route.request().url()).indexOf('9001') > 0
        await route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { info: { duration_secs: 888, bitrate: sharp ? 20000 : 5000 } } })
      })
      const opened: string[] = []
      page.on('request', (r) => {
        if (/\/movie\/demo\//.test(decodeURIComponent(r.url()))) opened.push(r.url())
      })
      await logIn(page)
      await page.getByRole('button', { name: 'Search' }).tap()
      await page.locator('[data-tab="search"] input').fill('sintel')
      await page.locator('[data-tab="search"]').getByRole('button', { name: 'Sintel' }).first().tap()
      const detail = page.locator('[data-page="detail"]')
      await expect(detail.getByTestId('detail-meta')).toContainText('± 555 MB')
      await page.waitForTimeout(700)
      await page.screenshot({ path: SHOTS + (several ? 'size-several.png' : 'size-one.png') })
      if (several) {
        await detail.getByRole('button', { name: 'Version', exact: true }).tap()
        await expect(page.getByRole('dialog')).toContainText('± 2.2 GB')
        await page.waitForTimeout(400)
        await page.screenshot({ path: SHOTS + 'size-page-list.png' })
        await page.goBack()
        await expect(page.getByRole('dialog')).toHaveCount(0)
      }
      // The file itself was not touched for it: that would take the provider's one connection.
      expect(opened).toEqual([])
      if (!several) return
      await detail.getByRole('button', { name: 'Play', exact: true }).tap()
      const video = page.locator('.phone-player video')
      await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 30_000 }).toBeGreaterThan(0.5)
      // The controls go by themselves; then a tap on the film brings them.
      const controls = page.getByTestId('phone-controls')
      await expect(controls).not.toHaveClass(/shown/, { timeout: 15_000 })
      const box = (await page.locator('.phone-player-box').boundingBox())!
      await page.touchscreen.tap(box.x + 24, box.y + box.height / 2)
      await expect(controls).toHaveClass(/shown/)
      // The whole screen: its versions are a button of their own.
      await page.getByTestId('action-versions').tap()
      const lines = page.getByTestId('option-version')
      await expect(lines).toHaveCount(2)
      await expect(lines.nth(0)).toContainText(/± 5\d\d MB/)
      await expect(lines.nth(1)).toContainText('± 2.2 GB')
      await page.waitForTimeout(400)
      await page.screenshot({ path: SHOTS + 'size-player.png' })
    })
  }
})
