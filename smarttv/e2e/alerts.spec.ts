import { expect, test, type Page } from '@playwright/test'
import { shots } from './shots'

// Alerts, notifications, the match panel and the moments panel (src/ui/Alerts.bench.tsx), driven with the
// keyboard as the remote. The numbers are the Android app's (Alerts.kt, Notifications.kt, MatchStats.kt,
// Moments.kt): 1 dp = 2 px on the 1920 x 1080 stage.

const SHOTS = shots('alerts')

async function open(page: Page, bench: string, errors: string[]): Promise<void> {
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => {
    // The preview server has no favicon, and a browser on this laptop is not let into ESPN (no CORS): neither is the app's error.
    if (m.type() === 'error' && m.text().indexOf('Failed to load resource') < 0 && m.text().indexOf('espn.com') < 0) errors.push(m.text())
  })
  await page.goto('/#bench/' + bench)
}

const focusedText = (page: Page) => page.evaluate(() => (document.querySelector('[data-focused]') as HTMLElement | null)?.innerText.replace(/\n/g, ' | ') ?? null)
const box = async (page: Page, selector: string) => {
  const b = await page.locator(selector).first().boundingBox()
  if (!b) throw new Error('no ' + selector)
  return b
}
const log = (page: Page): Promise<string[]> => page.evaluate(() => window.__alerts?.log ?? [])
const settle = (page: Page) => page.waitForTimeout(450)
const trackY = (page: Page, root: string): Promise<number> =>
  page.evaluate((r) => {
    const t = document.querySelector(r + ' [data-track]') as HTMLElement
    const m = /translate3d\(-?[\d.]+px, (-?[\d.]+)px/.exec(t.style.transform)
    return m ? Number(m[1]) : 0
  }, root)

test('match panel: size, newest moment first, OK replays, Up goes back to the tabs', async ({ page }) => {
  const errors: string[] = []
  await open(page, 'match-panel', errors)
  const panel = page.getByTestId('match-panel')
  await expect(panel).toBeVisible({ timeout: 20_000 })
  await settle(page)
  // floatingPanel(460.dp): 920 px wide, 28 dp from the right edge.
  const b = await box(page, '[data-testid="match-panel"]')
  expect(b.width).toBeCloseTo(920, 0)
  expect(b.x + b.width).toBeCloseTo(1920 - 56, 0)
  // 484 dp (968 px) high at most: the screen less the margins (the rim takes 4 px of it here).
  expect(b.height).toBeLessThanOrEqual(968)
  expect(await focusedText(page)).toBe('Overview')
  await page.screenshot({ path: SHOTS + 'match-panel.png' })
  // The newest first: the red card of minute 58.
  await page.keyboard.press('ArrowDown')
  expect(await focusedText(page)).toContain("58' Declan Rice")
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  expect((await log(page)).filter((l) => l.indexOf('replay') === 0)).toEqual(["replay 58' Declan Rice", "replay 58' Declan Rice"])
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown')
  expect(await focusedText(page)).toContain("23' Bukayo Saka")
  // The last moment is the last line: all of it is in view, and one more Down stays there.
  await page.keyboard.press('ArrowDown')
  await settle(page)
  expect(await focusedText(page)).toContain("23' Bukayo Saka")
  const last = await box(page, '[data-testid="match-panel"] [data-focused]')
  expect(last.y + last.height).toBeLessThanOrEqual(b.y + b.height)
  await page.screenshot({ path: SHOTS + 'match-panel-scrolled.png' })
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowUp')
  expect(await focusedText(page)).toBe('Overview')
  expect(errors).toEqual([])
})

test('match panel without replay: the numbers on their own tab', async ({ page }) => {
  const errors: string[] = []
  await open(page, 'match-panel', errors)
  await page.goto('/#bench/match-panel?replay=0')
  await page.reload()
  await expect(page.getByTestId('match-panel')).toBeVisible({ timeout: 20_000 })
  await settle(page)
  await expect(page.getByText('Watch again', { exact: false })).toHaveCount(0)
  await expect(page.locator('[data-focused]')).toHaveCount(1)
  await page.screenshot({ path: SHOTS + 'match-panel-top.png' })
  await page.keyboard.press('ArrowRight')
  await settle(page)
  expect(await focusedText(page)).toBe('Numbers')
  await expect(page.getByTestId('match-panel')).toContainText('Possession')
  await expect(page.getByTestId('match-panel')).toContainText('ATTACK')
  await page.screenshot({ path: SHOTS + 'match-panel-numbers.png' })
  expect(errors).toEqual([])
})

test('moments: this channel first, OK opens the two choices, watch now, or keep for the break', async ({ page }) => {
  const errors: string[] = []
  await open(page, 'moments', errors)
  await expect(page.getByTestId('moments-panel')).toBeVisible({ timeout: 20_000 })
  await settle(page)
  const b = await box(page, '[data-testid="moments-panel"]')
  expect(b.width).toBeCloseTo(880, 0)
  // The match on the current channel comes first: AZ, its latest moment on top.
  // On top of it all goals and red cards after each other.
  expect(await focusedText(page)).toContain('Watch what you missed')
  await page.screenshot({ path: SHOTS + 'moments.png' })
  await page.keyboard.press('Enter')
  const all = (await log(page)).filter((l) => l.indexOf('watch ') === 0).pop() ?? ''
  expect(all.indexOf('Pavlidis')).toBeGreaterThan(0)
  expect(all.indexOf('Parrott')).toBeGreaterThan(all.indexOf('Pavlidis'))
  await page.keyboard.press('ArrowDown')
  expect(await focusedText(page)).toContain("30' Parrott (P)")
  await page.keyboard.press('Enter')
  await settle(page)
  expect(await focusedText(page)).toContain('Watch now')
  await page.screenshot({ path: SHOTS + 'moments-open.png' })
  await page.keyboard.press('ArrowDown')
  expect(await focusedText(page)).toContain('At half time')
  await page.keyboard.press('Enter')
  await settle(page)
  // Kept for the break: the remote is back on the moment, which says so.
  expect(await focusedText(page)).toContain("30' Parrott (P)")
  expect(await focusedText(page)).toContain('At the break')
  expect((await log(page)).some((l) => l.indexOf('later ') === 0)).toBe(true)
  // Again: now the choice reads "Not at the break".
  await page.keyboard.press('Enter')
  await settle(page)
  await page.keyboard.press('ArrowDown')
  expect(await focusedText(page)).toMatch(/^Not at/i)
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Enter')
  const one = (await log(page)).filter((l) => l.indexOf('watch ') === 0).pop() ?? ''
  expect(one).toContain('Parrott')
  expect(one).not.toContain('Pavlidis')
  expect(errors).toEqual([])
})

test('moments: another match is one line, and OK opens it', async ({ page }) => {
  const errors: string[] = []
  await open(page, 'moments', errors)
  await expect(page.getByTestId('moments-panel')).toBeVisible({ timeout: 20_000 })
  await settle(page)
  await expect(page.getByTestId('moments-panel')).not.toContainText('Saka')
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown')
  expect(await focusedText(page)).toContain('Arsenal 1 – 1 Real Madrid')
  await page.keyboard.press('Enter')
  await settle(page)
  await page.keyboard.press('ArrowDown')
  expect(await focusedText(page)).toContain('Watch what you missed')
  await page.screenshot({ path: SHOTS + 'moments-other.png' })
  await page.keyboard.press('Enter')
  const all = (await log(page)).filter((l) => l.indexOf('watch ') === 0).pop() ?? ''
  // The goals and the red card; the yellow one can be picked by itself.
  for (const who of ['Saka', 'Vinícius', 'Rice']) expect(all).toContain(who)
  expect(all).not.toContain('Tchouaméni')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Enter')
  await settle(page)
  await expect(page.getByTestId('moments-panel')).not.toContainText('Saka')
  expect(errors).toEqual([])
})

test('moments: nothing to watch says so', async ({ page }) => {
  const errors: string[] = []
  await open(page, 'moments', errors)
  await page.goto('/#bench/moments?empty=1')
  await page.reload()
  await expect(page.getByText('No goals or cards', { exact: false })).toBeVisible({ timeout: 20_000 })
  expect(errors).toEqual([])
})

test('notifications: lines, the switch, OK opens a notice, Back gives the remote back', async ({ page }) => {
  const errors: string[] = []
  await open(page, 'notifications', errors)
  const behind = page.getByText('Notifications', { exact: true }).first()
  await expect(behind).toBeVisible({ timeout: 20_000 })
  await expect(page.locator('[data-focused]')).toHaveCount(1)
  await page.keyboard.press('Enter')
  const panel = page.getByTestId('side-panel')
  await expect(panel).toBeVisible()
  await settle(page)
  const b = await box(page, '[data-testid="side-panel"] > div')
  // floatingPanel(360.dp): 720 px wide.
  expect(b.width).toBeCloseTo(720, 0)
  // The first line has the remote: a match alert, switched on.
  expect(await focusedText(page)).toContain('Arsenal - Real Madrid')
  await page.screenshot({ path: SHOTS + 'notifications.png' })
  // OK switches it off, OK again on: the line stays where it is.
  const sw = () => page.locator('[data-focused] [class*="switch"]').first().getAttribute('class')
  const on = await sw()
  await page.keyboard.press('Enter')
  await expect.poll(sw).not.toBe(on)
  await page.keyboard.press('Enter')
  await expect.poll(sw).toBe(on)
  // Down through the other alert, the reminder and the notices.
  await page.keyboard.press('ArrowDown')
  expect(await focusedText(page)).toContain('AZ - Heracles')
  await page.keyboard.press('ArrowDown')
  expect(await focusedText(page)).toContain('Studio Sport')
  // The notices, newest first: the last one added is on top.
  await page.keyboard.press('ArrowDown')
  expect(await focusedText(page)).toContain('Starts at 20:45')
  await page.keyboard.press('ArrowDown')
  expect(await focusedText(page)).toContain('Kick-off')
  await page.keyboard.press('ArrowDown')
  expect(await focusedText(page)).toContain('Half time')
  await page.keyboard.press('ArrowDown')
  expect(await focusedText(page)).toContain("Goal ARS · 23' Bukayo Saka")
  await page.screenshot({ path: SHOTS + 'notifications-notices.png' })
  // OK on a notice with a channel: the panel closes and the screen is told (onDone, then onOpen).
  await page.keyboard.press('Enter')
  await expect(panel).toHaveCount(0)
  const opened = await page.evaluate(() => window.__alerts?.opened)
  expect(opened).toMatchObject({ title: "⚽ Goal ARS · 23' Bukayo Saka" })
  expect(opened).toHaveProperty('moment')
  expect((opened as { moment: string | null }).moment).not.toBeNull()
  // Opened again, Back closes it at once and the remote is on the button again.
  await expect.poll(() => focusedText(page)).toBe('Notifications')
  await page.keyboard.press('Enter')
  await expect(panel).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect.poll(() => focusedText(page)).toBe('Notifications')
  expect(errors).toEqual([])
})

test('notifications: clearing the list, and an empty list says nothing is on', async ({ page }) => {
  const errors: string[] = []
  await open(page, 'notifications', errors)
  await expect(page.getByText('Notifications', { exact: true }).first()).toBeVisible({ timeout: 20_000 })
  await page.keyboard.press('Enter')
  await settle(page)
  for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowDown')
  expect(await focusedText(page)).toMatch(/Clear/i)
  await page.keyboard.press('Enter')
  await expect(page.getByText('No notifications yet', { exact: false })).toBeVisible()
  await page.screenshot({ path: SHOTS + 'notifications-cleared.png' })
  expect(errors).toEqual([])
})

test('side panel: first line has the remote, Back closes it, the remote goes where it was', async ({ page }) => {
  const errors: string[] = []
  await open(page, 'side-panel', errors)
  await expect(page.getByText('Open the panel')).toBeVisible({ timeout: 20_000 })
  await expect(page.locator('[data-focused]')).toHaveCount(1)
  await page.keyboard.press('Enter')
  await settle(page)
  expect(await focusedText(page)).toContain('First line')
  await page.screenshot({ path: SHOTS + 'side-panel.png' })
  // The remote stays in the panel: Up past the first line goes nowhere.
  await page.keyboard.press('ArrowUp')
  expect(await focusedText(page)).toContain('First line')
  await page.keyboard.press('ArrowLeft')
  expect(await focusedText(page)).toContain('First line')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('side-panel')).toHaveCount(0)
  await expect.poll(() => focusedText(page)).toBe('Open the panel')
  expect(errors).toEqual([])
})

test('alert toast: every kind of alert, OK, Back, and it goes after 20 seconds', async ({ page }) => {
  test.setTimeout(60_000)
  const errors: string[] = []
  await open(page, 'alert-toast', errors)
  await expect(page.getByText('Keys 0-9')).toBeVisible({ timeout: 20_000 })
  const toast = page.getByTestId('alert-toast')
  // The ball and the card are Noto pictures now (kit/Emoji), so the text starts after them.
  const words = [['Kick-off', 'vs', 'Arsenal - Real Madrid'], ['Goal', '1–1', "23' Bukayo Saka"], ['Red card', '1–1', "58' Declan Rice"], ['Half time', '1–1'], ['Full time', '1–1'], ['Max Verstappen wins', 'Abu Dhabi Grand Prix']]
  for (let i = 0; i < words.length; i++) {
    await page.keyboard.press(String(i + 1))
    for (const it of words[i]) await expect(toast).toContainText(it)
    await expect(toast.getByTestId('alert-clubs')).toHaveCount(i < 5 ? 1 : 0)
    await page.waitForTimeout(700)
    await page.screenshot({ path: SHOTS + 'toast-' + (i + 1) + '.png' })
  }
  // An evening of darts: the two who play, not the clubs.
  await page.keyboard.press('9')
  await expect(toast).toContainText('Started')
  await page.waitForTimeout(700)
  await page.screenshot({ path: SHOTS + 'toast-darts.png' })
  await page.keyboard.press('2')
  await expect(toast.locator('img[src*="emoji/"]')).toHaveCount(1)
  await page.keyboard.press('3')
  await expect(toast.locator('img[src*="emoji/"]')).toHaveCount(1)
  // A goal on a channel with catch-up: "Watch again"; a kick-off: "Watch now"; full time: no OK at all.
  await page.keyboard.press('2')
  await expect(toast).toContainText('OK')
  await page.keyboard.press('1')
  await expect(toast).toContainText('Watch now')
  await page.keyboard.press('5')
  await expect(toast).not.toContainText('OK')
  // A guessed channel is not named and cannot be opened.
  await page.keyboard.press('7')
  await expect(toast).not.toContainText('OK')
  await page.keyboard.press('2')
  await page.screenshot({ path: SHOTS + 'toast-bottom.png' })
  // 28 dp from the corner; at most 440 dp (880 px) wide.
  const b = await box(page, '[data-testid="alert-toast"]')
  expect(b.x + b.width).toBeCloseTo(1920 - 56, 0)
  expect(b.y + b.height).toBeCloseTo(1080 - 56, 0)
  expect(b.width).toBeLessThanOrEqual(880.5)
  // Back puts it away.
  await page.keyboard.press('Escape')
  await expect(toast).toHaveCount(0)
  // OK opens it (on letting go) and puts it away.
  await page.keyboard.press('2')
  await expect(toast).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(toast).toHaveCount(0)
  // 20 seconds, then it goes by itself.
  await page.keyboard.press('3')
  await expect(toast).toBeVisible()
  await page.waitForTimeout(19_000)
  await expect(toast).toBeVisible()
  await page.waitForTimeout(2_500)
  await expect(toast).toHaveCount(0)
  expect(errors).toEqual([])
})

test('alert toast at the top, over a film', async ({ page }) => {
  const errors: string[] = []
  await open(page, 'alert-toast', errors)
  await page.goto('/#bench/alert-toast?top=1')
  await page.reload()
  await expect(page.getByText('Keys 0-9')).toBeVisible({ timeout: 20_000 })
  await page.keyboard.press('3')
  const b = await box(page, '[data-testid="alert-toast"]')
  expect(b.x + b.width).toBeCloseTo(1920 - 56, 0)
  expect(b.y).toBeCloseTo(56, 0)
  await page.screenshot({ path: SHOTS + 'toast-top.png' })
  expect(errors).toEqual([])
})

/** Walks with the arrows to [id]: the chips stand in rows, as many as fit. */
async function walkTo(page: Page, id: string) {
  for (let i = 0; i < 14; i++) {
    const key = await page.evaluate((to) => {
      const at = document.querySelector('[data-focused]')!.getBoundingClientRect()
      const el = document.querySelector('[data-testid="' + to + '"]')!
      if (el.hasAttribute('data-focused')) return null
      const b = el.getBoundingClientRect()
      if (b.top > at.bottom - 4) return 'ArrowDown'
      if (b.bottom < at.top + 4) return 'ArrowUp'
      return b.left > at.left ? 'ArrowRight' : 'ArrowLeft'
    }, id)
    if (key === null) return
    await page.keyboard.press(key)
    await page.waitForTimeout(120)
  }
  throw new Error('not reached: ' + id)
}

test('alerts for a match: OK switches them on and opens what to tell and how, Back closes', async ({ page }) => {
  const errors: string[] = []
  await open(page, 'alert-panel', errors)
  const on = (id: string) => page.getByTestId(id).evaluate((el) => el.className.indexOf('_on_') >= 0 || /(^|\s|_)on(_|\s|$)/.test(el.className))
  await expect(page.getByText('Alerts for this match')).toBeVisible({ timeout: 20_000 })
  await page.keyboard.press('ArrowDown')
  await expect.poll(() => focusedText(page)).toContain('Alerts for this match')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('alert-on')).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.querySelector('[data-focused]')?.getAttribute('data-testid'))).toBe('alert-on')
  await page.waitForTimeout(450)
  await page.screenshot({ path: SHOTS + 'alert-panel.png' })
  for (const id of ['alert-on', 'alert-START', 'alert-GOALS', 'alert-RED_CARDS', 'alert-HALF_TIME', 'alert-END', 'alert-CARD']) expect(await on(id)).toBe(true)
  for (const id of ['alert-BEFORE', 'alert-score', 'alert-LINE', 'alert-LIST']) expect(await on(id)).toBe(false)
  // The reminder before the start on; half time off; on to the small line.
  await expect(page.getByTestId('alert-BEFORE')).toHaveText('15 min before')
  await walkTo(page, 'alert-BEFORE')
  await page.keyboard.press('Enter')
  await expect.poll(() => on('alert-BEFORE')).toBe(true)
  await walkTo(page, 'alert-HALF_TIME')
  await page.keyboard.press('Enter')
  await expect.poll(() => on('alert-HALF_TIME')).toBe(false)
  await walkTo(page, 'alert-LINE')
  await page.keyboard.press('Enter')
  await expect.poll(() => on('alert-LINE')).toBe(true)
  expect(await on('alert-CARD')).toBe(false)
  await page.waitForTimeout(300)
  await page.screenshot({ path: SHOTS + 'alert-panel-line.png' })
  // Back: the bell has the remote again and says the alerts are on.
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('alert-on')).toHaveCount(0)
  await expect.poll(() => focusedText(page)).toContain('Alerts on')
  // Opened again it is as it was left; the first line switches them off, and the rest goes.
  await page.keyboard.press('Enter')
  await expect.poll(() => on('alert-LINE')).toBe(true)
  await expect.poll(() => page.evaluate(() => document.querySelector('[data-focused]')?.getAttribute('data-testid'))).toBe('alert-on')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('alert-GOALS')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect.poll(() => focusedText(page)).toContain('Alerts for this match')
  expect(errors).toEqual([])
})

test('alerts for a race: its start and its winner, nothing about goals or the score', async ({ page }) => {
  const errors: string[] = []
  await open(page, 'alert-panel?race=1', errors)
  await expect(page.getByText('Alerts for this match')).toBeVisible({ timeout: 20_000 })
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('alert-END')).toContainText('inner')
  await expect(page.getByText('Ziggo Sport · 21:00', { exact: true })).toBeVisible()
  await expect(page.getByTestId('alert-BEFORE')).toBeVisible()
  await expect(page.getByTestId('alert-START')).toBeVisible()
  await expect(page.getByTestId('alert-GOALS')).toHaveCount(0)
  await expect(page.getByTestId('alert-score')).toHaveCount(0)
  await page.waitForTimeout(450)
  await page.screenshot({ path: SHOTS + 'alert-panel-race.png' })
  expect(errors).toEqual([])
})

test('an alert as a small line: at the top, without the score, nothing to press, gone after 8 seconds', async ({ page }) => {
  const errors: string[] = []
  await open(page, 'alert-toast', errors)
  await expect(page.getByText('Keys 0-9')).toBeVisible({ timeout: 20_000 })
  await page.keyboard.press('8')
  const line = page.getByTestId('alert-line')
  await expect(line).toContainText('Goal')
  await expect(line).toContainText("23' Bukayo Saka")
  await expect(line).toContainText('vs')
  await expect(line.locator('img[alt="Arsenal"]')).toHaveCount(1)
  await page.waitForTimeout(700)
  await expect(line).not.toContainText('1 – 1')
  await expect(page.getByTestId('alert-toast')).toHaveCount(0)
  const b = await box(page, '[data-testid="alert-line"]')
  expect(b.x + b.width).toBeCloseTo(1920 - 32, 0)
  expect(b.y).toBeCloseTo(32, 0)
  expect(b.width).toBeLessThanOrEqual(1120.5)
  await page.screenshot({ path: SHOTS + 'alert-line.png' })
  // OK is for whatever is under it.
  await page.keyboard.press('Enter')
  await expect(line).toBeVisible()
  await page.waitForTimeout(8_500)
  await expect(line).toHaveCount(0)
  // A race: its winner, without two sides.
  await page.keyboard.press('0')
  await expect(line).toContainText('Max Verstappen wins')
  await page.waitForTimeout(700)
  await page.screenshot({ path: SHOTS + 'alert-line-race.png' })
  expect(errors).toEqual([])
})

test('reminder card: OK watches it, Back puts it away', async ({ page }) => {
  const errors: string[] = []
  await open(page, 'reminder-card', errors)
  const card = page.getByTestId('reminder-card')
  await expect(card).toBeVisible({ timeout: 20_000 })
  await expect(card).toContainText('STARTS AT')
  await expect(card).toContainText('Studio Sport Eredivisie')
  await expect(card).toContainText('Watch now')
  await page.screenshot({ path: SHOTS + 'reminder-card.png' })
  await page.keyboard.press('Enter')
  await expect(card).toHaveCount(0)
  expect((await log(page)).some((l) => l.indexOf('watch ') === 0)).toBe(true)
  expect(errors).toEqual([])
})

test('replay card: fetching, Back cancels; or it failed', async ({ page }) => {
  const errors: string[] = []
  await open(page, 'replay-card', errors)
  const card = page.getByTestId('replay-card')
  await expect(card).toBeVisible({ timeout: 20_000 })
  await expect(card).toContainText('Fetching the replay')
  await expect(card).toContainText('Back: cancel')
  await page.screenshot({ path: SHOTS + 'replay-card.png' })
  await page.keyboard.press('Escape')
  await expect(card).toHaveCount(0)
  await page.goto('/#bench/replay-card?failed=1')
  await page.reload()
  await expect(page.getByTestId('replay-card')).toContainText('No replay for that goal', { timeout: 20_000 })
  await expect(page.getByTestId('replay-card')).not.toContainText('Back: cancel')
  await page.screenshot({ path: SHOTS + 'replay-card-failed.png' })
  expect(errors).toEqual([])
})
