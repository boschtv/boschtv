/** data/sport/AlertChoice.kt: what an alert tells and how. */
import { MatchAlerts } from './MatchAlerts'
import { SportKind } from './Model'

/** What an alert can be about. BEFORE: a quarter of an hour before the start. */
export type AlertKind = 'BEFORE' | 'START' | 'GOALS' | 'RED_CARDS' | 'HALF_TIME' | 'END'

/** How an alert shows: a card with OK, a small line at the top, or only in the list of notifications. */
export type AlertLook = 'CARD' | 'LINE' | 'LIST'

const KINDS: readonly AlertKind[] = ['BEFORE', 'START', 'GOALS', 'RED_CARDS', 'HALF_TIME', 'END']
/** All that happens in a match. */
const HAPPENS: readonly AlertKind[] = KINDS.filter((k) => k !== 'BEFORE')
const CODES: { readonly [k in AlertKind]: string } = { BEFORE: 'b', START: 's', GOALS: 'g', RED_CARDS: 'r', HALF_TIME: 'h', END: 'e' }
const LOOKS: readonly AlertLook[] = ['CARD', 'LINE', 'LIST']

/**
 * What you want to be told of a match (or of a club you follow) and how: which moments, how it shows, and whether
 * the score is in it. Everything that happens, as a card with the score, until you choose otherwise; the reminder
 * before the start only when asked for.
 */
export class AlertChoice {
  /** In the order of [KINDS], each once. */
  readonly kinds: readonly AlertKind[]

  constructor(kinds: readonly AlertKind[] = HAPPENS, readonly look: AlertLook = 'CARD', readonly score: boolean = true) {
    this.kinds = KINDS.filter((k) => kinds.indexOf(k) >= 0)
  }

  has(kind: AlertKind): boolean {
    return this.kinds.indexOf(kind) >= 0
  }

  /** The second half of a match you left is not asked for here, so it always comes. */
  tells(c: MatchAlerts.Change): boolean {
    const kind = AlertChoice.kindOf(c)
    return kind === null || this.has(kind)
  }

  with(kind: AlertKind, on: boolean): AlertChoice {
    return new AlertChoice(on ? this.kinds.concat(kind) : this.kinds.filter((k) => k !== kind), this.look, this.score)
  }

  withLook(look: AlertLook): AlertChoice {
    return new AlertChoice(this.kinds, look, this.score)
  }

  withScore(score: boolean): AlertChoice {
    return new AlertChoice(this.kinds, this.look, score)
  }

  /** This choice for a [sport] that may not have what it is about: with nothing left to tell, all of it. */
  fitting(sport: SportKind | null): AlertChoice {
    return AlertChoice.offered(sport).some((k) => this.has(k)) ? this : new AlertChoice(HAPPENS, this.look, this.score)
  }

  code(): string {
    return [this.kinds.map((k) => CODES[k]).join(''), this.look, this.score ? '1' : '0'].join(':')
  }

  static readonly looks = LOOKS

  static kindOf(c: MatchAlerts.Change): AlertKind | null {
    const { Change } = MatchAlerts
    if (c === Change.Soon) return 'BEFORE'
    if (c === Change.KickOff) return 'START'
    if (c instanceof Change.Scored) return 'GOALS'
    if (c instanceof Change.SentOff) return 'RED_CARDS'
    if (c === Change.HalfTime) return 'HALF_TIME'
    if (c === Change.FullTime || c instanceof Change.Finished) return 'END'
    return null
  }

  /** What there is to tell in a sport. A basket every half minute is no news: of those only the start and the end. */
  static offered(sport: SportKind | null): readonly AlertKind[] {
    return sport === null || sport === SportKind.FOOTBALL ? KINDS : ['BEFORE', 'START', 'END']
  }

  /**
   * What [choices] together make of [c]: null when none of them wants it. Asked for twice (both clubs of a match):
   * the clearest look, and no score when one of them leaves it out.
   */
  static together(choices: readonly AlertChoice[], c: MatchAlerts.Change): AlertChoice | null {
    const telling = choices.filter((it) => it.tells(c))
    if (telling.length === 0) return null
    const kinds = telling.reduce<AlertKind[]>((all, it) => all.concat(it.kinds), [])
    return new AlertChoice(kinds, LOOKS[Math.min(...telling.map((it) => LOOKS.indexOf(it.look)))], telling.every((it) => it.score))
  }

  static parse(code: string): AlertChoice | null {
    const p = code.split(':')
    if (p.length !== 3 || LOOKS.indexOf(p[1] as AlertLook) < 0) return null
    return new AlertChoice(KINDS.filter((k) => p[0].indexOf(CODES[k]) >= 0), p[1] as AlertLook, p[2] !== '0')
  }

  /** The saved lines, one for each alert: its key and its choice. */
  static parseAll(saved: string): Map<string, AlertChoice> {
    const out = new Map<string, AlertChoice>()
    saved.split('\n').forEach((line) => {
      const at = line.indexOf('\t')
      if (at < 0 || line.slice(0, at).trim() === '') return
      const choice = AlertChoice.parse(line.slice(at + 1))
      if (choice !== null) out.set(line.slice(0, at), choice)
    })
    return out
  }

  static lines(all: Map<string, AlertChoice>): string {
    return Array.from(all.entries()).map(([k, v]) => `${k}\t${v.code()}`).join('\n')
  }
}
