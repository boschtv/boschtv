import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import type { Manifest } from '../src/boot/versions'

// The Samsung app keeping itself up to date (src/boot/, platform/tizenUpdate.ts): the real Tizen build, opened from
// file:// as on the TV, with a website of its own that offers newer versions. Build it for this first:
//   SAMSUNG_UPDATES=http://127.0.0.1:18931/update.json npm run build -- tizen
// Without that build these tests are skipped.

const SITE = 'http://127.0.0.1:18931'
const DIST = 'dist/tizen'
const built = existsSync(DIST + '/files.js') ? (JSON.parse(readFileSync(DIST + '/files.js', 'utf8').replace(/^[^{]*/, '')) as Manifest) : null
const entryCode = built ? readFileSync(join(DIST, built.entry), 'utf8') : ''
test.describe.configure({ mode: 'parallel' })
test.skip(!entryCode.includes(SITE + '/update.json'), 'no dist/tizen for this test')

interface Version {
  m: Manifest
  files: Record<string, Buffer>
}

/** The installed app again as version [code], with [change]s to its files. */
function version(code: number, change: Record<string, Buffer | string> = {}): Version {
  const m = JSON.parse(JSON.stringify(built)) as Manifest
  m.versionCode = code
  m.versionName = '9.' + code
  const name = `assets/index-${code}.js`
  const files: Record<string, Buffer> = {}
  delete m.files[built!.entry]
  m.entry = name
  files[name] = Buffer.from(`window.__ran=${code};` + entryCode)
  for (const p of Object.keys(change)) files[p === 'entry' ? name : p] = Buffer.from(change[p]!)
  for (const p of Object.keys(files)) m.files[p] = [createHash('sha256').update(files[p]!).digest('hex'), files[p]!.length]
  return { m, files }
}

let site: Version | null = null
let asked: string[] = []
let app = ''

test.beforeAll(() => {
  app = mkdtempSync(join(tmpdir(), 'boschtv-samsung-'))
  cpSync(DIST, app, { recursive: true })
})
test.afterAll(() => rmSync(app, { recursive: true, force: true }))
test.beforeEach(async ({ page }) => {
  site = null
  asked = []
  await page.clock.install()
  // The website, answering as GitHub Pages does.
  await page.route(SITE + '/**', (route) => {
    const path = new URL(route.request().url()).pathname
    asked.push(path)
    const headers = { 'access-control-allow-origin': '*' }
    if (site && path === '/update.json') return route.fulfill({ headers, body: JSON.stringify(site.m) })
    for (const p of Object.keys(site ? site.files : {})) {
      if (path === `/files/${site!.m.files[p]![0]}${p.slice(p.lastIndexOf('.'))}`) return route.fulfill({ headers, body: site!.files[p] })
    }
    return route.fulfill({ headers, status: 404 })
  })
})

const ran = (page: Page) => page.evaluate(() => (window as unknown as { __ran?: number }).__ran ?? 0)
const state = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('boschtv.versions') ?? 'null') as { cur?: { code: number }; next?: { code: number; tries: number }; bad: number[] })
const shown = (page: Page) => expect(page.locator('#stage [data-focused]').first()).toBeVisible({ timeout: 20_000 })

/** Opens the app, as the remote does, and waits until it says that it works. */
async function open(page: Page): Promise<number> {
  await page.goto('file://' + app + '/index.html')
  await shown(page)
  await page.clock.fastForward(5000)
  return ran(page)
}

/** The app looks by itself a minute after it opened. */
async function look(page: Page): Promise<void> {
  await page.clock.fastForward(61_000)
}

const ready = (page: Page, code: number) => expect.poll(async () => (await state(page))?.next?.code, { timeout: 15_000 }).toBe(code)

test('a new version is downloaded behind the app and runs from the next start', async ({ page }) => {
  expect(await open(page)).toBe(0)
  site = version(9001)
  await look(page)
  await ready(page, 9001)
  // Only the code: everything else is in the package.
  expect(asked.filter((p) => p !== '/update.json')).toHaveLength(1)
  expect(await ran(page)).toBe(0)

  expect(await open(page)).toBe(9001)
  expect((await state(page)).cur!.code).toBe(9001)
  expect((await state(page)).next).toBeUndefined()
  // Its texts are in the app's own fonts.
  expect(await page.evaluate(() => Array.from(document.fonts).filter((f) => f.status === 'loaded').length)).toBeGreaterThan(5)
  expect(await page.evaluate(() => Array.from(document.fonts).filter((f) => f.status === 'error').length)).toBe(0)

  // And the one after that, over the downloaded one.
  site = version(9002)
  await look(page)
  await ready(page, 9002)
  expect(await open(page)).toBe(9002)
  expect(await open(page)).toBe(9002)
})

test('a changed font or picture comes along', async ({ page }) => {
  await open(page)
  const font = Object.keys(built!.files).find((p) => /geist-400-28\.woff2$/.test(p))!
  const picture = Object.keys(built!.files).find((p) => /^gen\/avatars\/.*\.svg$/.test(p))!
  const other = Object.keys(built!.files).find((p) => /geist-800-28\.woff2$/.test(p))!
  site = version(9001, { [font]: readFileSync(join(DIST, other)), [picture]: '<svg xmlns="http://www.w3.org/2000/svg" width="7" height="7"/>' })
  await look(page)
  await ready(page, 9001)
  expect(asked.filter((p) => p !== '/update.json')).toHaveLength(3)
  expect(await open(page)).toBe(9001)
  const file = (p: string) => page.evaluate((x) => (window as unknown as { boschtvStarter: { file(p: string): string } }).boschtvStarter.file(x), p)
  expect(await file(picture)).toMatch(/^blob:/)
  expect(await file(other)).toBe(other)
  expect(
    await page.evaluate(async (src) => {
      const i = new Image()
      i.src = src
      await new Promise((r) => (i.onload = r))
      return i.naturalWidth
    }, await file(picture)),
  ).toBe(7)
  expect(await page.evaluate(() => Array.from(document.fonts).filter((f) => f.status === 'error').length)).toBe(0)
})

for (const [what, entry] of [
  ['does not even load', 'this is not (a script'],
  ['breaks while it starts', entryCode.replace('execute:function(){', 'execute:function(){throw Error("broken");')],
  ['opens without drawing anything', 'window.__ran=9002;System.register([],function(){return{execute:function(){setTimeout(function(){boschtvStarter.failed()},300)}}})'],
] as const) {
  test(`a version that ${what}: the one before it is back by itself`, async ({ page }) => {
    await open(page)
    site = version(9001)
    await look(page)
    await ready(page, 9001)
    expect(await open(page)).toBe(9001)
    site = version(9002, { entry })
    await look(page)
    await ready(page, 9002)

    await page.goto('file://' + app + '/index.html')
    await page.clock.runFor(2000)
    await expect.poll(async () => (await state(page).catch(() => null))?.bad, { timeout: 20_000, intervals: [300] }).toEqual([9002]).catch(async () => {
      // The reloads wait for the page's clock.
      for (let i = 0; i < 6; i++) await page.clock.runFor(1000)
      expect((await state(page)).bad).toEqual([9002])
    })
    await shown(page)
    expect(await ran(page)).toBe(9001)

    // It is not tried again, the one after it is.
    asked = []
    await page.clock.fastForward(5000)
    await look(page)
    await expect.poll(() => asked).toEqual(['/update.json'])
    expect(await open(page)).toBe(9001)
    site = version(9003)
    await look(page)
    await ready(page, 9003)
    expect(await open(page)).toBe(9003)
  })
}

test('a version that hangs: back after a minute', async ({ page }) => {
  await open(page)
  site = version(9001, { entry: 'System.register([],function(){return{execute:function(){}}})' })
  await look(page)
  await ready(page, 9001)
  await page.goto('file://' + app + '/index.html')
  await expect.poll(async () => (await state(page)).next?.tries).toBe(1)
  await page.waitForFunction(() => 'boschtvStarter' in window)
  await page.clock.runFor(62_000)
  await shown(page)
  expect(await ran(page)).toBe(0)
  expect((await state(page)).bad).toEqual([9001])
})

test('a broken download, lost files and an empty website leave the app as it was', async ({ page }) => {
  expect(await open(page)).toBe(0)
  await look(page)
  await expect.poll(() => asked).toEqual(['/update.json'])

  const v = version(9001)
  v.files[v.m.entry] = Buffer.concat([v.files[v.m.entry]!.subarray(0, -1), Buffer.from(' ')])
  site = v
  expect(await open(page)).toBe(0)
  await look(page)
  await expect.poll(() => asked.length).toBe(3)
  await page.waitForTimeout(1000)
  expect((await state(page)).next).toBeUndefined()

  site = version(9001)
  expect(await open(page)).toBe(0)
  await look(page)
  await ready(page, 9001)
  await page.evaluate(
    () =>
      new Promise((r) => {
        indexedDB.open('boschtv-versions').onsuccess = (e) => {
          const db = (e.target as IDBOpenDBRequest).result
          const tx = db.transaction('files', 'readwrite')
          tx.objectStore('files').clear()
          tx.oncomplete = () => (db.close(), r(0))
        }
      }),
  )
  expect(await open(page)).toBe(0)
  expect((await state(page)).bad).toEqual([])
})

test('a newer package, installed by hand, runs instead of what was downloaded before', async ({ page }) => {
  await open(page)
  site = version(9001)
  await look(page)
  await ready(page, 9001)
  expect(await open(page)).toBe(9001)
  const files = join(app, 'files.js')
  const before = readFileSync(files, 'utf8')
  writeFileSync(files, before.replace(`"versionCode":${built!.versionCode}`, '"versionCode":9005'))
  try {
    expect(await open(page)).toBe(0)
    expect((await state(page)).cur).toBeUndefined()
  } finally {
    writeFileSync(files, before)
  }
})
