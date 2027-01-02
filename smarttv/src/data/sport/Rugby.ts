/** data/sport/Rugby.kt: a rugby match as ESPN's summary has it: the scores one by one, both fifteens, and for the large tournaments the numbers. */
import { JsonObj, asObj } from '../../core/Json'
import { mapNotNull, sortedBy } from '../../kit/collections'
import type { GameScore, GameSide, GameStats, Scored } from './Game'
import { Form, LineUp, Player, SportKind } from './Model'

const objs = (list: unknown[]): JsonObj[] => mapNotNull(list, (it) => asObj(it))

/** Where the fifteen stand, by the number on their back: the full back behind, the front row at the top. */
const ROWS = [['15'], ['11', '12', '13', '14'], ['10', '9', '8'], ['6', '4', '5', '7'], ['1', '2', '3']]

/** What happened in the match, in ESPN's words. */
interface Happened {
  type: string
  minute: string
  period: number
  home: boolean
  player: string
  homeScore: number
  awayScore: number
}

const SCORES: { [type: string]: Scored } = {
  try: 'TRY',
  'penalty try': 'PENALTY_TRY',
  conversion: 'CONVERSION',
  'penalty goal': 'PENALTY',
  'drop goal': 'DROP_GOAL',
  'drop goal converted': 'DROP_GOAL',
}

function happened(competition: JsonObj | null, homeId: string | null): Happened[] {
  return mapNotNull(objs(competition?.list('details') ?? []), (d): Happened | null => {
    const type = d.obj('type')?.str('text')?.toLowerCase() ?? null
    if (type === null) return null
    return {
      type,
      minute: d.obj('clock')?.str('displayValue') ?? '',
      period: d.obj('period')?.int('number') ?? 1,
      home: d.obj('team')?.str('id') === homeId,
      player: asObj(d.list('participants')[0])?.obj('athlete')?.str('displayName') ?? '',
      homeScore: d.int('homeScore') ?? 0,
      awayScore: d.int('awayScore') ?? 0,
    }
  })
}

/** A try and the conversion after it are one line: that is how they are told. */
function scores(all: Happened[]): GameScore[] {
  const out: GameScore[] = []
  all.forEach((h) => {
    const what = SCORES[h.type]
    if (what === undefined) return
    const last = out[out.length - 1]
    if (what === 'CONVERSION' && last !== undefined && last.what === 'TRY' && last.home === h.home) {
      out[out.length - 1] = { ...last, what: 'CONVERTED_TRY', homeScore: h.homeScore, awayScore: h.awayScore }
      return
    }
    out.push({ period: h.period, clock: h.minute, home: h.home, player: h.player, homeScore: h.homeScore, awayScore: h.awayScore, what })
  })
  return out
}

/**
 * The points of each half. ESPN's own are what it stood at after them, and for most leagues nought after the first:
 * the scores themselves tell better.
 */
function halves(competition: JsonObj | null, list: GameScore[]): [number[], number[]] {
  const sides = objs(competition?.list('competitors') ?? [])
  const final = (where: string): number => sides.find((it) => it.str('homeAway') === where)?.int('score') ?? 0
  if (list.length === 0) return [[], []]
  const first = list.filter((it) => it.period === 1)
  const half = first[first.length - 1]
  const [h, a] = [half?.homeScore ?? 0, half?.awayScore ?? 0]
  const status = competition?.obj('status') ?? null
  const second = list.some((it) => it.period > 1) || (status?.int('period') ?? 1) > 1 || status?.obj('type')?.str('state') === 'post'
  return second ? [[h, Math.max(0, final('home') - h)], [a, Math.max(0, final('away') - a)]] : [[h], [a]]
}

function lineUp(root: JsonObj, where: string, home: boolean, all: Happened[]): LineUp | null {
  const found = objs(root.list('rosters')).find((it) => it.str('homeAway') === where)
  const roster = objs(found?.list('roster') ?? [])
  const mine = all.filter((it) => it.home === home)
  const swaps = mine.filter((it) => it.type === 'player substituted' || it.type === 'substitute on')
  /** Who came on for [name], or went off for them: ESPN puts the two right after each other, in either order. */
  const partner = (i: number): string | null => {
    const at = swaps[i]!
    const pair = swaps[i % 2 === 0 ? i + 1 : i - 1]
    return pair !== undefined && pair.minute === at.minute && pair.type !== at.type ? pair.player : null
  }
  const player = (p: JsonObj): Player | null => {
    const a = p.obj('athlete')
    const name = a?.str('displayName') ?? null
    if (a === null || name === null) return null
    // Someone who bled comes back on: only how it ended counts.
    let last: Happened | null = null
    let on: number | null = null
    swaps.forEach((s, i) => {
      if (s.player !== name) return
      last = s
      if (on === null && s.type === 'substitute on') on = i
    })
    const off = last as Happened | null
    return new Player(
      name, a.str('shortName') ?? name, p.str('jersey'), off?.type === 'player substituted' ? off.minute : null,
      on === null ? null : swaps[on]!.minute, on === null ? null : partner(on),
      mine.filter((it) => it.type === 'try' && it.player === name).length,
      mine.some((it) => it.type === 'yellow card' && it.player === name), mine.some((it) => it.type === 'red card' && it.player === name),
    )
  }
  const by: { [number: string]: Player } = {}
  const bench: Player[] = []
  roster.forEach((p) => {
    const it = player(p)
    if (it === null) return
    const n = parseInt(it.number ?? '', 10)
    if (n >= 1 && n <= 15) by[String(n)] = it
    else bench.push(it)
  })
  if (Object.keys(by).length !== 15) return null
  const team = found?.obj('team') ?? null
  return new LineUp(null, ROWS.map((row) => row.map((n) => by[n]!)), bench, team?.str('color') || null, team?.str('alternateColor') || null, home, team?.str('id') ?? '')
}

/** The matches before this one: ESPN's last five has this one too once it is over, and that would tell how it went. */
function form(root: JsonObj, id: string | null, event: string | null): Form[] {
  const found = objs(root.list('lastFiveGames')).find((it) => it.obj('team')?.str('id') === id)
  return mapNotNull(sortedBy(objs(found?.list('events') ?? []).filter((it) => it.str('id') !== event), (it) => it.str('gameDate') ?? ''), (it) => {
    const r = it.str('gameResult')
    return r === 'W' ? Form.WON : r === 'D' || r === 'T' ? Form.DRAWN : r === 'L' ? Form.LOST : null
  }).slice(-5)
}

export const Rugby = {
  read(root: JsonObj): GameStats | null {
    const header = root.obj('header')
    const competition = asObj(header?.list('competitions')[0])
    const sides = objs(competition?.list('competitors') ?? [])
    const idOf = (where: string): string | null => sides.find((it) => it.str('homeAway') === where)?.str('id') ?? null
    const [homeId, awayId] = [idOf('home'), idOf('away')]
    const all = happened(competition, homeId)
    const list = scores(all)
    const points = halves(competition, list)
    const event = header?.str('id') ?? null
    const side = (where: string, home: boolean): GameSide => {
      const team = objs(root.obj('boxscore')?.list('teams') ?? []).find((it) => it.obj('team')?.str('id') === (home ? homeId : awayId))
      const numbers: { [name: string]: string } = {}
      objs(asObj(team?.list('statistics')[0])?.list('stats') ?? []).forEach((s) => {
        const name = s.str('name')
        const value = s.str('displayValue')
        if (name !== null && value !== null) numbers[name] = value
      })
      // Only the large tournaments have those; what was scored can be counted for every match.
      if (numbers['tries'] === undefined && all.length > 0) {
        const count = (...types: string[]) => String(all.filter((it) => it.home === home && types.indexOf(it.type) >= 0).length)
        numbers['tries'] = count('try', 'penalty try')
        numbers['conversionGoals'] = count('conversion')
        numbers['penaltyGoals'] = count('penalty goal')
        numbers['yellowCards'] = count('yellow card')
        numbers['redCards'] = count('red card')
      }
      return { numbers, periods: points[home ? 0 : 1], record: null, tables: [], form: form(root, home ? homeId : awayId, event), lineUp: lineUp(root, where, home, all) }
    }
    const [home, away] = [side('home', true), side('away', false)]
    const empty = list.length === 0 && home.lineUp === null && away.lineUp === null && home.form!.length + away.form!.length === 0 && Object.keys(home.numbers).length === 0
    return empty ? null : { kind: SportKind.RUGBY, home, away, chance: [], best: [], scores: list }
  },
}
