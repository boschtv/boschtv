import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { devices, expect, test, type Locator, type Page } from '@playwright/test'
import { shots } from './shots'

// The phone app (src/phone, `npm run build -- phone`) on an iPhone-sized screen with touch, against the demo
// provider on 8189. Its build is served on PHONE_PORT (playwright.config.ts). Skipped when it is not built.

const BUILT = existsSync(fileURLToPath(new URL('../dist/phone/index.html', import.meta.url)))
const PORT = Number(process.env.PHONE_PORT ?? 5196)
// Chrome with an iPhone's screen, touch and pixel density (the device's own browser is WebKit).
const { defaultBrowserType: _webkit, ...iphone } = devices['iPhone 14']

test.use({ ...iphone, baseURL: `http://127.0.0.1:${PORT}`, locale: 'en-US' })
const SHOTS = shots('phone')

async function logIn(page: Page): Promise<void> {
  // No OpenSubtitles from a test (an answer, not a refusal).
  await page.route(/opensubtitles/i, (route) => route.fulfill({ status: 503, body: '' }))
  await page.goto('/')
  await page.getByTestId('login-server').fill('http://127.0.0.1:8189')
  await page.getByTestId('login-username').fill('demo')
  await page.getByTestId('login-password').fill('demo')
  await page.getByTestId('login-submit').tap()
  await page.getByRole('button', { name: 'Continue' }).tap()
  await expect(page.locator('nav')).toBeVisible({ timeout: 120_000 })
}

/** The player layer over the screens: shown while a player is open. */
const player = (page: Page) => page.locator('.phone-player')

/** A finger over the screen, as the browser gets it from a real one. [held]: done before it lets go. */
async function swipe(page: Page, from: [number, number], to: [number, number], ms: number, held?: () => Promise<void>): Promise<void> {
  const cdp = await page.context().newCDPSession(page)
  const steps = 12
  const at = (i: number) => ({ x: from[0] + ((to[0] - from[0]) * i) / steps, y: from[1] + ((to[1] - from[1]) * i) / steps })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at(0)] })
  for (let i = 1; i <= steps; i++) {
    await page.waitForTimeout(ms / steps)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [at(i)] })
  }
  await held?.()
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await cdp.detach()
}

test.describe('phone app', () => {
  test.skip(!BUILT, 'the phone app is not built (npm run build -- phone)')

  test('finds a film, plays it over its page, and the phone\u2019s Back closes the player, then the page', async ({ page }) => {
    test.setTimeout(180_000)
    await logIn(page)
    const home = page.locator('[data-tab="home"]')
    await expect(home.getByRole('button', { name: 'Play' }).first()).toBeVisible()

    await page.getByRole('button', { name: 'Search' }).tap()
    const search = page.locator('[data-tab="search"]')
    await search.locator('input[type="search"]').fill('sintel')
    await search.getByRole('button', { name: 'Sintel' }).first().tap()

    const detail = page.locator('[data-page="detail"]')
    await expect(detail).toBeVisible()
    await expect(detail.getByRole('button', { name: 'Play', exact: true })).toBeVisible({ timeout: 20_000 })
    await detail.getByRole('button', { name: 'Play', exact: true }).tap()
    await expect(player(page)).toBeVisible()
    await expect(page.getByTestId('vod-player')).toBeVisible()
    // Play is the whole screen at once, never small first.
    await expect(page.locator('.phone-player-big')).toHaveCount(1)
    await page.getByTestId('phone-small').evaluate((b: HTMLElement) => b.click())
    await expect(page.locator('.phone-player-small')).toHaveCount(1)
    await expect(page.locator('body')).not.toHaveAttribute('data-film-moves')

    // Made small it plays at the top, where the title's picture was; the page's Play is its Pause.
    const video = page.locator('.phone-player video')
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 30_000 }).toBeGreaterThan(0.5)
    const viewport = page.viewportSize()!
    const box = (await page.locator('.phone-player').boundingBox())!
    expect(box.height).toBeLessThan(viewport.height / 2)
    await expect(detail.getByRole('button', { name: 'Pause', exact: true })).toBeInViewport()
    await expect(page.getByTestId('vod-controls')).toBeHidden()

    // The phone's controls follow the player's: they go by themselves while it plays; a tap on the film
    // brings them, a tap beside the buttons puts them away; neither pauses it. The play button does.
    const controls = page.getByTestId('phone-controls')
    const tapFilm = async () => {
      // Two taps at once at a side are a skip.
      await page.waitForTimeout(350)
      const b = (await page.locator('.phone-player-box').boundingBox())!
      await page.touchscreen.tap(b.x + 24, b.y + b.height / 2)
    }
    await expect(controls).not.toHaveClass(/shown/, { timeout: 15_000 })
    await tapFilm()
    await expect(controls).toHaveClass(/shown/)
    await tapFilm()
    await expect(controls).not.toHaveClass(/shown/)
    expect(await video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(false)
    await tapFilm()
    await page.getByTestId('phone-play').tap()
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true)
    // Paused, they stay; the page's Pause is Play again.
    await page.waitForTimeout(4000)
    await expect(controls).toHaveClass(/shown/)
    await expect(detail.getByRole('button', { name: 'Play', exact: true })).toBeVisible()

    // Its choices, small: a list of subjects, each its own sheet (here the speeds); the phone's Back closes
    // the sheet, not the film.
    await page.getByTestId('phone-options').tap()
    const menu = page.getByTestId('phone-options-sheet')
    await expect(menu).toBeVisible()
    await menu.getByTestId('menu-speed').tap()
    const speeds = page.getByTestId('phone-speed')
    await expect(speeds.getByRole('button', { name: 'Normal' })).toBeVisible()
    await expect(menu).toBeHidden()
    await page.goBack()
    await expect(speeds).toBeHidden()
    await expect(player(page)).toBeVisible()

    // Full screen: the same controls, larger, with a row of labelled buttons; each opens a panel over the
    // film that its cross or the phone's Back closes (not the film).
    if (!(await controls.getAttribute('class'))!.includes('shown')) await tapFilm()
    await page.getByTestId('phone-big').tap()
    await expect(page.locator('.phone-player-big')).toHaveCount(1)
    if (!(await controls.getAttribute('class'))!.includes('shown')) await tapFilm()
    await expect(page.getByTestId('phone-play')).toBeVisible()
    await expect(page.getByTestId('vod-controls')).toBeHidden()
    // Every button fits: none is cut off at the edge.
    const row = page.getByTestId('action-tracks').locator('..')
    expect(await row.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    // Two fingers apart fill the screen, together shows the whole film again.
    const pinch = (from: number, to: number) =>
      page.locator('.phone-player-box').evaluate((el, [a, b]) => {
        const touch = (d: number) => [-d, d].map((x, identifier) => new Touch({ identifier, target: el, clientX: 195 + x, clientY: 420 }))
        const send = (type: string, d: number) => el.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: touch(d) }))
        send('touchstart', a)
        send('touchmove', b)
        el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [] }))
      }, [from, to])
    await pinch(40, 90)
    await expect(page.locator('.phone-player-zoomed')).toHaveCount(1)
    expect(await video.evaluate((v) => getComputedStyle(v).objectFit)).toBe('cover')
    await pinch(90, 40)
    await expect(page.locator('.phone-player-zoomed')).toHaveCount(0)
    expect(await video.evaluate((v) => getComputedStyle(v).objectFit)).toBe('contain')
    if (!(await controls.getAttribute('class'))!.includes('shown')) await tapFilm()
    await page.getByTestId('action-tracks').tap()
    const tracks = page.getByTestId('phone-tracks')
    await expect(tracks).toBeVisible()
    await tracks.getByTestId('tab-audio').tap()
    await expect(tracks.getByTestId('option-audio').first()).toBeVisible()
    await tracks.getByTestId('tab-subtitles').tap()
    await expect(tracks.getByTestId('option-subtitles').first()).toBeVisible()
    await tracks.getByTestId('panel-close').tap()
    await expect(tracks).toBeHidden()
    if (!(await controls.getAttribute('class'))!.includes('shown')) await tapFilm()
    await page.getByTestId('action-speed').tap()
    await expect(speeds).toBeVisible()
    await page.goBack()
    await expect(speeds).toBeHidden()
    await expect(page.locator('.phone-player-big')).toHaveCount(1)
    if (!(await controls.getAttribute('class'))!.includes('shown')) await tapFilm()
    await page.getByTestId('phone-small').tap()
    await expect(page.locator('.phone-player-small')).toHaveCount(1)
    if (!(await controls.getAttribute('class'))!.includes('shown')) await tapFilm()
    await page.getByTestId('phone-play').tap()
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(false)

    // Tapped twice at the right side: ten seconds on, and it says so.
    const from = await video.evaluate((v: HTMLVideoElement) => v.currentTime)
    const side = (await page.locator('.phone-player-box').boundingBox())!
    await page.waitForTimeout(350)
    await page.touchscreen.tap(side.x + side.width - 24, side.y + side.height / 3)
    await page.touchscreen.tap(side.x + side.width - 24, side.y + side.height / 3)
    await expect(page.getByTestId('phone-skipped')).toContainText('+10 s')
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 10_000 }).toBeGreaterThan(from + 8)

    // Back (the phone's gesture): the player goes, and the title page is still there.
    await page.goBack()
    await expect(player(page)).toBeHidden()
    await expect(detail).toBeVisible()
    // Back again: the title page goes, and Search is where it was.
    await page.goBack()
    await expect(detail).toHaveCount(0)
    await expect(search.locator('input[type="search"]')).toHaveValue('sintel')
  })

  test('a full-screen film pulled down has its own page behind it, in the app with a hole where the film is', async ({ page }) => {
    test.setTimeout(180_000)
    await logIn(page)
    await page.getByRole('button', { name: 'Search' }).tap()
    const search = page.locator('[data-tab="search"]')
    await search.locator('input[type="search"]').fill('sintel')
    await search.getByRole('button', { name: 'Sintel' }).first().tap()
    const detail = page.locator('[data-page="detail"]')
    await detail.getByRole('button', { name: 'Play', exact: true }).tap()
    await expect(page.locator('.phone-player-big')).toHaveCount(1)
    await page.getByTestId('phone-small').evaluate((b: HTMLElement) => b.click())
    await expect(page.locator('.phone-player-small')).toHaveCount(1)
    const controls = page.getByTestId('phone-controls')
    const big = async () => {
      if (!(await controls.getAttribute('class'))!.includes('shown')) await page.locator('.phone-player-box').tap()
      await page.getByTestId('phone-big').tap()
      await expect(page.locator('.phone-player-big')).toHaveCount(1)
      await expect(page.locator('body')).not.toHaveAttribute('data-film-moves')
    }
    const screens = page.locator('.phone-screens')
    const look = () => screens.evaluate((el) => ({ shown: getComputedStyle(el).visibility, hole: getComputedStyle(el).clipPath }))
    /** Every look the pages have while the film goes back to small. */
    const watch = () =>
      page.evaluate(() => {
        const seen: { shown: string; hole: string }[] = []
        ;(window as unknown as { seen: typeof seen }).seen = seen
        const step = () => {
          const s = getComputedStyle(document.querySelector('.phone-screens')!)
          if (document.body.getAttribute('data-film-moves') === 'small') seen.push({ shown: s.visibility, hole: s.clipPath })
          requestAnimationFrame(step)
        }
        step()
      })
    const seen = () => page.evaluate(() => (window as unknown as { seen: { shown: string; hole: string }[] }).seen.splice(0))
    await watch()

    // In a browser the film lies over the page. (Drawn a quarter turn: down is left.)
    await big()
    await swipe(page, [300, 420], [80, 420], 250, async () => {
      expect(await look()).toEqual({ shown: 'visible', hole: 'none' })
    })
    await expect(page.locator('.phone-player-small')).toHaveCount(1)
    await expect(page.locator('body')).not.toHaveAttribute('data-film-moves')
    let went = await seen()
    expect(went.length).toBeGreaterThan(3)
    expect(went.every((s) => s.shown === 'visible' && s.hole === 'none')).toBe(true)

    // In the app it lies under it (NativeEngine marks what is over it).
    await page.evaluate(() => {
      for (let el = document.querySelector('.phone-player-box'); el; el = el.parentElement) el.setAttribute('data-see-through', '')
    })
    await big()
    expect((await look()).shown).toBe('hidden')
    await swipe(page, [300, 420], [80, 420], 250, async () => {
      const now = await look()
      expect(now.shown).toBe('visible')
      // The film's right side: 0.6 of the finger's way.
      expect(now.hole).toContain('L 258 0')
    })
    await expect(page.locator('.phone-player-small')).toHaveCount(1)
    await expect(page.locator('body')).not.toHaveAttribute('data-film-moves')
    went = await seen()
    expect(went.length).toBeGreaterThan(3)
    expect(went.every((s) => s.shown === 'visible' && s.hole.startsWith('path('))).toBe(true)
    // At rest there is nothing over the film to keep clear of it.
    await expect.poll(look).toEqual({ shown: 'visible', hole: 'none' })
    // Let go too soon, it stays, and the page is gone again.
    await big()
    await swipe(page, [300, 420], [260, 420], 600)
    await expect.poll(async () => (await look()).shown).toBe('hidden')
    await expect(page.locator('.phone-player-big')).toHaveCount(1)
    // What the finger is on goes meanwhile (the spinner does): the film still goes back to its place.
    await swipe(page, [300, 420], [260, 420], 600, () => page.evaluate(() => {
      const on = document.elementFromPoint(270, 420)!
      const mark = document.createElement('span')
      on.replaceWith(mark)
      setTimeout(() => mark.replaceWith(on), 600)
    }))
    await expect(page.locator('body')).not.toHaveAttribute('data-film-drags')
    await expect(page.locator('.phone-player')).toHaveCSS('transform', 'none')
  })

  test('the small film pulled down has the title\u2019s picture under it, where the page has it after', async ({ page }) => {
    test.setTimeout(120_000)
    await page.route(/image\.tmdb\.org/, (route) => route.fulfill({ contentType: 'image/svg+xml', headers: { 'access-control-allow-origin': '*' }, body: '<svg xmlns="http://www.w3.org/2000/svg" width="780" height="439"><rect width="780" height="439" fill="#c33"/><circle cx="390" cy="200" r="120" fill="#fc3"/></svg>' }))
    await logIn(page)
    await page.getByRole('button', { name: 'Search' }).tap()
    const search = page.locator('[data-tab="search"]')
    await search.locator('input[type="search"]').fill('sintel')
    await search.getByRole('button', { name: 'Sintel' }).first().tap()
    const detail = page.locator('[data-page="detail"]')
    await detail.getByRole('button', { name: 'Play', exact: true }).tap()
    await page.getByTestId('phone-small').evaluate((b: HTMLElement) => b.click())
    const under = page.getByTestId('under-film')
    await expect(page.locator('.phone-player-small')).toHaveCount(1)
    await expect(page.locator('body')).not.toHaveAttribute('data-film-moves')
    // Not while the film lies there: in the app that is under the pages.
    await expect(under).toBeHidden()
    const picture = under.locator('img').last()
    let at: { x: number; y: number; width: number; height: number } | null = null
    await swipe(page, [195, 60], [195, 330], 400, async () => {
      await expect(under).toBeVisible()
      expect(await picture.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true)
      expect(await page.locator('.phone-player').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)')
      at = await picture.boundingBox()
      await page.waitForTimeout(250)
      await page.screenshot({ path: 'test-results/shots/phone/small-pulled.png' })
    })
    await expect(player(page)).toBeHidden()
    await expect(under).toHaveCount(0)
    expect(await detail.locator('img[class*="picture"]:not([class*="Tint"])').first().boundingBox()).toEqual(at)
    await page.screenshot({ path: 'test-results/shots/phone/small-gone.png' })
  })

  test('Live TV has the TV\u2019s rows; a tap plays a channel, holding one opens its menu', async ({ page }) => {
    test.setTimeout(180_000)
    await logIn(page)
    // The light in the bar slides to the tab that was tapped, and that tab comes in from its side.
    const under = async (name: string) => {
      const x = async (it: Locator) => (await it.boundingBox())!.x
      // Measured together each time: a tab just tapped is still a little smaller.
      await expect.poll(async () => Math.abs(Math.round((await x(page.getByTestId('bar-on'))) - (await x(page.locator('nav').getByRole('button', { name })))))).toBe(0)
    }
    await under('Home')
    await page.getByRole('button', { name: 'Live TV' }).tap()
    await under('Live TV')
    await expect(page.locator('[data-tab="live"]')).toHaveAttribute('data-from', 'right')
    const live = page.locator('[data-tab="live"]')
    // The TV's rows (useLiveRows): Browse first, then the channel groups, with the first one big on top.
    await expect(live.getByTestId('live-row-browse')).toBeVisible({ timeout: 30_000 })
    await expect(live.getByTestId('live-featured')).toBeVisible()
    const channel = live.locator('[data-testid^="live-row-g/"] [data-key^="c/"]').first()
    await expect(channel).toBeVisible()

    // Holding a tile: the TV's menu as a sheet; the phone's Back closes only the sheet.
    await channel.scrollIntoViewIfNeeded()
    const box = (await channel.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3)
    await page.mouse.down()
    await page.waitForTimeout(800)
    await page.mouse.up()
    await expect(page.getByTestId('menu-line').first()).toBeVisible()
    await page.goBack()
    await expect(page.getByTestId('menu-line')).toHaveCount(0)
    await expect(live).toBeVisible()
    // What slides out is a copy, gone a moment later.
    await expect(page.locator('.phone-screens > [aria-hidden="true"]')).toHaveCount(0)

    await channel.tap()
    await expect(player(page)).toBeVisible()
    await expect(page.getByTestId('live-screen')).toBeVisible()
    // Small on top, Live TV still under it; the ✕ of the phone's controls closes it.
    await expect(live.getByTestId('live-row-browse')).toBeInViewport()
    await page.getByTestId('phone-close').tap()
    await expect(player(page)).toBeHidden()
    await expect(live).toBeVisible()

    // Turned sideways it fills the screen, with the guide among its buttons: a panel over the picture that
    // Back closes (not the player); Back again closes the player.
    await channel.tap()
    await expect(page.getByTestId('live-screen')).toBeVisible()
    const upright = page.viewportSize()!
    await page.setViewportSize({ width: upright.height, height: upright.width })
    await expect(page.locator('.phone-player-small')).toHaveCount(0)
    // Upright again it is small at the top, the picture as wide as the phone and nowhere beside it; and back.
    await page.setViewportSize(upright)
    await expect(page.locator('.phone-player-small')).toHaveCount(1)
    const sides = () => page.evaluate(() => {
      const [film, box] = ['#stage', '.phone-player-box'].map((it) => document.querySelector(it)!.getBoundingClientRect()) as [DOMRect, DOMRect]
      return Math.max(Math.abs(film.left - box.left), Math.abs(film.right - box.right))
    })
    await expect.poll(sides).toBeLessThan(2)
    // An iPhone gives the page its new width only after it told of the turn: the film follows its box.
    const boxWidth = (w: string) => page.evaluate((to) => { document.querySelector<HTMLElement>('.phone-player-box')!.style.width = to }, w)
    await boxWidth('844px')
    await expect.poll(sides).toBeGreaterThan(200)
    await boxWidth('')
    await expect.poll(sides).toBeLessThan(2)
    await page.setViewportSize({ width: upright.height, height: upright.width })
    await expect(page.locator('.phone-player-small')).toHaveCount(0)
    const liveControls = page.getByTestId('phone-controls')
    if (!(await liveControls.getAttribute('class'))!.includes('shown')) await page.locator('.phone-player-box').tap({ position: { x: 300, y: 40 } })
    await page.getByTestId('action-guide').tap()
    const guide = page.getByTestId('phone-guide')
    await expect(guide.getByTestId('guide-grid')).toBeVisible()
    await expect(guide.locator('[data-testid="guide-grid"] button').first()).toBeVisible({ timeout: 20_000 })
    await page.goBack()
    await expect(guide).toBeHidden()
    await expect(player(page)).toBeVisible()
    // As fast as a finger can.
    await page.waitForTimeout(250)
    await page.goBack()
    await expect(player(page)).toBeHidden()
    await page.setViewportSize(upright)

    // The guide and the channel list are pages of their own: nothing plays until a channel is tapped.
    await live.getByRole('button', { name: /All channels/ }).first().evaluate((b: HTMLElement) => b.click())
    const list = page.locator('[data-page="channels"]')
    await expect(list.getByTestId('guide-row').first()).toBeVisible({ timeout: 20_000 })
    await expect(player(page)).toBeHidden()
    await list.getByTestId('guide-row').first().tap()
    await expect(page.getByTestId('live-screen')).toBeVisible()
    await page.goBack()
    await expect(player(page)).toBeHidden()
    await page.goBack()
    await expect(list).toHaveCount(0)
  })

  test('the big titles on top never stop halfway', async ({ page }) => {
    test.setTimeout(120_000)
    await logIn(page)
    for (const [tab, id] of [['Home', 'featured'], ['Live TV', 'live-featured']] as const) {
      await page.locator('nav').getByRole('button', { name: tab }).tap()
      const hero = page.getByTestId(id)
      await expect(hero).toBeVisible({ timeout: 30_000 })
      const slide = hero.getByTestId('hero-slide').first()
      if ((await hero.getByTestId('hero-slide').count()) < 2) continue
      const track = slide.locator('..')
      const width = await track.evaluate((el) => el.clientWidth)
      const left = () => track.evaluate((el) => Math.round(el.scrollLeft))
      await track.evaluate((el) => el.scrollTo({ left: 0, behavior: 'instant' }))
      await page.waitForTimeout(400)
      // A phone that does not bring them to a stop itself: let go a third of the way, it goes on to the next.
      const letGo = (at: number) => track.evaluate((el, at) => {
        const finger = (type: string, touches: Touch[]) => el.dispatchEvent(new TouchEvent(type, { bubbles: true, touches }))
        el.style.scrollSnapType = 'none'
        finger('touchstart', [new Touch({ identifier: 1, target: el })])
        el.scrollTo({ left: at, behavior: 'instant' })
        finger('touchend', [])
      }, at)
      await letGo(width * 0.35)
      await expect.poll(left).toBe(width)
      await expect(hero.locator('[aria-hidden="true"] > span').nth(1)).toHaveCSS('width', '18px')
      // And back; hardly moved, it stays.
      await letGo(width * 0.6)
      await expect.poll(left).toBe(0)
      await letGo(width * 0.1)
      await expect.poll(left).toBe(0)
    }
  })

  test('a profile gets another place in the list', async ({ page }) => {
    test.setTimeout(150_000)
    await logIn(page)
    await page.getByRole('button', { name: 'Switch profile' }).tap()
    const profiles = page.locator('[data-page="profiles"]')
    const order = () => profiles.locator('button').allTextContents().then((all) => all.map((x) => x.trim()).filter((x) => /(First|Second)$/.test(x)).map((x) => x.replace(/.*(First|Second)$/s, '$1')))
    await profiles.getByRole('button', { name: 'Manage profiles' }).tap()
    await profiles.locator('button').filter({ hasNotText: /Add profile|Done/ }).filter({ hasText: /\S/ }).first().tap()
    await profiles.locator('#profile-name').fill('First')
    await profiles.getByRole('button', { name: 'Save' }).tap()
    await profiles.getByRole('button', { name: 'Add profile' }).tap()
    await profiles.locator('#profile-name').fill('Second')
    await profiles.getByRole('button', { name: 'Save' }).tap()
    await expect.poll(order).toEqual(['First', 'Second'])
    await profiles.getByRole('button', { name: 'Done' }).tap()

    await profiles.getByRole('button', { name: 'Reorder' }).tap()
    const names = () =>
      profiles.getByText(/^(First|Second)$/).evaluateAll((all) =>
        all
          .map((el) => ({ at: el.getBoundingClientRect(), name: el.textContent }))
          .sort((a, b) => a.at.top - b.at.top || a.at.left - b.at.left)
          .map((it) => it.name),
      )
    expect(await names()).toEqual(['First', 'Second'])
    // A finger takes the second one to the left.
    const from = (await profiles.getByText('Second', { exact: true }).boundingBox())!
    const to = (await profiles.getByText('First', { exact: true }).boundingBox())!
    const touch = await page.context().newCDPSession(page)
    const x = from.x + from.width / 2
    const y = from.y - 50
    const far = to.x + to.width / 2 - x
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    for (let i = 1; i <= 10; i++) {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (far * i) / 10, y: y + 2 * i }] })
      await page.waitForTimeout(20)
      if (i === 7) {
        await page.waitForTimeout(250)
        await page.screenshot({ path: SHOTS + 'profile-drag.png' })
      }
    }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect.poll(names).toEqual(['Second', 'First'])
    await profiles.getByRole('button', { name: 'Done' }).tap()
    await expect.poll(order).toEqual(['Second', 'First'])
  })

  test('languages: added when logging in, carried to the front, and taken out again in Settings', async ({ page }) => {
    test.setTimeout(150_000)
    await page.route(/opensubtitles/i, (route) => route.fulfill({ status: 503, body: '' }))
    await page.goto('/')
    await page.getByTestId('login-server').fill('http://127.0.0.1:8189')
    await page.getByTestId('login-username').fill('demo')
    await page.getByTestId('login-password').fill('demo')
    await page.getByTestId('login-submit').tap()
    const languages = page.getByTestId('languages')
    const order = () =>
      languages.getByTestId('choice').evaluateAll((all) => all.sort((a, b) => Number(a.dataset['place']) - Number(b.dataset['place'])).map((it) => (it.textContent ?? '').trim()))
    await expect.poll(order, { timeout: 60_000 }).toEqual(['1English'])

    // The phone's Back closes the sheet, not the page under it.
    await languages.getByRole('button', { name: 'Add' }).tap()
    await expect(page.getByTestId('add-choice')).toBeVisible()
    await page.goBack()
    await expect(page.getByTestId('add-choice')).toHaveCount(0)
    await languages.getByRole('button', { name: 'Add' }).tap()
    await page.getByTestId('add-choice').getByRole('button', { name: /^Dutch/ }).tap()
    await expect.poll(order).toEqual(['1English', '2Dutch'])
    await page.getByRole('button', { name: 'Continue' }).tap()
    await expect(page.locator('nav')).toBeVisible({ timeout: 120_000 })

    await page.getByRole('button', { name: 'Settings' }).tap()
    await page.getByRole('button', { name: /^What you want to see/ }).tap()
    await expect.poll(order).toEqual(['1English', '2Dutch'])
    await page.waitForTimeout(500) // the page has slid in
    const grip = (await languages.getByRole('button', { name: 'Reorder Dutch' }).boundingBox())!
    const x = grip.x + grip.width / 2
    const y = grip.y + grip.height / 2
    await swipe(page, [x, y], [x, y - grip.height], 300)
    await expect.poll(order).toEqual(['1Dutch', '2English'])

    await languages.getByTestId('choice').filter({ hasText: 'English' }).getByRole('button').last().tap()
    await page.getByTestId('one-choice').getByRole('button', { name: 'Remove English' }).tap()
    await expect.poll(order).toEqual(['1Dutch'])
    // The last one stays.
    await languages.getByTestId('choice').getByRole('button').last().tap()
    await expect(page.getByTestId('one-choice')).toContainText('One always stays')
  })

  test('profiles and settings open from Home, and Back closes them', async ({ page }) => {
    test.setTimeout(150_000)
    await logIn(page)
    await page.getByRole('button', { name: 'Switch profile' }).tap()
    await expect(page.locator('[data-page="profiles"]').getByText('Who\u2019s watching?').or(page.locator('[data-page="profiles"]').getByText("Who's watching?"))).toBeVisible()
    await page.goBack()
    await expect(page.locator('[data-page="profiles"]')).toHaveCount(0)
    await page.getByRole('button', { name: 'Settings' }).tap()
    const settings = page.locator('[data-page="settings"]')
    await expect(settings.getByText('What you want to see')).toBeVisible()
    await settings.getByRole('button', { name: 'Back', exact: true }).tap()
    await expect(settings).toHaveCount(0)
  })

  test('a swipe from the left edge goes back, and a short one does not', async ({ page }) => {
    test.setTimeout(180_000)
    await logIn(page)
    await page.getByRole('button', { name: 'Settings' }).tap()
    const settings = page.locator('[data-page="settings"]')
    await expect(settings.getByText('What you want to see')).toBeVisible()
    await page.waitForTimeout(400) // the page has slid in
    await swipe(page, [4, 400], [60, 402], 900)
    await page.waitForTimeout(500)
    await expect(settings).toHaveCount(1)
    await expect(settings).toBeInViewport({ ratio: 1 })
    await swipe(page, [4, 400], [300, 405], 200)
    await expect(settings).toHaveCount(0)
  })
})

test.describe('a phone in Dutch', () => {
  test.skip(!BUILT, 'the phone app is not built (npm run build -- phone)')
  test.use({ locale: 'nl-NL' })
  test('the app in English: only its own texts, what is watched stays Dutch', async ({ page }) => {
    test.setTimeout(120_000)
    await page.route(/opensubtitles/i, (route) => route.fulfill({ status: 503, body: '' }))
    await page.goto('/')
    await page.getByTestId('login-server').fill('http://127.0.0.1:8189')
    await page.getByTestId('login-username').fill('demo')
    await page.getByTestId('login-password').fill('demo')
    await page.getByTestId('login-submit').tap()
    await page.getByRole('button', { name: 'Verder', exact: true }).tap()
    const bar = page.locator('nav')
    await expect(bar.getByRole('button', { name: 'Zoeken' })).toBeVisible({ timeout: 60_000 })
    const open = async (name: string) => page.locator('[data-tab="home"]').getByRole('button', { name }).tap()
    await open('Instellingen')
    await page.getByRole('button', { name: /^App/ }).tap()
    await page.getByRole('button', { name: /Taal van de app/ }).tap()
    await page.screenshot({ path: 'test-results/app-language-phone.png' })
    await page.getByRole('button', { name: 'English', exact: true }).tap()
    await expect(bar.getByRole('button', { name: 'Search' })).toBeVisible({ timeout: 60_000 })
    await open('Settings')
    await expect(page.getByRole('button', { name: /^What you want to see/ })).toContainText('Dutch')
    await page.getByRole('button', { name: /^App/ }).tap()
    await expect(page.getByRole('button', { name: /App language/ })).toContainText('English')
    await page.screenshot({ path: 'test-results/app-language-phone2.png' })
    // And back to the phone's own.
    await page.getByRole('button', { name: /App language/ }).tap()
    await page.getByRole('button', { name: 'Same as this device' }).tap()
    await expect(bar.getByRole('button', { name: 'Zoeken' })).toBeVisible({ timeout: 60_000 })
  })
})
