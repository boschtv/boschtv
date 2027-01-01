import { groupBy, sortedWith } from '../../kit/collections'
import { LineUp, MatchStats, MomentKind, Shot, ShotEnd, type Moment } from './Model'

export enum Pattern { PLAIN = 'PLAIN', STRIPES = 'STRIPES', HALVES = 'HALVES', BAND = 'BAND', HOOPS = 'HOOPS', SLEEVES = 'SLEEVES', SASH = 'SASH' }

export interface Shooter { name: string; home: boolean; shots: number; goals: number }

/** The home shirts everybody knows, by ESPN's number of the club. The colours are those of the day. */
const patterns: Record<string, Pattern> = {}
const known: Array<[string, Pattern]> = [
  // Newcastle, Brighton, Brentford, Sunderland, Bournemouth, Crystal Palace
  ['361 331 337 366 349 384 ' +
    // Real Sociedad, Barcelona, Atletico, Alaves, Espanyol, Deportivo, Levante, Athletic, Malaga, Betis
    '89 83 1068 96 88 90 1538 93 99 244 ' +
    // Inter, Juventus, Milan, Atalanta, Udinese, Bologna, Lecce; Porto; Trabzonspor, Fenerbahce
    '110 111 103 105 118 107 113 437 997 436 ' +
    // PSV, Jong PSV, Willem II, Sparta, ADO, Heracles, FC Eindhoven
    '148 9983 156 151 2726 3708 3732', Pattern.STRIPES],
  // Feyenoord, Genoa, Galatasaray
  ['142 3263 432', Pattern.HALVES],
  // Ajax, Jong Ajax, Paris
  ['139 10597 160', Pattern.BAND],
  // Sporting, De Graafschap
  ['2250 144', Pattern.HOOPS],
  // Arsenal, Aston Villa, Braga
  ['359 362 2994', Pattern.SLEEVES],
  // Rayo Vallecano
  ['101', Pattern.SASH],
]
known.forEach(([ids, p]) => ids.split(' ').forEach((it) => { patterns[it] = p }))

function clean(hex: string | null): string | null {
  const h = (hex ?? '').replace('#', '').toLowerCase()
  return /^[0-9a-f]{6}$/.test(h) ? '#' + h : null
}

function parts(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** How light a colour looks, 0 to 1. */
function light(hex: string): number {
  const [r, g, b] = parts(hex)
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255
}

/** A shirt: [main] and, for what is drawn on it, [second]; [edge] for the collar and the sleeves. All "#rrggbb". */
export class Shirt {
  constructor(readonly pattern: Pattern, readonly main: string, readonly second: string, readonly edge: string) {}

  /** Whether a number on it is dark: on a light shirt. */
  get darkNumber(): boolean {
    return light(this.main) > 0.55 &&
      (this.pattern === Pattern.PLAIN || this.pattern === Pattern.SLEEVES || light(this.second) > 0.55 || this.pattern === Pattern.HALVES)
  }
}

/** The minute of "45'+3'" without what was added to it: 45. Null when there is none. */
function minute(text: string): number | null {
  const found = /\d+/.exec(text)
  return found === null ? null : parseInt(found[0], 10)
}

/** Which five minutes [text] falls in, from 0: 5' is the last of the first, and added time stays with its half. */
function slot(text: string): number | null {
  const n = minute(text)
  return n === null ? null : Math.floor((Math.max(n, 1) - 1) / 5)
}

/** How many fives a match has: eighteen, and six more once there is extra time. */
function slots(stats: MatchStats): number {
  const late = (it: { minute: string }): boolean => (minute(it.minute) ?? 0) > 90
  return stats.shots.some(late) || stats.moments.some(late) ? 24 : 18
}

/** A goal or a card over the five-minute bars: [x] from the left, and the words beside it where there is room for them. */
export interface Mark { x: number; moment: Moment; label: string | null; /** The words stand to its left. */ before: boolean }

/** What the panel of a football match works out from the shots and the shirts. Pure rules, the same in both apps. */
export const Football = {
  minute,
  slot,
  slots,
  light,

  /** The shots of one side in every five minutes. */
  perSlot(stats: MatchStats, home: boolean): number[] {
    const out: number[] = []
    for (let i = 0; i < slots(stats); i++) out.push(0)
    stats.shots.forEach((it) => {
      const at = slot(it.minute)
      if (it.home === home && at !== null && at < out.length) out[at] = out[at]! + 1
    })
    return out
  },

  /** Where the goals and cards of one side stand on a chart [width] wide. None covers another; a goal goes before a card. */
  marks(stats: MatchStats, home: boolean, width: number): Mark[] {
    const total = slots(stats) * 5
    const mine = stats.moments.filter((it) => it.home === home && minute(it.minute) !== null)
    const taken: number[] = []
    const place = (m: Moment, apart: number): number => {
      let x = Math.min(Math.max(((Math.min(Math.max(minute(m.minute)!, 1), total) - 0.5) / total) * width, 7), width - 7)
      while (taken.some((it) => Math.abs(it - x) < apart) && x + apart <= width - 4) x += apart
      taken.push(x)
      return x
    }
    const at = (m: Moment, apart: number): Mark => ({ x: place(m, apart), moment: m, label: null, before: false })
    const goals = mine.filter((it) => it.kind === MomentKind.GOAL).map((it) => at(it, 15))
    const cards = mine.filter((it) => it.kind !== MomentKind.GOAL).map((it) => at(it, 12))
    let end = 0 // how far the words so far reach
    const named = sortedWith(goals, (a, b) => a.x - b.x).map((g) => {
      const label = [g.moment.player, g.moment.minute].filter((it) => it.trim() !== '').join(' ')
      const long = label.length * 6.2
      const lower = taken.filter((it) => it < g.x)
      const higher = taken.filter((it) => it > g.x)
      const before = Math.max(end, lower.length > 0 ? Math.max(...lower) + 8 : 0)
      const after = higher.length > 0 ? Math.min(...higher) - 8 : width
      if (label === '') return g
      if (g.x + 11 + long <= after) {
        end = g.x + 11 + long + 6
        return { ...g, label }
      }
      return g.x - 11 - long >= before ? { ...g, label, before: true } : g
    })
    return named.concat(cards)
  },

  /** Who shot most, at most [n] of them and only from two shots; who scored goes first among equals. */
  shooters(stats: MatchStats, n: number = 3): Shooter[] {
    const all: Shooter[] = []
    groupBy(stats.shots.filter((it) => it.player.trim() !== ''), (it: Shot) => it.player + (it.home ? '|h' : '|a')).forEach((mine) => {
      all.push({ name: mine[0]!.player, home: mine[0]!.home, shots: mine.length, goals: mine.filter((it) => it.end === ShotEnd.GOAL).length })
    })
    return sortedWith(all.filter((it) => it.shots > 1), (a, b) => b.shots - a.shots || b.goals - a.goals).slice(0, n)
  },

  shirt(l: LineUp): Shirt {
    const main = clean(l.color) ?? '#ffffff'
    const trim = clean(l.trim)
    const second = trim === main ? null : trim
    const pattern = (l.homeKit && second !== null ? patterns[l.teamId] : undefined) ?? Pattern.PLAIN
    const edge = second ?? (light(main) > 0.55 ? '#1c2340' : '#ffffff')
    // A white shirt with a band, whichever of the two ESPN names first.
    return pattern === Pattern.BAND && second !== null && light(second) > 0.9
      ? new Shirt(pattern, second, main, main)
      : new Shirt(pattern, main, second ?? main, edge)
  },

  /** The keeper's: always another colour than the rest wears. ESPN doesn't say which. */
  keeper(field: Shirt): Shirt {
    const [r, g, b] = parts(field.main)
    const c = r > 150 && g > 130 && b < 120 ? '#f08a3c' : '#f2d14b'
    return new Shirt(Pattern.PLAIN, c, c, '#1c2340')
  },
}
