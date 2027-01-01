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

async function open(page: Page, bench = 'sport-stats'): Promise<string[]> {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto('/#bench/' + bench)
  await expect(page.getByTestId('sport-stats')).toBeVisible({ timeout: 20_000 })
  await expect.poll(() => focused(page)).toContain('World Darts Championship')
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

test('stats: a league with its table, results and what is coming; Back returns to its card', async ({ page }) => {
  const errors = await open(page, 'sport-stats?follow=1')
  await press(page, 'ArrowDown')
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
