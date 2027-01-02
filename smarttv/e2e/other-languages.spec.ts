import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { devices, expect, test, type Page } from '@playwright/test'
import { shots } from './shots'

// "Search all languages" (src/data/OtherTitles.ts), on the TV and on the phone: what the provider has in a language
// the viewer does not follow is found when asked for, says what it is in, and opens like any other title.

const BUILT = existsSync(fileURLToPath(new URL('../dist/phone/index.html', import.meta.url)))
const SHOTS = shots('other-languages')
test.setTimeout(90_000)

/** The provider has Sintel in a Turkish folder too, and seven films that are only there. */
async function withTurkish(page: Page): Promise<void> {
  await page.route(/opensubtitles/i, (route) => route.fulfill({ status: 503, body: '' }))
  await page.route(/get_vod_categories/, async (route) => {
    const answer = await route.fetch()
    const list = (await answer.json()) as unknown[]
    await route.fulfill({ response: answer, json: list.concat([{ category_id: '990', category_name: 'Turkish Movies' }]) })
  })
  await page.route(/get_vod_streams/, async (route) => {
    const answer = await route.fetch()
    const list = (await answer.json()) as Array<Record<string, unknown>>
    const film = list.find((x) => String(x.name).indexOf('Sintel') === 0)!
    const turkish = (n: number, name: string) => ({ ...film, name, stream_id: 9900 + n, category_id: '990', tmdb: '' })
    await route.fulfill({ response: answer, json: list.concat([turkish(0, film.name as string), ...[1, 2, 3, 4, 5, 6, 7].map((n) => turkish(n, `Sintelya ${n} (201${n})`))]) })
  })
}

const errorsOf = (page: Page): string[] => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  return errors
}
const focusedText = (page: Page) => page.evaluate(() => (document.querySelector('[data-focused]') as HTMLElement | null)?.innerText.trim() ?? '')
const focusedCell = (page: Page) => page.evaluate(() => document.querySelector('[data-focused]')?.closest('[data-cell]')?.getAttribute('data-cell') ?? null)

test.describe('on the TV', () => {
  const at = (page: Page) =>
    page.evaluate(() => {
      const r = document.querySelector('[data-focused]')!.getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    })
  /** Walks the remote over the keys to this one and presses OK. */
  async function typeKey(page: Page, key: string): Promise<void> {
    const to = (await page.getByText(key.toUpperCase(), { exact: true }).first().boundingBox())!
    for (let i = 0; i < 40; i++) {
      if ((await focusedText(page)) === key.toUpperCase()) return page.keyboard.press('Enter')
      const from = await at(page)
      const down = to.y + to.height / 2 - from.y
      await page.keyboard.press(Math.abs(down) > 20 ? (down > 0 ? 'ArrowDown' : 'ArrowUp') : to.x + to.width / 2 > from.x ? 'ArrowRight' : 'ArrowLeft')
      await page.waitForTimeout(40)
    }
    throw new Error('could not reach ' + key)
  }
  async function type(page: Page, text: string): Promise<void> {
    await page.goto('/#bench/search')
    await expect(page.locator('[data-testid="search-field"][data-focused]')).toHaveCount(1, { timeout: 15_000 })
    await page.waitForTimeout(800)
    await page.keyboard.press('Enter')
    await expect.poll(() => focusedText(page)).toBe('A')
    for (const k of text.split('')) await typeKey(page, k)
    await page.waitForTimeout(1500)
  }
  const button = (page: Page) => page.getByText('Search all languages', { exact: true })
  /** Right out of the keys, then down to the button. */
  async function toButton(page: Page): Promise<void> {
    for (let i = 0; i < 24 && (await focusedText(page)) !== 'Search all languages'; i++) {
      const inside = await page.evaluate(() => document.querySelector('[data-focused]')!.getBoundingClientRect().left > 600)
      await page.keyboard.press(inside ? 'ArrowDown' : 'ArrowRight')
      await page.waitForTimeout(150)
    }
    expect(await focusedText(page)).toBe('Search all languages')
  }

  test('the button under the results, and what it finds under a heading of its own', async ({ page }) => {
    const errors = errorsOf(page)
    await withTurkish(page)
    await type(page, 'sintel')
    await expect(button(page)).toBeVisible()
    await toButton(page)
    await page.screenshot({ path: SHOTS + 'tv-button.png' })
    await page.keyboard.press('Enter')
    await expect(page.getByText('In other languages', { exact: true })).toBeVisible()
    await expect.poll(() => focusedCell(page)).toBe('m:n:sintelya 7:2017')
    // Sintel itself is there already: not once more in Turkish.
    await expect(page.locator('[data-cell]', { hasText: 'Turkish' })).toHaveCount(7)
    await page.waitForTimeout(600)
    await page.screenshot({ path: SHOTS + 'tv-found.png' })
    await page.keyboard.press('ArrowDown')
    await expect.poll(() => focusedCell(page)).toBe('m:n:sintelya 2:2012')
    await page.keyboard.press('Enter')
    const calls = await page.evaluate(() => (window as unknown as { __nav: Array<{ name: string; arg: unknown }> }).__nav)
    expect(JSON.stringify(calls[calls.length - 1])).toContain('m:n:sintelya 2:2012')
    expect(errors).toEqual([])
  })

  test('with nothing in the viewer’s languages the button is there too, and says so when there is nothing at all', async ({ page }) => {
    await withTurkish(page)
    await type(page, 'qqq')
    await toButton(page)
    await page.keyboard.press('Enter')
    await expect(page.getByText('Nothing in other languages either', { exact: false })).toBeVisible()
    await expect.poll(() => focusedText(page)).toBe('Search all languages')
    await page.screenshot({ path: SHOTS + 'tv-nothing.png' })
  })
})

test.describe('on the phone', () => {
  const { defaultBrowserType: _webkit, ...iphone } = devices['iPhone 14']
  test.use({ ...iphone, baseURL: `http://127.0.0.1:${Number(process.env.PHONE_PORT ?? 5196)}`, locale: 'en-US' })
  test.skip(!BUILT, 'needs dist/phone')

  test('found, opened, and only for that one search', async ({ page }) => {
    const errors = errorsOf(page)
    await withTurkish(page)
    await page.goto('/')
    await page.getByTestId('login-server').fill('http://127.0.0.1:8189')
    await page.getByTestId('login-username').fill('demo')
    await page.getByTestId('login-password').fill('demo')
    await page.getByTestId('login-submit').tap()
    await page.getByRole('button', { name: 'Continue' }).tap()
    await expect(page.locator('nav')).toBeVisible({ timeout: 60_000 })
    await page.getByRole('button', { name: 'Search' }).tap()
    const search = page.locator('[data-tab="search"]')
    await search.locator('input').fill('sintel')
    const ask = search.getByRole('button', { name: 'Search all languages' })
    await expect(ask).toBeVisible()
    await expect(search.getByRole('button', { name: /Sintelya/ })).toHaveCount(0)
    await ask.tap()
    await expect(search.getByText('In other languages')).toBeVisible()
    await expect(search.getByRole('button', { name: /Sintelya/ })).toHaveCount(7)
    await expect(search.getByText('Turkish', { exact: true })).toHaveCount(7)
    await page.waitForTimeout(400)
    await page.screenshot({ path: SHOTS + 'phone-found.png' })

    await search.locator('input').fill('sintely')
    await expect(search.getByText('In other languages')).toHaveCount(0)
    await expect(ask).toBeVisible()
    await ask.tap()
    await search.getByRole('button', { name: 'Sintelya 7' }).tap()
    await expect(page.getByRole('button', { name: 'Play' }).first()).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText('2017').first()).toBeVisible()
    await page.waitForTimeout(600)
    await page.screenshot({ path: SHOTS + 'phone-title.png' })
    expect(errors).toEqual([])
  })
})
