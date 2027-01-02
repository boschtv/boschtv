/** data/sport/Fight.kt: what is known about one fight, the same for the UFC (ESPN) and boxing (Wikipedia). */
import type { JsonObj } from '../../core/Json'
import { asObj } from '../../core/Json'
import { toDoubleOrNull } from '../../core/Kt'
import { mapNotNull } from '../../kit/collections'

/** How a fight ended. [STOPPED] is what ESPN gives for both kinds of knockout. */
export type Ending =
  | 'KO' | 'TKO' | 'STOPPED' | 'DOCTOR' | 'SUBMISSION' | 'RETIRED' | 'DISQUALIFIED'
  | 'UNANIMOUS' | 'MAJORITY' | 'SPLIT' | 'DECISION' | 'DRAW' | 'NO_CONTEST'

export type Stance = 'ORTHODOX' | 'SOUTHPAW' | 'SWITCH'

/**
 * What the list of fights itself tells about one: [rounds] it is made for, the [judges]' totals for both, and ESPN's
 * numbers of the [fighters]. Boxing has the [ending] here too; for the UFC that is asked for per fight.
 */
export interface OnCard {
  readonly rounds: number | null
  readonly judges: ReadonlyArray<readonly [number, number]>
  readonly fighters: readonly [string, string] | null
  readonly ending: End | null
}

/** [round] and [clock] ("2:31") are when it ended, or how far it is now when [how] is null. */
export interface End { readonly how: Ending | null; readonly round: number | null; readonly clock: string | null }

/** Of one of the two: [height] and [reach] in cm, [weight] in kg. [photo] is a cut-out without a background. */
export interface Fighter {
  readonly nickname: string | null
  readonly record: string | null
  readonly age: number | null
  readonly height: number | null
  readonly reach: number | null
  readonly weight: number | null
  readonly stance: Stance | null
  readonly photo: string | null
}

/** Landed and thrown. */
export type Tries = readonly [number, number]

/** What one of the two did in the fight. [control] is in seconds: how long they held the other down. */
export interface FightNumbers {
  readonly knockdowns: number
  readonly strikes: Tries
  readonly head: number
  readonly body: number
  readonly leg: number
  readonly takedowns: Tries
  readonly submissions: number
  readonly control: number
}

/** [titles] are the belts it is for. */
export interface Fight {
  readonly one: Fighter | null
  readonly two: Fighter | null
  readonly end: End | null
  readonly numbers: readonly [FightNumbers, FightNumbers] | null
  readonly titles: string[]
}

const INCH = 2.54
const POUND = 0.45359237

/** ESPN's own pages about one fight of the UFC. */
export const UfcParser = {
  end(root: JsonObj): End | null {
    const state = root.obj('type')?.str('state') ?? null
    if (state === null || state === 'pre') return null
    const round = root.int('period')
    const clock = root.str('displayClock')
    const how = state === 'post' ? ending(root.obj('result')?.str('name') ?? '') : null
    return { how, round: round !== null && round > 0 ? round : null, clock }
  },

  fighter(root: JsonObj): Fighter {
    const cm = (v: number | null) => (v !== null && v > 0 ? Math.round(v * INCH) : null)
    const kg = root.double('weight')
    const age = root.int('age')
    return {
      nickname: root.str('nickname'),
      record: null,
      age: age !== null && age > 0 ? age : null,
      height: cm(root.double('height')),
      reach: cm(root.double('reach')),
      weight: kg !== null && kg > 0 ? Math.round(kg * POUND * 10) / 10 : null,
      stance: stance(root.obj('stance')?.str('text') ?? ''),
      photo: root.obj('headshot')?.str('href') ?? null,
    }
  },

  /** Null as long as nobody counts. */
  numbers(root: JsonObj): FightNumbers | null {
    const all = new Map<string, string>()
    mapNotNull(root.obj('splits')?.list('categories') ?? [], asObj).forEach((c) => {
      mapNotNull(c.list('stats'), asObj).forEach((s) => {
        const name = s.str('name')
        if (name !== null) all.set(name, s.str('displayValue') ?? '')
      })
    })
    if (!all.has('sigStrikesLanded')) return null
    const n = (key: string): number => Math.round(toDoubleOrNull(all.get(key) ?? '') ?? 0)
    const on = (part: string): number => n(`sigDistance${part}StrikesLanded`) + n(`sigClinch${part}StrikesLanded`) + n(`sigGround${part}StrikesLanded`)
    const time = /^(\d+):(\d\d)$/.exec(all.get('timeInControl') ?? '')
    return {
      knockdowns: n('knockDowns'),
      strikes: [n('sigStrikesLanded'), n('sigStrikesAttempted')],
      head: on('Head'),
      body: on('Body'),
      leg: on('Leg'),
      takedowns: [n('takedownsLanded'), n('takedownsAttempted')],
      submissions: n('submissions'),
      control: time === null ? 0 : Number(time[1]) * 60 + Number(time[2]),
    }
  },
}

/** ESPN's "decision---unanimous", "kotko", "tko---doctors-stoppage". Null for one that is new to us. */
function ending(name: string): Ending | null {
  if (name.indexOf('doctor') >= 0) return 'DOCTOR'
  if (name.indexOf('kotko') === 0) return 'STOPPED'
  if (name.indexOf('tko') === 0) return 'TKO'
  if (name.indexOf('ko') === 0) return 'KO'
  if (name.indexOf('submission') === 0) return 'SUBMISSION'
  if (name.indexOf('draw') >= 0) return 'DRAW'
  if (name.indexOf('no-contest') >= 0) return 'NO_CONTEST'
  if (name.indexOf('disqualification') >= 0 || name === 'dq') return 'DISQUALIFIED'
  if (name.indexOf('decision') < 0) return null
  return name.indexOf('unanimous') >= 0 ? 'UNANIMOUS' : name.indexOf('split') >= 0 ? 'SPLIT' : name.indexOf('majority') >= 0 ? 'MAJORITY' : 'DECISION'
}

export function stance(words: string): Stance | null {
  const w = words.toLowerCase()
  return w.indexOf('southpaw') >= 0 ? 'SOUTHPAW' : w.indexOf('orthodox') >= 0 ? 'ORTHODOX' : w.indexOf('switch') >= 0 ? 'SWITCH' : null
}
