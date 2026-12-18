import { describe, expect, it } from 'vitest'
import { GuideGenre } from '../core/GuideGenre'
import { LiveChannel } from '../data/LiveChannels'
import type { ProgrammeEntity } from '../data/db/Entities'
import { t } from '../ui/Texts'
import { HALF_HOUR, SPAN, TimelineUi, firstRow, genreColor, gridScroll, guideAction, segments } from './Timeline'

// The guide's rules (Timeline.kt's TimelineUi and helpers): the selection is a row plus a moment in
// time, the window of 2.5 hours follows that moment, left stops at the archive and right four days on.

const MIN = 60_000
const DAY = 86_400_000
// A round moment: 12:10 on a fixed day, local time.
const NOW = new Date(2026, 11, 18, 12, 10).getTime()

function prog(start: number, minutes: number, title = 'P'): ProgrammeEntity {
  return {
    channelId: 1,
    start,
    stop: start + minutes * MIN,
    title,
    description: null,
    subtitle: null,
    categories: null,
    genres: 0,
    episode: null,
    image: null,
    year: null,
    source: 0,
  }
}

const channels = ['a', 'b', 'c'].map((f, i) => new LiveChannel(f, f.toUpperCase(), null, [], i + 1, []))

/** Hour-long programmes on the hour from 10:00 to 16:00 on every channel. */
function guide(ui: TimelineUi): void {
  const base = new Date(2026, 11, 18, 10, 0).getTime()
  for (const ch of channels) ui.put(ch.family, [0, 1, 2, 3, 4, 5].map((h) => prog(base + h * 60 * MIN, 60, ch.family + h)))
}

describe('TimelineUi', () => {
  it('opens at now, with a quarter of an hour of what ended in view, two days back and four on', () => {
    const ui = new TimelineUi()
    ui.open(1, NOW)
    expect(ui.row.value).toBe(1)
    expect(ui.cursor.value).toBe(NOW)
    expect(ui.windowStart.value).toBe(new Date(2026, 11, 18, 11, 30).getTime())
    expect(ui.earliest).toBe(new Date(2026, 11, 16, 12, 0).getTime())
    expect(ui.latest).toBe(NOW + 4 * DAY)
  })

  it('selected is what is on at the cursor on the selected row', () => {
    const ui = new TimelineUi()
    ui.open(0, NOW)
    expect(ui.selected(channels)).toBeNull()
    guide(ui)
    expect(ui.selected(channels)?.title).toBe('a2')
  })

  it('right moves to the next programme, left to the one before; up and down keep the moment', () => {
    const ui = new TimelineUi()
    ui.open(0, NOW)
    guide(ui)
    ui.move(channels, 1, 0)
    expect(ui.selected(channels)?.title).toBe('a3')
    ui.move(channels, 0, 1)
    expect(ui.row.value).toBe(1)
    expect(ui.selected(channels)?.title).toBe('b3')
    ui.move(channels, -1, 0)
    ui.move(channels, -1, 0)
    expect(ui.selected(channels)?.title).toBe('b1')
    // Rows stop at both ends.
    ui.move(channels, 0, 5)
    expect(ui.row.value).toBe(2)
    ui.move(channels, 0, -9)
    expect(ui.row.value).toBe(0)
  })

  it('without a guide, left and right step half an hour', () => {
    const ui = new TimelineUi()
    ui.open(0, NOW)
    ui.move(channels, 1, 0)
    expect(ui.cursor.value).toBe(NOW + HALF_HOUR)
    ui.move(channels, -1, 0)
    ui.move(channels, -1, 0)
    expect(ui.cursor.value).toBe(NOW - HALF_HOUR)
  })

  it('left stops at the earliest moment, right at the latest', () => {
    const ui = new TimelineUi()
    ui.open(0, NOW)
    for (let i = 0; i < 200; i++) ui.move(channels, -1, 0)
    expect(ui.cursor.value).toBe(ui.earliest)
    expect(ui.windowStart.value).toBe(ui.earliest)
    for (let i = 0; i < 400; i++) ui.move(channels, 1, 0)
    expect(ui.cursor.value).toBe(ui.latest)
  })

  it('the window follows the cursor half an hour at a time and keeps it inside', () => {
    const ui = new TimelineUi()
    ui.open(0, NOW)
    for (let i = 0; i < 6; i++) {
      ui.move(channels, 1, 0)
      const c = ui.cursor.value
      const w = ui.windowStart.value
      expect(c).toBeGreaterThanOrEqual(w)
      expect(c).toBeLessThan(w + SPAN - HALF_HOUR)
      expect((w - ui.earliest) % HALF_HOUR).toBe(0)
    }
  })

  it('a day on and back again; back past now lands on now', () => {
    const ui = new TimelineUi()
    ui.open(0, NOW)
    ui.move(channels, 1, 0) // 12:40
    ui.day(channels, 1, NOW)
    expect(ui.cursor.value).toBe(NOW + HALF_HOUR + DAY)
    ui.day(channels, -1, NOW)
    expect(ui.cursor.value).toBe(NOW + HALF_HOUR)
    ui.day(channels, -1, NOW)
    expect(ui.cursor.value).toBe(NOW)
    ui.day(channels, -1, NOW)
    expect(ui.cursor.value).toBe(NOW - DAY)
    ui.day(channels, -1, NOW)
    ui.day(channels, -1, NOW)
    expect(ui.cursor.value).toBe(ui.earliest)
  })

  it('moving clears the note', () => {
    const ui = new TimelineUi()
    ui.open(0, NOW)
    ui.note.value = 'Reminder set'
    ui.move(channels, 0, 1)
    expect(ui.note.value).toBeNull()
  })
})

describe('guide helpers', () => {
  it('short programmes that follow each other are one block', () => {
    const s = NOW
    const list = [prog(s, 5, 'x'), prog(s + 5 * MIN, 10, 'y'), prog(s + 15 * MIN, 5, 'x'), prog(s + 20 * MIN, 60, 'long'), prog(s + 80 * MIN, 5, 'z')]
    const out = segments(list)
    expect(out.map((it) => it.items.length)).toEqual([3, 1, 1])
    expect(out[0]?.titles).toEqual(['x', 'y'])
    expect(out[0]?.start).toBe(s)
    expect(out[0]?.stop).toBe(s + 20 * MIN)
  })

  it('a gap of a minute or more starts a new block', () => {
    const out = segments([prog(NOW, 5), prog(NOW + 6 * MIN, 5)])
    expect(out.length).toBe(2)
  })

  it('colours per kind, sport first', () => {
    expect(genreColor(0)).toBeNull()
    expect(genreColor(GuideGenre.FILM)).toBe('#E5A50A')
    expect(genreColor(GuideGenre.NEWS)).toBe('#58A6FF')
    expect(genreColor(GuideGenre.FOOTBALL)).toBe('#3FB950')
  })

  it('what OK does says what it will do', () => {
    const now = NOW
    expect(guideAction(null, false, null, now)).toBe(t('ok_watch'))
    expect(guideAction(prog(now - 10 * MIN, 30), false, null, now)).toBe(t('ok_watch'))
    expect(guideAction(prog(now - 60 * MIN, 30), true, null, now)).toBe(t('ok_replay'))
    expect(guideAction(prog(now - 60 * MIN, 30), false, null, now)).toBe(t('already_aired'))
    expect(guideAction(prog(now + 60 * MIN, 30), false, null, now)).toBe(t('ok_options'))
    expect(guideAction(prog(now + 60 * MIN, 30), false, 'Reminder set', now)).toBe('Reminder set')
  })

  it('the selected row is the third one shown, and the list never scrolls past its end', () => {
    expect(firstRow(0)).toBe(0)
    expect(firstRow(1)).toBe(0)
    expect(firstRow(5)).toBe(3)
    // 8 rows of 54 dp with 5 dp between and 8 dp at the bottom: 475 dp of rows.
    expect(gridScroll(0, 8, 300)).toBe(0)
    expect(gridScroll(2, 8, 300)).toBe(118)
    expect(gridScroll(5, 8, 300)).toBe(175)
    expect(gridScroll(5, 8, 600)).toBe(0)
  })
})
