import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { shots } from './shots'

// One subscription with one stream, two TVs of the same household (src/player/Elsewhere.ts): the second one asks
// "Watch here instead?", the first one stops, and the film goes on where it was. Against the real Worker of ../sync
// on this computer; the provider is the demo one, which this file makes refuse a second stream.

const SHOTS = shots('elsewhere')
const SERVER = existsSync(fileURLToPath(new URL('../../sync/node_modules', import.meta.url)))

type Server = { mf: { ready: Promise<URL> }; raw: (name: string, init: RequestInit) => Promise<Response>; stop: () => Promise<void> }
let server: Server
let strict = true
/** Whose stream the provider has open, when it gives only one. */
let holder: Page | null = null

test.skip(!SERVER, 'the sync server is not installed (npm ci in ../sync)')
test.beforeEach(async () => {
  strict = true
  holder = null
  const at = '../../sync/test/server.ts'
  const { startServer } = (await import(at)) as { startServer: (databases: number) => Promise<Server> }
  server = await startServer(1)
})
test.afterEach(() => server.stop())

const STREAM = /(movie|series|live|timeshift)(%2F|\/)demo(%2F|\/)demo(%2F|\/)/
const streaming = (page: Page) =>
  page.evaluate(() => Array.from(document.querySelectorAll('video')).some((v) => v.networkState !== 0)).catch(() => false)

async function connect(page: Page): Promise<void> {
  await page.route('https://sync.test/**', async (route) => {
    const r = await server.raw(route.request().url().split('/v1/')[1]!, { method: 'POST', body: route.request().postData() })
    await route.fulfill({ status: r.status, headers: { 'Access-Control-Allow-Origin': '*' }, body: await r.text() })
  })
  const url = (await server.mf.ready).href.replace(/^http/, 'ws')
  await page.routeWebSocket(/^wss:\/\/sync\.test\//, (ws) => {
    const real = new WebSocket(new URL(new URL(ws.url()).pathname, url))
    const early: string[] = []
    real.onopen = () => early.splice(0).forEach((m) => real.send(m))
    real.onmessage = (e) => ws.send(String(e.data))
    real.onclose = () => void ws.close().catch(() => {})
    ws.onMessage((m) => (real.readyState === 1 ? real.send(String(m)) : void early.push(String(m))))
    ws.onClose(() => real.close())
  })
  await page.route(/opensubtitles/i, (route) => route.fulfill({ status: 503, body: '' }))
  await page.route(STREAM, async (route) => {
    if (strict && holder !== null && holder !== page && (await streaming(holder))) return route.fulfill({ status: 403, body: '' })
    holder = page
    return route.continue()
  })
}

const focused = (page: Page) => page.evaluate(() => (document.querySelector('[data-focused]') as HTMLElement | null)?.innerText ?? null)
const press = async (page: Page, key: string) => {
  await page.keyboard.press(key)
  await page.waitForTimeout(60)
}
const videoTime = (page: Page) => page.evaluate(() => document.querySelector('video')?.currentTime ?? 0)
const ask = (page: Page) => page.getByTestId('watching-elsewhere')

async function tv(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext({ locale: 'en-US' })).newPage()
  await connect(page)
  await page.goto('/#bench/login?login=no&sync=1&qr=1')
  await expect(page.locator('[data-qr]')).toBeVisible()
  await page.evaluate(() =>
    (window as unknown as { __phone: (m: string, p: string, b: string) => unknown }).__phone('POST', '/', 'link=&host=http%3A%2F%2F127.0.0.1%3A8189&user=demo&pass=demo'),
  )
  await expect.poll(() => focused(page), { timeout: 15_000 }).toBe('Continue')
  await press(page, 'Enter')
  await expect.poll(() => focused(page), { timeout: 15_000 }).toBe('Yes')
  await press(page, 'Enter')
  return page
}

const loggedIn = (page: Page) => expect(page.getByTestId('bench-source')).toBeVisible({ timeout: 90_000 })

async function open(page: Page, bench: string): Promise<void> {
  await page.goto('about:blank')
  await page.goto('/#bench/' + bench + (bench.includes('?') ? '&' : '?') + 'sync=1')
}

/** Two TVs with the same profiles. */
async function two(browser: Browser): Promise<[Page, Page]> {
  const a = await tv(browser)
  await loggedIn(a)
  const b = await tv(browser)
  await expect(b.getByText('Allow this device')).toBeVisible()
  await open(a, 'settings')
  await expect.poll(() => focused(a), { timeout: 60_000 }).toBe('Subscription')
  await press(a, 'ArrowDown')
  await press(a, 'ArrowRight')
  await expect(a.getByText(/wants to use your profiles/)).toBeVisible({ timeout: 10_000 })
  for (let i = 0; i < 15 && (await focused(a)) !== 'Allow'; i++) await press(a, 'ArrowUp')
  await press(a, 'Enter')
  await loggedIn(b)
  return [a, b]
}

test('a film goes from one TV to the other and back, at the same place', async ({ browser }) => {
  test.setTimeout(240_000)
  const [a, b] = await two(browser)
  await open(a, 'vod?name=Subtitle')
  await expect.poll(() => videoTime(a), { timeout: 30_000 }).toBeGreaterThan(8)
  await expect(ask(a)).toHaveCount(0)

  await open(b, 'vod?name=Subtitle')
  await expect(ask(b)).toHaveAttribute('data-kind', 'ask', { timeout: 30_000 })
  await expect(ask(b)).toContainText('is watching')
  await expect.poll(() => focused(b)).toBe('Yes')
  await b.waitForTimeout(300)
  await b.screenshot({ path: SHOTS + 'ask.png' })
  // Asking alone stops nothing.
  const there = await videoTime(a)
  await expect.poll(() => videoTime(a)).toBeGreaterThan(there)

  const left = await videoTime(a)
  await press(b, 'Enter')
  await expect(ask(a)).toHaveAttribute('data-kind', 'gone', { timeout: 10_000 })
  await expect(ask(a)).toContainText('Now watching on')
  await expect(ask(b)).toHaveCount(0)
  await expect.poll(() => videoTime(b), { timeout: 30_000 }).toBeGreaterThan(left - 1)
  expect(await videoTime(b)).toBeLessThan(left + 10)
  expect(await streaming(a)).toBe(false)
  await a.waitForTimeout(300)
  await a.screenshot({ path: SHOTS + 'gone.png' })

  // And back.
  await expect.poll(() => focused(a)).toBe('Watch here again')
  const further = await videoTime(b)
  await press(a, 'Enter')
  await expect(ask(b)).toHaveAttribute('data-kind', 'gone', { timeout: 10_000 })
  await expect.poll(() => videoTime(a), { timeout: 30_000 }).toBeGreaterThan(further - 1)
  await expect(ask(a)).toHaveCount(0)
  // Back leaves the film on the other one.
  await press(b, 'Escape')
  await expect(ask(b)).toHaveCount(0)
  await a.context().close()
  await b.context().close()
})

test('nobody is asked anything while the provider gives both a stream', async ({ browser }) => {
  test.setTimeout(240_000)
  strict = false
  const [a, b] = await two(browser)
  await open(a, 'vod?name=Subtitle')
  await expect.poll(() => videoTime(a), { timeout: 30_000 }).toBeGreaterThan(2)
  await open(b, 'vod?name=Subtitle')
  await expect.poll(() => videoTime(b), { timeout: 30_000 }).toBeGreaterThan(2)
  await b.waitForTimeout(8_000)
  expect((await ask(a).count()) + (await ask(b).count())).toBe(0)
  await a.context().close()
  await b.context().close()
})

test('a channel goes to the other TV', async ({ browser }) => {
  test.setTimeout(240_000)
  const [a, b] = await two(browser)
  await open(a, 'live?channel=2001')
  await expect.poll(() => videoTime(a), { timeout: 30_000 }).toBeGreaterThan(1)
  await open(b, 'live?channel=2001')
  await expect(ask(b)).toHaveAttribute('data-kind', 'ask', { timeout: 30_000 })
  await expect.poll(() => focused(b)).toBe('Yes')
  await b.waitForTimeout(300)
  await b.screenshot({ path: SHOTS + 'live-ask.png' })
  await press(b, 'Enter')
  await expect(ask(a)).toHaveAttribute('data-kind', 'gone', { timeout: 10_000 })
  await expect(ask(b)).toHaveCount(0)
  await expect.poll(() => videoTime(b), { timeout: 30_000 }).toBeGreaterThan(1)
  await a.waitForTimeout(300)
  await a.screenshot({ path: SHOTS + 'live-gone.png' })
  await press(a, 'Escape')
  await expect(ask(a)).toHaveCount(0)
  await a.context().close()
  await b.context().close()
})
