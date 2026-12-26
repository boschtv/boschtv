/**
 * player/Timeline.kt: the TV guide of the live player, and the clock texts the whole app uses
 * ("20:30", "Tomorrow 20:30", "Friday 20:30").
 *
 * The clock texts live in TimelineClock.ts (the data layer needs them, and that never imports a screen).
 *
 * What is different from Android:
 *  - TimelineUi's Compose states are flows (`t.row.value`); its map of guides is one flow holding a Map.
 *  - The grid's LazyColumn (never scrolled by hand, only to keep the selected row third from the top) is
 *    a column of absolutely placed rows that slides with a transform; only the rows near the view are
 *    drawn, so the guide is still read for what you look at, top to bottom.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { GuideGenre } from '../core/GuideGenre'
import { maskOr } from '../core/Kt'
import type { LiveChannel } from '../data/LiveChannels'
import type { ProgrammeEntity } from '../data/db/Entities'
import { firstOrNull, lastOrNull } from '../kit/collections'
import { MutableStateFlow } from '../kit/flow'
import { useFlow, useLaunched, useProduce } from '../kit/hooks'
import { Image } from '../kit/Image'
import { Lines } from '../kit/Lines'
import { orDefault } from '../kit/scope'
import { DP, dp, px } from '../kit/stage'
import { duration } from '../ui/Format'
import { GuideImage } from '../ui/GuideImage'
import { t as text, Texts } from '../ui/Texts'
import { HALF_HOUR, SPAN, dayLabel, dayTime, floorHalfHour, hm } from './TimelineClock'
import css from './Timeline.module.css'

export { HALF_HOUR, SPAN, floorHalfHour, hm, dayTime, dayLabel } from './TimelineClock'

const DAY = 86_400_000
/** The days on the strip, from today. */
const FIRST_DAY = -2
const LAST_DAY = 4

/**
 * State of the timeline guide. The remote never moves between the programme blocks themselves:
 * the selection is a channel row plus a moment in time, and the blocks are drawn from that. Moving
 * up and down keeps the moment, so you land on whatever is on at the same time on the next channel.
 * Left goes back into the archive (two days), right up to four days ahead; the media skip keys jump a day.
 * Most remotes have no such keys: holding OK, or Down on the last channel, goes to the strip of days ([onDays]),
 * and Down from there to the lists of channels ([onLists]).
 */
export class TimelineUi {
  readonly row = new MutableStateFlow(0)
  readonly cursor = new MutableStateFlow(0)
  readonly windowStart = new MutableStateFlow(0)
  earliest = 0
  latest = 0
  readonly note = new MutableStateFlow<string | null>(null)
  /** The remote is on the strip of days: Left and Right go a day back or on, OK, Up and Back to the channels again. */
  readonly onDays = new MutableStateFlow(false)
  /** On the strips: the remote is on the lists of channels, the line under the days. */
  readonly onLists = new MutableStateFlow(false)
  /** The lists to choose from (id and name), the one lit, and the [channels] in the grid, which are those of [listShown]. */
  readonly lists = new MutableStateFlow<ReadonlyArray<[string, string]>>([])
  readonly list = new MutableStateFlow('')
  listShown = ''
  readonly channels = new MutableStateFlow<LiveChannel[]>([])
  /** Each channel's guide, by family, from [earliest] on. */
  readonly programmes = new MutableStateFlow<ReadonlyMap<string, ProgrammeEntity[]>>(new Map())

  open(row: number, now: number = Date.now()): void {
    this.row.value = row
    this.cursor.value = now
    this.windowStart.value = floorHalfHour(now - 15 * 60_000) // a little of what just ended stays in view
    this.earliest = floorHalfHour(now - 2 * DAY) // what channels with catch-up still have
    this.latest = now + 4 * DAY
    this.note.value = null
    this.leaveStrips()
    this.programmes.value = new Map()
  }

  /** The [channels] of the list [id], at the one that is [playing] when it is in there. */
  show(id: string, channels: LiveChannel[], playing: string | null): void {
    this.note.value = null
    this.list.value = id
    this.listShown = id
    this.channels.value = channels
    this.row.value = Math.max(channels.findIndex((it) => it.family === playing), 0)
  }

  /** The list [step] further on the strip, or null at its ends. */
  nextList(step: number): string | null {
    const lists = this.lists.value
    const id = lists[lists.findIndex((it) => it[0] === this.list.value) + step]?.[0]
    return id === undefined || id === this.list.value ? null : id
  }

  /** Down from the days: only when there is something to choose. */
  toLists(): void {
    if (this.lists.value.length <= 1) return
    this.onDays.value = true
    this.onLists.value = true
  }

  leaveStrips(): void {
    this.onDays.value = false
    this.onLists.value = false
  }

  /** `programmes[family] = list`. */
  put(family: string, list: ProgrammeEntity[]): void {
    const next = new Map(this.programmes.value)
    next.set(family, list)
    this.programmes.value = next
  }

  selected(channels: readonly LiveChannel[]): ProgrammeEntity | null {
    const ch = channels[this.row.value]
    if (ch === undefined) return null
    const cursor = this.cursor.value
    return firstOrNull(this.programmes.value.get(ch.family) ?? [], (it) => it.start <= cursor && it.stop > cursor)
  }

  move(channels: readonly LiveChannel[], dx: number, dy: number): void {
    this.note.value = null
    if (dy !== 0) this.row.value = Math.min(Math.max(this.row.value + dy, 0), Math.max(channels.length - 1, 0))
    if (dx !== 0) {
      const ch = channels[this.row.value]
      const list = (ch !== undefined ? this.programmes.value.get(ch.family) : undefined) ?? []
      const p = this.selected(channels)
      const cursor = this.cursor.value
      let next: number
      if (dx > 0) {
        const after = p !== null ? firstOrNull(list, (it) => it.start >= p.stop) : firstOrNull(list, (it) => it.start > cursor)
        next = after?.start ?? cursor + HALF_HOUR
      } else {
        const prev = p !== null ? lastOrNull(list, (it) => it.stop <= p.start) : lastOrNull(list, (it) => it.stop <= cursor)
        next = prev !== null && prev.stop > this.earliest ? Math.max(prev.start, this.earliest) : Math.max(cursor - HALF_HOUR, this.earliest)
      }
      this.cursor.value = Math.min(next, this.latest)
    }
    this.follow()
  }

  /** A day later or earlier, at the same time of day; back to now when that passes it. */
  day(_channels: readonly LiveChannel[], dir: number, now: number = Date.now()): void {
    this.note.value = null
    const cursor = this.cursor.value
    const to = cursor + dir * DAY
    this.cursor.value = dir < 0 && cursor > now && to < now ? now : Math.min(Math.max(to, this.earliest), this.latest)
    this.windowStart.value = Math.max(floorHalfHour(this.cursor.value - 15 * 60_000), this.earliest)
    this.follow()
  }

  /** How many days from today the moment in view is: -1 is yesterday. */
  dayShown(now: number = Date.now()): number {
    const a = new Date(now)
    const b = new Date(this.cursor.value)
    // In UTC every day has 24 hours, also the one the clock changes.
    return (Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / DAY
  }

  /** To the day [d] days from today, at the same time of day; today is now. No further than the strip goes. */
  pickDay(d: number, now: number = Date.now()): void {
    this.note.value = null
    const to = Math.min(Math.max(d, FIRST_DAY), LAST_DAY)
    const a = new Date(now)
    const c = new Date(this.cursor.value)
    const at = new Date(a.getFullYear(), a.getMonth(), a.getDate() + to, c.getHours(), c.getMinutes(), c.getSeconds(), c.getMilliseconds()).getTime()
    this.cursor.value = to === 0 ? now : Math.min(Math.max(at, this.earliest), this.latest)
    this.windowStart.value = Math.max(floorHalfHour(this.cursor.value - 15 * 60_000), this.earliest)
    this.follow()
  }

  private follow(): void {
    const cursor = this.cursor.value
    let w = this.windowStart.value
    while (cursor >= w + SPAN - HALF_HOUR) w += HALF_HOUR
    while (cursor < w && w > this.earliest) w -= HALF_HOUR
    this.windowStart.value = w
  }
}

const ROW_H = 54
/** The rows' spacing (Arrangement.spacedBy(5.dp)). */
const ROW_GAP = 5
/** The column that names the channels. */
const CH_W = 214
/** The grid is the stage (960 dp) less its padding (40 + 28 dp): what BoxWithConstraints measures there. */
const GRID_W = 960 - 40 - 28
/** dp per minute of the grid. */
const PER_MIN = (GRID_W - CH_W) / (SPAN / 60_000)
/** Rows drawn past the first one shown: more than fit under it. */
const ROWS_DRAWN = 9

/** One drawn block: a single programme, or a run of short ones (children's TV, short news) shown together. */
export class Segment {
  constructor(readonly items: ProgrammeEntity[]) {}
  get start(): number {
    return (this.items[0] as ProgrammeEntity).start
  }
  get stop(): number {
    return (this.items[this.items.length - 1] as ProgrammeEntity).stop
  }
  get titles(): string[] {
    const out: string[] = []
    for (const it of this.items) if (out.indexOf(it.title) < 0) out.push(it.title)
    return out
  }
}

const SHORT = 15 * 60_000

/** Programmes under a quarter of an hour that follow each other become one block, so their titles fit. */
export function segments(list: readonly ProgrammeEntity[]): Segment[] {
  const out: Segment[] = []
  let run: ProgrammeEntity[] = []
  const flush = () => {
    if (run.length > 0) {
      out.push(new Segment(run))
      run = []
    }
  }
  for (const p of list) {
    const short = p.stop - p.start < SHORT
    const joins = short && run.length > 0 && p.start - (run[run.length - 1] as ProgrammeEntity).stop < 60_000
    if (!joins) flush()
    run.push(p)
    if (!short) flush()
  }
  flush()
  return out
}

/** A colour per kind of programme, as a thin line under its block: films, sport, news and children's TV stand out. */
export function genreColor(genres: number): string | null {
  const G = GuideGenre
  const or = (...bits: number[]) => bits.reduce((a, b) => maskOr(a, b), 0)
  if (G.any(genres, or(G.SPORT, G.FOOTBALL, G.MOTORSPORT))) return '#3FB950'
  if (G.any(genres, G.FILM)) return '#E5A50A'
  if (G.any(genres, G.NEWS)) return '#58A6FF'
  if (G.any(genres, or(G.KIDS, G.ANIMATION))) return '#DB61A2'
  if (G.any(genres, or(G.SERIES, G.SOAP, G.DRAMA, G.CRIME, G.COMEDY))) return '#A371F7'
  if (G.any(genres, or(G.DOCUMENTARY, G.NATURE, G.HISTORY))) return '#39C5CF'
  return null
}

/** `Color.copy(alpha = a)` for the #RRGGBB colours above. */
function withAlpha(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`
}

/** The text of the line under the selected programme: what OK does with it. */
export function guideAction(sel: ProgrammeEntity | null, archive: boolean, note: string | null, now: number): string {
  if (note !== null) return note
  if (sel === null || (sel.start <= now && sel.stop > now)) return text('ok_watch')
  if (sel.stop <= now && archive) return text('ok_replay')
  if (sel.stop <= now) return text('already_aired')
  return text('ok_options')
}

/** Where the grid's column is, so the selected row is the third one (Kotlin's `(row - 2).coerceAtLeast(0)`). */
export function firstRow(row: number): number {
  return Math.max(row - 2, 0)
}

/**
 * How far the grid's rows are scrolled (dp) to show row [first] at the top, as LazyColumn's scrollToItem
 * does: never past the end of the list (its 8 dp bottom padding included) in a view [viewport] dp high.
 */
export function gridScroll(first: number, count: number, viewport: number): number {
  const content = count * (ROW_H + ROW_GAP) - ROW_GAP + 8
  return Math.max(0, Math.min(first * (ROW_H + ROW_GAP), content - viewport))
}

/**
 * Channels down the side, time along the top, a red line at "now", a strip of days to jump through. The
 * selected programme is shown large at the top, with its picture; the live picture keeps playing behind.
 */
export function Timeline(p: {
  t: TimelineUi
  channels: LiveChannel[]
  playing: string | null
  onList: (id: string) => void
  load: (ch: LiveChannel) => Promise<ProgrammeEntity[]>
}): JSX.Element {
  const g = p.t
  const { channels } = p
  const now = useProduce(Date.now(), async (s, set) => {
    for (;;) {
      await s.delay(20_000)
      set(Date.now())
    }
  }, [])
  const row = useFlow(g.row)
  const cursor = useFlow(g.cursor)
  const windowStart = useFlow(g.windowStart)
  const note = useFlow(g.note)
  const onDays = useFlow(g.onDays)
  const lists = useFlow(g.lists)
  const list = useFlow(g.list)
  const strips = onDays && lists.length > 1
  const programmes = useFlow(g.programmes)
  // The column slides to keep the selected row third; a long jump (the channel keys: six rows) and another list are at once.
  const target = firstRow(row)
  const shown = useRef(target)
  const shownList = useRef(channels)
  const instant = shownList.current !== channels || Math.abs(shown.current - target) > 6
  useEffect(() => {
    shown.current = target
    shownList.current = channels
  }, [target, channels])
  // A list scrolls no further than its end: near the bottom the last row stays at the bottom of the view.
  const box = useRef<HTMLDivElement | null>(null)
  const [viewport, setViewport] = useState(0)
  useLayoutEffect(() => {
    if (box.current) setViewport(box.current.offsetHeight / DP)
  }, [strips])
  const scroll = gridScroll(target, channels.length, viewport)
  const from = Math.floor(scroll / (ROW_H + ROW_GAP))
  const ch = channels[row] ?? null
  void cursor // the selection follows the cursor
  const sel = g.selected(channels)
  const x = (ms: number): number => PER_MIN * ((ms - windowStart) / 60_000)

  const rows: JSX.Element[] = []
  for (let i = from; i < Math.min(channels.length, from + ROWS_DRAWN); i++) {
    const c = channels[i] as LiveChannel
    rows.push(
      <div key={c.family} className={css.rowAt} style={{ top: px(i * (ROW_H + ROW_GAP)) }}>
        <ChannelRow t={g} ch={c} selectedRow={i === row} lit={!onDays} playing={c.family === p.playing} list={programmes.get(c.family)} windowStart={windowStart} cursor={cursor} now={now} load={p.load} />
      </div>,
    )
  }

  const times: JSX.Element[] = []
  const lines: JSX.Element[] = []
  for (let i = 0; i <= 4; i++) {
    const ms = windowStart + i * HALF_HOUR
    // The first time of a new day says which day it is.
    const label = i === 0 || hm(ms) === '00:00' ? dayTime(ms) : hm(ms)
    times.push(
      <span key={i} className={'text-labelLarge ' + css.time} style={{ left: px(CH_W + x(ms) + 6) }}>
        {label}
      </span>,
    )
    lines.push(<div key={i} className={css.halfHour} style={{ left: px(CH_W + x(ms)) }} />)
  }

  return (
    <div className={css.timeline} data-testid="timeline">
      {/* ---- the selected programme, over the live picture */}
      <div className={css.top}>
        <div className={css.topRow}>
          <div className={css.topText}>
            {ch !== null ? <div className={'text-labelLarge ' + css.channelLine}>{`${ch.number}   ${ch.name}`.toUpperCase()}</div> : null}
            {sel !== null ? <Selected sel={sel} now={now} /> : ch !== null ? (
              <div className={'text-headlineSmall lines ' + css.soft}>{text(programmes.has(ch.family) ? 'no_guide_now' : 'guide_loading')}</div>
            ) : null}
            {/* On the strips OK goes back to the channels, as the line beside them says. */}
            {!onDays || note !== null ? (
              <div className={'text-labelLarge ' + css.action + (note !== null ? ' ' + css.actionNote : '')} data-testid="guide-action">
                {guideAction(sel, ch?.archive ?? false, note, now)}
              </div>
            ) : null}
          </div>
          {sel?.image ? <GuideImage url={sel.image} wide width={640} className={css.picture} /> : null}
        </div>
      </div>

      {/* ---- the grid */}
      <div className={css.grid}>
        <div className={css.gridIn}>
        {/* half-hour lines behind everything */}
        {lines}
        <div className={css.head}>
          <div className={'text-titleSmall ' + css.listName} data-testid="guide-list" onClick={() => g.toLists()}>{lists.find((it) => it[0] === list)?.[1] ?? ''}</div>
          {times}
        </div>
        <div className={css.rowsBox} ref={box}>
          <div className={css.rows + (instant ? '' : ' ' + css.slides)} style={{ transform: `translateY(${-dp(scroll)}px)` }}>
            {rows}
          </div>
        </div>
        {/* now line, over the blocks */}
        {now >= windowStart && now < windowStart + SPAN ? (
          <>
            <div className={css.nowLine} style={{ left: px(CH_W + x(now) - 1) }} />
            <div className={css.nowDot} style={{ left: px(CH_W + x(now) - 5) }} />
          </>
        ) : null}
        </div>
      </div>
      {/* On a line of its own under the grid: over it, it hid the bottom row. */}
      <div className={css.stripBox}>
        <div className={css.stripLine}>
          <DayStrip t={g} now={now} />
        </div>
        {strips ? <ListStrip t={g} onList={p.onList} /> : null}
      </div>
    </div>
  )
}

function Selected(p: { sel: ProgrammeEntity; now: number }): JSX.Element {
  const { sel, now } = p
  const live = sel.start <= now && sel.stop > now
  const mins = Math.trunc((sel.stop - sel.start) / 60_000)
  const time =
    text('programme_time', dayLabel(sel.start, now), hm(sel.start), hm(sel.stop), duration(mins * 60)) +
    (live ? '  ·  ' + text('min_left_short', duration(Math.trunc((sel.stop - now) / 60_000) * 60)) : '')
  const cats = sel.categories !== null ? sel.categories.split('|').slice(0, 2).join(', ') : null
  const meta = [sel.episode, sel.subtitle, cats, sel.year !== null ? String(sel.year) : null].filter((it): it is string => it !== null).join('  ·  ')
  const f = Math.min(1, Math.max(0, (now - sel.start) / Math.max(sel.stop - sel.start, 1)))
  return (
    <>
      <div className={'text-headlineMedium ' + css.title} data-testid="guide-title">{sel.title}</div>
      <div className={'text-titleSmall lines ' + css.soft + ' ' + css.spaces}>{time}</div>
      {meta.trim() !== '' ? <div className={'text-titleSmall ' + css.meta}>{meta}</div> : null}
      {live ? (
        <div className={css.progress}>
          <div className={css.progressDone} style={{ width: f * 100 + '%' }} />
        </div>
      ) : null}
      {sel.description !== null ? <Lines max={2} className={'text-bodyMedium ' + css.description}>{sel.description}</Lines> : null}
    </>
  )
}

/** Short weekday names ("Fri") in the app's language. */
const shortDays: { [lang: string]: Intl.DateTimeFormat } = {}

/**
 * Yesterday, today and the days ahead, the one in view lit, and beside it how to get here and away again: a
 * remote has no key for it. White is where the remote is, so the day is only white while it is on the strip.
 */
function DayStrip(p: { t: TimelineUi; now: number }): JSX.Element {
  const g = p.t
  useFlow(g.cursor)
  const onDays = useFlow(g.onDays)
  const onLists = useFlow(g.onLists)
  const here = onDays && !onLists
  const today = new Date(p.now)
  const shown = g.dayShown(p.now)
  const lang = Texts.language
  const format = shortDays[lang] || (shortDays[lang] = new Intl.DateTimeFormat(lang, { weekday: 'short' }))
  const days: JSX.Element[] = []
  for (let d = FIRST_DAY; d <= LAST_DAY; d++) {
    const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() + d)
    const on = d === shown
    let name: string
    if (d === 0) name = text('today')
    else if (d === 1) name = text('tomorrow').trim()
    else if (d === -1) name = text('yesterday').trim()
    else {
      const w = format.format(day).replace(/\.$/, '')
      name = w.charAt(0).toUpperCase() + w.slice(1) + ' ' + day.getDate()
    }
    days.push(
      <span key={d} className={'text-labelLarge ' + css.day + (on ? ' ' + (here ? css.dayOn : css.dayShown) : '')} data-on={on ? 'true' : undefined} onClick={() => g.pickDay(d)}>
        {name}
      </span>,
    )
  }
  return (
    <>
      <div className={css.strip + (here ? ' ' + css.stripOn : '')} data-testid="day-strip" data-focused={here ? 'true' : undefined}>
        {days}
      </div>
      <span className={'text-labelLarge ' + css.stripHint}>{text(onLists ? 'guide_lists_keys' : onDays ? 'guide_days_keys' : 'guide_days_hint')}</span>
    </>
  )
}

/** The lists of channels (your favorites, countries, kinds), so that you don't go through all of them to find one. Lit and white as in [DayStrip]. */
function ListStrip(p: { t: TimelineUi; onList: (id: string) => void }): JSX.Element {
  const g = p.t
  const lists = useFlow(g.lists)
  const list = useFlow(g.list)
  const onLists = useFlow(g.onLists)
  const at = Math.max(lists.findIndex((it) => it[0] === list), 0)
  // It slides so that the lit one is the third in view, and no further than its end: a LazyRow's scroll.
  const view = useRef<HTMLDivElement | null>(null)
  const line = useRef<HTMLDivElement | null>(null)
  const [scroll, setScroll] = useState<number | null>(null)
  useLayoutEffect(() => {
    const chip = line.current?.children[Math.max(at - 2, 0)] as HTMLElement | undefined
    if (!view.current || !line.current || chip === undefined) return
    setScroll(Math.max(0, Math.min(chip.offsetLeft, line.current.scrollWidth - view.current.clientWidth)))
  }, [at, lists])
  return (
    <div className={css.strip + ' ' + css.lists + (onLists ? ' ' + css.stripOn : '')} data-testid="list-strip" data-focused={onLists ? 'true' : undefined}>
      <div className={css.listsView} ref={view}>
        <div className={css.listsLine + (scroll !== null ? ' ' + css.slides : '')} ref={line} style={{ transform: `translateX(${-(scroll ?? 0)}px)` }}>
          {lists.map(([id, name]) => (
            <span key={id} className={'text-labelLarge ' + css.day + (id === list ? ' ' + (onLists ? css.dayOn : css.dayShown) : '')} data-on={id === list ? 'true' : undefined} onClick={() => p.onList(id)}>
              {name}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}

function ChannelRow(p: {
  t: TimelineUi
  ch: LiveChannel
  selectedRow: boolean
  /** The remote is in the grid, not on the strip of days: nothing here is white otherwise. */
  lit: boolean
  playing: boolean
  list: ProgrammeEntity[] | undefined
  windowStart: number
  cursor: number
  now: number
  load: (ch: LiveChannel) => Promise<ProgrammeEntity[]>
}): JSX.Element {
  const { t: g, ch, selectedRow, list, windowStart, now } = p
  // Only rows on screen are drawn, so the guide is read for what you look at, top to bottom.
  useLaunched(async (s) => {
    if (g.programmes.value.has(ch.family)) return
    const got = await s.guard(orDefault<ProgrammeEntity[]>([], () => p.load(ch)))
    g.put(ch.family, got)
  }, [ch.family])
  const end = windowStart + SPAN
  let blocks: JSX.Element | JSX.Element[]
  if (list === undefined) blocks = <div className={css.empty} />
  else if (!list.some((it) => it.stop > windowStart && it.start < end)) {
    blocks = (
      <div className={css.empty + ' ' + css.noGuide + (selectedRow && p.lit ? ' ' + css.sel : '')}>
        <span className={'text-labelLarge'}>{text('no_guide')}</span>
      </div>
    )
  } else {
    blocks = []
    for (const seg of segments(list)) {
      if (seg.stop <= windowStart || seg.start >= end) continue
      const from = Math.max(seg.start, windowStart)
      const to = Math.min(seg.stop, end)
      const x = PER_MIN * ((from - windowStart) / 60_000)
      const w = Math.max(PER_MIN * ((to - from) / 60_000) - 4, 3)
      const inner = selectedRow ? firstOrNull(seg.items, (it) => it.start <= p.cursor && it.stop > p.cursor) : null
      const sel = inner !== null && p.lit
      const live = seg.start <= now && seg.stop > now
      // Past on a channel without catch-up: gone. With catch-up it can still be watched, so it stays readable.
      const gone = seg.stop <= now && !ch.archive
      const label =
        inner !== null && seg.items.length > 1 ? [inner.title].concat(seg.titles.filter((it) => it !== inner.title)).join(' · ') : seg.titles.join(' · ')
      const tint = genreColor((seg.items[0] as ProgrammeEntity).genres)
      const shownP = inner ?? (seg.items[0] as ProgrammeEntity)
      const sub = seg.items.length === 1 || inner !== null ? (shownP.subtitle ?? shownP.episode) : null
      const cls = [css.block, sel ? css.sel : live ? css.live : gone ? css.gone : ''].join(' ')
      blocks.push(
        <div key={seg.start} className={cls} style={{ left: px(x), width: px(w) }} data-selected={sel ? 'true' : undefined}>
          {/* Too narrow to read: the block alone shows there is something; selecting it shows the title above. */}
          {w > 46 ? (
            <div className={css.blockText} style={{ paddingLeft: px(w > 30 ? 10 : 2), paddingRight: px(w > 30 ? 10 : 2) }}>
              <div className={'text-titleSmall ' + css.oneLine}>{(seg.start < windowStart ? '‹ ' : '') + label}</div>
              {/* The time, and what this one is: the episode, the race or the match under a title shared by many. */}
              {w > 80 ? <div className={'text-labelSmall ' + css.oneLine + ' ' + css.blockTime}>{[hm(shownP.start), sub].filter((it) => it !== null).join(' · ')}</div> : null}
            </div>
          ) : null}
          {tint !== null && w > 12 ? <div className={css.tint} style={{ background: withAlpha(tint, gone ? 0.4 : 0.9) }} /> : null}
        </div>,
      )
    }
  }
  return (
    <div className={css.channelRow} data-row={ch.family} data-selected-row={selectedRow ? 'true' : undefined}>
      <div className={css.channelCell + (selectedRow ? ' ' + css.channelCellOn : '')}>
        <span className={'text-titleSmall ' + css.number + (p.playing ? ' ' + css.numberPlaying : '')}>{ch.number}</span>
        {ch.logo && ch.logo.trim() !== '' ? <Image src={ch.logo} scale="fit" className={css.logo} /> : null}
        <span className={'text-titleSmall ' + css.name}>{ch.name}</span>
      </div>
      <div className={css.blocks}>{blocks}</div>
    </div>
  )
}
