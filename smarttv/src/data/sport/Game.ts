/** data/sport/Game.kt: the numbers of a basketball, American football, ice hockey or rugby game, and how ESPN's summary is read. */
import { JsonObj, asObj } from '../../core/Json'
import { mapNotNull, sortedByDescending, take } from '../../kit/collections'
import { SportKind, type Form, type LineUp } from './Model'
import { Rugby } from './Rugby'

/** The home side's chance to win, 0 to 1, [at] so many periods from the start. */
export interface Chance {
  at: number
  home: number
}

/** A side's best player at something, with the number that makes them so. */
export interface BestPlayer {
  name: string
  photo: string | null
  value: string
}

/** What is counted ("points"), and each side's best at it. */
export interface BestPair {
  what: string
  home: BestPlayer | null
  away: BestPlayer | null
}

export interface PlayerRow {
  name: string
  number: string | null
  photo: string | null
  values: string[]
}

/** Players that are counted the same way: "passing", with what the [columns] are. */
export interface PlayerTable {
  what: string
  columns: string[]
  rows: PlayerRow[]
}

/** A goal, touchdown or field goal: who made it, and what it made the score. */
export interface GameScore {
  period: number
  clock: string
  home: boolean
  player: string
  homeScore: number
  awayScore: number
  /** Rugby only: there a side scores in more than one way. */
  what?: Scored
}

export type Scored = 'TRY' | 'CONVERTED_TRY' | 'PENALTY_TRY' | 'CONVERSION' | 'PENALTY' | 'DROP_GOAL'

export interface GameSide {
  /** ESPN's own names with what they stand at: "totalRebounds" to "41", "thirdDownEff" to "10-17". */
  numbers: { [name: string]: string }
  /** The points in every period so far. */
  periods: number[]
  /** Won and lost this season: "20-13". */
  record: string | null
  tables: PlayerTable[]
  /** Rugby only: the last matches before this one, and who plays. */
  form?: Form[]
  lineUp?: LineUp | null
}

export interface GameStats {
  kind: SportKind
  home: GameSide
  away: GameSide
  /** Through the game; empty where ESPN reckons none (ice hockey). */
  chance: Chance[]
  best: BestPair[]
  /** In the order they came; empty for basketball, which has too many. */
  scores: GameScore[]
}

/** How many minutes a period takes, and one of overtime. */
const LENGTH: { [kind: string]: [number, number] } = {
  BASKETBALL: [12, 5],
  AMERICAN_FOOTBALL: [15, 10],
}

/** Who leads at what, by ESPN's name for it; the rest of its list says little on a TV. */
const BEST: { [kind: string]: string[] } = {
  BASKETBALL: ['points', 'rebounds', 'assists'],
  AMERICAN_FOOTBALL: ['passingYards', 'rushingYards', 'receivingYards'],
  ICE_HOCKEY: ['points'],
}

/** Which tables of players are shown, each with its columns: ours and ESPN's name for it. */
const TABLES: { [kind: string]: Array<[string, string[], Array<[string, string]>]> } = {
  BASKETBALL: [['players', [''], [['MIN', 'MIN'], ['PTS', 'PTS'], ['REB', 'REB'], ['AST', 'AST'], ['3P', '3PT'], ['+/-', '+/-']]]],
  AMERICAN_FOOTBALL: [
    ['passing', ['passing'], [['C/A', 'C/ATT'], ['YDS', 'YDS'], ['TD', 'TD'], ['INT', 'INT']]],
    ['rushing', ['rushing'], [['CAR', 'CAR'], ['YDS', 'YDS'], ['AVG', 'AVG'], ['TD', 'TD']]],
    ['receiving', ['receiving'], [['REC', 'REC'], ['YDS', 'YDS'], ['AVG', 'AVG'], ['TD', 'TD']]],
    ['defending', ['defensive'], [['TOT', 'TOT'], ['SACK', 'SACKS'], ['TFL', 'TFL'], ['PD', 'PD']]],
  ],
  ICE_HOCKEY: [
    ['skaters', ['forwards', 'defenses', 'skaters'], [['G', 'G'], ['A', 'A'], ['SOG', 'S'], ['+/-', '+/-'], ['TOI', 'TOI']]],
    ['goalies', ['goalies'], [['SA', 'SA'], ['SV', 'SV'], ['SV%', 'SV%'], ['TOI', 'TOI']]],
  ],
}

/** The column the players are put in order by, the most first; ESPN's own order without one. */
const ORDER: { [what: string]: number[] } = { players: [1], defending: [0], skaters: [0, 1] }

/** So many of them at most: a whole American football defence is twenty names. */
const MOST: { [what: string]: number } = { receiving: 6, rushing: 4, defending: 6 }

const objs = (list: unknown[]): JsonObj[] => mapNotNull(list, (it) => asObj(it))
const number = (s: string | null | undefined): number => {
  const n = parseInt(s ?? '', 10)
  return n !== n ? 0 : n
}

/** "7:18" on a clock that counts down, as minutes left. */
function left(clock: string): number {
  const p = clock.split(':')
  const n = p.length === 2 ? parseInt(p[0]!, 10) + parseFloat(p[1]!) / 60 : parseFloat(clock) / 60
  return n !== n ? 0 : n
}

function chances(root: JsonObj, kind: SportKind): Chance[] {
  const length = LENGTH[kind.name]
  const line = objs(root.list('winprobability'))
  if (length === undefined || line.length === 0) return []
  const drives = root.obj('drives')
  const now = drives?.obj('current') ?? null
  const plays = objs(root.list('plays'))
  objs(drives?.list('previous') ?? []).concat(now === null ? [] : [now]).forEach((d) => objs(d.list('plays')).forEach((p) => plays.push(p)))
  const at = new Map<string, number>()
  plays.forEach((p) => {
    const id = p.str('id')
    const period = p.obj('period')?.int('number') ?? null
    const clock = p.obj('clock')?.str('displayValue') ?? null
    if (id === null || period === null || clock === null) return
    const long = period > 4 ? length[1] : length[0]
    at.set(id, period - 1 + Math.min(1, Math.max(0, 1 - left(clock) / long)))
  })
  // One point for every fortieth of a period: more can't be seen, and five hundred is a lot for a TV to draw.
  const out: Chance[] = []
  line.forEach((w) => {
    const id = w.str('playId')
    const home = w.double('homeWinPercentage')
    const x = id === null ? undefined : at.get(id)
    if (x === undefined || home === null) return
    const last = out[out.length - 1]
    if (last !== undefined && x < last.at) return
    if (last !== undefined && out.length > 1 && Math.floor(x * 40) === Math.floor(last.at * 40)) out.pop()
    out.push({ at: x, home })
  })
  return out
}

function tables(players: JsonObj | undefined, kind: SportKind): PlayerTable[] {
  if (players === undefined) return []
  const lists = objs(players.list('statistics'))
  return mapNotNull(TABLES[kind.name] ?? [], ([what, from, columns]) => {
    const rows: PlayerRow[] = []
    lists.filter((it) => from.indexOf(it.str('name') ?? '') >= 0).forEach((l) => {
      const named = l.list('names').length > 0 ? l.list('names') : l.list('labels')
      const places = columns.map((c) => named.indexOf(c[1]))
      objs(l.list('athletes')).forEach((a) => {
        const who = a.obj('athlete')
        const stats = a.list('stats')
        const name = who?.str('shortName') ?? who?.str('displayName') ?? null
        // Who didn't play has no numbers.
        if (who === null || name === null || stats.length === 0) return
        rows.push({ name, number: who.str('jersey'), photo: who.obj('headshot')?.str('href') ?? null, values: places.map((i) => (i < 0 ? '–' : String(stats[i] ?? '–'))) })
      })
    })
    const by = ORDER[what]
    const sorted = by === undefined ? rows : sortedByDescending(rows, (r) => by.reduce((n, i) => n + number(r.values[i]), 0))
    const shown = MOST[what] === undefined ? sorted : take(sorted, MOST[what]!)
    return shown.length === 0 ? null : { what, columns: columns.map((c) => c[0]), rows: shown }
  })
}

function best(root: JsonObj, kind: SportKind, homeId: string | null, sides: { home: GameSide; away: GameSide }): BestPair[] {
  const teams = objs(root.list('leaders'))
  const of = (home: boolean, what: string): BestPlayer | null => {
    const team = teams.find((it) => (it.obj('team')?.str('id') === homeId) === home)
    const list = objs(team?.list('leaders') ?? []).find((it) => it.str('name') === what)
    const first = asObj(list?.list('leaders')[0])
    const who = first?.obj('athlete') ?? null
    const value = first?.obj('mainStat')?.str('value') ?? first?.str('displayValue') ?? null
    return who === null || value === null ? null : { name: (who.str('lastName') ?? who.str('displayName') ?? '').replace(/ (Jr\.?|Sr\.?|I{2,3}|IV)$/, ''), photo: who.obj('headshot')?.str('href') ?? null, value }
  }
  const pairs = (BEST[kind.name] ?? []).map((what): BestPair => ({ what, home: of(true, what), away: of(false, what) }))
  if (kind === SportKind.ICE_HOCKEY) {
    // ESPN has no leader in saves: the goalkeeper who stopped the most.
    const keeper = (side: GameSide): BestPlayer | null => {
      const rows = side.tables.find((it) => it.what === 'goalies')?.rows ?? []
      const top = sortedByDescending(rows, (r) => number(r.values[1]))[0]
      return top === undefined ? null : { name: top.name.replace(/^\S+\. /, ''), photo: top.photo, value: top.values[1]! }
    }
    pairs.push({ what: 'saves', home: keeper(sides.home), away: keeper(sides.away) })
  }
  return pairs.filter((it) => it.home !== null || it.away !== null)
}

/** "Emeka Egbuka 4 Yd pass from Baker Mayfield (Chase McLaughlin Kick)": what is in brackets is left out. */
const scorer = (text: string): string => text.replace(/\s*\([^)]*\)\s*$/, '')

function scores(root: JsonObj, kind: SportKind, homeId: string | null): GameScore[] {
  if (kind === SportKind.BASKETBALL) return []
  const plays = kind === SportKind.ICE_HOCKEY ? objs(root.list('plays')).filter((it) => it.bool('scoringPlay')) : objs(root.list('scoringPlays'))
  return mapNotNull(plays, (p) => {
    const period = p.obj('period')?.int('number') ?? null
    if (period === null) return null
    const by = objs(p.list('participants')).find((it) => it.str('type') === 'scorer')?.obj('athlete')?.str('displayName')
    return {
      period,
      clock: p.obj('clock')?.str('displayValue') ?? '',
      home: p.obj('team')?.str('id') === homeId,
      player: by ?? scorer(p.str('text') ?? ''),
      homeScore: p.int('homeScore') ?? 0,
      awayScore: p.int('awayScore') ?? 0,
    }
  })
}

export const Game = {
  /** The sports that have numbers like these. */
  has: (kind: SportKind): boolean => kind === SportKind.RUGBY || TABLES[kind.name] !== undefined,

  /** ESPN's summary of a game; null when it has no numbers for it yet. */
  read(root: JsonObj, kind: SportKind): GameStats | null {
    if (kind === SportKind.RUGBY) return Rugby.read(root)
    const box = root.obj('boxscore')
    const header = objs(asObj(root.obj('header')?.list('competitions')[0])?.list('competitors') ?? [])
    const side = (where: string): GameSide => {
      const inHeader = header.find((it) => it.str('homeAway') === where)
      const team = objs(box?.list('teams') ?? []).find((it) => it.str('homeAway') === where)
      const id = inHeader?.str('id') ?? team?.obj('team')?.str('id') ?? null
      const numbers: { [name: string]: string } = {}
      objs(team?.list('statistics') ?? []).forEach((s) => {
        const name = s.str('name')
        const value = s.str('displayValue')
        if (name !== null && value !== null && numbers[name] === undefined) numbers[name] = value
      })
      return {
        numbers,
        periods: objs(inHeader?.list('linescores') ?? []).map((it) => number(it.str('displayValue'))),
        record: objs(inHeader?.list('record') ?? []).find((it) => it.str('type') === 'total')?.str('summary') ?? null,
        tables: tables(objs(box?.list('players') ?? []).find((it) => it.obj('team')?.str('id') === id), kind),
      }
    }
    const home = side('home')
    const away = side('away')
    const homeId = header.find((it) => it.str('homeAway') === 'home')?.str('id') ?? null
    const out: GameStats = { kind, home, away, chance: chances(root, kind), best: best(root, kind, homeId, { home, away }), scores: scores(root, kind, homeId) }
    return Object.keys(home.numbers).length === 0 && home.periods.length === 0 && home.record === null ? null : out
  },
}
