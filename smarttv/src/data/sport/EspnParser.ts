import { JsonObj, asObj } from '../../core/Json'
import { Regex, toDoubleOrNull } from '../../core/Kt'
import { distinct, distinctBy, mapNotNull, sortedBy } from '../../kit/collections'
import { containsIgnoreCase, isBlank, substringBefore } from '../../kit/strings'
import type { Member, Role } from './Clubs'
import type { OnCard } from './Fight'
import { Formation } from './Formation'
import {
  Driver, EventState, F1Session, F1Standings, Form, Goal, League, Leagues, LineUp, MatchStats, Moment, MomentKind, Player, RedCard,
  SessionKind, Shot, ShotEnd, SideStats, Sport, SportEvent, SportKind, Standing, TableGroup, TableRow, Team, Tries,
} from './Model'
import { Names } from './Names'
import { Bout, Session, Side, Stage, Tournament } from './Tournament'

const MIN = 60_000

const firstObj = (list: unknown[]): JsonObj | null => asObj(list[0])
const objs = (list: unknown[]): JsonObj[] => mapNotNull(list, (it) => asObj(it))
const orEmpty = (s: string | null | undefined): string => s ?? ''

/** Kotlin's `Double.toInt()`: cut towards zero, never wraps, NaN is 0. */
function toInt(d: number): number {
  if (d !== d) return 0
  if (d >= 2147483647) return 2147483647
  if (d <= -2147483648) return -2147483648
  return Math.trunc(d)
}

const fp = new Regex('FP(\\d)')

const ISO = /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|z|[+-]\d{2}:\d{2}(?::\d{2})?)$/

/**
 * ESPN writes times without seconds ("2026-12-09T20:00Z"), which Java's `Instant.parse` refuses. This is
 * `OffsetDateTime.parse(s).toInstant().toEpochMilli()`: null for anything that is not a valid date and time.
 */
function time(s: string | null): number | null {
  if (s === null) return null
  const m = ISO.exec(s)
  if (m === null) return null
  const [y, mo, d, h, mi] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5])]
  const sec = m[6] === undefined ? 0 : Number(m[6])
  const ms = m[7] === undefined ? 0 : Number((m[7] + '000').slice(0, 3))
  if (mo < 1 || mo > 12 || h > 23 || mi > 59 || sec > 59) return null
  const t = Date.UTC(y, mo - 1, d, h, mi, sec, ms)
  const back = new Date(t)
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null
  const zone = m[8] as string
  if (zone === 'Z' || zone === 'z') return t
  const sign = zone.charAt(0) === '-' ? -1 : 1
  const parts = zone.slice(1).split(':').map(Number)
  const hh = parts[0] as number
  const mm = parts[1] as number
  const ss = parts[2] ?? 0
  if (hh > 18 || mm > 59 || ss > 59 || (hh === 18 && (mm > 0 || ss > 0))) return null
  return t - sign * (hh * 3600 + mm * 60 + ss) * 1000
}

/** ESPN's pre / in / post. A match that was called off is not worth a tile: null. */
function state(type: JsonObj | null): EventState | null {
  const name = orEmpty(type?.str('name'))
  if (['POSTPONED', 'CANCELED', 'CANCELLED', 'ABANDONED', 'FORFEIT'].some((it) => name.indexOf(it) >= 0)) return null
  switch (type?.str('state')) {
    case 'pre': return EventState.PRE
    case 'in': return EventState.LIVE
    case 'post': return EventState.DONE
    default: return null
  }
}

/** Rugby's countries by ESPN's number for them, as their flags are called. */
const RUGBY_FLAGS: { [id: string]: string } = {
  '1': 'eng', '2': 'sco', '3': 'irl', '4': 'wal', '5': 'rsa', '6': 'aus', '8': 'nzl', '9': 'fra',
  '10': 'arg', '11': 'usa', '12': 'rou', '14': 'fij', '15': 'sam', '16': 'tga', '20': 'ita', '23': 'jpn',
  '25': 'can', '27': 'por', '29': 'uru', '33': 'bra', '57': 'rus', '81': 'geo', '82': 'nam', '289243': 'chi',
}
const RUGBY_TEAM = /\/teamlogos\/rugby\/teams\/500\/(\d+)\.png/

/**
 * The American clubs have a logo for a dark ground too; the usual one of some is dark itself. So are the crests of many
 * rugby countries, without one for a dark ground: they get their flag, as ESPN gives the countries in football.
 */
export function onDark(logo: string | null): string | null {
  if (logo === null) return null
  const flag = RUGBY_FLAGS[RUGBY_TEAM.exec(logo)?.[1] ?? '']
  return flag !== undefined ? logo.replace(RUGBY_TEAM, '/teamlogos/countries/500/' + flag + '.png') : logo.replace(/(\/teamlogos\/(?:nba|nfl|nhl))\/500\//, '$1/500-dark/')
}

function team(c: JsonObj, st: EventState, sport: Sport): Team | null {
  const t = c.obj('team')
  if (t === null) return null
  const name = t.str('displayName') ?? t.str('name')
  if (name === null) return null
  return new Team(
    t.str('id') ?? orEmpty(c.str('id')),
    name,
    t.str('shortDisplayName') ?? name,
    orEmpty(t.str('abbreviation')),
    // A city alone says which football club it is, not which American one: New York has teams in every league.
    Names.aliases(name, t.str('shortDisplayName'), sport === Sport.SOCCER ? t.str('location') : null, t.str('name')),
    onDark(t.str('logo') ?? firstObj(t.list('logos'))?.str('href') ?? null),
    // A number on a scoreboard, an object in the season of a club.
    st === EventState.PRE ? null : c.int('score') ?? c.obj('score')?.int('value') ?? null,
    t.str('color'), t.str('alternateColor'), sport === Sport.SOCCER ? null : t.str('location'),
  )
}

/** A scoreboard match's goals and cards, in the order they happened. */
function details(c: JsonObj, homeId: string | null): Moment[] {
  return mapNotNull(objs(c.list('details')), (d) => {
    if (d.bool('shootout')) return null
    let kind: MomentKind
    if (d.bool('scoringPlay')) kind = MomentKind.GOAL
    else if (d.bool('redCard')) kind = MomentKind.RED
    else if (d.bool('yellowCard')) kind = MomentKind.YELLOW
    else return null
    const player = orEmpty(firstObj(d.list('athletesInvolved'))?.str('displayName'))
    return new Moment(
      kind, orEmpty(d.obj('clock')?.str('displayValue')), player, d.obj('team')?.str('id') === homeId, null,
      kind === MomentKind.GOAL && d.bool('penaltyKick'), kind === MomentKind.GOAL && d.bool('ownGoal'),
    )
  })
}

function session(abbreviation: string | null, typeId: string | null): [SessionKind, number] | null {
  const a = orEmpty(abbreviation).toUpperCase()
  const found = fp.find(a)
  if (found !== null) return [SessionKind.PRACTICE, Number(found.groupValues[1])]
  if (a === 'QUAL') return [SessionKind.QUALIFYING, 0]
  if (a === 'SS' || a === 'SQ') return [SessionKind.SPRINT_QUALIFYING, 0]
  if (a === 'SR' || a === 'SPRINT') return [SessionKind.SPRINT, 0]
  if (a === 'RACE') return [SessionKind.RACE, 0]
  switch (typeId) {
    case '1': return [SessionKind.PRACTICE, 0]
    case '2': return [SessionKind.QUALIFYING, 0]
    case '3': return [SessionKind.RACE, 0]
    case '5': return [SessionKind.SPRINT_QUALIFYING, 0]
    case '6': return [SessionKind.SPRINT, 0]
    default: return null
  }
}

function sessionName(kind: SessionKind, number: number): string {
  switch (kind) {
    case SessionKind.PRACTICE: return number > 0 ? 'Practice ' + number : 'Practice'
    case SessionKind.QUALIFYING: return 'Qualifying'
    case SessionKind.SPRINT_QUALIFYING: return 'Sprint Qualifying'
    case SessionKind.SPRINT: return 'Sprint'
    default: return 'Race'
  }
}

function length(kind: SessionKind): number {
  switch (kind) {
    case SessionKind.RACE: return 120 * MIN
    case SessionKind.SPRINT:
    case SessionKind.SPRINT_QUALIFYING: return 45 * MIN
    default: return 60 * MIN
  }
}

/**
 * ESPN names the Grand Prix with its sponsor ("Etihad Airways Abu Dhabi Grand Prix"). The name is cut
 * to start at the first word of the circuit's city or country ("Abu Dhabi Grand Prix"); kept whole when
 * neither appears ("Heineken Dutch Grand Prix").
 */
function grandPrix(name: string, address: JsonObj | null): string {
  const place = new Set<string>()
  ;[address?.str('city') ?? null, address?.str('country') ?? null].forEach((p) => {
    if (p !== null) Names.fold(p).split(' ').forEach((w) => place.add(w))
  })
  const words = name.split(' ')
  let from = -1
  for (let i = 0; i < words.length; i++) {
    const f = Names.fold(words[i] as string)
    if (f.length > 2 && place.has(f)) {
      from = i
      break
    }
  }
  return from > 0 ? words.slice(from).join(' ') : name
}

function stats(e: JsonObj): Map<string | null, number | null> {
  const out = new Map<string | null, number | null>()
  objs(e.list('stats')).forEach((it) => {
    const v = it.double('value')
    out.set(it.str('name'), v !== null ? toInt(v) : it.int('displayValue'))
  })
  return out
}

function matches(root: JsonObj, league: League | null, sport: Sport, minutes: number): SportEvent[] {
  const lg = firstObj(root.list('leagues'))
  return mapNotNull(objs(root.list('events')), (e) => {
    // The season of a club has every match with its own competition.
    const own = e.obj('league')
    const code = league?.code ?? own?.str('slug') ?? lg?.str('slug') ?? null
    if (code === null) return null
    const name = league?.name ?? (own !== null ? Leagues.of(code)?.name : null) ?? own?.str('name') ?? lg?.str('name') ?? code
    const c = firstObj(e.list('competitions'))
    if (c === null) return null
    const status = e.obj('status') ?? c.obj('status')
    if (status === null) return null
    const st = state(status.obj('type'))
    if (st === null) return null
    const start = time(c.str('date') ?? e.str('date'))
    if (start === null) return null
    const sides = objs(c.list('competitors'))
    const home = sides.find((it) => it.str('homeAway') === 'home') ?? sides[0] ?? null
    const away = sides.find((it) => it.str('homeAway') === 'away') ?? sides[1] ?? null
    const id = e.str('id')
    if (id === null) return null
    const homeTeam = home === null ? null : team(home, st, sport)
    if (homeTeam === null) return null
    const awayTeam = away === null ? null : team(away, st, sport)
    if (awayTeam === null) return null
    return new SportEvent(
      id, sport, code, name, start, start + minutes * MIN, st,
      st === EventState.PRE ? '' : orEmpty(status.obj('type')?.str('shortDetail')),
      homeTeam, awayTeam, null, null,
      sport === Sport.SOCCER ? details(c, home?.obj('team')?.str('id') ?? home?.str('id') ?? null) : [],
    )
  })
}

const ROLES: { [position: string]: Role } = { Goalkeeper: 'KEEPER', Defender: 'DEFENDER', Midfielder: 'MIDFIELDER', Forward: 'FORWARD' }

const tennisGeneric = new Set(['open', 'masters', 'international', 'internationals', 'internazionali', 'championship', 'championships', 'cup',
  'tennis', 'grand', 'prix', 'presented', 'classic', 'european', 'world', 'tour', 'finals', 'women', 'ladies'])

/** What a guide may call it: the whole name, the words only this one has, and its city. */
function tennisWords(name: string, place: string | null): string[] {
  const whole = Names.fold(name)
  const words = [whole].concat(
    whole.split(' ').filter((it) => it.length >= 4 && !tennisGeneric.has(it)),
    place === null ? [] : [Names.fold(substringBefore(place, ','))],
    whole === 'roland garros' ? ['french open'] : [],
  )
  return distinct(words.filter((it) => it.length > 0))
}

const roundNumber = new Regex('^Round (\\d+)$')

function stage(name: string): [Stage, number] {
  if (name.indexOf('Qualifying') === 0) return [Stage.QUALIFYING, 0]
  if (name.indexOf('Quarter') === 0) return [Stage.QUARTER_FINAL, 0]
  if (name.indexOf('Semi') === 0) return [Stage.SEMI_FINAL, 0]
  if (name === 'Final') return [Stage.FINAL, 0]
  const m = roundNumber.find(name)
  return [Stage.ROUND, m === null ? 1 : Number(m.groupValues[1])]
}

function bout(c: JsonObj, at: Stage, round: number, group: string | null): Bout | null {
  const status = c.obj('status')
  const st = state(status?.obj('type') ?? null)
  if (st === null) return null
  const sides = sortedBy(objs(c.list('competitors')), (it) => it.int('order') ?? 9).map((it) => side(it, st, at === Stage.CARD))
  const id = c.str('id')
  if (id === null) return null
  const start = time(c.str('date'))
  if (start === null) return null
  return new Bout(id, at, round, start, st, sides[0] ?? null, sides[1] ?? null, group, c.obj('venue')?.str('court') ?? null, at === Stage.CARD ? card(c) : null)
}

/** How long a fight of the UFC is, and what the judges made of it when it went that far. */
function card(c: JsonObj): OnCard {
  const two = sortedBy(objs(c.list('competitors')), (it) => it.int('order') ?? 9)
  const ids = mapNotNull(two, (it) => it.str('id'))
  const [a, b] = two.map((it) => mapNotNull(objs(firstObj(it.list('linescores'))?.list('linescores') ?? []), (j) => j.double('value')))
  const rounds = c.obj('format')?.obj('regulation')?.int('periods') ?? null
  const judges = a !== undefined && b !== undefined && a.length === b.length ? a.map((it, i): [number, number] => [toInt(it), toInt(b[i]!)]) : []
  return { rounds, judges, fighters: ids.length === 2 ? [ids[0]!, ids[1]!] : null, ending: null }
}

/** Null as long as the draw only has a place for them ("TBD"). */
function side(p: JsonObj, st: EventState, fight: boolean): Side | null {
  const a = p.obj('athlete')
  if (a === null) return null
  const name = a.str('displayName')
  if (name === null || name === 'TBD') return null
  // A fight has no sets: these are the judges' there ([card]).
  const sets = fight ? [] : objs(p.list('linescores')).filter((it) => it.double('value') !== null)
  const played = st !== EventState.PRE && sets.length > 0
  return new Side(
    name, a.str('shortName') ?? name, a.obj('flag')?.str('alt') ?? null, a.obj('flag')?.str('href') ?? null, null,
    firstObj(p.list('records'))?.str('summary') ?? null,
    played ? sets.filter((it) => it.bool('winner')).length : null,
    played ? sets.map((it) => toInt(it.double('value')!)) : [],
    p.bool('winner'),
    null,
    played ? sets.map((it) => it.int('tiebreak')) : [],
  )
}

/** Null as long as ESPN has no eleven for this side. */
function lineUp(root: JsonObj, where: string, moments: Moment[]): LineUp | null {
  const found = objs(root.list('rosters')).find((it) => it.str('homeAway') === where)
  if (found === undefined) return null
  const subs = mapNotNull(objs(root.list('keyEvents')).filter((it) => it.obj('type')?.str('type') === 'substitution'), (e) => {
    // Who comes on is named first, then who goes off.
    const names = mapNotNull(objs(e.list('participants')), (it) => it.obj('athlete')?.str('displayName') ?? null)
    return names.length === 0 ? null : { on: names[0]!, off: names[1] ?? null, minute: orEmpty(e.obj('clock')?.str('displayValue')) }
  })
  const home = where === 'home'
  const player = (p: JsonObj): Player | null => {
    const a = p.obj('athlete')
    if (a === null) return null
    const name = a.str('displayName')
    if (name === null) return null
    const mine = moments.filter((it) => it.home === home && it.player === name)
    const on = subs.find((it) => it.on === name)
    return new Player(
      name, a.str('shortName') ?? name, p.str('jersey'), subs.find((it) => it.off === name)?.minute ?? null, on?.minute ?? null, on?.off ?? null,
      mine.filter((it) => it.kind === MomentKind.GOAL && !it.ownGoal).length,
      mine.some((it) => it.kind === MomentKind.YELLOW), mine.some((it) => it.kind === MomentKind.RED),
      a.obj('headshot')?.str('href') ?? null,
    )
  }
  const all = objs(found.list('roster'))
  const eleven = mapNotNull(all.filter((it) => it.bool('starter')), (p): [string, Player] | null => {
    const it = player(p)
    return it === null ? null : [orEmpty(p.obj('position')?.str('abbreviation')), it]
  })
  if (eleven.length !== 11) return null
  const formation = found.str('formation')
  return new LineUp(formation, Formation.rows(formation, eleven), mapNotNull(all.filter((it) => !it.bool('starter')), player),
    found.obj('uniform')?.str('color') ?? found.obj('team')?.str('color') ?? null,
    found.obj('uniform')?.str('alternateColor') ?? null, found.obj('uniform')?.str('type') === 'home', orEmpty(found.obj('team')?.str('id')))
}

/** The shots in the commentary. It names the side, without its number; a penalty after extra time is no shot. */
function shots(root: JsonObj, home: string | null): Shot[] {
  return mapNotNull(objs(root.list('commentary')), (c) => {
    const p = c.obj('play')
    if (p === null || (p.obj('period')?.int('number') ?? 0) > 4) return null
    const type = orEmpty(p.obj('type')?.str('type'))
    let end: ShotEnd
    if (type.indexOf('goal') === 0 || type === 'penalty---scored') end = ShotEnd.GOAL
    else if (type === 'shot-on-target' || type === 'penalty---saved') end = ShotEnd.TARGET
    else if (type === 'shot-blocked') end = ShotEnd.BLOCKED
    else if (type === 'shot-off-target' || type === 'shot-hit-woodwork' || type === 'penalty---missed') end = ShotEnd.OFF
    else return null
    const x = p.double('fieldPositionX')
    const y = p.double('fieldPositionY')
    if (x === null || y === null) return null
    return new Shot(orEmpty(p.obj('clock')?.str('displayValue')), orEmpty(firstObj(p.list('participants'))?.obj('athlete')?.str('displayName')),
      (p.obj('team')?.str('displayName') ?? null) === home, end, x, y)
  })
}

function form(side: JsonObj): Form[] {
  return mapNotNull(sortedBy(objs(side.list('events')), (it) => orEmpty(it.str('gameDate'))), (it) => {
    const r = it.str('gameResult')
    return r === 'W' ? Form.WON : r === 'D' ? Form.DRAWN : r === 'L' ? Form.LOST : null
  }).slice(-5)
}

/**
 * Reads ESPN's JSON into our model. Kept apart from the network so tests can feed it recorded answers.
 * ESPN's API is unofficial: anything missing or odd is skipped rather than thrown.
 */
const YEARS = /^\d{4}(-\d{2})?/

/** Every sport has its own words for the same columns, and American leagues a seed for a place. */
function tableRows(group: JsonObj): TableRow[] {
  return sortedBy(mapNotNull(objs(group.obj('standings')?.list('entries') ?? []), (e) => {
    const t = e.obj('team')
    if (t === null) return null
    const st = stats(e)
    const n = (key: string, other: string = key): number => st.get(key) ?? st.get(other) ?? 0
    const won = n('wins', 'gamesWon')
    const drawn = n('ties', 'gamesDrawn')
    const lost = n('losses', 'gamesLost')
    const late = n('otLosses')
    const rank = st.get('rank') ?? st.get('playoffSeed') ?? null
    const team = t.str('displayName')
    if (rank === null || team === null) return null
    return new TableRow(
      rank, team, t.str('shortDisplayName') ?? team, orEmpty(t.str('abbreviation')),
      onDark(firstObj(t.list('logos'))?.str('href') ?? null),
      st.get('gamesPlayed') ?? won + drawn + lost + late, won, drawn, lost, n('pointsFor'), n('pointsAgainst'), n('points'),
      e.obj('note')?.str('description') ?? null, orEmpty(t.str('id')), late,
    )
  }), (it) => it.rank)
}

export const EspnParser = {
  /** A soccer scoreboard: one event per match. Postponed and cancelled matches are left out. */
  soccer(root: JsonObj, league: League | null = null): SportEvent[] {
    return matches(root, league, Sport.SOCCER, 120)
  },

  /** The scoreboard of another team sport ([Leagues.other]): the same, without goals and cards. */
  other(root: JsonObj, league: League): SportEvent[] {
    return matches(root, league, Sport.OTHER, league.minutes)
  },

  /** The players of a club, as ESPN lists them: in one list, or by line (American football, ice hockey). */
  squad(root: JsonObj): Member[] {
    const all = ([] as JsonObj[]).concat(...objs(root.list('athletes')).map((a) => {
      const line = objs(a.list('items'))
      return line.length > 0 ? line : [a]
    }))
    return distinctBy(mapNotNull(all, (p): Member | null => {
      const id = p.str('id')
      const name = p.str('displayName')
      if (id === null || name === null) return null
      const at = p.obj('position')
      const position = at?.str('displayName') ?? at?.str('name') ?? null
      const categories = objs(p.obj('statistics')?.obj('splits')?.list('categories') ?? [])
      const goals = ([] as JsonObj[]).concat(...categories.map((it) => objs(it.list('stats')))).find((it) => it.str('name') === 'totalGoals')
      return { id, name, number: p.str('jersey'), role: ROLES[position ?? ''] ?? null, position, photo: p.obj('headshot')?.str('href') ?? null, goals: goals?.int('value') ?? 0 }
    }), (it) => it.id)
  },

  /** An F1 scoreboard: every session of the Grand Prix weekend becomes its own event. */
  f1(root: JsonObj): SportEvent[] {
    const out: SportEvent[] = []
    objs(root.list('events')).forEach((e) => {
      const circuit = e.obj('circuit')
      const gp = grandPrix(orEmpty(e.str('name')), circuit?.obj('address') ?? null)
      objs(e.list('competitions')).forEach((c) => {
        const type = c.obj('type')
        const kn = session(type?.str('abbreviation') ?? null, type?.str('id') ?? null)
        if (kn === null) return
        const [kind, number] = kn
        const statusType = c.obj('status')?.obj('type') ?? c.obj('status')
        const st = state(statusType)
        if (st === null) return
        const start = time(c.str('date'))
        if (start === null) return
        const order = st === EventState.PRE ? [] : sortedBy(mapNotNull(objs(c.list('competitors')), (d) => {
          const a = d.obj('athlete')
          if (a === null) return null
          const position = d.int('order')
          const displayName = a.str('displayName')
          if (position === null || displayName === null) return null
          return new Driver(position, displayName, a.str('shortName') ?? displayName, a.obj('flag')?.str('alt') ?? null)
        }), (it) => it.position)
        const period = c.obj('status')?.int('period') ?? null
        const lap = st === EventState.LIVE && period !== null && period > 0 && (kind === SessionKind.RACE || kind === SessionKind.SPRINT) ? period : null
        const id = c.str('id')
        if (id === null) return
        out.push(new SportEvent(
          id, Sport.F1, Leagues.f1.code, Leagues.f1.name, start, start + length(kind), st,
          st === EventState.PRE ? '' : orEmpty(statusType?.str('shortDetail')), null, null,
          new F1Session(gp, kind, number, sessionName(kind, number), circuit?.str('fullName') ?? null, order, lap),
        ))
      })
    })
    return out
  },

  /**
   * The tennis tournaments of a scoreboard, singles only. A day's play is a session: it starts after a gap of
   * hours in the order of play, so that the days of a tournament on the other side of the world stay whole.
   */
  tennis(root: JsonObj): Tournament[] {
    return mapNotNull(objs(root.list('events')), (e) => {
      const name = e.str('name')
      if (name === null) return null
      const found: Bout[] = []
      objs(e.list('groupings')).forEach((g) => {
        const draw = orEmpty(g.obj('grouping')?.str('displayName'))
        if (!draw.endsWith('Singles')) return
        objs(g.list('competitions')).forEach((c) => {
          const [at, round] = stage(orEmpty(c.obj('round')?.str('displayName')))
          const b = bout(c, at, round, draw)
          if (b !== null) found.push(b)
        })
      })
      const bouts = sortedBy(found, (it) => it.start)
      if (bouts.length === 0) return null
      const days: Bout[][] = []
      bouts.forEach((b) => {
        const day = days[days.length - 1]
        if (day === undefined || b.start - day[day.length - 1]!.start > 5 * 60 * MIN) days.push([b])
        else day.push(b)
      })
      const place = e.obj('venue')?.str('displayName') ?? null
      const id = e.str('id')
      if (id === null) return null
      return new Tournament(`tennis.${id}`, name, SportKind.TENNIS, place, tennisWords(name, place),
        days.map((it) => new Session(it[0]!.start, it[it.length - 1]!.start + 180 * MIN, it)))
    })
  },

  /** The UFC's nights, each with its fights from the first to the main event. */
  ufc(root: JsonObj): Tournament[] {
    return mapNotNull(objs(root.list('events')), (e) => {
      const name = e.str('name')
      if (name === null) return null
      const bouts = mapNotNull(objs(e.list('competitions')), (it) => bout(it, Stage.CARD, 0, it.obj('type')?.str('abbreviation') ?? null))
      if (bouts.length === 0) return null
      const venue = firstObj(e.list('venues'))
      const start = Math.min(...bouts.map((it) => it.start))
      // Every part of the card has one starting time: the last part lasts as long as its fights, half an hour each.
      const last = Math.max(...bouts.map((it) => it.start))
      const id = e.str('id')
      if (id === null) return null
      const place = [venue?.str('fullName') ?? null, venue?.obj('address')?.str('city') ?? null].filter((it) => it !== null).join(', ')
      return new Tournament(`ufc.${id}`, name, SportKind.FIGHTING, isBlank(place) ? null : place,
        distinct([Names.fold(substringBefore(name, ':')), 'ufc']),
        [new Session(start, last + Math.max(3, bouts.filter((it) => it.start === last).length) * 30 * MIN, bouts)])
    })
  },

  /** A match summary: the numbers per side, the goals and the red cards so far. */
  summary(root: JsonObj): MatchStats | null {
    const teams = objs(root.obj('boxscore')?.list('teams') ?? [])
    const header = objs(firstObj(root.obj('header')?.list('competitions') ?? [])?.list('competitors') ?? [])
    const homeId = header.find((it) => it.str('homeAway') === 'home')?.str('id')
      ?? teams.find((it) => it.str('homeAway') === 'home')?.obj('team')?.str('id') ?? null
    const side = (where: string): SideStats => {
      const found = teams.find((it) => it.str('homeAway') === where)
      const map = new Map<string | null, string | null>()
      objs(found?.list('statistics') ?? []).forEach((it) => map.set(it.str('name'), it.str('displayValue')))
      const n = (key: string): number | null => {
        const v = map.get(key)
        const d = v === undefined || v === null ? null : toDoubleOrNull(v)
        return d === null ? null : toInt(d)
      }
      const tries = (good: string, all: string): Tries | null => {
        const g = n(good)
        const a = n(all)
        return g === null || a === null ? null : new Tries(g, a)
      }
      const pos = map.get('possessionPct')
      return new SideStats(
        pos === undefined || pos === null ? null : toDoubleOrNull(pos), n('totalShots'), n('shotsOnTarget'), n('wonCorners'),
        n('foulsCommitted'), n('yellowCards'), n('redCards'), n('offsides'), n('saves'), n('blockedShots'),
        tries('accuratePasses', 'totalPasses'), tries('accurateCrosses', 'totalCrosses'), tries('accurateLongBalls', 'totalLongBalls'),
        tries('effectiveTackles', 'totalTackles'), n('interceptions'), n('totalClearance'),
      )
    }
    const events = objs(root.list('keyEvents'))
    if (teams.length === 0 && events.length === 0) return null
    const player = (e: JsonObj): string => orEmpty(firstObj(e.list('participants'))?.obj('athlete')?.str('displayName'))
    const isHome = (e: JsonObj): boolean => e.obj('team')?.str('id') === homeId
    const typeOf = (e: JsonObj): string => orEmpty(e.obj('type')?.str('type'))
    const goals = events.filter((it) => it.bool('scoringPlay') && !it.bool('shootout')).map((e) => {
      const type = typeOf(e)
      return new Goal(orEmpty(e.obj('clock')?.str('displayValue')), player(e), isHome(e), type.indexOf('penalty') >= 0, type.indexOf('own') >= 0)
    })
    const reds = events.filter((e) => {
      const t = typeOf(e)
      return t === 'red-card' || t === 'yellow-red-card'
    }).map((it) => new RedCard(orEmpty(it.obj('clock')?.str('displayValue')), player(it), isHome(it)))
    const moments = mapNotNull(events, (e) => {
      const type = typeOf(e)
      let kind: MomentKind
      if (e.bool('scoringPlay') && !e.bool('shootout')) kind = MomentKind.GOAL
      else if (type === 'yellow-card') kind = MomentKind.YELLOW
      else if (type === 'red-card' || type === 'yellow-red-card') kind = MomentKind.RED
      else return null
      return new Moment(
        kind, orEmpty(e.obj('clock')?.str('displayValue')), player(e), isHome(e), time(e.str('wallclock')),
        kind === MomentKind.GOAL && type.indexOf('penalty') >= 0, kind === MomentKind.GOAL && type.indexOf('own') >= 0,
      )
    })
    const forms = objs(root.list('lastFiveGames'))
    const formOf = (id: string | null): Form[] => {
      const found = id === null ? undefined : forms.find((it) => it.obj('team')?.str('id') === id)
      return found === undefined ? [] : form(found)
    }
    return new MatchStats(
      side('home'), side('away'), goals, reds, moments, lineUp(root, 'home', moments), lineUp(root, 'away', moments),
      shots(root, header.find((it) => it.str('homeAway') === 'home')?.obj('team')?.str('displayName') ?? null),
      formOf(homeId), formOf(header.find((it) => it.str('homeAway') === 'away')?.str('id') ?? null),
    )
  },

  /** Every club of a competition, by name. */
  teams(root: JsonObj): Team[] {
    const league = firstObj(firstObj(root.list('sports'))?.list('leagues') ?? [])
    const found = mapNotNull(objs(league?.list('teams') ?? []), (it) => team(it, EventState.PRE, Sport.SOCCER))
    return sortedBy(found.filter((it) => !isBlank(it.id)), (it) => it.name)
  },

  /** The tables of a competition, in ESPN's order; empty for a cup without one. */
  tables(root: JsonObj): TableGroup[] {
    const groups = objs(root.list('children'))
    return (groups.length > 0 ? groups : [root]).map((g) => {
      const s = g.obj('standings')
      const name = orEmpty(g.str('name'))
      const years = YEARS.exec(orEmpty(s?.str('seasonDisplayName')))
      return new TableGroup(name, g.str('abbreviation') ?? name, s?.int('season') ?? null, years === null ? null : years[0].replace('-', '–'), tableRows(g))
    }).filter((it) => it.rows.length > 0)
  },

  f1Standings(root: JsonObj): F1Standings {
    const groups = objs(root.list('children'))
    const rows = (g: JsonObj | null | undefined): Standing[] => sortedBy(mapNotNull(objs(g?.obj('standings')?.list('entries') ?? []), (e) => {
      const who = e.obj('athlete') ?? e.obj('team')
      if (who === null) return null
      const st = stats(e)
      const rank = st.get('rank') ?? null
      const name = who.str('displayName')
      if (rank === null || name === null) return null
      return new Standing(rank, name, e.obj('athlete')?.str('abbreviation') ?? null, st.get('championshipPts') ?? st.get('points') ?? 0)
    }), (it) => it.rank)
    const named = (word: string) => groups.find((g) => containsIgnoreCase(orEmpty(g.str('name')), word))
    return new F1Standings(rows(named('driver') ?? groups[0]), rows(named('constructor') ?? groups[1]))
  },
}
