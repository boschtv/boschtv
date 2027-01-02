import { expect, test, type Page } from '@playwright/test'
import { shots } from './shots'

// The Stats page of Live TV (src/ui/SportStatsPage.tsx), with recorded tables: #bench/sport-stats.

const SHOTS = shots('sport-stats')

const focused = (page: Page) => page.evaluate(() => (document.querySelector('[data-focused]') as HTMLElement | null)?.innerText.replace(/\n/g, ' | ') ?? '')
const press = async (page: Page, key: string, times = 1) => {
  for (let i = 0; i < times; i++) {
    await page.keyboard.press(key)
    await page.waitForTimeout(150)
  }
}

async function open(page: Page, bench = 'sport-stats', first = 'stats-bout'): Promise<string[]> {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto('/#bench/' + bench)
  await expect(page.getByTestId('sport-stats')).toBeVisible({ timeout: 20_000 })
  await expect(page.locator(`[data-testid^="${first}"][data-focused]`)).toHaveCount(1)
  return errors
}

test('stats: a row per sport, down to the last', async ({ page }) => {
  const errors = await open(page)
  await page.screenshot({ path: SHOTS + 'top.png' })
  await press(page, 'ArrowDown')
  expect(await focused(page)).toContain('Champions League')
  await press(page, 'ArrowDown')
  expect(await focused(page)).toContain('Drivers')
  await press(page, 'ArrowRight', 2)
  expect(await focused(page)).toContain('Next race')
  await page.waitForTimeout(450)
  await page.screenshot({ path: SHOTS + 'formula-1.png' })
  await press(page, 'ArrowDown', 6)
  await page.waitForTimeout(450)
  await page.screenshot({ path: SHOTS + 'bottom.png' })
  expect(errors).toEqual([])
})

test('stats: every darts match is a button that opens that match', async ({ page }) => {
  const errors = await open(page)
  const bouts = page.getByTestId('stats-bout')
  const count = await bouts.count()
  expect(count).toBeGreaterThan(1)
  // To the first one, which is not the one the remote starts on.
  await press(page, 'ArrowLeft', count)
  const names = (await bouts.first().innerText()).split('\n').filter((it) => it.trim().length > 3)
  const [one, two] = names
  const other = (await bouts.nth(1).innerText()).split('\n').filter((it) => it.trim().length > 3)[0]!
  expect(names.length).toBeGreaterThan(1)
  expect(await focused(page)).toContain(one!)
  await page.screenshot({ path: SHOTS + 'darts-match.png' })
  await press(page, 'Enter')
  // That match, not the one of the day.
  const head = page.getByTestId('darts-match-header')
  await expect(head).toContainText(one!)
  await expect(head).toContainText(two!)
  await expect(head).not.toContainText(other)
  await page.waitForTimeout(450)
  await page.screenshot({ path: SHOTS + 'darts-match-open.png' })
  // Back is on the same match.
  await press(page, 'Escape')
  await expect(page.getByTestId('tournament-panel')).toHaveCount(0)
  await expect.poll(() => focused(page)).toContain(one!)
  expect(errors).toEqual([])
})

test('stats: each card of Formula 1 opens its own part, and Back goes straight to that card', async ({ page }) => {
  const errors = await open(page)
  await press(page, 'ArrowDown', 2)
  const panel = page.getByTestId('season-panel')
  for (const [card, has, hasNot] of [
    ['stats-drivers', 'Norris', 'McLaren'],
    ['stats-teams', 'McLaren', 'Norris'],
    ['stats-next', 'Practice 1', 'McLaren'],
  ] as const) {
    const id = () => page.evaluate(() => document.querySelector('[data-focused]')?.closest('[data-testid]')?.getAttribute('data-testid'))
    await expect.poll(id).toBe(card)
    await press(page, 'Enter')
    await expect(panel).toContainText(has)
    await expect(panel).not.toContainText(hasNot)
    await page.waitForTimeout(450)
    await page.screenshot({ path: SHOTS + 'f1-' + card + '.png' })
    // Every place the remote is on from here: no other tile may light up on the way back.
    await page.evaluate(() => {
      const seen: string[] = []
      ;(window as unknown as { seen: string[] }).seen = seen
      const look = () => {
        document.querySelectorAll('[data-focused]').forEach((it) => seen.push(it.closest('[data-testid]')?.getAttribute('data-testid') ?? '?'))
        requestAnimationFrame(look)
      }
      new MutationObserver(() => document.querySelectorAll('[data-focused]').forEach((it) => seen.push(it.closest('[data-testid]')?.getAttribute('data-testid') ?? '?'))).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-focused'] })
      look()
    })
    await press(page, 'Escape')
    await expect(panel).toHaveCount(0)
    await page.waitForTimeout(300)
    const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen)
    expect(seen.filter((it) => it.startsWith('stats-') && it !== card)).toEqual([])
    expect(await id()).toBe(card)
    await press(page, 'ArrowRight')
  }
  expect(errors).toEqual([])
})

test('stats: a league with its table, results and what is coming; Back returns to its card', async ({ page }) => {
  const errors = await open(page, 'sport-stats?follow=1', 'stats-FOOTBALL:')
  await press(page, 'ArrowDown', 2)
  await press(page, 'ArrowRight')
  await press(page, 'Enter')
  const panel = page.getByTestId('league-panel')
  await expect(panel).toBeVisible()
  await page.waitForTimeout(450)
  await expect(panel).toContainText('PSV')
  await page.screenshot({ path: SHOTS + 'league.png' })
  await press(page, 'ArrowRight')
  await page.waitForTimeout(300)
  await page.screenshot({ path: SHOTS + 'league-results.png' })
  await press(page, 'ArrowRight')
  await page.waitForTimeout(300)
  await page.screenshot({ path: SHOTS + 'league-coming.png' })
  await press(page, 'Escape')
  await expect(panel).toHaveCount(0)
  await expect.poll(() => focused(page)).toContain('Premier League')
  await press(page, 'Escape')
  expect(await page.evaluate(() => window.__alerts?.log ?? [])).toEqual(['back'])
  expect(errors).toEqual([])
})

test('stats: a basketball game opens from the results; Back returns to its line', async ({ page }) => {
  const errors = await open(page)
  for (let i = 0; i < 8 && !(await focused(page)).includes('NBA'); i++) await press(page, 'ArrowDown')
  expect(await focused(page)).toContain('NBA')
  await press(page, 'Enter')
  const panel = page.getByTestId('league-panel')
  await expect(panel).toBeVisible()
  await page.waitForTimeout(450)
  await press(page, 'ArrowRight')
  await press(page, 'ArrowDown', 2)
  const line = await focused(page)
  expect(line).toContain('–')
  await press(page, 'Enter')
  const match = page.getByTestId('match-panel')
  await expect(match).toBeVisible()
  await expect(match).toContainText('Rebounds')
  await page.waitForTimeout(450)
  await page.screenshot({ path: SHOTS + 'nba-game.png' })
  await press(page, 'Escape')
  await expect(panel).toBeVisible()
  await expect.poll(() => focused(page)).toBe(line)
  expect(errors).toEqual([])
})

test('stats: switching a league on puts it on the page', async ({ page }) => {
  const errors = await open(page)
  await press(page, 'ArrowDown')
  await press(page, 'ArrowRight', 2)
  expect(await focused(page)).toContain('Choose leagues')
  await press(page, 'Enter')
  const panel = page.getByTestId('choose-leagues')
  await expect(panel).toBeVisible()
  await page.waitForTimeout(450)
  await page.screenshot({ path: SHOTS + 'choose.png' })
  expect(await focused(page)).toContain('Eredivisie')
  await press(page, 'Enter')
  await press(page, 'Escape')
  await expect(panel).toHaveCount(0)
  await expect.poll(() => focused(page)).toContain('3 of 12 on')
  await expect(page.getByTestId('stats-ned.1')).toBeVisible()
  expect(errors).toEqual([])
})

const focusedId = (page: Page) => page.evaluate(() => document.querySelector('[data-focused]')?.closest('[data-testid]')?.getAttribute('data-testid') ?? '')

// A league that is on the page goes before one that is not.
const openToday = (page: Page) => open(page, 'sport-stats?today=1&follow=1', 'stats-match-eng.14')

test('stats: the matches of today come first, and open their own stats', async ({ page }) => {
  const errors = await openToday(page)
  await page.waitForTimeout(450)
  await page.screenshot({ path: SHOTS + 'today.png' })
  await press(page, 'ArrowRight')
  await expect.poll(() => focusedId(page)).toBe('stats-match-ned.14')
  await press(page, 'Enter')
  await expect(page.getByTestId('match-panel')).toBeVisible()
  await press(page, 'Escape')
  await expect(page.getByTestId('match-panel')).toHaveCount(0)
  await expect.poll(() => focusedId(page)).toBe('stats-match-ned.14')
  expect(errors).toEqual([])
})

test('stats: a followed club with its results, matches to come and squad; Back returns to its card', async ({ page }) => {
  const errors = await openToday(page)
  await press(page, 'ArrowDown')
  const card = await focusedId(page)
  expect(card).toContain('stats-FOOTBALL:')
  expect(await focused(page)).toContain('PSV')
  await press(page, 'Enter')
  const panel = page.getByTestId('club-panel')
  await expect(panel).toContainText('PSV')
  await page.waitForTimeout(450)
  await page.screenshot({ path: SHOTS + 'club-results.png' })
  // A result opens its match; Back is on the same line.
  await press(page, 'ArrowDown', 2)
  const line = await focused(page)
  await press(page, 'Enter')
  await expect(page.getByTestId('match-panel')).toBeVisible()
  await press(page, 'Escape')
  await expect.poll(() => focused(page)).toBe(line)
  await press(page, 'ArrowUp', 2)
  await press(page, 'ArrowRight', 2)
  await expect(panel).toContainText('Tolu Arokodare')
  await page.waitForTimeout(450)
  await page.screenshot({ path: SHOTS + 'club-squad.png' })
  await press(page, 'Escape')
  await expect(panel).toHaveCount(0)
  await expect.poll(() => focusedId(page)).toBe(card)
  expect(errors).toEqual([])
})

test('stats: the logo of a league stays light on the card the remote is on', async ({ page }) => {
  await openToday(page)
  const logo = page.locator('[data-testid="stats-match-eng.14"] [data-testid=league-logo]')
  await expect(logo.locator('img')).toHaveCount(1)
  expect(await logo.locator('> span').first().evaluate((el) => getComputedStyle(el).opacity)).toBe('1')
})
