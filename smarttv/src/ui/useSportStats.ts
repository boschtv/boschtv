/**
 * What the Stats page of Live TV knows, whatever it is drawn on: which sports and leagues it shows, their tables, and
 * the choices a card makes. Drawn by ui/SportStatsPage.tsx (TV, desktop) and phone/SportStats.tsx.
 */
import { useRef, useState } from 'react'
import { Follows } from '../data/sport/Follows'
import { EventState, Leagues, SportKind, type League, type SportEvent, type TableGroup, type TableRow } from '../data/sport/Model'
import type { RaceBoard } from '../data/sport/RaceBoard'
import { StatsLeagues } from '../data/sport/StatsLeagues'
import type { Bout, Tournament } from '../data/sport/Tournament'
import { coerceIn, sortedBy, takeLast } from '../kit/collections'
import { useFlow, useLaunched, useScope } from '../kit/hooks'
import { dayName, dayNumber, hm } from '../player/TimelineClock'
import { useContainer } from './Components'
import { Texts } from './Texts'

/** What a league shows: its tables (none for a cup) and the round it plays now or next. */
export interface LeagueFacts {
  readonly tables: TableGroup[]
  readonly round: SportEvent[]
}

const WAIT = 2_500

/** The sports with something to show, in the order of the page. */
const SHOWN: readonly SportKind[] = [SportKind.DARTS, SportKind.FOOTBALL, SportKind.MOTORSPORT].concat(StatsLeagues.SPORTS.slice(1))

export interface SportStats {
  /** The rows can be drawn: what they go by is known, or took too long. */
  readonly ready: boolean
  readonly rows: readonly SportKind[]
  /** The leagues of a sport the viewer sees. */
  readonly leagues: (k: SportKind) => League[]
  readonly facts: ReadonlyMap<string, LeagueFacts>
  /** The darts world championship, while there is one. */
  readonly worlds: Tournament | null
  readonly board: RaceBoard | null
  /** By sport: the followed club that plays in a league. */
  readonly clubs: ReadonlyMap<SportKind, Map<string, string>>
  /** The keys of what the viewer follows. */
  readonly mine: ReadonlySet<string>
}

export function useSportStats(): SportStats {
  const c = useContainer()
  const scope = useScope()
  const follows = useFlow(c.follows.mine)
  const switched = useFlow(c.statsLeagues.mine)
  const [facts, setFacts] = useState<ReadonlyMap<string, LeagueFacts>>(new Map<string, LeagueFacts>())
  const [worlds, setWorlds] = useState<Tournament | null>(null)
  const [board, setBoard] = useState<RaceBoard | null>(null)
  const [clubs, setClubs] = useState<ReadonlyMap<SportKind, Map<string, string>>>(new Map<SportKind, Map<string, string>>())
  const [home, setHome] = useState('')
  const [ready, setReady] = useState(false)
  // The rows go by these: known first, for no row to appear above the one the remote is on. A slow line does not hold the page up.
  useLaunched(
    async (s) => {
      setHome((await s.guard(c.prefs.contentNow())).home.iso.split('-')[0]!)
      const asked = Promise.all([
        c.sport.worlds().then((it) => s.active && setWorlds(it)),
        Promise.all(StatsLeagues.SPORTS.map(async (k): Promise<[SportKind, Map<string, string>]> => [k, await c.sport.leaguesOf(k, follows)])).then((it) => s.active && setClubs(new Map(it))),
      ])
      await s.guard(Promise.race([asked, s.delay(WAIT)])) // what answers later still comes in
      setReady(true)
    },
    [follows],
  )
  useLaunched(async (s) => setBoard(await s.guard(c.sport.race())), [])
  const chosen = Follows.sports(follows)
  const mine = SHOWN.filter((it) => chosen.has(it))
  const picked = mine.length > 0 ? mine : SHOWN
  const own: ReadonlySet<string> = new Set(follows.map((it) => it.key))
  const leagues = (k: SportKind): League[] => {
    const starts = StatsLeagues.starts(k, follows, Array.from((clubs.get(k) ?? new Map<string, string>()).keys()), home)
    return StatsLeagues.of(k).filter((it) => switched.get(it.code) ?? starts.indexOf(it.code) >= 0)
  }
  const shown = ready ? ([] as League[]).concat(...picked.filter((it) => StatsLeagues.SPORTS.indexOf(it) >= 0).map(leagues)) : []
  const asked = useRef(new Set<string>())
  useLaunched(
    async () => {
      shown.forEach((l) => {
        if (asked.current.has(l.code)) return
        asked.current.add(l.code)
        scope.launch(async (s) => {
          const [tables, round] = await s.guard(Promise.all([c.sport.tables(l), c.sport.round(l)]))
          setFacts((old) => new Map(old).set(l.code, { tables, round }))
        })
      })
    },
    [shown.map((it) => it.code).join()],
  )
  const rows = ready ? picked.filter((it) => it !== SportKind.DARTS || (worlds !== null && pairs(worlds).length > 0)) : []
  return { ready, rows, leagues, facts, worlds, board, clubs, mine: own }
}

export const isMine = (l: League, r: TableRow, mine: ReadonlySet<string>): boolean => mine.has(l.kind.name + ':' + r.teamId)

/** What the card of a league shows: its table ([group]: that half of it; else the one with a followed club), and the match to come. */
export function cardOf(l: League, facts: LeagueFacts | null, group: number | null, mine: ReadonlySet<string>): { table: TableGroup | null; coming: SportEvent | null } {
  const tables = facts?.tables ?? []
  const table = (group !== null ? tables[group] : tables.find((g) => g.rows.some((it) => isMine(l, it, mine))) ?? tables[0]) ?? null
  return { table, coming: table !== null && facts !== null && !wonLost(l.kind) ? next(facts.round, l, mine) : null }
}

/** The first three, with a followed club further down in place of the third. */
export function top(rows: TableRow[], l: League, mine: ReadonlySet<string>): TableRow[] {
  const three = rows.slice(0, 3)
  const own = rows.slice(3).find((it) => isMine(l, it, mine))
  return own === undefined || three.some((it) => isMine(l, it, mine)) ? three : rows.slice(0, 2).concat(own)
}

/** The match to come: that of a followed club when there is one. */
export function next(round: SportEvent[], l: League, mine: ReadonlySet<string>): SportEvent | null {
  const coming = sortedBy(round.filter((it) => it.state === EventState.PRE && it.home !== null && it.away !== null), (it) => it.start)
  return coming.find((e) => mine.has(Follows.key(l.kind, e.home!)) || mine.has(Follows.key(l.kind, e.away!))) ?? coming[0] ?? null
}

/** Basketball and American football are told by matches won and lost, not by points. */
export const wonLost = (k: SportKind): boolean => k === SportKind.BASKETBALL || k === SportKind.AMERICAN_FOOTBALL

export const figure = (k: SportKind, r: TableRow): string => (wonLost(k) ? `${r.won}–${r.lost}` : String(r.points))

/** When on a card, which has room for little: the time for today, the day for later. */
export const whenOf = (ms: number): string => (dayNumber(ms) === dayNumber(Date.now()) ? hm(ms) : dayName(ms))

const COLOURS: { [code: string]: string } = {
  'ned.1': '#3b1a52',
  'ned.2': '#4a2a14',
  'ned.cup': '#5a2a10',
  'eng.1': '#3a1550',
  'esp.1': '#52201e',
  'ger.1': '#521420',
  'ita.1': '#12405e',
  'fra.1': '#1c3a4a',
  'uefa.champions': '#16306e',
  'uefa.europa': '#5a3210',
  'uefa.europa.conf': '#12482e',
  'uefa.nations': '#1e3a5e',
  f1: '#4a1420',
  nba: '#1b2f63',
  nfl: '#14294e',
  nhl: '#2a3440',
}

/** The colour a league is known by. */
export function colourOf(l: League): string {
  return COLOURS[l.code] ?? '#173f34'
}

/** Its matches with both players known, in the order they are played. */
export const pairs = (tour: Tournament): Bout[] =>
  sortedBy(([] as Bout[]).concat(...tour.sessions.map((it) => it.bouts)).filter((it) => it.one !== null && it.two !== null), (it) => it.start)

/** The four matches around now, and the one played now or next (none once all are played). */
export function around(tour: Tournament): { shown: Bout[]; at: Bout | undefined } {
  const all = pairs(tour)
  const at = all.findIndex((it) => it.state !== EventState.DONE)
  const skip = coerceIn(at - 2, 0, Math.max(all.length - 4, 0))
  return { shown: at < 0 ? takeLast(all, 4) : all.slice(skip, skip + 4), at: all[at] }
}

/** "12 – 14 March". */
export function span(from: number, to: number): string {
  const a = new Date(from)
  const b = new Date(to)
  const month = new Intl.DateTimeFormat(Texts.language, { month: 'long' })
  const full = (d: Date): string => d.getDate() + ' ' + month.format(d)
  if (dayNumber(from) === dayNumber(to)) return full(b)
  return (a.getMonth() === b.getMonth() ? String(a.getDate()) : full(a)) + ' – ' + full(b)
}
