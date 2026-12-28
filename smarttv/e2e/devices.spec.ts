import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { devices, expect, test, type Browser, type Page } from '@playwright/test'
import { shots } from './shots'

// The same profiles on every device: the question at login and "Your devices" in Settings, on two TVs (the
// workbench with `sync=1`) and a phone, against the real Worker of ../sync on this computer.
// The phone app only takes part when it was built for it: `SYNC_URL=https://sync.test npm run build -- phone`.
// Without `npm ci` in ../sync there is no server, and the tests are skipped.

const SHOTS = shots('devices')
const SERVER = existsSync(fileURLToPath(new URL('../../sync/node_modules', import.meta.url)))
const PHONE = existsSync(fileURLToPath(new URL('../dist/phone/index.html', import.meta.url)))
const PHONE_PORT = Number(process.env.PHONE_PORT ?? 5196)

type Server = { raw: (name: string, init: RequestInit) => Promise<Response>; stop: () => Promise<void> }
let server: Server
/** True: the server is out of reach. */
let down = false

test.skip(!SERVER, 'the sync server is not installed (npm ci in ../sync)')
test.beforeEach(async () => {
  down = false
  // Not a literal: the type check would then want Cloudflare's own types here.
  const at = '../../sync/test/server.ts'
  const { startServer } = (await import(at)) as { startServer: (databases: number) => Promise<Server> }
  server = await startServer(2)
})
test.afterEach(() => server.stop())

async function connect(page: Page): Promise<void> {
  await page.route('https://sync.test/**', async (route) => {
    if (down) return route.abort()
    const r = await server.raw(route.request().url().split('/v1/')[1]!, { method: 'POST', body: route.request().postData() })
    await route.fulfill({ status: r.status, headers: { 'Access-Control-Allow-Origin': '*' }, body: await r.text() })
  })
  await page.route(/opensubtitles/i, (route) => route.fulfill({ status: 503, body: '' }))
}

const focused = (page: Page) => page.evaluate(() => (document.querySelector('[data-focused]') as HTMLElement | null)?.innerText ?? null)
const press = async (page: Page, key: string, n = 1) => {
  for (let i = 0; i < n; i++) {
    await page.keyboard.press(key)
    await page.waitForTimeout(60)
  }
}
/** Moves with [key] until the remote is on [text], then OK. */
async function choose(page: Page, key: string, text: string): Promise<void> {
  for (let i = 0; i < 15 && (await focused(page)) !== text; i++) await press(page, key)
  expect(await focused(page)).toBe(text)
  await press(page, 'Enter')
}

/** A TV of its own (its own storage), at the question after the language step. */
async function tvAtQuestion(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext({ locale: 'en-US' })).newPage()
  await connect(page)
  await page.goto('/#bench/login?login=no&sync=1&qr=1')
  await expect(page.locator('[data-qr]')).toBeVisible()
  await page.evaluate(() =>
    (window as unknown as { __phone: (m: string, p: string, b: string) => unknown }).__phone('POST', '/', 'link=&host=http%3A%2F%2F127.0.0.1%3A8189&user=demo&pass=demo'),
  )
  await expect.poll(() => focused(page), { timeout: 15_000 }).toBe('Continue')
  await press(page, 'Enter')
  return page
}

const loggedIn = (page: Page) => expect(page.getByTestId('bench-source')).toBeVisible({ timeout: 90_000 })

/** The TV's Settings, on "Your devices" with the remote in it. */
async function openDevices(page: Page): Promise<void> {
  await page.goto('/#bench/settings?sync=1')
  await page.reload()
  await expect.poll(() => focused(page), { timeout: 60_000 }).toBe('Subscription')
  await press(page, 'ArrowDown')
  expect(await focused(page)).toBe('Your devices')
  await press(page, 'ArrowRight')
}

test('two TVs: the first shares, the second is allowed in, a removed one keeps going', async ({ browser }) => {
  test.setTimeout(240_000)
  const a = await tvAtQuestion(browser)
  await expect(a.getByText('Use your profiles and history on your other devices too?')).toBeVisible()
  await expect.poll(() => focused(a)).toBe('Yes')
  await a.screenshot({ path: SHOTS + 'tv-first.png' })
  await press(a, 'Enter')
  await loggedIn(a)

  const b = await tvAtQuestion(browser)
  await expect(b.getByText(/already used on another device/)).toBeVisible()
  await expect.poll(() => focused(b)).toBe('Yes')
  await b.screenshot({ path: SHOTS + 'tv-used.png' })
  await press(b, 'Enter')
  await expect(b.getByText('Allow this device')).toBeVisible()
  await b.screenshot({ path: SHOTS + 'tv-waiting.png' })

  await openDevices(a)
  await expect(a.getByText(/wants to use your profiles/)).toBeVisible({ timeout: 10_000 })
  const code = (await a.getByText(/Only allow it when its screen shows/).innerText()).replace(/.*shows /, '')
  await expect(b.getByText(code, { exact: true })).toBeVisible()
  await a.screenshot({ path: SHOTS + 'tv-asks.png' })
  await choose(a, 'ArrowUp', 'Allow')
  // Its button is gone; the remote stays on the page.
  await expect.poll(() => focused(a)).toBe('Make a recovery code')
  await loggedIn(b)
  await expect(a.getByText(/Last used/)).toBeVisible({ timeout: 15_000 })
  await a.screenshot({ path: SHOTS + 'tv-devices.png' })

  // The recovery code brings a third one in without anybody at the others.
  await choose(a, 'ArrowDown', 'Make a recovery code')
  await expect(a.getByText(/Write this code down/)).toBeVisible()
  const recovery = await a.locator('[class*="codeLong"]').innerText()
  await a.screenshot({ path: SHOTS + 'tv-code.png' })
  const c = await tvAtQuestion(browser)
  await expect.poll(() => focused(c)).toBe('Yes')
  await press(c, 'Enter')
  await expect.poll(() => focused(c), { timeout: 10_000 }).toBe('Use the recovery code')
  await press(c, 'Enter')
  await expect(c.locator('input')).toHaveCount(1)
  await c.waitForTimeout(300)
  await press(c, 'Enter')
  await c.keyboard.type('WRONG CODE')
  await press(c, 'Enter')
  await expect(c.getByText(/This code does not work/)).toBeVisible()
  await c.screenshot({ path: SHOTS + 'tv-recovery.png' })
  await c.waitForTimeout(300)
  await c.locator('input').fill(recovery)
  await choose(c, 'ArrowDown', 'Continue')
  await loggedIn(c)

  // Taken out on A (where the question C took back is gone): B says so, and still has everything.
  await openDevices(a)
  await expect(a.getByText(/Last used/)).toHaveCount(2)
  await expect(a.getByText(/wants to use your profiles/)).toHaveCount(0)
  await choose(a, 'ArrowUp', 'Remove')
  expect(await focused(a)).toMatch(/Sure/)
  await press(a, 'Enter')
  await expect(a.getByText(/Last used/)).toHaveCount(1)
  await openDevices(b)
  await openDevices(c)
  await expect
    .poll(async () => (await b.getByText(/This device was removed/).count()) + (await c.getByText(/This device was removed/).count()), { timeout: 15_000 })
    .toBe(1)
  await a.context().close()
  await b.context().close()
  await c.context().close()
})

test('a server out of reach is in nobody\u2019s way when logging in', async ({ browser }) => {
  test.setTimeout(120_000)
  down = true
  const page = await tvAtQuestion(browser)
  await loggedIn(page)
  await openDevices(page)
  await choose(page, 'ArrowDown', 'Use on more devices')
  await expect(page.getByText(/cannot be reached now/)).toBeVisible()
  await expect.poll(() => focused(page)).toBe('Try again')
  await page.screenshot({ path: SHOTS + 'tv-offline.png' })
  down = false
  await press(page, 'Enter')
  await expect(page.getByText('This device', { exact: true })).toBeVisible({ timeout: 15_000 })
  await expect.poll(() => focused(page)).toBe('Make a recovery code')
  // Stopping asks twice, and ends where it can be turned on again.
  await choose(page, 'ArrowDown', 'Stop on this device')
  expect(await focused(page)).toMatch(/Sure/)
  await press(page, 'Enter')
  await expect.poll(() => focused(page)).toBe('Use on more devices')
  await page.context().close()
})

test('a phone comes in, and allows a TV', async ({ browser }) => {
  test.skip(!PHONE, 'the phone app is not built (npm run build -- phone)')
  test.setTimeout(240_000)
  const { defaultBrowserType: _webkit, ...iphone } = devices['iPhone 14']
  const phone = await (await browser.newContext({ ...iphone, baseURL: `http://127.0.0.1:${PHONE_PORT}`, locale: 'en-US' })).newPage()
  await connect(phone)
  let asked = false
  phone.on('request', (r) => (asked = asked || r.url().indexOf('https://sync.test/') === 0))
  await phone.goto('/')
  await phone.getByTestId('login-server').fill('http://127.0.0.1:8189')
  await phone.getByTestId('login-username').fill('demo')
  await phone.getByTestId('login-password').fill('demo')
  await phone.getByTestId('login-submit').tap()
  await expect(phone.getByRole('button', { name: 'Continue' })).toBeVisible({ timeout: 15_000 })
  await phone.waitForTimeout(500)
  test.skip(!asked, 'the phone app was built without a sync server (SYNC_URL=https://sync.test)')
  await phone.getByRole('button', { name: 'Continue' }).tap()
  await expect(phone.getByText(/Use your profiles and history/)).toBeVisible()
  await phone.screenshot({ path: SHOTS + 'phone-first.png' })
  await phone.getByRole('button', { name: 'Yes' }).tap()
  await expect(phone.locator('nav')).toBeVisible({ timeout: 120_000 })

  const tv = await tvAtQuestion(browser)
  await expect.poll(() => focused(tv)).toBe('Yes')
  await press(tv, 'Enter')
  await expect(tv.getByText('Allow this device')).toBeVisible()

  await phone.getByRole('button', { name: /settings/i }).first().tap()
  const settings = phone.locator('[data-page="settings"]')
  await expect(settings.first()).toBeVisible()
  await phone.screenshot({ path: SHOTS + 'phone-settings.png' })
  await settings.getByRole('button', { name: /Your devices/ }).tap()
  await expect(phone.getByText(/wants to use your profiles/)).toBeVisible({ timeout: 10_000 })
  await phone.waitForTimeout(500)
  await phone.screenshot({ path: SHOTS + 'phone-asks.png' })
  await phone.getByRole('button', { name: 'Allow', exact: true }).tap()
  await loggedIn(tv)
  await expect(phone.getByText(/Last used/)).toBeVisible({ timeout: 15_000 })
  await phone.getByRole('button', { name: /Make a recovery code/ }).tap()
  await expect(phone.getByText(/Write this code down/)).toBeVisible()
  await phone.screenshot({ path: SHOTS + 'phone-devices.png' })
  await phone.context().close()
  await tv.context().close()
})
