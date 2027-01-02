import { expect, test, type Page } from '@playwright/test'
import { shots } from './shots'

// Profiles and settings in the workbench (#bench/profiles, #bench/settings),
// driven with the keyboard as the remote. The sizes are the Android app's dp numbers (ui/Login.kt,
// Profiles.kt, Settings.kt); 1 dp = 2 px here.

const SHOTS = shots('account')

function watch(page: Page, errors: string[]): void {
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => {
    // The preview server has no favicon; a refused connection is what the wrong-server test asks for.
    // The free guide is a third party's file a browser may not read (no CORS headers); a TV's shell fetches it itself.
    if (m.type() === 'error' && m.text().indexOf('Failed to load resource') < 0 && m.text().indexOf('epgshare') < 0) errors.push(m.text())
  })
}

const press = async (page: Page, key: string, n = 1) => {
  for (let i = 0; i < n; i++) {
    await page.keyboard.press(key)
    await page.waitForTimeout(60)
  }
}
const settle = (page: Page, ms = 500) => page.waitForTimeout(ms)
const focusedText = (page: Page) => page.evaluate(() => (document.querySelector('[data-focused]') as HTMLElement | null)?.innerText ?? null)
const box = async (page: Page, selector: string) => (await page.locator(selector).first().boundingBox())!

// The login screen has its own test now: e2e/login.spec.ts.

const tileNames = (page: Page) => page.locator('[class*="name"]').allInnerTexts()

test('profiles: add, rename, pick an avatar, switch, delete', async ({ page }) => {
  const errors: string[] = []
  watch(page, errors)
  await page.goto('/#bench/profiles')
  await expect(page.getByText(/who.s watching|wie kijkt/i)).toBeVisible()
  await settle(page)
  // A profile tile is 112 dp and the remote starts on the one watching.
  await expect.poll(async () => (await page.locator('[data-focused]').boundingBox())?.width, { timeout: 5000 }).toBeCloseTo(224 * 1.1, 0)
  await page.screenshot({ path: SHOTS + 'profiles.png' })
  expect((await tileNames(page)).length).toBe(2) // the one profile and "Add profile"

  // Add one: right to the plus, OK; the editor opens on the name.
  await press(page, 'ArrowRight')
  await press(page, 'Enter')
  await settle(page)
  await expect(page.getByText(/new profile|nieuw profiel/i)).toBeVisible()
  await page.screenshot({ path: SHOTS + 'profile-editor.png' })
  await press(page, 'Enter')
  await page.keyboard.type('Anna')
  // Done on the name goes straight to Save.
  await press(page, 'Enter')
  expect(await focusedText(page)).toMatch(/Save|Opslaan/)
  await press(page, 'Enter')
  await settle(page)
  expect(await tileNames(page)).toContain('Anna')
  await page.screenshot({ path: SHOTS + 'profiles-two.png' })

  // Manage: rename Anna and choose another avatar.
  await press(page, 'ArrowDown')
  await press(page, 'Enter')
  await settle(page)
  await expect(page.getByText(/manage profiles|profielen beheren/i).first()).toBeVisible()
  await page.screenshot({ path: SHOTS + 'profiles-manage.png' })
  // The remote lands on the profile just made.
  expect(await focusedText(page)).toBe('')
  await press(page, 'Enter')
  await settle(page)
  await expect(page.getByText(/edit profile|profiel bewerken/i)).toBeVisible()
  await press(page, 'Enter')
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type('Bea')
  // Down instead of Done: the remote leaves the field and the keyboard closes with it.
  await press(page, 'ArrowDown')
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('INPUT')
  // The tabs: the fox's group, then the second emoji.
  await press(page, 'ArrowRight', 4)
  await press(page, 'Enter')
  await press(page, 'ArrowDown')
  await press(page, 'ArrowRight')
  await press(page, 'Enter')
  await settle(page, 300)
  await page.screenshot({ path: SHOTS + 'profile-editor-emoji.png' })
  // The colour row, then Save by going left.
  await press(page, 'ArrowDown', 3)
  await press(page, 'ArrowRight', 2)
  await press(page, 'Enter')
  await page.screenshot({ path: SHOTS + 'profile-editor-colour.png' })
  await press(page, 'ArrowLeft', 12)
  expect(await focusedText(page)).toMatch(/Save|Opslaan|Cancel|Annuleren|Delete|Verwijder/)
  while (!/Save|Opslaan/.test((await focusedText(page)) ?? '')) await press(page, 'ArrowUp')
  await press(page, 'Enter')
  await settle(page)
  expect(await tileNames(page)).toContain('Bea')
  expect(await tileNames(page)).not.toContain('Anna')

  // Back leaves managing; OK on Bea switches to her.
  await press(page, 'Escape')
  await settle(page)
  await expect(page.getByText(/who.s watching|wie kijkt/i)).toBeVisible()
  const before = await page.evaluate(() => JSON.stringify(Object.assign({}, localStorage)))
  await press(page, 'Enter')
  await settle(page)
  const after = await page.evaluate(() => JSON.stringify(Object.assign({}, localStorage)))
  expect(after).not.toBe(before)

  // Delete Bea: managing, her tile, the delete button twice.
  await press(page, 'ArrowDown')
  await press(page, 'Enter')
  await settle(page)
  await press(page, 'Enter')
  await settle(page)
  await press(page, 'ArrowLeft')
  while (!/Delete|Verwijder/.test((await focusedText(page)) ?? '')) await press(page, 'ArrowDown')
  await press(page, 'Enter')
  expect(await focusedText(page)).toMatch(/sure|zeker/i)
  await press(page, 'Enter')
  await settle(page)
  expect(await tileNames(page)).not.toContain('Bea')
  expect(errors).toEqual([])
})

test('settings: every subject, a switch that is kept, the catalog update', async ({ page }) => {
  const errors: string[] = []
  watch(page, errors)
  await page.goto('/#bench/settings')
  await expect(page.getByText(/^Settings$/)).toBeVisible()
  await settle(page)
  const first = await page.locator('[data-focused]').boundingBox()
  expect(first!.height).toBeCloseTo(80 * 1.02, 0) // 40 dp
  const subjects = ['What you want to see', 'Playback', 'Your stats', 'Subscription', 'App']
  for (const name of subjects) {
    if (name !== subjects[0]) await press(page, 'ArrowDown')
    await settle(page, 350)
    expect(await focusedText(page)).toBe(name)
    await page.screenshot({ path: SHOTS + 'settings-' + name.toLowerCase().replace(/ /g, '-') + '.png' })
  }
  await expect(page.getByText('App language', { exact: true })).toBeVisible()

  // A switch: Playback, "Still watching?" goes from on to off and stays off after a reload.
  const firstLine = async () => ((await focusedText(page)) ?? '').split('\n')[0]
  const on = () => page.locator('[data-focused] [role="switch"]').getAttribute('aria-checked')
  await press(page, 'ArrowUp', 3)
  await press(page, 'ArrowRight')
  expect(await firstLine()).toBe('Ask \u201cStill watching?\u201d')
  expect(await on()).toBe('true')
  await press(page, 'Enter')
  await expect.poll(on).toBe('false')
  await settle(page, 500)
  await page.reload()
  await expect(page.getByText(/^Settings$/)).toBeVisible()
  await settle(page)
  await press(page, 'ArrowDown')
  await press(page, 'ArrowRight')
  expect(await on()).toBe('false')

  // The subscription, and the library: Update now shows its progress.
  await press(page, 'ArrowLeft')
  await press(page, 'ArrowDown', 2)
  await press(page, 'ArrowRight')
  expect(await firstLine()).toBe('127.0.0.1:8189')
  while ((await firstLine()) !== 'Update now') await press(page, 'ArrowDown')
  // The test library is in within a few frames: watching starts before the press.
  const progress = page.waitForFunction(() => /\d+%/.test((document.querySelector('[data-focused]') as HTMLElement | null)?.innerText ?? ''), null, { timeout: 15_000 })
  await page.waitForTimeout(100)
  await press(page, 'Enter')
  await progress
  await page.screenshot({ path: SHOTS + 'settings-updating.png' })
  await settle(page, 3000)
  expect(errors).toEqual([])
})

test('settings: the remote goes through the stats block by block, down to the posters and back up', async ({ page }) => {
  const errors: string[] = []
  watch(page, errors)
  const openStats = async () => {
    await page.goto('about:blank')
    await page.goto('/#bench/settings')
    await expect(page.getByText(/^Settings$/)).toBeVisible()
    await settle(page)
    await press(page, 'ArrowDown', 2)
    await expect(page.getByText(/^Since /)).toBeVisible()
  }
  const card = page.locator('[data-testid="stats-card"][data-focused]')

  // Nothing watched yet: one sentence, and the remote stays on the subject.
  await openStats()
  await expect(page.getByTestId('stats-card')).toHaveCount(0)
  await press(page, 'ArrowRight')
  expect(await focusedText(page)).toBe('Your stats')

  // Watched: films and a channel, put where the player would.
  await page.goto('about:blank')
  await page.goto('/#bench/search')
  await expect(page.locator('[data-key^="m:"]').first()).toBeAttached({ timeout: 20_000 })
  await page.evaluate(async () => {
    const keys = [...new Set(Array.from(document.querySelectorAll<HTMLElement>('[data-key^="m:"]')).map((e) => e.dataset.key!))].slice(0, 3)
    for (const d of await indexedDB.databases()) {
      const db = await new Promise<IDBDatabase>((ok, no) => {
        const q = indexedDB.open(d.name!)
        q.onsuccess = () => ok(q.result)
        q.onerror = () => no(q.error)
      })
      if (db.objectStoreNames.contains('watched')) {
        const people = await new Promise<Array<{ id: number }>>((ok) => {
          const q = db.transaction('profiles').objectStore('profiles').getAll()
          q.onsuccess = () => ok(q.result as Array<{ id: number }>)
        })
        const tx = db.transaction('watched', 'readwrite')
        for (let i = 0; i < 12; i++) {
          const start = Math.floor(new Date(2027, 0, 1 + i * 4, 20).getTime() / 60_000)
          const live = i % 4 === 0
          // The last one brings its film to exactly 4 hours: a shorter text beside its bar.
          tx.objectStore('watched').put({ profileId: people[0]?.id ?? 1, titleKey: live ? 'l:BBC One' : keys[i % keys.length], start, ms: (60 + i + (i === 11 ? 42 : 0)) * 60_000, done: live ? 0 : 1, here: true })
        }
        await new Promise((ok) => (tx.oncomplete = ok))
      }
      db.close()
    }
  })
  await openStats()
  await press(page, 'ArrowRight')
  await settle(page, 300)
  await expect(card).toContainText('Watched')
  await expect(page.getByText(/^Since /)).toBeInViewport()
  const seen: string[] = []
  while ((await card.count()) > 0 && seen.length < 9) {
    await expect(card).toBeInViewport({ ratio: 0.99 })
    seen.push((await card.innerText()).split('\n')[0]!)
    await press(page, 'ArrowDown')
    await settle(page, 300)
  }
  expect(seen.slice(1, 3)).toEqual(['When you watch', 'Genres'])
  expect(seen).toHaveLength(4)
  // The bars compare only when each has the same room, however long the time beside it is.
  const rooms = await page.getByTestId('stats-card').filter({ hasText: 'Genres' }).evaluate((e) =>
    Array.from(e.querySelectorAll('[class*="lineRoom"]'), (it) => [Math.round(it.getBoundingClientRect().width), it.nextElementSibling!.textContent!.length] as const))
  expect(new Set(rooms.map((it) => it[1])).size).toBeGreaterThan(1)
  expect(new Set(rooms.map((it) => it[0])).size).toBe(1)
  await expect(page.locator('[data-key^="m:"][data-focused], [data-key^="m:"] [data-focused]')).toHaveCount(1)
  await page.screenshot({ path: SHOTS + 'settings-stats-end.png' })
  await press(page, 'ArrowUp', 4)
  await settle(page, 300)
  await expect(card).toContainText('Watched')
  await expect(page.getByText(/^Since /)).toBeInViewport()
  expect(errors).toEqual([])
})

test('settings: what cannot be undone asks first, and Back gives the remote back to its line', async ({ page }) => {
  const errors: string[] = []
  watch(page, errors)
  await page.goto('/#bench/settings')
  await expect(page.getByText(/^Settings$/)).toBeVisible()
  await settle(page)
  const firstLine = async () => ((await focusedText(page)) ?? '').split('\n')[0]
  await press(page, 'ArrowDown', 3)
  await press(page, 'ArrowRight')
  while ((await firstLine()) !== 'Log out') await press(page, 'ArrowDown')
  await press(page, 'Enter')
  // The way out first.
  await expect.poll(firstLine).toBe('Cancel')
  await page.screenshot({ path: SHOTS + 'settings-log-out.png' })
  await press(page, 'Escape')
  await expect.poll(firstLine).toBe('Log out')
  await expect(page.getByText('Cancel', { exact: true })).toHaveCount(0)
  expect(errors).toEqual([])
})

test('settings tab: Down from the bar lands on the first thing of the open page, Left on the subject, Right back, Up to the tab', async ({ page }) => {
  const errors: string[] = []
  watch(page, errors)
  await page.goto('/#bench/main')
  await expect(page.locator('[data-focused]')).toHaveCount(1, { timeout: 30000 })
  await settle(page, 1500)
  await press(page, 'ArrowUp')
  const onGear = () => page.evaluate(() => document.querySelector('[data-focused]')?.closest('[aria-label]')?.getAttribute('aria-label') === 'Settings')
  for (let i = 0; i < 9 && !(await onGear()); i++) await press(page, 'ArrowRight')
  expect(await onGear()).toBe(true)
  await press(page, 'Enter')
  await settle(page, 1000)
  const inList = () => page.evaluate(() => document.querySelector('[data-testid="languages"] [data-focused]') !== null)
  const down = async () => {
    await press(page, 'ArrowDown')
    await settle(page, 300)
  }
  await down()
  expect(await inList()).toBe(true)
  await press(page, 'ArrowLeft')
  expect(await focusedText(page)).toBe('What you want to see')
  await press(page, 'ArrowRight')
  expect(await inList()).toBe(true)
  await press(page, 'ArrowUp')
  await settle(page, 300)
  const f = await page.evaluate(() => (document.querySelector('[data-focused]') as HTMLElement | null)?.getBoundingClientRect().top ?? 9999)
  expect(f).toBeLessThan(200) // back on the bar
  expect(errors).toEqual([])
})

test('profiles: pick one up, move it with the arrows, put it down or take it back', async ({ page }) => {
  const errors: string[] = []
  watch(page, errors)
  await page.goto('/#bench/profiles')
  await expect(page.getByText(/who.s watching/i)).toBeVisible()
  await settle(page)
  // With one profile there is nothing to put in order.
  await expect(page.getByText('Reorder', { exact: true })).toHaveCount(0)
  for (const name of ['Anna', 'Bea']) {
    // A new profile has the remote, and "Add profile" is next to it.
    await press(page, 'ArrowRight')
    await press(page, 'Enter')
    await settle(page)
    await press(page, 'Enter')
    await page.keyboard.type(name)
    await press(page, 'Enter', 2)
    await settle(page)
  }
  /** The names as they stand from left to right. */
  const order = () =>
    page.locator('[class*="name"]').evaluateAll((all) =>
      all
        .map((el) => ({ x: el.getBoundingClientRect().left + el.getBoundingClientRect().width / 2, name: (el as HTMLElement).innerText }))
        .sort((a, b) => a.x - b.x)
        .map((it) => it.name),
    )
  const me = (await order())[0]!
  expect(await order()).toEqual([me, 'Anna', 'Bea', 'Add profile'])

  // Under the tiles: "Manage profiles", and "Reorder" next to it, the nearest from Bea.
  await press(page, 'ArrowDown')
  expect(await focusedText(page)).toBe('Reorder')
  await press(page, 'Enter')
  await settle(page)
  const held = page.getByTestId('held')
  await expect(held).toHaveCount(0)
  await page.screenshot({ path: SHOTS + 'profiles-reorder.png' })
  // The remote is on Bea, the profile just made. Picked up it is larger, and up and down do not leave the row.
  await press(page, 'Enter')
  await press(page, 'ArrowUp')
  await press(page, 'ArrowDown')
  await expect.poll(async () => (await held.boundingBox())?.width, { timeout: 5000 }).toBeCloseTo(224 * 1.22, 0)
  await press(page, 'ArrowLeft')
  await settle(page)
  await page.screenshot({ path: SHOTS + 'profiles-held.png' })
  expect(await order()).toEqual([me, 'Bea', 'Anna'])
  // Back takes it back to where it was, and stays on this screen.
  await press(page, 'Escape')
  await settle(page)
  await expect(held).toHaveCount(0)
  expect(await order()).toEqual([me, 'Anna', 'Bea'])

  // To the front and past it, and down with OK.
  await press(page, 'Enter')
  await press(page, 'ArrowLeft', 4)
  await press(page, 'Enter')
  await expect(held).toHaveCount(0)
  // The remote is still on it, and walks along the others again.
  await settle(page)
  expect(await order()).toEqual(['Bea', me, 'Anna'])
  await press(page, 'ArrowRight')
  await press(page, 'Enter')
  await press(page, 'ArrowRight')
  await press(page, 'Enter')
  await settle(page)
  expect(await order()).toEqual(['Bea', 'Anna', me])
  await press(page, 'Escape')
  await settle(page)
  await expect(page.getByText(/who.s watching/i)).toBeVisible()
  expect(await order()).toEqual(['Bea', 'Anna', me, 'Add profile'])
  expect(errors).toEqual([])
})
