import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react'
import type { ProgrammeEntity } from '../data/db/Entities'
import type { LiveChannel } from '../data/LiveChannels'
import { useConst, useFlow, useProduce } from '../kit/hooks'
import { GROUP_ALL, GROUP_FAVORITES } from '../player/LiveSession'
import { floorHalfHour, HALF_HOUR, hm } from '../player/TimelineClock'
import { useContainer } from '../ui/Components'
import { useFinished } from '../ui/Finished'
import { t } from '../ui/Texts'
import { Chip, Empty, Loading, Progress } from './parts'
import css from './Guide.module.css'

/**
 * The two ways the phone shows the channels with what is on them: a plain list (ChannelList) and a real touch
 * TV guide, channels down and time across (GuideGrid). Both start with the same row of category chips, and
 * both load a channel's programmes only when its row is on screen, never all of the hundreds at once.
 */

/* ---- The layout maths, kept apart from the screen so it can be tested ---- */

/** How wide a minute is in the grid, in CSS pixels. */
export const PX_PER_MINUTE = 4
export const PX_PER_MS = PX_PER_MINUTE / 60_000
/** The grid's sizes in CSS pixels: the channel column, the time ruler, one channel's row. */
export const CHANNEL_WIDTH = 64
export const RULER_HEIGHT = 32
export const ROW_HEIGHT = 64
/** A block is never narrower than this, so even a five-minute news item can be hit with a finger. */
export const MIN_BLOCK = 44
/** How many rows are drawn above and below the ones in view. */
export const ROW_BUFFER = 3

/** How the grid's time axis runs: from two hours ago (on a half hour) to a day ahead. */
export function guideWindow(now: number): { start: number; end: number } {
  return { start: floorHalfHour(now - 2 * 3_600_000), end: now + 24 * 3_600_000 }
}

/** Where a moment is along the time axis, in pixels from the start of the window. */
export function xOf(ms: number, windowStart: number, pxPerMs: number = PX_PER_MS): number {
  return (ms - windowStart) * pxPerMs
}

/**
 * Where a programme's block goes: [left] and [width] in pixels. What started before the window is cut off at
 * its edge, what ends after it likewise; a short one is made [MIN_BLOCK] wide.
 */
export function blockBox(
  start: number,
  stop: number,
  windowStart: number,
  windowEnd: number,
  pxPerMs: number = PX_PER_MS,
  minWidth: number = MIN_BLOCK,
): { left: number; width: number } {
  const from = Math.max(start, windowStart)
  const to = Math.min(stop, windowEnd)
  return { left: xOf(from, windowStart, pxPerMs), width: Math.max((to - from) * pxPerMs, minWidth) }
}

/** The times of the ruler: every half hour of the window. */
export function rulerMarks(windowStart: number, windowEnd: number): number[] {
  const out: number[] = []
  for (let at = windowStart; at < windowEnd; at += HALF_HOUR) out.push(at)
  return out
}

/** The rows to draw, [first, last) : those in view plus [buffer] more each side. */
export function visibleRows(
  scrollTop: number,
  viewHeight: number,
  count: number,
  rowHeight: number = ROW_HEIGHT,
  headerHeight: number = RULER_HEIGHT,
  buffer: number = ROW_BUFFER,
): { first: number; last: number } {
  const first = Math.floor((scrollTop - headerHeight) / rowHeight) - buffer
  const last = Math.ceil((scrollTop + viewHeight - headerHeight) / rowHeight) + buffer
  return { first: Math.max(0, Math.min(first, count)), last: Math.max(0, Math.min(last, count)) }
}

/** What is on at [now] and what comes after it, from a channel's programmes in time order. */
export function nowAndNext(list: readonly ProgrammeEntity[], now: number): { cur: ProgrammeEntity | null; next: ProgrammeEntity | null } {
  const cur = list.find((p) => p.start <= now && p.stop > now) ?? null
  const next = list.find((p) => p.start > now) ?? null
  return { cur, next }
}

/* ---- Programmes, loaded when a row comes into view ---- */

/**
 * The programmes of the channels, by family. A channel is loaded when something asks for it, a few at a time,
 * and kept, so scrolling back does not load again. What is asked for last is loaded first (it is what the
 * finger is at); a row that left the screen before its turn is taken off the line. When a guide has come in
 * ([renew]) the rows on screen are loaded again, and keep what they show until then.
 */
export class Schedules {
  private readonly cache = new Map<string, readonly ProgrammeEntity[]>()
  /** Loaded since the last guide came in: the others are asked for again. */
  private readonly fresh = new Set<string>()
  private readonly known = new Map<string, LiveChannel>()
  private readonly inflight = new Set<string>()
  private queue: LiveChannel[] = []
  private readonly listeners = new Set<{ family: string; fn: () => void }>()
  private gone = false

  constructor(private readonly load: (ch: LiveChannel) => Promise<ProgrammeEntity[]>, private readonly parallel: number = 3) {}

  get(family: string): readonly ProgrammeEntity[] | undefined {
    return this.cache.get(family)
  }

  /** Asks for one channel; it goes first in line. */
  request(ch: LiveChannel): void {
    if (this.fresh.has(ch.family) || this.inflight.has(ch.family)) return
    this.queue = [ch, ...this.queue.filter((it) => it.family !== ch.family)]
    this.pump()
  }

  /** The row left the screen: its turn does not come unless it asks again. */
  drop(family: string): void {
    this.queue = this.queue.filter((it) => it.family !== family)
  }

  /** The channels in view now, in the order they are wanted: replaces the line. */
  want(list: readonly LiveChannel[]): void {
    this.queue = list.filter((it) => !this.fresh.has(it.family) && !this.inflight.has(it.family))
    this.pump()
  }

  /** A guide came in: what the rows on screen have may be old, or nothing at all. */
  renew(): void {
    this.fresh.clear()
    const shown = new Set(Array.from(this.listeners, (it) => it.family))
    const again = Array.from(this.known.values()).filter((it) => shown.has(it.family) && !this.queue.some((q) => q.family === it.family))
    this.queue = this.queue.concat(again)
    this.turn++
    this.pump()
  }

  private turn = 0

  subscribe(family: string, fn: () => void): () => void {
    const it = { family, fn }
    this.listeners.add(it)
    return () => this.listeners.delete(it)
  }

  /** Strict mode mounts twice: the screen says when it is there and when it is not. */
  attach(on: boolean): void {
    this.gone = !on
    if (on) this.pump()
  }

  private pump(): void {
    while (!this.gone && this.inflight.size < this.parallel && this.queue.length > 0) {
      const ch = this.queue.shift() as LiveChannel
      if (this.fresh.has(ch.family) || this.inflight.has(ch.family)) continue
      this.inflight.add(ch.family)
      this.known.set(ch.family, ch)
      const turn = this.turn
      this.load(ch)
        // A guide that does not load shows as a channel without guide data, not as an error.
        .catch(() => this.cache.get(ch.family) ?? [])
        .then((list) => {
          this.inflight.delete(ch.family)
          if (this.gone) return
          this.cache.set(ch.family, list)
          if (turn === this.turn) this.fresh.add(ch.family)
          else this.queue.push(ch) // a guide came in meanwhile
          this.listeners.forEach((it) => {
            if (it.family === ch.family) it.fn()
          })
          this.pump()
        })
    }
  }
}

/** A channel's programmes once they are in; undefined until then. */
function useSchedule(store: Schedules, family: string): readonly ProgrammeEntity[] | undefined {
  const subscribe = useCallback((fn: () => void) => store.subscribe(family, fn), [store, family])
  return useSyncExternalStore(subscribe, () => store.get(family))
}

/** A store that lives as long as the screen. */
function useSchedules(load: (ch: LiveChannel) => Promise<ProgrammeEntity[]>): Schedules {
  const latest = useRef(load)
  latest.current = load
  const store = useConst(() => new Schedules((ch) => latest.current(ch)))
  useEffect(() => {
    store.attach(true)
    return () => store.attach(false)
  }, [store])
  const guide = useFlow(useContainer().sync.version)
  const seen = useRef(guide)
  useEffect(() => {
    if (seen.current === guide) return
    seen.current = guide
    store.renew()
  }, [store, guide])
  return store
}

/** The time, ticking every half minute: for the progress lines and the red line. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(id)
  }, [])
  return now
}

/* ---- The chips ---- */

/**
 * The row of categories and the channels of the chosen one: All channels, Favorites (only when there are
 * some), then the provider's groups. Returns the chips to put on top and the channels (null while loading).
 */
function useChannelChoice(): { chips: JSX.Element; channels: LiveChannel[] | null } {
  const c = useContainer()
  const favorites = useFlow(c.liveSession.state.favorites)
  const groups = useProduce<{ id: string; name: string }[]>([], async () => (await c.live.snapshot()).groups.map((g) => ({ id: g.id, name: g.name })), [c])
  const [chosen, setChosen] = useState(GROUP_ALL)
  // Favorites went empty while chosen: back to everything.
  const group = chosen === GROUP_FAVORITES && favorites.size === 0 ? GROUP_ALL : chosen
  const channels = useProduce<LiveChannel[] | null>(null, async () => c.liveSession.channelsOf(group), [c, group, favorites])
  const chips = (
    <div className={css.chips} data-testid="guide-chips">
      <Chip label={t('all_channels')} on={group === GROUP_ALL} onTap={() => setChosen(GROUP_ALL)} />
      {favorites.size > 0 ? <Chip label={t('favorites')} on={group === GROUP_FAVORITES} onTap={() => setChosen(GROUP_FAVORITES)} /> : null}
      {groups.map((g) => (
        <Chip key={g.id} label={g.name} on={group === g.id} onTap={() => setChosen(g.id)} />
      ))}
    </div>
  )
  return { chips, channels }
}

/** A channel's logo, or its name in small text when it has none (or it does not load). */
function ChannelMark(p: { ch: LiveChannel; className?: string }): JSX.Element {
  const [broken, setBroken] = useState(false)
  useEffect(() => setBroken(false), [p.ch.logo])
  return (
    <span className={css.mark + (p.className ? ' ' + p.className : '')}>
      {p.ch.logo && !broken ? (
        <img src={p.ch.logo} alt={p.ch.name} loading="lazy" decoding="async" draggable={false} onError={() => setBroken(true)} />
      ) : (
        <span className={css.markName}>{p.ch.name}</span>
      )}
    </span>
  )
}

/* ---- The list ---- */

/** Tells [onSeen] when [el] comes near the screen and [onGone] when it leaves; at once where there is no observer. */
function useSeen(el: RefObject<HTMLElement>, onSeen: () => void, onGone: () => void): void {
  const seen = useRef(onSeen)
  const gone = useRef(onGone)
  seen.current = onSeen
  gone.current = onGone
  useEffect(() => {
    const node = el.current
    if (node == null) return
    if (typeof IntersectionObserver === 'undefined') {
      seen.current()
      return
    }
    const watch = new IntersectionObserver(
      (entries) => {
        for (const e of entries) (e.isIntersecting ? seen.current : gone.current)()
      },
      { rootMargin: '200px 0px' },
    )
    watch.observe(node)
    return () => {
      watch.disconnect()
      gone.current()
    }
  }, [el])
}

function ListRow(p: { ch: LiveChannel; store: Schedules; now: number; playing: boolean; onChannel: (ch: LiveChannel) => void }): JSX.Element {
  const { ch, store } = p
  const ref = useRef<HTMLButtonElement>(null)
  useSeen(
    ref,
    () => store.request(ch),
    () => store.drop(ch.family),
  )
  const list = useSchedule(store, ch.family)
  const { cur, next } = nowAndNext(list ?? [], p.now)
  const over = useFinished(ch.family, cur?.start, cur?.stop)
  return (
    <button ref={ref} className={css.row} data-testid="guide-row" data-family={ch.family} aria-current={p.playing ? 'true' : undefined} onClick={() => p.onChannel(ch)}>
      <ChannelMark ch={ch} className={css.rowMark} />
      <span className={css.rowText}>
        <span className={css.rowName + (p.playing ? ' ' + css.playing : '')}>{ch.name}</span>
        <span className={css.rowNow}>{(over != null ? t('race_done') + ' · ' : '') + (cur?.title ?? '')}</span>
        {cur != null && over == null ? <Progress value={(p.now - cur.start) / Math.max(cur.stop - cur.start, 1)} className={css.rowProgress} /> : null}
        <span className={css.rowNext}>{next != null ? hm(next.start) + ' ' + next.title : ''}</span>
      </span>
    </button>
  )
}

/**
 * The channels as a list: the chips on top, then one row per channel with its logo, what is on now (and how
 * far it is) and what is next. Programmes load as rows come into view. The list is as tall as it is; the
 * screen around it scrolls.
 */
export function ChannelList(p: { onChannel: (ch: LiveChannel) => void; playing?: string | null }): JSX.Element {
  const c = useContainer()
  const { chips, channels } = useChannelChoice()
  const store = useSchedules((ch) => c.liveSession.schedule(ch, 2))
  const now = useNow()
  let body: ReactNode
  if (channels == null) body = <Loading />
  else if (channels.length === 0) body = <Empty text={t('no_channels')} />
  else
    body = channels.map((ch) => <ListRow key={ch.family} ch={ch} store={store} now={now} playing={ch.family === p.playing} onChannel={p.onChannel} />)
  return (
    <div className={css.list} data-testid="channel-list">
      {chips}
      {body}
    </div>
  )
}

/* ---- The grid ---- */

function GridRow(p: { ch: LiveChannel; store: Schedules; now: number; start: number; end: number; onProgramme: (ch: LiveChannel, prog: ProgrammeEntity) => void }): JSX.Element {
  const { ch } = p
  const list = useSchedule(p.store, ch.family)
  if (list == null || list.length === 0) return <span className={css.noGuide}>{t(list == null ? 'guide_loading' : 'no_guide_channel')}</span>
  return (
    <>
      {list
        .filter((it) => it.stop > p.start && it.start < p.end)
        .map((it) => {
          const box = blockBox(it.start, it.stop, p.start, p.end)
          const state = it.stop <= p.now ? css.ended : it.start <= p.now ? css.onNow : ''
          return (
            <button
              key={it.start}
              className={css.block + ' ' + state}
              style={{ left: box.left, width: box.width }}
              onClick={() => p.onProgramme(ch, it)}
            >
              <span className={css.blockTitle}>{it.title}</span>
              <span className={css.blockTime}>{hm(it.start)}</span>
            </button>
          )
        })}
    </>
  )
}

/**
 * A touch TV guide: the chips on top, below one area that scrolls both ways with the channels' logos down
 * the left and a time ruler along the top (both stay put), and each programme as a block placed by its time.
 * Only the rows in view (and a few more) are drawn, and only those load their programmes. It fills its
 * parent and scrolls inside itself.
 */
export function GuideGrid(p: {
  onChannel: (ch: LiveChannel) => void
  onProgramme: (ch: LiveChannel, prog: ProgrammeEntity) => void
  playing?: string | null
}): JSX.Element {
  const c = useContainer()
  const { chips, channels } = useChannelChoice()
  const now = useNow()
  // The window is fixed when the guide opens: the blocks do not shift under the finger.
  const win = useConst(() => guideWindow(Date.now()))
  const store = useSchedules((ch) => c.liveSession.schedule(ch, 80, win.start))
  const scroller = useRef<HTMLDivElement>(null)
  const count = channels?.length ?? 0
  const [range, setRange] = useState({ first: 0, last: Math.min(count, 12) })
  const view = useRef({ top: 0, height: 700 })

  const measure = useCallback(() => {
    const next = visibleRows(view.current.top, view.current.height, count)
    setRange((prev) => (prev.first === next.first && prev.last === next.last ? prev : next))
  }, [count])

  useLayoutEffect(() => {
    const el = scroller.current
    if (el == null) return
    view.current = { top: el.scrollTop, height: el.clientHeight > 0 ? el.clientHeight : view.current.height }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(() => {
      view.current = { top: el.scrollTop, height: el.clientHeight > 0 ? el.clientHeight : view.current.height }
      measure()
    })
    watch.observe(el)
    return () => watch.disconnect()
  }, [measure])

  // On open, a quarter of an hour before now is at the left edge (once there are channels: until then the
  // grid is hidden and has no width to scroll).
  const opened = useRef(false)
  useLayoutEffect(() => {
    if (opened.current || scroller.current == null || count === 0) return
    opened.current = true
    scroller.current.scrollLeft = Math.max(0, xOf(Date.now() - 15 * 60_000, win.start))
  }, [win, count])

  const shown = channels == null ? [] : channels.slice(range.first, range.last)
  const shownKey = shown.map((it) => it.family).join('|')
  useEffect(() => {
    store.want(shown)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, shownKey])

  const width = xOf(win.end, win.start)
  const bodyHeight = count * ROW_HEIGHT
  return (
    <div className={css.grid} data-testid="guide-grid">
      {chips}
      {channels == null ? <Loading /> : null}
      {channels != null && count === 0 ? <Empty text={t('no_channels')} /> : null}
      <div
        ref={scroller}
        className={css.scroller}
        hidden={channels == null || count === 0}
        onScroll={(e) => {
          view.current = { top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight || view.current.height }
          measure()
        }}
      >
        <div className={css.header} style={{ width: CHANNEL_WIDTH + width, height: RULER_HEIGHT }}>
          <div className={css.corner} style={{ width: CHANNEL_WIDTH }} />
          <div className={css.ruler} style={{ width }}>
            {rulerMarks(win.start, win.end).map((at) => (
              <span key={at} className={css.mark30} style={{ left: xOf(at, win.start) }}>
                {hm(at)}
              </span>
            ))}
          </div>
        </div>
        <div className={css.body} style={{ width: CHANNEL_WIDTH + width, height: bodyHeight }}>
          <div className={css.channels} style={{ width: CHANNEL_WIDTH, height: bodyHeight }}>
            {shown.map((ch, i) => (
              <button
                key={ch.family}
                className={css.channelCell + (ch.family === p.playing ? ' ' + css.playingCell : '')}
                style={{ top: (range.first + i) * ROW_HEIGHT, height: ROW_HEIGHT }}
                aria-label={ch.name}
                aria-current={ch.family === p.playing ? 'true' : undefined}
                onClick={() => p.onChannel(ch)}
              >
                <ChannelMark ch={ch} />
              </button>
            ))}
          </div>
          <div className={css.timeline} style={{ width, height: bodyHeight }}>
            {shown.map((ch, i) => (
              <div key={ch.family} className={css.line} style={{ top: (range.first + i) * ROW_HEIGHT, height: ROW_HEIGHT }} data-family={ch.family}>
                <GridRow ch={ch} store={store} now={now} start={win.start} end={win.end} onProgramme={p.onProgramme} />
              </div>
            ))}
            <div className={css.nowLine} style={{ left: xOf(now, win.start) }} />
          </div>
        </div>
      </div>
    </div>
  )
}
