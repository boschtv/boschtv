/**
 * Fight nights are the one kind of sport with an official poster: TMDB lists them as films. How a guide's
 * title ("UFC 325", "Boksen: Fury - Joshua", "WWE Survivor Series") finds the right one. Pure rules, the
 * same in both apps (FightNight.kt). Strict on purpose: another night's poster is worse than none.
 */
import { GuideGenre } from '../../core/GuideGenre'
import type { Airing } from '../db/Entities'
import { SportKind } from './Model'
import { Names } from './Names'
import { SportTile } from './SportTile'

const DAY = 86_400_000
const numbered = /(^| )((ufc fight night|ufc|glory|pfl|bellator|ksw|cage warriors) [0-9]{1,4})( |$)/
const versus = / +(vs\.?|v\.?|tegen|gegen|contre|contra|-|–) +/i
/** A programme around the night, not the night. */
const around = /(^| )(countdown|kickoff|pre show|post show|weigh in|press conference)( |$)/

/** What to ask TMDB, and the year when the title alone names a night of every year. */
export interface Ask {
  readonly query: string
  readonly year: number | null
}

function number(title: string): string | null {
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

export const FightNight = {
  isOne(a: Airing): boolean {
    return GuideGenre.any(a.genres, GuideGenre.SPORT) && !GuideGenre.any(a.genres, GuideGenre.FILM) &&
      SportTile.kindOf((a.categories ?? '').split('|'), a.title, a.subtitle) === SportKind.FIGHTING
  },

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
