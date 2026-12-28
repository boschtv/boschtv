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
const pills = (page: Page, list: string) =>
  page.evaluate((id) => ((document.querySelector(`[data-testid="${id}"]`) as HTMLElement).firstElementChild as HTMLElement).innerText.replace(/\u00a0/g, ' ').split(/\n+/).map((s) => s.replace(/\s+/g, ' ').trim()), list)
/** Moves right until the button in focus says [text]. */
const goTo = async (page: Page, text: RegExp, key = 'ArrowRight') => {
  for (let i = 0; i < 80; i++) {
    if (text.test(await focused(page).innerText())) return
    await press(page, key)
  }
  throw new Error('not reached: ' + String(text))
}

test('a language is added, moved with the arrows and stays after a reload; a country can be sport only', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto('/#bench/settings')
  await expect(page.getByText(/^Settings$/)).toBeVisible()
  await page.waitForTimeout(500)
  await press(page, 'ArrowDown', 2)
  await expect(page.locator('[data-testid="languages"]')).toBeVisible()
  // An English-speaking browser: English alone, its own country, British sport.
  expect((await pills(page, 'languages')).join('|')).toMatch(/1 English\|.*Add/)
  await press(page, 'ArrowRight')
  await goTo(page, /Add/)
  await press(page, 'Enter')
  await page.screenshot({ path: SHOTS + 'languages.png' })
  await wakePointer(page)
  await page.getByText('Persian (Farsi)', { exact: true }).click()
  await expect(focused(page)).toHaveText(/2.*Persian \(Farsi\)/)
  await page.screenshot({ path: SHOTS + 'added.png' })
  // It is picked up: an arrow on the side it can go to, and left moves it there. At the end it stays.
  const arrow = (to: string) => focused(page).locator(`[data-arrow="${to}"]`)
  await expect(arrow('back')).toHaveCount(1)
  await expect(arrow('forward')).toHaveCount(0)
  await press(page, 'ArrowLeft', 2)
  await expect(focused(page)).toHaveText(/1.*Persian \(Farsi\)/)
  await expect(arrow('back')).toHaveCount(0)
  await page.screenshot({ path: SHOTS + 'moved.png' })
  expect((await pills(page, 'languages')).join('|')).toMatch(/1 Persian \(Farsi\)\|2 English/)
  // With the mouse: a click on the arrow.
  await wakePointer(page)
  await arrow('forward').click()
  await expect(focused(page)).toHaveText(/2.*Persian \(Farsi\)/)
  await arrow('back').click()
  await expect(focused(page)).toHaveText(/1.*Persian \(Farsi\)/)
  // OK sets it down: now right goes to the next one again.
  await press(page, 'Enter')
  await expect(arrow('forward')).toHaveCount(0)
  await press(page, 'ArrowRight')
  await expect(focused(page)).toHaveText(/2.*English/)

  await wakePointer(page)
  await page.locator('[data-testid="countries"]').getByText(/Add/).click()
  await page.waitForTimeout(200)
  await page.screenshot({ path: SHOTS + 'countries.png' })
  const more = page.getByText('More countries', { exact: true })
  if (await more.count()) {
    await more.click()
    // "More countries" is gone: the remote goes on with the first new one.
    await expect(page.locator('[data-testid="countries"] [data-focused]')).toHaveCount(1)
  }
  await page.locator('[data-testid="countries"]').getByText(/^Iran( |$)/).click()
  await expect(focused(page)).toHaveText(/3.*Iran/)
  await page.locator('[data-testid="countries"]').getByText('Sport only', { exact: true }).click()
  await expect(page.locator('[data-testid="countries"]')).toContainText('Iran · Sport only')
  await page.screenshot({ path: SHOTS + 'countries-chosen.png' })

  await page.waitForTimeout(500)
  await page.reload()
  await expect(page.getByText(/^Settings$/)).toBeVisible()
  await page.waitForTimeout(500)
  await press(page, 'ArrowDown', 2)
  expect((await pills(page, 'languages')).join('|')).toMatch(/1 Persian \(Farsi\)\|2 English/)
  await expect(page.locator('[data-testid="countries"]')).toContainText('Iran · Sport only')
  expect(errors).toEqual([])
})

test.describe('a TV in Dutch', () => {
  test.use({ locale: 'nl-NL' })
  test('the app in English: only its own texts, what is watched stays Dutch', async ({ page }) => {
    await page.goto('/#bench/settings')
    await expect(page.getByText(/^Instellingen$/)).toBeVisible()
    await page.waitForTimeout(500)
    await press(page, 'ArrowDown', 5)
    await expect(page.getByText('Zelfde als dit apparaat', { exact: true })).toBeVisible()
    await press(page, 'ArrowRight')
    await goTo(page, /^English$/)
    await page.screenshot({ path: SHOTS + 'app-language.png' })
    await press(page, 'Enter')
    await expect(page.getByText(/^Settings$/)).toBeVisible()
    await page.waitForTimeout(500)
    await press(page, 'ArrowDown', 2)
    expect((await pills(page, 'languages')).join('|')).toMatch(/1 Dutch/)
  })
})
