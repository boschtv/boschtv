/** data/sport/BoxingParser.kt: a boxing night from the Wikipedia page of its main event. */
import { asObj, type JsonObj } from '../../core/Json'
import { mapNotNull, sortedBy } from '../../kit/collections'
import { type End, type Ending, type Fight, type Fighter, type OnCard, stance } from './Fight'
import { EventState } from './Model'
import { Names } from './Names'
import { Bout, Session, Side, Stage, Tournament } from './Tournament'

/** The night with its fights from the first to the main event, and what is known about that [main] one. */
export interface BoxingNight { readonly tour: Tournament; readonly main: Fight }

const DAY = 86_400_000
const INCH = 2.54
const POUND = 0.45359237
const months = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']

const BELTS = ['WBA', 'WBC', 'IBF', 'WBO', 'IBO', 'The Ring']

interface Row { readonly group: string | null; readonly a: string; readonly b: string; readonly won: boolean; readonly end: End | null; readonly rounds: number | null }

export const BoxingParser = {
  /** The page among the answers that is about the fight of [night]: both names in its title, and fought within two days of it. */
  night(root: JsonObj | null, night: Tournament): BoxingNight | null {
    const session = night.sessions[0]
    const names = (night.words[0] ?? '').split(' ')
    if (session === undefined || names.length !== 2) return null
    const pages = sortedBy(mapNotNull(root?.obj('query')?.list('pages') ?? [], asObj), (it) => it.int('index') ?? 99)
    for (const page of pages) {
      const words = Names.fold(page.str('title') ?? '').split(' ')
      if (!names.every((it) => words.indexOf(it) >= 0)) continue
      const revision = asObj(page.list('revisions')[0])
      const text = clean(revision?.obj('slots')?.obj('main')?.str('content') ?? '')
      const box = infobox(text)
      if (box === null || !dates(box.get('fight date') ?? '').some((it) => Math.abs(it + DAY / 2 - session.start) < 2 * DAY)) continue
      const changed = Date.parse(revision?.str('timestamp') ?? '')
      const found = read(text, box, night, session, isNaN(changed) ? null : changed)
      if (found !== null) return found
    }
    return null
  },
}

function read(text: string, box: Map<string, string>, night: Tournament, session: Session, updated: number | null): BoxingNight | null {
  const one = plain(box.get('fighter1') ?? '')
  const two = plain(box.get('fighter2') ?? '')
  if (one === '' || two === '') return null
  const both = (r: Row) => (same(r.a, one) && same(r.b, two)) || (same(r.a, two) && same(r.b, one))
  const rows = tables(text).find((it) => it.some(both)) ?? []
  const row = rows.find(both) ?? null
  const said = result(plain(box.get('result') ?? ''), one, two)
  const end = row?.end ?? said.end
  const winner = row !== null && row.won ? (same(row.a, one) ? 1 : 2) : said.winner
  const main = bout(night, session, 'main', row?.group ?? null, one, two, winner, {
    rounds: row?.rounds ?? said.rounds, judges: end === null ? [] : said.judges, fighters: null, ending: end,
  }, [record(box.get('record1')), record(box.get('record2'))])
  // The winner is named first in the table: in the order of the alphabet it gives nothing away.
  const others = rows.filter((it) => it !== row).map((it, i) => {
    const turned = Names.fold(lastOf(it.b)) < Names.fold(lastOf(it.a))
    return bout(night, session, String(i), it.group, turned ? it.b : it.a, turned ? it.a : it.b, it.won ? (turned ? 2 : 1) : 0,
      { rounds: it.rounds, judges: [], fighters: null, ending: it.end }, [null, null])
  })
  const place = plain(box.get('location') ?? '').replace(/\.(?= )/g, ',').replace(/, ?U\.?S\.?A?\.?$/, '')
  const tour = new Tournament(night.id, night.name, night.kind, place === '' ? night.place : place, night.words,
    [new Session(session.start, session.end, others.reverse().concat([main]))], 'Wikipedia, CC BY-SA 4.0', updated)
  const titles = plain(box.get('titles') ?? '')
  return { tour, main: { one: fighter(box, '1'), two: fighter(box, '2'), end, numbers: null, titles: BELTS.filter((it) => titles.indexOf(it) >= 0) } }
}

const lastOf = (name: string): string => new Side(name).last

/** "Canelo Álvarez" and "Saúl Álvarez" are the same one on a page about one fight: the surname decides. */
const same = (a: string, b: string): boolean => Names.fold(lastOf(a)) === Names.fold(lastOf(b))

function bout(t: Tournament, s: Session, id: string, group: string | null, one: string, two: string, winner: number, card: OnCard, records: Array<string | null>): Bout {
  const side = (name: string, n: number) => new Side(name, name, null, null, null, records[n - 1] ?? null, null, [], winner === n)
  const state = card.ending !== null ? EventState.DONE : EventState.PRE
  return new Bout(`${t.id}.${id}`, Stage.CARD, 0, s.start, state, side(one, 1), side(two, 2), group, null, card)
}

function fighter(box: Map<string, string>, n: string): Fighter {
  const of = (key: string) => box.get(key + n) ?? ''
  const nickname = (plain(of('nickname')).split('\n')[0] ?? '').replace(/^["“(]+|["”)]+$/g, '').trim()
  return {
    nickname: nickname === '' ? null : nickname,
    record: record(box.get('record' + n)),
    age: age(of('age')),
    height: height(of('height')),
    reach: height(of('reach')),
    weight: weight(of('weight')),
    stance: stance(plain(of('style'))),
    photo: null,
  }
}

/* One value of the box at the top. */

/** "12–1 (7 KOs)" and "36–2–1 (25 KO)" as "12-1" and "36-2-1", as ESPN writes them. */
function record(raw: string | undefined): string | null {
  const m = /^(\d+)[–-](\d+)(?:[–-](\d+))?/.exec(plain(raw ?? '').replace(/\s*([–-])\s*/g, '$1'))
  return m === null ? null : [m[1], m[2], m[3]].filter((it) => it !== undefined).join('-')
}

/** From the day of birth and the day of the fight, in either order, or only a number. */
function age(raw: string): number | null {
  const at = sortedBy(dates(raw), (it) => it)
  if (at.length < 2) {
    const m = /^(\d\d)\b/.exec(plain(raw))
    return m === null ? null : Number(m[1])
  }
  const born = new Date(at[0]!)
  const then = new Date(at[at.length - 1]!)
  const before = then.getUTCMonth() < born.getUTCMonth() || (then.getUTCMonth() === born.getUTCMonth() && then.getUTCDate() < born.getUTCDate())
  return then.getUTCFullYear() - born.getUTCFullYear() - (before ? 1 : 0)
}

/** "5 ft 7+1/2 in", "{{height|ft=6|in=1}}" or "{{height|m=1.91}}", in cm. */
function height(raw: string): number | null {
  const m = /m *= *(\d\.\d+)/.exec(raw)
  if (m !== null) return Math.round(Number(m[1]) * 100)
  const ft = /(\d) *(?:ft|feet|′|')/.exec(raw) ?? /ft *= *(\d)/.exec(raw)
  const inch = /(\d+(?:\.\d+)?(?:\+\d\/\d|[½¼¾])?) *(?:in\b|″|")/.exec(raw) ?? /in *= *(\d+(?:\.\d+)?(?:\+\d\/\d|[½¼¾])?)/.exec(raw)
  if (ft === null && inch === null) return null
  return Math.round(((ft === null ? 0 : Number(ft[1]) * 12) + (inch === null ? 0 : number(inch[1]!))) * INCH)
}

/** In kg, to a tenth. */
function weight(raw: string): number | null {
  const m = /(\d{2,3}(?:\.\d+)?(?:\+\d\/\d|[½¼¾])?) *(?:lb|pounds|\|lb)/.exec(raw)
  return m === null ? null : Math.round(number(m[1]!) * POUND * 10) / 10
}

/** "223+1/2", "223½" and "216.6". */
function number(raw: string): number {
  const m = /^(\d+(?:\.\d+)?)(?:\+(\d)\/(\d)|([½¼¾]))?$/.exec(raw)
  if (m === null) return 0
  const part = m[2] !== undefined ? Number(m[2]) / Number(m[3]) : m[4] === '½' ? 0.5 : m[4] === '¼' ? 0.25 : m[4] === '¾' ? 0.75 : 0
  return Number(m[1]) + part
}

/** Every day named in [raw]: "December 19, 2025", "18 May 2024" and "1988|9|15". */
function dates(raw: string): number[] {
  const all: number[] = []
  const r = /([A-Za-z]{3,9}) +(\d{1,2}),? +(\d{4})|(\d{1,2}) +([A-Za-z]{3,9}),? +(\d{4})|(\d{4}) *\| *(\d{1,2}) *\| *(\d{1,2})/g
  for (let m = r.exec(raw); m !== null; m = r.exec(raw)) {
    const name = m[1] ?? m[5]
    const month = name === undefined ? Number(m[8]) - 1 : months.indexOf(name.toLowerCase())
    if (month >= 0) all.push(Date.UTC(Number(m[3] ?? m[6] ?? m[7]), month, Number(m[2] ?? m[4] ?? m[9])))
  }
  return all
}

/** "Usyk wins by 12-round split decision (115–112, 114–113, 113–114)": the judges' totals are the winner's first. */
function result(said: string, one: string, two: string): { winner: number; end: End | null; rounds: number | null; judges: Array<[number, number]> } {
  const how = said === '' ? null : inWords(said.toLowerCase())
  const by = Names.fold(said.split(/ (?:wins|won|defeat|def)/)[0] ?? '').split(' ')
  const is = (name: string) => by.indexOf(Names.fold(lastOf(name)).split(' ')[0]!) >= 0
  const winner = how === null || how === 'DRAW' || how === 'NO_CONTEST' ? 0 : is(one) ? 1 : is(two) ? 2 : 0
  const judges: Array<[number, number]> = []
  const r = /(\d{2,3}) ?[–-] ?(\d{2,3})/g
  for (let m = r.exec(said); m !== null; m = r.exec(said)) judges.push(winner === 2 ? [Number(m[2]), Number(m[1])] : [Number(m[1]), Number(m[2])])
  const length = /(\d+)[- ]round/.exec(said)
  const round = /(\d+)(?:st|nd|rd|th)[- ]round|round (\d+)/i.exec(said)
  const full = length === null ? null : Number(length[1])
  return { winner, end: how === null ? null : { how, round: round !== null ? Number(round[1] ?? round[2]) : full, clock: null }, rounds: full, judges }
}

function inWords(w: string): Ending | null {
  if (w.indexOf('draw') >= 0) return 'DRAW'
  if (w.indexOf('no contest') >= 0) return 'NO_CONTEST'
  if (w.indexOf('disqualif') >= 0) return 'DISQUALIFIED'
  if (w.indexOf('unanimous') >= 0) return 'UNANIMOUS'
  if (w.indexOf('split') >= 0) return 'SPLIT'
  if (w.indexOf('majority') >= 0) return 'MAJORITY'
  if (/\brtd\b|retire|corner/.test(w)) return 'RETIRED'
  if (/\btko\b|technical knockout/.test(w)) return 'TKO'
  if (/\bko\b|knockout/.test(w)) return 'KO'
  return /decision|points/.test(w) ? 'DECISION' : null
}

/** The short names of the table. Nobody won ("vs."): then a decision is a draw. */
function short(w: string, won: boolean): Ending | null {
  const s = w.toUpperCase().replace(/[^A-Z]/g, '')
  if (s === 'NC') return 'NO_CONTEST'
  if (!won) return ['D', 'DRAW', 'UD', 'MD', 'SD', 'PTS', 'TD'].indexOf(s) >= 0 ? 'DRAW' : null
  return s === 'KO' ? 'KO' : s === 'TKO' ? 'TKO' : s === 'RTD' ? 'RETIRED' : s === 'DQ' ? 'DISQUALIFIED'
    : s === 'UD' ? 'UNANIMOUS' : s === 'MD' ? 'MAJORITY' : s === 'SD' ? 'SPLIT' : s === 'PTS' || s === 'TD' ? 'DECISION' : null
}

/* The page. */

function clean(text: string): string {
  return text.replace(/<!--[\s\S]*?-->/g, '').replace(/<ref[^>]*\/>/g, '').replace(/<ref[^>]*>[\s\S]*?<\/ref>/g, '').replace(/&nbsp;/g, ' ').replace(/&ndash;/g, '–')
}

/** [text] cut at every [at] that is not inside a link or a template. */
function cut(text: string, at: string): string[] {
  const all: string[] = []
  let depth = 0
  let from = 0
  for (let i = 0; i < text.length; i++) {
    const two = text.substr(i, 2)
    if (two === '[[' || two === '{{') { depth++; i++ }
    else if (two === ']]' || two === '}}') { depth--; i++ }
    else if (depth === 0 && text.substr(i, at.length) === at) { all.push(text.slice(from, i)); i += at.length - 1; from = i + 1 }
  }
  all.push(text.slice(from))
  return all
}

function infobox(text: string): Map<string, string> | null {
  const from = text.search(/\{\{ *infobox *boxing *match/i)
  if (from < 0) return null
  let depth = 0
  let end = from
  do {
    const two = text.substr(end, 2)
    if (two === '{{') { depth++; end += 2 }
    else if (two === '}}') { depth--; end += 2 }
    else end++
  } while (depth > 0 && end < text.length)
  // Cut off halfway, as by a page that is being changed: nothing to rely on.
  if (depth > 0) return null
  const all = new Map<string, string>()
  cut(text.slice(from + 2, end - 2), '|').forEach((it) => {
    const is = it.indexOf('=')
    if (is > 0) all.set(it.slice(0, is).trim().toLowerCase(), it.slice(is + 1).trim())
  })
  return all
}

/** The words as a reader sees them, a line break as one. */
function plain(raw: string): string {
  let s = raw.replace(/<br *\/?>/gi, '\n').replace(/<[^>]*>/g, '').replace(/\{\{ *(?:abbr|nowrap|small) *\|([^|{}]*)(?:\|[^{}]*)?\}\}/gi, '$1')
  while (/\{\{[^{}]*\}\}/.test(s)) s = s.replace(/\{\{[^{}]*\}\}/g, '')
  s = s.replace(/\[\[(?:[^\[\]|]*\|)?([^\[\]]*)\]\]/g, '$1').replace(/'{2,}/g, '')
  return s.split('\n').map((it) => it.replace(/\s+/g, ' ').trim()).filter((it) => it !== '').join('\n')
}

/** Every table that has fights in it, the main event first as on the page. */
function tables(text: string): Row[][] {
  return text.split(/\n\{\|/).slice(1).map((it) => mapNotNull(it.split(/\n\|\}/)[0]!.split(/\n\|-[^\n]*/), row)).filter((it) => it.length > 0)
}

function row(lines: string): Row | null {
  const cells: string[] = []
  ;('\n' + lines).split(/\n\|/).slice(1).forEach((line) => cut(line, '||').forEach((raw) => {
    // 'align="center" |KO': what is before the bar is how it looks.
    const parts = cut(raw, '|')
    cells.push(plain(parts.length > 1 && /=/.test(parts[0]!) ? parts.slice(1).join('|') : raw))
  }))
  const at = cells.findIndex((it) => /^(def|vs|d|v)\.?$/i.test(it))
  if (at < 1) return null
  const name = (s: string) => s.replace(/\n/g, ' ').replace(/ *\((?:c|ic|[a-z]{1,3}|[^)]*champion[^)]*)\)/gi, '').trim()
  const before = cells.slice(0, at).filter((it) => it !== '')
  const after = cells.slice(at + 1)
  const two = after.findIndex((it) => it !== '')
  if (before.length === 0 || two < 0) return null
  const won = /^d/i.test(cells[at]!)
  const rest = after.slice(two + 1)
  const method = rest.findIndex((it) => short(it, won) !== null)
  const how = method < 0 ? null : short(rest[method]!, won)
  const later = rest.slice(method + 1)
  const round = mapNotNull(later, (it) => /^(\d{1,2})(?: *(?:\/|\() *(\d{1,2})\)?)?$/.exec(it))[0] ?? null
  const clock = later.find((it) => /^\d{1,2}:\d\d$/.test(it)) ?? null
  const n = round === null ? null : Number(round[1])
  const points = how !== null && ['UNANIMOUS', 'MAJORITY', 'SPLIT', 'DECISION', 'DRAW'].indexOf(how) >= 0
  return {
    group: before.length > 1 ? before[0]! : null, a: name(before[before.length - 1]!), b: name(after[two]!), won: won && how !== null,
    end: how === null ? null : { how, round: n, clock: clock === null ? null : clock.replace(/^0(?=\d:)/, '') },
    rounds: round !== null && round[2] !== undefined ? Number(round[2]) : how === null || points ? n : null,
  }
}
