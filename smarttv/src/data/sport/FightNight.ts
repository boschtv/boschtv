/**
 * Fight nights are the one kind of sport with an official poster: TMDB lists them as films. How a guide's
 * title ("UFC 325", "Boksen: Fury - Joshua", "WWE Survivor Series") finds the right one. Pure rules, the
 * same in both apps (FightNight.kt). Strict on purpose: another night's poster is worse than none.
 */
import { GuideGenre } from '../../core/GuideGenre'
import { trim } from '../../core/Kt'
import { minByOrNull, sortedBy } from '../../kit/collections'
import { substringAfter } from '../../kit/strings'
import type { Airing } from '../db/Entities'
import type { GuideItem } from './MatchFinder'
import { SportKind } from './Model'
import { Names } from './Names'
import { SportTile } from './SportTile'
import { Session, Tournament } from './Tournament'

const DAY = 86_400_000
const numbered = /(^| )((ufc fight night|ufc|glory|pfl|bellator|ksw|cage warriors) [0-9]{1,4})( |$)/
const versus = / +(vs\.?|v\.?|tegen|gegen|contre|contra|-|–) +/i
/** A programme around the night, not the night. */
const around = /(^| )(countdown|kickoff|pre show|post show|weigh in|press conference)( |$)/

const ufc = /(^| )ufc( |$)/

/** What to ask TMDB, and the year when the title alone names a night of every year. */
export interface Ask {
  readonly query: string
  readonly year: number | null
}

function number(title: string): string | null {
  if (!/[0-9]/.test(title)) return null
  const m = numbered.exec(Names.fold(title))
  return m !== null ? m[2]! : null
}

function last(name: string): string | null {
  const words = Names.fold(name).split(' ').filter((it) => it.length > 2 && it !== 'iii' && !/^[0-9]/.test(it))
  return words.length > 0 ? words[words.length - 1]! : null
}

/** The last names on both sides of "vs": "Boksen: Tyson Fury - Anthony Joshua 2 (herhaling)" is fury, joshua. */
function fighters(title: string): [string, string] | null {
  const at = versus.exec(title)
  if (at === null) return null
  const before = title.slice(0, at.index)
  const one = last(before.slice(before.lastIndexOf(':') + 1))
  const other = last(title.slice(at.index + at[0].length).split(/[:(,|/]/)[0]!)
  return one !== null && other !== null ? [one, other] : null
}

function daysFrom(released: string | null, start: number): number | null {
  if (released === null || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(released)) return null
  const at = Date.parse(released + 'T00:00:00Z')
  return isNaN(at) ? null : at / DAY - Math.floor(start / DAY)
}

function fits(title: string, official: string, days: number | null): boolean {
  const name = Names.fold(official)
  if (around.test(name)) return false
  const n = number(title)
  if (n !== null) return (name + ' ').indexOf(n + ' ') === 0
  const words = name.split(' ')
  const two = fighters(title)
  if (two !== null) return words.indexOf('vs') >= 0 && words.indexOf(two[0]) >= 0 && words.indexOf(two[1]) >= 0
  // Only a name: the night has to be of this week as well.
  return days !== null && Math.abs(days) <= 7 && Names.fold(title).split(' ').every((it) => words.indexOf(it) >= 0)
}

/** The last names of the two the night is named after, folded. */
function mainEvent(t: Tournament): [string, string] | null {
  return fighters(t.name)
}

/** An event channel says what it shows in its whole name: "BOXING PPV 1 | FURY VS JOSHUA". */
function kindOf(item: GuideItem): SportKind | null {
  return SportTile.kindOf(item.category === null ? [] : [item.category], item.eventChannel ? item.channelName : item.title, item.subtitle)
}

/** The same night whoever writes it: "ufc 335", or the two last names in the order of the alphabet. */
function key(title: string): string | null {
  const n = number(title)
  if (n !== null) return n
  const two = fighters(title)
  if (two === null) return null
  return two[0] < two[1] ? `${two[0]} ${two[1]}` : `${two[1]} ${two[0]}`
}

export const FightNight = {
  isOne(a: Airing): boolean {
    return GuideGenre.any(a.genres, GuideGenre.SPORT) && !GuideGenre.any(a.genres, GuideGenre.FILM) &&
      SportTile.kindOf((a.categories ?? '').split('|'), a.title, a.subtitle) === SportKind.FIGHTING
  },

  /** Whether a programme called [title] is the UFC night [t]: its number, its main event, or only "UFC" at that time. */
  shows(t: Tournament, title: string): boolean {
    const name = Names.fold(title)
    if (t.id.indexOf('fight.') === 0) return key(title) === t.words[0]
    if (!ufc.test(name)) {
      const two = mainEvent(t)
      const padded = ` ${name} `
      return two !== null && name.indexOf(' vs ') >= 0 && padded.indexOf(` ${two[0]} `) >= 0 && padded.indexOf(` ${two[1]} `) >= 0
    }
    const n = number(title)
    const no = n !== null && n.indexOf('ufc ') === 0 && n.indexOf('ufc fight night') !== 0 ? n : null
    return no === null || no === t.words[0]
  },

  /** What [nights] looks at, by itself: for a guide too long to go through in one go. */
  maybe(it: GuideItem, taken: Tournament[], now: number): boolean {
    // The two names or the number first: few programmes have them, and which sport it is takes longer to find out.
    return it.stop - it.start >= 60 * 60_000 && it.stop > now - 2 * 3_600_000 && key(it.title) !== null && !around.test(Names.fold(it.title)) &&
      (kindOf(it) ?? SportKind.FIGHTING) === SportKind.FIGHTING && !taken.some((t) => FightNight.shows(t, it.title))
  },

  /**
   * The fight nights of the guide itself, for what no scoreboard has (boxing, kickboxing, wrestling): one night per
   * pair of names or number, with every channel that has it. Two channels at the same time, or a pay-per-view
   * channel, tell a real night from an old fight shown again. One of them has to say it is a fight: a pay-per-view
   * channel often gives only the two names. [taken]: the UFC nights, which have a tile already.
   */
  nights(guide: GuideItem[], taken: Tournament[], now: number): Tournament[] {
    const fights = guide.filter((it) => FightNight.maybe(it, taken, now))
    const grouped = new Map<string, GuideItem[]>()
    fights.forEach((item) => {
      const k = key(item.title)
      if (k === null) return
      const list = grouped.get(k)
      if (list === undefined) grouped.set(k, [item])
      else list.push(item)
    })
    const near = (a: GuideItem, b: GuideItem): boolean => Math.abs(a.start - b.start) <= 90 * 60_000
    const out: Tournament[] = []
    grouped.forEach((items, k) => {
      if (!items.some((it) => kindOf(it) === SportKind.FIGHTING)) return
      const first = sortedBy(items, (it) => it.start).find((a) => a.eventChannel || items.some((it) => it.channelKey !== a.channelKey && near(it, a)))
      if (first === undefined) return
      // As the guide writes it, when it has the night: channel names are all capitals.
      const named = minByOrNull(items.filter((it) => !it.eventChannel && near(it, first)), (it) => it.start) ?? first
      const title = trim(substringAfter(named.title, ': ', named.title))
      const end = Math.max(...items.filter((it) => it.start < first.stop).map((it) => it.stop))
      out.push(new Tournament(`fight.${k}`, title, SportKind.FIGHTING, null, [k], [new Session(first.start, end, [])]))
    })
    return out
  },

  key,

  ask(title: string, start: number): Ask | null {
    const n = number(title)
    if (n !== null) return { query: n, year: null }
    const two = fighters(title)
    if (two !== null) return { query: two[0] + ' ' + two[1], year: null }
    const name = Names.fold(title)
    return name.indexOf(' ') >= 0 ? { query: name, year: new Date(start).getUTCFullYear() } : null
  },

  /** The place in [found] (official title, "2026-01-31") of the night the guide means, the nearest in time first; -1 when none is. */
  pick(title: string, start: number, found: ReadonlyArray<readonly [string, string | null]>): number {
    let best = -1
    let far = Infinity
    found.forEach(([official, released], i) => {
      const days = daysFrom(released, start)
      const d = Math.abs(days ?? 100_000)
      if (d < far && fits(title, official, days)) {
        best = i
        far = d
      }
    })
    return best
  },
}
