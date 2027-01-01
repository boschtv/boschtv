import { expect, test, type Page } from '@playwright/test'
import { wakePointer } from './pointer-helpers'
import { shots } from './shots'

// The languages and countries in Settings > What you want to see (Choices.kt), with the keyboard as the remote.

const SHOTS = shots('choices')

const press = async (page: Page, key: string, n = 1) => {
  for (let i = 0; i < n; i++) {
    await page.keyboard.press(key)
    await page.waitForTimeout(120)
  }
}
const focused = (page: Page) => page.locator('[data-focused]')
const list = (page: Page, id: string) => page.getByTestId(id)
/** What the remote is on, on one line: "2 English", "All channels". */
const at = async (page: Page) => (await focused(page).innerText()).replace(/\s+/g, ' ').trim()
/** The tiles as they stand on the screen: "1 Persian (Farsi)", "2 English". */
const tiles = (page: Page, id: string) =>
  list(page, id).evaluate((el) =>
    (Array.from(el.querySelectorAll('[data-key], div')) as HTMLElement[])
      .filter((d) => /^\d+\s/.test(d.innerText) && d.children.length > 1 && Array.from(d.children).every((c) => c.tagName === 'SPAN'))
      .map((d) => ({ text: d.innerText.replace(/\s+/g, ' ').trim(), at: d.getBoundingClientRect() }))
      // The middle of a tile, in lines of 20 px: the one the remote is on is a little larger.
      .map((d) => ({ text: d.text, x: d.at.left, y: Math.round((d.at.top + d.at.bottom) / 40) }))
      .sort((a, b) => a.y - b.y || a.x - b.x)
      .map((d) => d.text),
  )
/** Presses [key] until the remote is on [text]. */
const goTo = async (page: Page, text: RegExp, key = 'ArrowRight') => {
  for (let i = 0; i < 80; i++) {
    if (text.test(await at(page))) return
    await press(page, key)
  }
  throw new Error('not reached: ' + String(text))
}
const open = async (page: Page) => {
  await expect(page.getByText(/^Settings$/)).toBeVisible()
  await expect(list(page, 'languages')).toBeVisible()
  await page.waitForTimeout(500)
}

test('a language is added, put first with Reorder, and taken away; it stays after a reload', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto('/#bench/settings')
  await open(page)
  // An English-speaking browser: English alone, so there is nothing to put in order.
  expect(await tiles(page, 'languages')).toEqual(['1 English'])
  await expect(list(page, 'languages').getByText('Reorder', { exact: true })).toHaveCount(0)
  await press(page, 'ArrowRight')
  expect(await at(page)).toBe('1 English')
  // The last one always stays.
  await press(page, 'Enter')
  await expect(page.getByTestId('side-panel').getByText(/One always stays/)).toBeVisible()
  await press(page, 'Escape')
  await expect(page.getByTestId('side-panel')).toHaveCount(0)
  await expect.poll(() => at(page)).toBe('1 English')

  await goTo(page, /^Add$/)
  await press(page, 'Enter')
  await expect(page.getByTestId('side-panel')).toBeVisible()
  await page.waitForTimeout(300)
  await page.screenshot({ path: SHOTS + 'add-language.png' })
  await goTo(page, /^Persian \(Farsi\)/, 'ArrowDown')
  await press(page, 'Enter')
  // At the end of the list, and the remote is on it.
  await expect(page.getByTestId('side-panel')).toHaveCount(0)
  await expect.poll(() => at(page)).toBe('2 Persian (Farsi)')

  // Reorder: OK picks one up, Left moves it, Back puts it back, OK puts it down.
  await goTo(page, /^Reorder$/)
  await press(page, 'Enter')
  await expect(list(page, 'languages').getByText('Choose the one to move, and press OK.')).toBeVisible()
  await expect.poll(() => at(page)).toBe('1 English')
  await press(page, 'ArrowRight')
  await press(page, 'Enter')
  await expect(page.getByTestId('held')).toHaveText(/Persian/)
  await page.waitForTimeout(300)
  await page.screenshot({ path: SHOTS + 'held.png' })
  await press(page, 'ArrowLeft')
  await page.waitForTimeout(400)
  expect(await tiles(page, 'languages')).toEqual(['1 Persian (Farsi)', '2 English'])
  await press(page, 'Escape')
  await page.waitForTimeout(400)
  expect(await tiles(page, 'languages')).toEqual(['1 English', '2 Persian (Farsi)'])
  await press(page, 'Enter')
  // In the hand it stays in its line, and at the end of it.
  await press(page, 'ArrowDown')
  await press(page, 'ArrowLeft', 3)
  await expect(page.getByTestId('held')).toHaveText(/1\s*Persian/)
  await press(page, 'Enter')
  await expect(page.getByTestId('held')).toHaveCount(0)
  await goTo(page, /^Done$/)
  await press(page, 'Enter')
  await expect.poll(() => at(page)).toBe('Reorder')
  await page.waitForTimeout(500)

  await page.reload()
  await open(page)
  expect(await tiles(page, 'languages')).toEqual(['1 Persian (Farsi)', '2 English'])

  // Taken away again: the remote goes on to the one that is left.
  await press(page, 'ArrowRight')
  await press(page, 'Enter')
  await goTo(page, /^Remove Persian \(Farsi\)$/, 'ArrowDown')
  await press(page, 'Enter')
  await expect.poll(() => at(page)).toBe('1 English')
  expect(await tiles(page, 'languages')).toEqual(['1 English'])
  expect(errors).toEqual([])
})

test('a country is added with the mouse, for its sport only, and moved with the arrows beside it', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto('/#bench/settings')
  await open(page)
  const countries = list(page, 'countries')
  const before = await tiles(page, 'countries')
  await wakePointer(page)
  await countries.getByText('Add', { exact: true }).click()
  const panel = page.getByTestId('side-panel')
  await expect(panel).toBeVisible()
  await page.waitForTimeout(400)
  await panel.getByText('Austria', { exact: true }).click()
  await expect(panel).toHaveCount(0)
  const mine = before.length + 1 + ' Austria'
  expect(await tiles(page, 'countries')).toEqual(before.concat([mine]))

  await page.waitForTimeout(300)
  await countries.getByText('Austria', { exact: true }).click()
  await expect(panel.getByText('All channels', { exact: true })).toBeVisible()
  await page.waitForTimeout(400)
  await page.screenshot({ path: SHOTS + 'country.png' })
  await panel.getByText('Sport only', { exact: true }).click()
  await expect(panel).toHaveCount(0)
  expect(await tiles(page, 'countries')).toEqual(before.concat([mine + ' Sport only']))

  await page.waitForTimeout(300)
  await countries.getByText('Reorder', { exact: true }).click()
  await page.waitForTimeout(300)
  await countries.getByText('Austria', { exact: true }).click()
  await expect(page.getByTestId('held')).toBeVisible()
  await page.waitForTimeout(300)
  // A click on another one puts it there; a click on the one in the hand puts it down.
  await countries.getByText(before[0].replace(/^\d+ /, '').replace(/ Sport only$/, ''), { exact: true }).click()
  await page.waitForTimeout(400)
  expect((await tiles(page, 'countries'))[0]).toBe('1 Austria Sport only')
  await countries.getByText('Austria', { exact: true }).click()
  await expect(page.getByTestId('held')).toHaveCount(0)
  await countries.getByText('Done', { exact: true }).click()
  await page.waitForTimeout(500)
  await page.reload()
  await open(page)
  expect((await tiles(page, 'countries'))[0]).toBe('1 Austria Sport only')
  expect(errors).toEqual([])
})

test.describe('a TV in Dutch', () => {
  test.use({ locale: 'nl-NL' })
  test('the app in English: only its own texts, what is watched stays Dutch', async ({ page }) => {
    await page.goto('/#bench/settings')
    await expect(page.getByText(/^Instellingen$/)).toBeVisible()
    await page.waitForTimeout(500)
    await goTo(page, /^App$/, 'ArrowDown')
    await press(page, 'ArrowRight')
    await expect(focused(page)).toContainText('Zelfde als dit apparaat')
    await press(page, 'Enter')
    await goTo(page, /^English$/, 'ArrowDown')
    await page.screenshot({ path: SHOTS + 'app-language.png' })
    await press(page, 'Enter')
    await expect(page.getByText(/^Settings$/)).toBeVisible()
    await page.waitForTimeout(500)
    await expect(list(page, 'languages')).toBeVisible()
    expect((await tiles(page, 'languages'))[0]).toBe('1 Dutch')
  })
})
