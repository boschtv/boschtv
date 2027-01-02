import type { JsonObj } from '../../core/Json'
import { asObj } from '../../core/Json'
import { Regex, toDoubleOrNull, trim } from '../../core/Kt'
import { mapNotNull, sortedBy, sumOf } from '../../kit/collections'
import { substringAfterLast, substringBefore } from '../../kit/strings'
import { EventState, SportKind } from './Model'
import { Bout, Session, Side, Stage, Tournament, type Trade } from './Tournament'
import { wallMs } from './Zones'

const MIN = 60_000
const months = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']

const day = new Regex('\\|title=\\s*(?:[A-Za-z]+day,? )?(\\d{1,2} [A-Za-z]+ \\d{4})\\s*\\}\\}')
const caption = new Regex('\\|\\+[^\\n]*session[^\\n]*?\\((\\d{1,2}):(\\d{2})')
const numberCell = new Regex("^\\|\\s*'''(\\d+)'''")
const roundCell = new Regex('^(\\d|QF|SF|F)$')
const player = new Regex('\\{\\{PDCFlag\\|([^|}]+)([^}]*)\\}\\}')
const average = new Regex('avg=([\\d.]+)')
const won = new Regex('\\|\\s*b\\s*=\\s*1')
const score = new Regex('\\{\\{dart score\\|(\\d+)\\|(\\d+)')
const drawCell = new Regex('\\n\\|\\s*RD(\\d)-(team|score|seed)(\\d+)\\s*=([^\\n]*)')
const lastEight = new Regex('\\{\\{\\s*(?:#invoke:bracket\\|)?8TeamBracket')
const highest = new Regex('\\n?\\|\\s*high_checkout\\s*=([^\\n]*)')
const perfect = new Regex('\\n?\\|\\s*nine_dart\\s*=([^\\n]*)')
const link = new Regex('\\[\\[(?:[^\\]|]*\\|)?([^\\]|]+)\\]\\](?:\\s*\\([×x](\\d+)\\))?')
const drawSets = new Regex('^\\W*(\\d+)')
const scheduleStart = new Regex('\\n==\\s*Schedule\\s*==')
const drawStart = new Regex('\\n==\\s*Draw\\s*==')
const nextSection = new Regex('\\n==[^=]')
const rowBreak = new Regex('\\n\\|-[^\\n]*\\n')

/** Legs that win a set. In the last set of a match it can take more. */
const LEGS = 3

/** Sets needed to win in each round: tells a match that is over from one the page is being filled in for. */
function toWin(stage: Stage, round: number): number {
  if (stage === Stage.QUARTER_FINAL) return 5
  if (stage === Stage.SEMI_FINAL) return 6
  if (stage === Stage.FINAL) return 7
  return round <= 2 ? 3 : 4
}

/** "12 December 2026" (`DateTimeFormatter.ofPattern("d MMMM yyyy")`): year, month, day. */
function dateOf(text: string): [number, number, number] | null {
  const parts = text.split(' ')
  const month = months.indexOf((parts[1] ?? '').toLowerCase()) + 1
  return month === 0 ? null : [Number(parts[2]), month, Number(parts[0])]
}

function pair(cell: string): [number, number] | null {
  const m = score.find(cell)
  return m === null ? null : [Number(m.groupValues[1]), Number(m.groupValues[2])]
}

/** "Michael van Gerwen" is "M. van Gerwen". */
function shortName(name: string): string {
  const w = name.split(' ')
  return w.length < 2 ? name : `${w[0]!.slice(0, 1)}. ${w.slice(1).join(' ')}`
}

/** Without what tells a page from another: "Ross Smith (darts player)". */
const nameOf = (title: string): string => trim(substringBefore(title, '('))

/** Null as long as nobody is known: the cell is then empty, or has a flag only ("flag=ENG"). */
function nameIn(cell: string | undefined): string | null {
  const m = cell === undefined ? null : player.find(cell)
  const name = m === null ? '' : nameOf(m.groupValues[1]!)
  return name.length === 0 || name.indexOf('=') >= 0 ? null : name
}

function averageIn(cell: string): number | null {
  const m = average.find(cell)
  return m === null ? null : toDoubleOrNull(m.groupValues[1]!)
}

function side(cell: string | undefined, sets: number | null, legs: number[], winner: boolean, drawn: number | null, seed: number | null): Side | null {
  const name = nameIn(cell)
  if (cell === undefined || name === null) return null
  return new Side(name, shortName(name), null, null, averageIn(cell) ?? drawn, null, sets, legs, winner || won.containsMatchIn(cell), seed)
}

/** What the bracket says of a player in one match. */
interface Drawn { readonly sets: number | null; readonly average: number | null }

const pairKey = (a: string, b: string): string => (a < b ? a + '/' + b : b + '/' + a)

/** The section that [start] is the heading of; null when there is none. */
function section(text: string, start: Regex): string | null {
  const head = start.find(text)
  if (head === null) return null
  const after = text.slice(head.last)
  const next = nextSection.find(after)
  return next === null ? after : after.slice(0, next.start)
}

/** The Draw section: each match by who meet in it (never twice in one tournament), the seeds by name, and the part with the last eight. */
interface Draw { readonly matches: Map<string, Map<string, Drawn>>; readonly seeds: Map<string, number>; readonly finals: Map<string, string> }

function draw(text: string): Draw {
  const all = new Map<string, Map<string, Drawn>>()
  const seeds = new Map<string, number>()
  let finals = new Map<string, string>()
  // Each part of the bracket numbers its rounds and players from 1.
  ;(section(text, drawStart) ?? '').split('\n===').forEach((part) => {
    const cells = new Map<string, string>()
    const teams: Array<[string, number]> = []
    drawCell.findAll(part).forEach((m) => {
      const no = Number(m.groupValues[3])
      cells.set(`${m.groupValues[1]}/${m.groupValues[2]}/${no}`, m.groupValues[4]!)
      if (m.groupValues[2] === 'team' && no % 2 === 1) teams.push([m.groupValues[1]!, no])
    })
    if (lastEight.containsMatchIn(part)) finals = cells
    cells.forEach((cell, at) => {
      const [round, what, no] = at.split('/')
      const name = what === 'team' ? nameIn(cell) : null
      const seed = trim(cells.get(`${round}/seed/${no}`) ?? '')
      if (name !== null && /^\d+$/.test(seed)) seeds.set(name, Number(seed))
    })
    teams.forEach(([round, no]) => {
      const one = cells.get(`${round}/team/${no}`)
      const two = cells.get(`${round}/team/${no + 1}`)
      const a = nameIn(one)
      const b = nameIn(two)
      if (a === null || b === null) return
      const of = (cell: string, n: number): Drawn => {
        const sets = drawSets.find(cells.get(`${round}/score/${n}`) ?? '')
        return { sets: sets === null ? null : Number(sets.groupValues[1]), average: averageIn(cell) }
      }
      all.set(pairKey(a, b), new Map([[a, of(one!, no)], [b, of(two!, no + 1)]]))
    })
  })
  return { matches: all, seeds, finals }
}

/**
 * The last eight in the order of the draw, empty as long as no quarter-finalist is known. A match is the schedule's
 * where that has the same two in it. Who won goes on to the next round here, also when the page has not done so yet.
 */
function bracket(from: Draw, sessions: Session[]): Bout[] {
  const planned: Bout[] = []
  sessions.forEach((s) => planned.push(...s.bouts))
  const all: Bout[] = []
  ;[Stage.QUARTER_FINAL, Stage.SEMI_FINAL, Stage.FINAL].forEach((stage, at) => {
    const round = at + 1
    const before = round === 1 ? [] : all.slice(round === 3 ? -2 : -4)
    const same = planned.filter((it) => it.stage === stage)
    for (let i = 0; i < 8 >> round; i++) {
      const name = (n: number): string | null => nameIn(from.finals.get(`${round}/team/${n}`)) ?? before[n - 1]?.sides.find((it) => it.winner)?.name ?? null
      const one = name(2 * i + 1)
      const two = name(2 * i + 2)
      const key = one !== null && two !== null ? pairKey(one, two) : null
      const known = key === null ? undefined : same.find((b) => b.sides.length === 2 && pairKey(b.one!.name, b.two!.name) === key)
      if (known !== undefined) {
        all.push(known)
        continue
      }
      const drawn = key === null ? undefined : from.matches.get(key)
      const a = one === null ? null : drawn?.get(one)?.sets ?? null
      const b = two === null ? null : drawn?.get(two)?.sets ?? null
      const over = a !== null && b !== null && Math.max(a, b) >= toWin(stage, 0)
      const begun = a !== null && b !== null && a + b > 0
      const of = (who: string | null, sets: number | null, other: number | null): Side | null => who === null ? null
        : new Side(who, shortName(who), null, null, drawn?.get(who)?.average ?? null, null, begun ? sets : null, [], over && sets! > other!, from.seeds.get(who) ?? null)
      all.push(new Bout(`draw.${round}.${i + 1}`, stage, 0, same.length === 0 ? 0 : Math.min(...same.map((it) => it.start)),
        over ? EventState.DONE : begun ? EventState.LIVE : EventState.PRE, of(one, a, b), of(two, b, a)))
    }
  })
  return all.slice(0, 4).every((it) => it.sides.length === 0) ? [] : all
}

/** A match takes some three quarters of an hour in the first rounds and up to two at the end. */
function minutes(b: Bout): number {
  if (b.stage === Stage.FINAL) return 150
  if (b.stage === Stage.SEMI_FINAL) return 110
  if (b.stage === Stage.QUARTER_FINAL) return 90
  return b.round <= 2 ? 55 : 75
}

/**
 * [s] with the match that is being played marked, when the page does not say which: the one after the last that has
 * a result, or a later one when by the clock it must have begun. Without a score: that nobody has written yet.
 */
function playing(s: Session, now: number): Session {
  if (now < s.start || s.state(now) !== EventState.LIVE || s.bouts.some((it) => it.state === EventState.LIVE)) return s
  let end = s.start
  let byClock = 0
  let done = 0
  s.bouts.forEach((b, i) => {
    end += minutes(b) * MIN
    if (end <= now) byClock++
    if (b.state === EventState.DONE) done = i + 1
  })
  const at = Math.min(Math.max(done, byClock), s.bouts.length - 1)
  const b = s.bouts[at]!
  if (b.state !== EventState.PRE || b.sides.length < 2) return s
  return new Session(s.start, s.end, s.bouts.map((it, i) => i !== at ? it : new Bout(b.id, b.stage, b.round, b.start, EventState.LIVE, b.one, b.two, b.group, b.court)))
}

function session(start: number, table: string, drawn: Draw): Session | null {
  let stage = Stage.ROUND
  let round = 1
  const bouts = mapNotNull(rowBreak.split(table), (row) => {
    const found = numberCell.find(trim(row))
    if (found === null) return null
    const no = found.groupValues[1]!
    const cells = trim(row).split('\n')[0]!.split('||').map(trim).slice(1)
    // Only the first match of a round has a cell for it, which stands for the ones below as well.
    const first = cells[0]
    const r = first === undefined ? null : roundCell.find(trim(substringAfterLast(first, '|')))
    if (r !== null) {
      cells.shift()
      if (r.value === 'QF') { stage = Stage.QUARTER_FINAL; round = 0 }
      else if (r.value === 'SF') { stage = Stage.SEMI_FINAL; round = 0 }
      else if (r.value === 'F') { stage = Stage.FINAL; round = 0 }
      else { stage = Stage.ROUND; round = Number(r.value) }
    }
    const one = nameIn(cells[0])
    const two = nameIn(cells[2])
    const inDraw = one === null || two === null ? undefined : drawn.matches.get(pairKey(one, two))
    const drawnOne = one === null ? undefined : inDraw?.get(one)
    const drawnTwo = two === null ? undefined : inDraw?.get(two)
    const parts = mapNotNull(cells.slice(3), pair)
    // During a match people fill in the sets one by one, and the score only at its end.
    const ended = parts.filter((it) => Math.max(it[0], it[1]) >= LEGS)
    const running: [number, number] | null = parts.some((it) => it[0] + it[1] > 0) ? [ended.filter((it) => it[0] > it[1]).length, ended.filter((it) => it[1] > it[0]).length] : null
    const written = (cells[1] === undefined ? null : pair(cells[1])) ?? running
    // Whichever of the two is further.
    const [a, b] = [drawnOne?.sets ?? null, drawnTwo?.sets ?? null]
    const ahead: [number, number] | null = a !== null && b !== null && a + b > (written === null ? 0 : written[0] + written[1]) ? [a, b] : null
    const sets = ahead ?? written
    const legs = ahead !== null ? [] : parts
    const over = sets !== null && Math.max(sets[0], sets[1]) >= toWin(stage, round)
    const started = sets !== null && (over || sets[0] + sets[1] > 0 || legs.length > 0)
    return new Bout(no.replace(/^0+/, '') || no, stage, round, start,
      over ? EventState.DONE : started ? EventState.LIVE : EventState.PRE,
      side(cells[0], started ? sets![0] : null, legs.map((it) => it[0]), over && sets![0] > sets![1], drawnOne?.average ?? null, one === null ? null : drawn.seeds.get(one) ?? null),
      side(cells[2], started ? sets![1] : null, legs.map((it) => it[1]), over && sets![1] > sets![0], drawnTwo?.average ?? null, two === null ? null : drawn.seeds.get(two) ?? null))
  })
  if (bouts.length === 0) return null
  return new Session(start, start + sumOf(bouts, minutes) * MIN, bouts)
}

/**
 * The World Darts Championship from the text of its Wikipedia page: nobody else gives sets, legs and averages for
 * free. The Schedule section has a block per day, a table per session and a line per match; the bracket in the Draw
 * section often has a result hours before it. People write that page by hand, so a line that is not as expected is
 * skipped, never guessed at.
 */
export const DartsParser = {
  /** [updated] is when the page was last changed. */
  worlds(year: number, text: string, now: number, updated: number | null = null): Tournament | null {
    const schedule = section(text, scheduleStart)
    if (schedule === null) return null
    const drawn = draw(text)
    const days = day.findAll(schedule)
    const sessions: Session[] = []
    days.forEach((d, i) => {
      const on = dateOf(d.groupValues[1]!)
      if (on === null) return
      const block = schedule.slice(d.last, days[i + 1]?.start ?? schedule.length)
      const tables = caption.findAll(block)
      tables.forEach((c, n) => {
        const start = wallMs('Europe/London', on[0], on[1], on[2], Number(c.groupValues[1]), Number(c.groupValues[2]))
        if (start === null) return
        const s = session(start, block.slice(c.last, tables[n + 1]?.start ?? block.length), drawn)
        if (s !== null) sessions.push(s)
      })
    })
    if (sessions.length === 0) return null
    const all = sortedBy(sessions, (it) => it.start)
      .map((s, i, sorted) => now < (sorted[i + 1]?.start ?? Infinity) ? playing(s, now) : s)
    const names = (cell: string | undefined) => (cell === undefined ? [] : link.findAll(cell))
    const high = highest.find(text)?.groupValues[1]
    return new Tournament(`pdc.worlds.${year}`, 'World Darts Championship', SportKind.DARTS, 'Alexandra Palace, London',
      ['world darts championship', 'wk darts', 'wereldkampioenschap darts', 'darts wm', 'wm darts', 'championnat du monde', 'campeonato del mundo', 'dunya sampiyonasi'],
      all, 'Wikipedia, CC BY-SA 4.0', updated, bracket(drawn, all),
      new Map(names(high !== undefined && high.indexOf("'''170'''") >= 0 ? high : undefined).map((it): [string, number] => [nameOf(it.groupValues[1]!), Number(it.groupValues[2] || 1)])),
      new Set(names(perfect.find(text)?.groupValues[1]).map((it) => nameOf(it.groupValues[1]!))))
  },

  toWin,

  /**
   * The photo of each of [names] in an answer that has both the plain title and the one with "(darts player)": its
   * address and its file. Only from a page about a darts player: others have the same name.
   */
  photos(names: string[], trade: Trade, root: JsonObj | null): Map<string, [string, string]> {
    const found = new Map<string, [string, string]>()
    const query = root?.obj('query') ?? null
    if (query === null) return found
    const redirects = new Map(mapNotNull(query.list('redirects'), asObj).map((it): [string | null, string | null] => [it.str('from'), it.str('to')]))
    const pages = new Map(mapNotNull(query.list('pages'), asObj).map((it): [string | null, JsonObj] => [it.str('title'), it]))
    names.forEach((name) => {
      ;[name, `${name} (${trade})`].forEach((title) => {
        const page = pages.get(redirects.get(title) ?? title)
        if (found.has(name) || page === undefined || (page.str('description') ?? '').toLowerCase().indexOf(trade === 'boxer' ? 'box' : trade) < 0) return
        const url = page.obj('thumbnail')?.str('source') ?? null
        const file = page.str('pageimage')
        if (url !== null && file !== null) found.set(name, [url, file])
      })
    })
    return found
  },

  /** Who made each photo and under which licence, by the name of its file with spaces. */
  credits(root: JsonObj | null): Map<string, [string, string]> {
    const all = new Map<string, [string, string]>()
    mapNotNull(root?.obj('query')?.list('pages') ?? [], asObj).forEach((page) => {
      const about = asObj(page.list('imageinfo')[0])?.obj('extmetadata') ?? null
      const by = trim((about?.obj('Artist')?.str('value') ?? '').replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' '))
      const licence = about?.obj('LicenseShortName')?.str('value') ?? ''
      if (by.length > 0 && licence.length > 0) all.set((page.str('title') ?? '').replace(/^[^:]*:/, ''), [by, licence])
    })
    return all
  },
}
