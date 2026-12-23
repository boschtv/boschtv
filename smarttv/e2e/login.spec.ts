import { wakePointer } from './pointer-helpers'
import { expect, test, type Page } from '@playwright/test'
import { shots } from './shots'

// The login screen (ui/Login.kt) and the phone setup (setup/SetupServer.kt) in the workbench, driven with
// the keyboard as the remote. Sizes are the Android dp numbers; 1 dp = 2 px. A browser has no server for
// a phone, so `qr=1` gives the screen a made-up one and `window.__phone(method, path, body)` acts as the
// phone (src/ui/Login.bench.tsx).

const SHOTS = shots('login')

function watch(page: Page, errors: string[]): void {
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => {
    // A refused connection is what the wrong-server test asks for; the free guide may not be read by a page.
    if (m.type() === 'error' && m.text().indexOf('Failed to load resource') < 0 && m.text().indexOf('epgshare') < 0) errors.push(m.text())
  })
}

const press = async (page: Page, key: string, n = 1) => {
  for (let i = 0; i < n; i++) {
    await page.keyboard.press(key)
    await page.waitForTimeout(60)
  }
}
const focusedText = (page: Page) => page.evaluate(() => (document.querySelector('[data-focused]') as HTMLElement | null)?.innerText ?? null)
const field = (page: Page, i: number) => page.locator('input').nth(i).locator('xpath=..')
const typingIn = (page: Page) => page.evaluate(() => Array.prototype.indexOf.call(document.querySelectorAll('input'), document.activeElement))

type Answer = { status: number; headers: Record<string, string>; body: string } | null | 'not listening'
const phone = (page: Page, method: string, body = '') =>
  page.evaluate(([m, b]) => (window as unknown as { __phone: (m: string, p: string, b: string) => Answer }).__phone(m!, '/', b!), [method, body])

test('without a server for the phone: no card, the form takes the whole row', async ({ page }) => {
  const errors: string[] = []
  watch(page, errors)
  await page.goto('/#bench/login?login=no')
  await expect(page.getByText('boschtv')).toBeVisible()
  await page.waitForTimeout(500)
  // The first thing in focus is the Log in button (Login.kt: first.requestFocus()).
  expect(await focusedText(page)).toMatch(/Log in/)
  await expect(page.locator('[data-qr]')).toHaveCount(0)
  // Row padding 72 dp on both sides, the column has weight 1: 960 - 144 = 816 dp. A field is 54 dp high.
  const f0 = (await field(page, 0).boundingBox())!
  expect(f0.x).toBe(144)
  expect(f0.width).toBe(1632)
  expect(f0.height).toBe(108)
  await page.screenshot({ path: SHOTS + 'no-card.png' })
  expect(errors).toEqual([])
})

test('the QR card: place, size, texts, address', async ({ page }) => {
  await page.goto('/#bench/login?login=no&qr=1')
  await expect(page.locator('[data-qr]')).toBeVisible()
  await page.waitForTimeout(500)
  // Column(width 300 dp) 72 dp right of the form; Image 220 dp, corner 16 dp, padding 14 dp.
  const card = (await page.locator('[data-qr]').boundingBox())!
  expect(card.width).toBe(440)
  expect(card.height).toBe(440)
  expect(card.x).toBe(1920 - 144 - 600 + 80)
  expect(await page.locator('[data-qr]').evaluate((e) => getComputedStyle(e).borderRadius)).toBe('32px')
  const qr = (await page.locator('[data-qr] canvas').boundingBox())!
  expect(qr.width).toBe(384)
  expect(await page.locator('[data-qr]').getAttribute('data-qr')).toBe('http://192.168.1.23:8765')
  expect(await page.locator('[data-qr]').getAttribute('aria-label')).toContain('http://192.168.1.23:8765')
  await expect(page.getByText('Easier: scan with your phone')).toBeVisible()
  await expect(page.getByText(/same Wi-Fi network\.\s*http:\/\/192\.168\.1\.23:8765/)).toBeVisible()
  // The fields are as wide as next to the card on Android: 816 - 72 - 300 = 444 dp.
  expect((await field(page, 0).boundingBox())!.width).toBe(888)
  // The code is drawn: dark modules in the corner (a finder pattern), light in the quiet zone.
  const px = await page.locator('[data-qr] canvas').evaluate((c: HTMLCanvasElement) => {
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
    const at = (x: number, y: number) => d[(y * c.width + x) * 4]
    return [c.width, at(0, 0), at(4, 4)]
  })
  expect(px).toEqual([33, 255, 10])
  await page.screenshot({ path: SHOTS + 'card.png' })
})

test('a phone sends the login: the fields fill, the TV logs in, the phone hears it was sent', async ({ page }) => {
  const errors: string[] = []
  watch(page, errors)
  await page.goto('/#bench/login?login=no&qr=1')
  await expect(page.locator('[data-qr]')).toBeVisible()

  // The page itself, as the phone opens it.
  const get = (await phone(page, 'GET')) as Exclude<Answer, null | 'not listening'>
  expect(get.status).toBe(200)
  expect(get.body).toContain('<form method="post" action="/">')
  // Rubbish is closed without an answer; a half form is asked again.
  expect(await phone(page, 'POST', 'host=%zz')).toBeNull()
  expect(((await phone(page, 'POST', 'host=&user=demo&pass=')) as { body: string }).body).toContain('Enter a link, or server, username and password.')

  const sent = (await phone(page, 'POST', 'link=&host=http%3A%2F%2F127.0.0.1%3A8189&user=demo&pass=demo')) as { body: string }
  expect(sent.body).toContain('<p class="msg">Sent. Look at your TV.</p>')
  expect(sent.body).not.toContain('<p class="msg"></p>')
  // The language step follows the quick check of the login, as after typing it.
  await expect(page.getByText('Your languages and countries', { exact: true })).toBeVisible({ timeout: 15000 })
  await page.screenshot({ path: SHOTS + 'phone-sent.png' })
  // As on Android the server lives as long as LoginScreen, which also draws the language step (its
  // DisposableEffect comes before the early return); a second login from a phone is ignored there.
  expect(((await phone(page, 'GET')) as { status: number }).status).toBe(200)
  expect(errors).toEqual([])
})

test('a pasted link on the phone fills all three', async ({ page }) => {
  await page.goto('/#bench/login?login=no&qr=1')
  await expect(page.locator('[data-qr]')).toBeVisible()
  const link = 'http://127.0.0.1:1/get.php?username=abc&password=def&type=m3u_plus'
  await phone(page, 'POST', 'link=' + encodeURIComponent(link))
  await expect(page.locator('input').nth(0)).toHaveValue('http://127.0.0.1:1')
  await expect(page.locator('input').nth(1)).toHaveValue('abc')
  await expect(page.locator('input').nth(2)).toHaveValue('def')
  // A password from the phone shows as dots too: the TV is in view of the whole room.
  expect(await page.locator('input').nth(2).getAttribute('type')).toBe('password')
  await expect(page.getByText(/didn't work/).first()).toBeVisible({ timeout: 15000 })
})

test('typing: Next goes on typing in the next field, Done closes, the cursor shows on the field with the remote', async ({ page }) => {
  const errors: string[] = []
  watch(page, errors)
  await page.goto('/#bench/login?login=no&qr=1')
  await page.waitForTimeout(500)
  await press(page, 'ArrowUp', 3)
  // The field with the remote has the white border and Compose's cursor (2 dp, as tall as the line).
  expect(await field(page, 0).evaluate((e) => getComputedStyle(e).borderTopColor)).toBe('rgb(242, 245, 252)')
  const caret = (await field(page, 0).locator('span[aria-hidden] > span').boundingBox())!
  expect(caret.width).toBe(4)
  expect(caret.height).toBeCloseTo(44.2, 0)
  await press(page, 'Enter')
  expect(await typingIn(page)).toBe(0)
  await page.keyboard.type('http://127.0.0.1:9')
  await press(page, 'Enter')
  expect(await typingIn(page)).toBe(1)
  await page.keyboard.type('demo')
  await press(page, 'Enter')
  expect(await typingIn(page)).toBe(2)
  await page.keyboard.type('demo')
  await press(page, 'Enter')
  expect(await typingIn(page)).toBe(-1)
  await page.screenshot({ path: SHOTS + 'typed.png' })
  await press(page, 'ArrowDown')
  expect(await focusedText(page)).toMatch(/Log in/)
  await press(page, 'Enter')
  await expect(page.getByText(/didn't work/).first()).toBeVisible({ timeout: 15000 })
  await page.screenshot({ path: SHOTS + 'wrong-server.png' })
  expect(errors).toEqual([])
})

test('with a computer keyboard: a click starts typing, Tab and Shift+Tab move between the fields', async ({ page }) => {
  const errors: string[] = []
  watch(page, errors)
  await page.goto('/#bench/login?login=no&qr=1')
  await page.waitForTimeout(500)
  await wakePointer(page)
  await field(page, 0).click()
  expect(await typingIn(page)).toBe(0)
  await page.keyboard.type('http://127.0.0.1:9')
  await page.keyboard.press('Tab')
  expect(await typingIn(page)).toBe(1)
  await page.keyboard.type('demo')
  await page.keyboard.press('Shift+Tab')
  expect(await typingIn(page)).toBe(0)
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  expect(await typingIn(page)).toBe(2)
  await page.keyboard.type('demo')
  // From the last field Tab goes on to the button.
  await page.keyboard.press('Tab')
  expect(await typingIn(page)).toBe(-1)
  expect(await focusedText(page)).toMatch(/Log in/)
  expect(await page.locator('input').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value))).toEqual(['http://127.0.0.1:9', 'demo', 'demo'])
  expect(errors).toEqual([])
})

test('empty fields: the hint to fill in all three', async ({ page }) => {
  await page.goto('/#bench/login?login=no')
  await expect.poll(() => focusedText(page)).toMatch(/Log in/)
  await press(page, 'Enter')
  await expect(page.getByText('Enter server, username and password.')).toBeVisible()
})

test('a TV with a server but no network address shows no card; add-a-subscription has one', async ({ page }) => {
  await page.goto('/#bench/login?login=no&qr=none')
  await expect(page.getByText('boschtv')).toBeVisible()
  await page.waitForTimeout(300)
  await expect(page.locator('[data-qr]')).toHaveCount(0)
  expect((await field(page, 0).boundingBox())!.width).toBe(1632)
  await page.goto('/#bench/login-add?login=no&qr=1')
  await page.reload()
  await expect(page.getByText('Add another IPTV subscription')).toBeVisible()
  await expect(page.locator('[data-qr]')).toBeVisible()
})

test('the page a phone gets', async ({ page }) => {
  await page.goto('/#bench/phone-page?login=no&form=iptv&message=Sent%20to%20the%20TV.')
  const frame = page.frameLocator('iframe')
  await expect(frame.locator('h1')).toBeVisible()
  await expect(frame.locator('textarea#link')).toBeVisible()
  await expect(frame.locator('button[type=submit]')).toBeVisible()
  await page.screenshot({ path: SHOTS + 'phone-page.png' })
  await page.goto('/#bench/phone-page?login=no&form=subtitles')
  await page.reload()
  await expect(page.frameLocator('iframe').locator('input#user')).toBeVisible()
})
