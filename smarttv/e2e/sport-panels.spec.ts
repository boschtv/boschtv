import { expect, test, type Page } from '@playwright/test'
import { shots } from './shots'

// The panels behind the sport tiles of the Live TV page (src/ui/SportPanels.bench.tsx), with recorded data and
// the demo provider's channels. 1 dp = 2 px on the 1920 x 1080 stage.

const SHOTS = shots('sport-panels')

async function open(page: Page, bench: string, panel: string): Promise<string[]> {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto('/#bench/' + bench)
  await expect(page.getByTestId(panel)).toBeVisible({ timeout: 20_000 })
  await expect(page.locator('[data-focused]')).toHaveCount(1)
  await page.waitForTimeout(450)
  // Every one of them stands free of the edges of the screen.
  const b = (await page.getByTestId(panel).boundingBox())!
  expect(b.x + b.width).toBeCloseTo(1920 - 56, 0)
  expect(b.y).toBeGreaterThanOrEqual(56)
  expect(b.y + b.height).toBeLessThanOrEqual(1080 - 56)
  return errors
}

const focusedText = (page: Page) => page.evaluate(() => (document.querySelector('[data-focused]') as HTMLElement | null)?.innerText.replace(/\n/g, ' | ') ?? '')
const log = (page: Page): Promise<string[]> => page.evaluate(() => window.__alerts?.log ?? [])
const press = async (page: Page, key: string, times = 1) => {
  for (let i = 0; i < times; i++) {
    await page.keyboard.press(key)
    await page.waitForTimeout(120)
  }
}

const trackY = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const m = /translate3d\(-?[\d.]+px, (-?[\d.]+)px/.exec((document.querySelector('[data-testid="match-panel"] [data-track]') as HTMLElement).style.transform)
    return m ? Number(m[1]) : 0
  })

test('football: the overview, every number, and where the shots were', async ({ page }) => {
  const errors = await open(page, 'football', 'match-panel')
  const panel = page.getByTestId('match-panel')
  expect(await focusedText(page)).toBe('Overview')
  await expect(panel).toContainText('WHO WAS ON TOP')
  await expect(panel).toContainText("77' Kristian Hlynsson")
  await page.screenshot({ path: SHOTS + 'football.png' })
  // Down reads on, and Up first reads back.
  await press(page, 'ArrowDown', 3)
  await page.waitForTimeout(450)
  expect(await trackY(page)).toBeLessThan(0)
  await expect(panel).toContainText('LAST FIVE')
  await page.screenshot({ path: SHOTS + 'football-down.png' })
  await press(page, 'ArrowUp', 3)
  await page.waitForTimeout(450)
  expect(await trackY(page)).toBe(0)
  await press(page, 'ArrowRight')
  expect(await focusedText(page)).toBe('Numbers')
  for (const it of ['ATTACK', 'PASSING', '443', '494', '24/54']) await expect(panel).toContainText(it)
  await page.waitForTimeout(450)
  await page.screenshot({ path: SHOTS + 'football-numbers.png' })
  await press(page, 'ArrowRight')
  expect(await focusedText(page)).toBe('Shots')
  await expect(panel).toContainText('FC Twente 17')
  await expect(panel).toContainText('Daouda Weidmann')
  await page.waitForTimeout(450)
  await page.screenshot({ path: SHOTS + 'football-shots.png' })
  expect(errors).toEqual([])
})

test('football: numbers that come in after the place in the league leave the overview at its top', async ({ page }) => {
  const errors = await open(page, 'football?late=1', 'match-panel')
  const panel = page.getByTestId('match-panel')
  await expect(panel).toContainText('PLACE AND LAST FIVE')
  await expect(panel).toContainText('WHO WAS ON TOP')
  await page.waitForTimeout(450)
  expect(await trackY(page)).toBe(0)
  expect(errors).toEqual([])
})

for (const [of, name, chance, overview, numbers, players] of [
  ['nba', 'basketball', true, ['CHANCE TO WIN', 'Mathurin', 'BY QUARTER'], ['SHOOTING', 'Rebounds'], ['I. Joe', '1-5', '+20']],
  ['nfl', 'American football', true, ['CHANCE TO WIN', 'Q4 · 3:27', '9 – 26'], ['YARDS', '106', '3/11', '39:10'], ['PASSING', 'RUSHING', 'RECEIVING']],
  ['nhl', 'ice hockey', false, ['Emil Heineman', 'BY PERIOD', '2 – 4'], ['ATTACK', '0/1', '1/3'], ['SKATERS', 'GOALKEEPERS']],
] as const)
  test(`${name}: the overview, every number and every player`, async ({ page }) => {
    const errors = await open(page, 'game?of=' + of, 'match-panel')
    const panel = page.getByTestId('match-panel')
    // The list only draws what is near: read on until it has been there.
    const reads = async (texts: readonly string[]) => {
      let seen = ''
      for (let i = 0; i < 24; i++) {
        seen += await panel.innerText()
        if (texts.every((it) => seen.includes(it))) break
        await press(page, 'ArrowDown')
      }
      for (const it of texts) expect(seen).toContain(it)
      await press(page, 'ArrowUp', 24)
      await page.waitForTimeout(450)
      expect(await trackY(page)).toBe(0)
    }
    expect(await focusedText(page)).toBe('Overview')
    expect((await panel.innerText()).includes('CHANCE TO WIN')).toBe(chance)
    await page.screenshot({ path: SHOTS + `game-${of}.png` })
    await reads(overview)
    await press(page, 'ArrowRight')
    expect(await focusedText(page)).toBe('Numbers')
    await page.waitForTimeout(450)
    await page.screenshot({ path: SHOTS + `game-${of}-numbers.png` })
    await reads(numbers)
    await press(page, 'ArrowRight')
    expect(await focusedText(page)).toBe('Players')
    await page.waitForTimeout(450)
    await page.screenshot({ path: SHOTS + `game-${of}-players.png` })
    await reads(players)
    expect(errors).toEqual([])
  })

test('basketball: a game that still has to begin tells no more than the season so far', async ({ page }) => {
  const errors = await open(page, 'game?of=nba&before=1', 'match-panel')
  const panel = page.getByTestId('match-panel')
  await expect(panel).toContainText('20 – 13')
  await expect(panel).not.toContainText('CHANCE TO WIN')
  await expect(panel.getByText('Numbers', { exact: true })).toHaveCount(0)
  await expect(panel.getByText('Players', { exact: true })).toHaveCount(0)
  await page.screenshot({ path: SHOTS + 'game-before.png' })
  expect(errors).toEqual([])
})

test('rugby: how the points were made, the numbers and both fifteens', async ({ page }) => {
  const errors = await open(page, 'game?of=rugby.sixnations', 'match-panel')
  const panel = page.getByTestId('match-panel')
  await expect(panel).toContainText('Jamie Osborne · try + conversion')
  await page.screenshot({ path: SHOTS + 'rugby.png' })
  await press(page, 'ArrowRight')
  expect(await focusedText(page)).toBe('Numbers')
  await expect(panel).toContainText('44%')
  await page.screenshot({ path: SHOTS + 'rugby-numbers.png' })
  await press(page, 'ArrowRight')
  expect(await focusedText(page)).toBe('Line-ups')
  await press(page, 'ArrowDown')
  expect(await focusedText(page)).toBe('Ireland')
  await press(page, 'ArrowRight')
  await expect(page.getByTestId('line-ups')).toContainText('Graham')
  await page.waitForTimeout(450)
  await page.screenshot({ path: SHOTS + 'rugby-line-ups.png' })
  await press(page, 'ArrowDown', 4)
  await page.waitForTimeout(450)
  await page.screenshot({ path: SHOTS + 'rugby-changes.png' })
  expect(errors).toEqual([])
})

test('tennis: the points of a tiebreak stand beside its games, once results are shown', async ({ page }) => {
  const errors = await open(page, 'tournament?night=tennis', 'tournament-panel')
  const panel = page.getByTestId('tournament-panel')
  await expect(panel).toContainText('Carlos Alcaraz')
  await expect(panel).not.toContainText('67')
  await press(page, 'ArrowDown', 2)
  expect(await focusedText(page)).toContain('Show results')
  await press(page, 'Enter')
  await expect(panel).toContainText('Ben Shelton6550')
  await expect(panel).toContainText('Carlos Alcaraz7772')
  expect(errors).toEqual([])
})

test('line-ups: one side at a time, Left and Right change sides, Down reads on', async ({ page }) => {
  const errors = await open(page, 'line-ups', 'match-panel')
  await press(page, 'ArrowRight')
  expect(await focusedText(page)).toBe('Line-ups')
  const pitch = page.getByTestId('line-ups')
  await expect(pitch).toContainText('4-4-2')
  await expect(pitch).toContainText('Koeman')
  await page.waitForTimeout(450)
  await page.screenshot({ path: SHOTS + 'line-ups.png' })
  // Down goes to the side that is shown, not to the one under the tab.
  await press(page, 'ArrowDown')
  expect(await focusedText(page)).toBe('Almere City')
  await press(page, 'ArrowRight')
  await expect(pitch).toContainText('5-4-1')
  await expect(pitch).toContainText('De Leeuw')
  // Down reads on to who came on for whom, and Up goes all the way back.
  await press(page, 'ArrowDown', 3)
  await page.waitForTimeout(450)
  expect(await focusedText(page)).toBe('Willem II')
  await expect(pitch).toContainText('Slory')
  await page.screenshot({ path: SHOTS + 'line-ups-away.png' })
  await press(page, 'ArrowUp', 3)
  await page.waitForTimeout(450)
  expect(await trackY(page)).toBe(0)
  await press(page, 'ArrowUp')
  expect(await focusedText(page)).toBe('Line-ups')
  expect(errors).toEqual([])
})

test('darts: the channels first, and the results without asking', async ({ page }) => {
  const errors = await open(page, 'tournament', 'tournament-panel')
  const panel = page.getByTestId('tournament-panel')
  await expect(panel).toContainText('Joe Cullen')
  await expect(panel).not.toContainText('Show results')
  await page.screenshot({ path: SHOTS + 'tournament.png' })
  await press(page, 'Enter')
  expect((await log(page))[0]).toContain('watch ')
  await press(page, 'ArrowUp')
  await press(page, 'ArrowRight', 3)
  await expect(panel).toContainText('97.0')
  await page.screenshot({ path: SHOTS + 'tournament-results.png' })
  expect(errors).toEqual([])
})

test('darts: the overview, the draw and the averages of the last eight', async ({ page }) => {
  const errors = await open(page, 'tournament?quarters=1', 'tournament-panel')
  const panel = page.getByTestId('tournament-panel')
  await expect(panel).toContainText('Anderson')
  await expect(panel).toContainText('2 – 5')
  // Up from the channels is the tab that is open, and the next one is beside it.
  await press(page, 'ArrowUp')
  expect(await focusedText(page)).toBe('Channels')
  await press(page, 'ArrowRight')
  expect(await focusedText(page)).toBe('Overview')
  await expect(panel).toContainText('2 – 5')
  // Nothing to select here: Down and Up read on and back, and the tab keeps the focus.
  await press(page, 'ArrowDown', 2)
  expect(await focusedText(page)).toBe('Overview')
  await page.waitForTimeout(400)
  await page.screenshot({ path: SHOTS + 'darts-overview-end.png' })
  await press(page, 'ArrowUp', 2)
  await page.waitForTimeout(400)
  expect(await focusedText(page)).toBe('Overview')
  await expect(panel).toContainText('Smith has hit the highest checkout there is.')
  await page.screenshot({ path: SHOTS + 'darts-overview.png' })
  await press(page, 'ArrowRight')
  await expect(panel).toContainText('To come')
  await page.screenshot({ path: SHOTS + 'darts-draw.png' })
  // Another match from the draw takes its place at the top, here one with its sets.
  await press(page, 'ArrowDown', 4)
  expect(await focusedText(page)).toContain('Soutar')
  await press(page, 'Enter')
  await expect.poll(() => focusedText(page)).toBe('Overview')
  await expect(panel).toContainText('1 – 5')
  await page.waitForTimeout(300)
  await page.screenshot({ path: SHOTS + 'darts-sets.png' })
  await press(page, 'ArrowRight')
  expect(await focusedText(page)).toBe('Sets')
  await page.screenshot({ path: SHOTS + 'darts-set-by-set.png' })
  await press(page, 'ArrowRight', 2)
  await expect(panel).toContainText('Luke Littler')
  await page.screenshot({ path: SHOTS + 'darts-averages.png' })
  expect(errors).toEqual([])
})

test('fight night: who won and the numbers only when asked for', async ({ page }) => {
  const errors = await open(page, 'tournament?night=1', 'tournament-panel')
  const panel = page.getByTestId('tournament-panel')
  await expect(page.getByTestId('fight-header')).toContainText('Oliveira')
  await press(page, 'ArrowUp')
  await press(page, 'ArrowRight')
  await expect(panel).toContainText('188 cm')
  await expect(panel).not.toContainText('Unanimous decision')
  await expect(panel).not.toContainText('Numbers')
  await press(page, 'ArrowDown')
  await press(page, 'Enter')
  await expect(panel).toContainText('Diego Lopes Unanimous decision')
  await page.screenshot({ path: SHOTS + 'fight-night.png' })
  await press(page, 'ArrowUp')
  await press(page, 'ArrowRight')
  await expect(panel).toContainText('Time in control')
  await page.screenshot({ path: SHOTS + 'fight-numbers.png' })
  expect(errors).toEqual([])
})

test('boxing night: another fight from the card takes its place at the top', async ({ page }) => {
  const errors = await open(page, 'tournament?night=box', 'tournament-panel')
  const panel = page.getByTestId('tournament-panel')
  const header = page.getByTestId('fight-header')
  await press(page, 'ArrowUp')
  await press(page, 'ArrowRight', 2)
  await expect(panel).toContainText('Kingdom Arena')
  // Nothing on the card tells who won until it is asked for.
  await expect(panel).not.toContainText('Split decision')
  await press(page, 'ArrowDown', 3)
  await press(page, 'Enter')
  await expect(header).toContainText('Opetaia')
  expect(await focusedText(page)).toBe('Overview')
  await press(page, 'ArrowDown')
  await press(page, 'Enter')
  await expect(panel).toContainText('Jai Opetaia Unanimous decision')
  // Back to the main event, the only one with the judges' scores.
  await press(page, 'ArrowUp')
  await press(page, 'ArrowRight')
  await press(page, 'ArrowDown', 2)
  await press(page, 'Enter')
  await expect(header).toContainText('Usyk')
  await expect(panel).toContainText(/judges. scores/i)
  await page.screenshot({ path: SHOTS + 'boxing-night.png' })
  expect(errors).toEqual([])
})

test('weekend: the race, its cameras, the standings and what can be watched again', async ({ page }) => {
  const errors = await open(page, 'weekend', 'weekend-panel')
  const panel = page.getByTestId('weekend-panel')
  await expect(panel).toContainText('Cameras')
  await expect(panel).toContainText('Qualifying')
  await page.screenshot({ path: SHOTS + 'weekend.png' })
  await press(page, 'Enter')
  expect((await log(page))[0]).toContain('watch ')
  await press(page, 'ArrowDown', 2)
  expect(await focusedText(page)).toContain('Cameras')
  await press(page, 'Enter')
  await expect(page.getByTestId('cameras-panel')).toBeVisible()
  await page.waitForTimeout(450)
  await page.screenshot({ path: SHOTS + 'weekend-cameras.png' })
  // Back is one step: to the weekend, not out of it.
  await press(page, 'Escape')
  await expect(panel).toBeVisible()
  await expect(page.locator('[data-focused]')).toHaveCount(1)
  expect(await log(page)).not.toContain('done')
  expect(errors).toEqual([])
})

test('clubs: a club is followed, and its alerts stay off until they are switched on', async ({ page }) => {
  const errors = await open(page, 'clubs', 'clubs-panel')
  const panel = page.getByTestId('clubs-panel')
  await page.screenshot({ path: SHOTS + 'clubs.png' })
  // The sports to put first are one line on top; none chosen is all of them alike.
  expect(await focusedText(page)).toContain('Sports')
  await press(page, 'Enter')
  expect(await focusedText(page)).toContain('Football')
  await press(page, 'Enter')
  await press(page, 'ArrowDown', 3)
  expect(await focusedText(page)).toContain('Darts')
  await press(page, 'Enter')
  await page.waitForTimeout(300)
  await page.screenshot({ path: SHOTS + 'clubs-sports.png' })
  await press(page, 'Escape')
  expect(await focusedText(page)).toContain('Football, Darts')
  // Then the sports, each with its own competitions; the only one a sport has is named, and opens at once.
  await press(page, 'ArrowDown')
  expect(await focusedText(page)).toContain('Football')
  await expect(panel).not.toContainText('Eredivisie')
  await press(page, 'ArrowDown')
  expect(await focusedText(page)).toContain('Formula 1')
  await press(page, 'Enter')
  await expect(page.getByText('The whole competition')).toBeVisible()
  await press(page, 'Escape')
  expect(await focusedText(page)).toContain('Formula 1')
  await press(page, 'ArrowUp')
  await press(page, 'Enter')
  await expect(page.getByTestId('clubs-in')).toBeVisible()
  await expect(page.getByTestId('clubs-in')).not.toContainText('NBA')
  expect(await focusedText(page)).toContain('Eredivisie')
  await page.screenshot({ path: SHOTS + 'clubs-football.png' })
  // Back from a competition returns to its line.
  await press(page, 'ArrowDown', 2)
  const cup = await focusedText(page)
  await press(page, 'Enter')
  await expect(page.getByText('The whole competition')).toBeVisible()
  await press(page, 'Escape')
  expect(await focusedText(page)).toBe(cup)
  await press(page, 'ArrowUp', 2)
  await press(page, 'Enter')
  await expect(page.getByText('FC Den Bosch')).toBeVisible()
  // The whole competition comes before its clubs.
  await expect(page.getByText('The whole competition')).toBeVisible()
  await press(page, 'ArrowDown', 3)
  expect(await focusedText(page)).toContain('FC Den Bosch')
  await press(page, 'Enter')
  await page.waitForTimeout(300)
  await page.screenshot({ path: SHOTS + 'clubs-pick.png' })
  await press(page, 'Escape')
  expect(await focusedText(page)).toContain('Eredivisie')
  await press(page, 'Escape')
  await expect(panel).toContainText('FC Den Bosch')
  await expect(panel).not.toContainText('Alerts on')
  await page.screenshot({ path: SHOTS + 'clubs-mine.png' })
  expect(errors).toEqual([])
})

test('the tile of all sports shows the sign of every card', async ({ page }) => {
  await page.goto('/#bench/sport-art?fan=1')
  const fan = page.getByTestId('sports-fan').first()
  const signs = fan.locator('[data-kind] > svg:last-child')
  await expect(signs).toHaveCount(3)
  // The sign itself is what lies on top in its middle and near its sides: no card in front covers it.
  const seen = await signs.evaluateAll((all) => all.map((svg) => {
    const r = svg.getBoundingClientRect()
    return [0.2, 0.5, 0.8].every((at) => {
      const top = document.elementFromPoint(r.left + r.width * at, r.top + r.height / 2)
      return svg.parentElement !== null && svg.parentElement.contains(top)
    })
  }))
  expect(seen).toEqual([true, true, true])
  await page.screenshot({ path: SHOTS + 'sports-fan.png' })
})

test('every sport has its own design, with its sign and the lines of its field', async ({ page }) => {
  await page.goto('/#bench/sport-art')
  const tiles = page.getByTestId('art-kind')
  await expect(tiles).toHaveCount(16)
  for (const tile of await tiles.all()) await expect(tile.locator('svg')).toHaveCount(2)
  await page.screenshot({ path: SHOTS + 'sport-art.png' })
  for (const kind of ['darts', 'golf', 'snooker']) {
    await page.goto('/#bench/sport-art?wide=' + kind)
    await page.reload()
    await expect(page.getByTestId('wide-kind')).toHaveAttribute('data-kind', kind.toUpperCase())
    await page.screenshot({ path: SHOTS + 'sport-art-wide-' + kind + '.png' })
  }
})
