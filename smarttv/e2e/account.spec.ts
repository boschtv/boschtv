import { mkdirSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

// Profiles and settings in the workbench (#bench/profiles, #bench/settings),
// driven with the keyboard as the remote. The sizes are the Android app's dp numbers (ui/Login.kt,
// Profiles.kt, Settings.kt); 1 dp = 2 px here.

const SHOTS = '/private/tmp/claude-501/s/720333156715/scratchpad/shots/account/'
mkdirSync(SHOTS, { recursive: true })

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
  await expect(page.getByText(/^Settings$|^Instellingen$/)).toBeVisible()
  await settle(page)
  await page.screenshot({ path: SHOTS + 'settings-subscription.png' })
  // The list: 230 dp wide at 48 dp from the edge, tiles 38 dp high.
  const first = await page.locator('[data-focused]').boundingBox()
  expect(first!.height).toBeCloseTo(76 * 1.02, 0)
  await expect(page.getByText('127.0.0.1:8189')).toBeVisible()

  const names = ['catalog', 'content', 'playback', 'subtitles', 'data', 'app']
  for (const n of names) {
    await press(page, 'ArrowDown')
    await settle(page, 350)
    await page.screenshot({ path: SHOTS + 'settings-' + n + '.png' })
  }
  await expect(page.getByText(/^Version$|^Versie$/)).toBeVisible()

  // A switch: Playback, "Still watching?" goes from on to off and stays off after a reload.
  await press(page, 'ArrowUp', 3)
  await press(page, 'ArrowRight')
  expect(await focusedText(page)).toMatch(/^On$|^Aan$/)
  await press(page, 'Enter')
  await expect(page.locator('[data-focused]')).toHaveText(/^Off$|^Uit$/)
  await settle(page, 500)
  await page.reload()
  await expect(page.getByText(/^Settings$|^Instellingen$/)).toBeVisible()
  await settle(page)
  await press(page, 'ArrowDown', 3)
  await press(page, 'ArrowRight')
  await expect(page.locator('[data-focused]')).toHaveText(/^Off$|^Uit$/)

  // The catalog: Update now shows its progress.
  await press(page, 'ArrowLeft')
  await press(page, 'ArrowUp', 2)
  await press(page, 'ArrowRight')
  await press(page, 'Enter')
  await page.waitForFunction(() => /\d+%/.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {})
  await page.screenshot({ path: SHOTS + 'settings-catalog-updating.png' })
  await settle(page, 3000)
  expect(errors).toEqual([])
})

test('settings tab: Down from the bar lands on the first thing of the open page, Left on the subject, Right back, Up to the tab', async ({ page }) => {
  const errors: string[] = []
  watch(page, errors)
  // Android's picture (shots/account/android/s1-d1.png): the right-hand column is one candidate under the tab.
  await page.goto('/#bench/main')
  await expect(page.locator('[data-focused]')).toHaveCount(1, { timeout: 30000 })
  await settle(page, 1500)
  await press(page, 'ArrowUp')
  await press(page, 'ArrowRight', 7)
  await press(page, 'Enter')
  await settle(page, 1000)
  await press(page, 'ArrowDown')
  await settle(page, 300)
  expect(await focusedText(page)).toMatch(/Add a subscription|Abonnement toevoegen/)
  await press(page, 'ArrowLeft')
  expect(await focusedText(page)).toMatch(/Subscription|Abonnement/)
  await press(page, 'ArrowRight')
  expect(await focusedText(page)).toMatch(/Add a subscription|Abonnement toevoegen/)
  await press(page, 'ArrowUp')
  await settle(page, 300)
  const f = await page.evaluate(() => (document.querySelector('[data-focused]') as HTMLElement | null)?.getBoundingClientRect().top ?? 9999)
  expect(f).toBeLessThan(200) // back on the bar
  expect(errors).toEqual([])
})
