import { KEnum } from '../../core/Kt'
import { groupBy, mapNotNull, sortedByDescending, sortedWith, sumOf } from '../../kit/collections'
import type { OnCard } from './Fight'
import { EventState, Sport, SportEvent, SportKind } from './Model'

export type StageName = 'QUALIFYING' | 'ROUND' | 'QUARTER_FINAL' | 'SEMI_FINAL' | 'FINAL' | 'CARD'

/** How far a tournament is. [ROUND] has a number with it, [CARD] is a fight night's: no rounds there. */
export class Stage extends KEnum<StageName> {
  static readonly entries: Stage[] = []
  private constructor(name: StageName) {
    super(name, Stage.entries.length)
    Stage.entries.push(this)
  }
  static readonly QUALIFYING = new Stage('QUALIFYING')
  static readonly ROUND = new Stage('ROUND')
  static readonly QUARTER_FINAL = new Stage('QUARTER_FINAL')
  static readonly SEMI_FINAL = new Stage('SEMI_FINAL')
  static readonly FINAL = new Stage('FINAL')
  static readonly CARD = new Stage('CARD')
}

/**
 * One of the two in a [Bout]: a darts or tennis player, a fighter. [country] is a name ("Netherlands") and [flag]
 * its picture, both null for darts. [average] is a darts player's three-dart average in this match, [record] a
 * fighter's wins, losses and draws ("19-6-0"). [score] is in sets; [parts] the legs or games in each of them.
 * [seed] is a darts player's place in the seeding, null for who has none. [tiebreaks] has the points a tennis player
 * made in the tiebreak of each of [parts], null for a set without one.
 */
export class Side {
  constructor(
    readonly name: string,
    readonly shortName: string = name,
    readonly country: string | null = null,
    readonly flag: string | null = null,
    readonly average: number | null = null,
    readonly record: string | null = null,
    readonly score: number | null = null,
    readonly parts: number[] = [],
    readonly winner: boolean = false,
    readonly seed: number | null = null,
    readonly tiebreaks: Array<number | null> = [],
  ) {}

  /** The surname, for where there is little room: "van Gerwen", "Oliveira". */
  get last(): string {
    const w = this.name.split(' ')
    let at = -1
    for (let i = 0; i < w.length && at < 0; i++) {
      const c = w[i]!.charAt(0)
      if (c !== c.toUpperCase()) at = i
    }
    // "Mayweather Jr." keeps the name it belongs to.
    const end = w.length > 2 && /^(jr|sr|ii|iii)\.?$/i.test(w[w.length - 1]!) ? 2 : 1
    return w.slice(at > 0 ? at : w.length - end).join(' ')
  }
}

/**
 * One match of a tournament or one fight of a night. A side is null as long as nobody knows who it will be.
 * [group] tells two draws apart, or is a fight's weight class ("Women's Singles", "Featherweight"); [court] is where,
 * and [card] what only a fight has.
 */
export class Bout {
  constructor(
    readonly id: string,
    readonly stage: Stage,
    readonly round: number,
    readonly start: number,
    readonly state: EventState,
    readonly one: Side | null,
    readonly two: Side | null,
    readonly group: string | null = null,
    readonly court: string | null = null,
    readonly card: OnCard | null = null,
  ) {}

  get sides(): Side[] {
    return [this.one, this.two].filter((it): it is Side => it !== null)
  }
}

/** How long after its estimated end a session can still be on: a match nobody filled in the end of doesn't stay all night. */
const OVERRUN = 3 * 3_600_000

/** What is played one after another with one ticket: an evening of darts, a day of tennis, a fight night. */
export class Session {
  constructor(readonly start: number, readonly end: number, readonly bouts: Bout[]) {}

  /** [end] is an estimate: begun and not all played yet is still going on, however long the matches take. */
  state(now: number): EventState {
    const begun = this.bouts.some((it) => it.state !== EventState.PRE)
    if (now < this.start && !begun) return EventState.PRE
    if (this.bouts.length > 0 && this.bouts.every((it) => it.state === EventState.DONE)) return EventState.DONE
    return now < this.end || (now < this.end + OVERRUN && begun) ? EventState.LIVE : EventState.DONE
  }
}

/** A player's tournament so far: the matches they [won] and their average over all of them. */
export class PlayerForm {
  constructor(readonly name: string, readonly played: number, readonly won: number, readonly average: number) {}
}

/** A match in a [Run]: [own] is the player's side of it. */
export interface Played { readonly bout: Bout; readonly own: Side; readonly other: Side }

/**
 * A player's way through the tournament: the matches they finished, first to last, each with their side of it and the
 * other's. [average] is over the matches that have one; [legs] is null when the legs of a match are not known.
 */
export class Run {
  constructor(readonly name: string, readonly played: Played[]) {}

  get average(): number | null {
    const all = mapNotNull(this.played, (it) => it.own.average)
    return all.length === 0 ? null : sumOf(all, (it) => it) / all.length
  }

  get sets(): [number, number] {
    return [sumOf(this.played, (it) => it.own.score ?? 0), sumOf(this.played, (it) => it.other.score ?? 0)]
  }

  get legs(): [number, number] | null {
    if (this.played.length === 0 || this.played.some((it) => it.own.parts.length === 0)) return null
    const of = (s: Side) => sumOf(s.parts, (it) => it)
    return [sumOf(this.played, (it) => of(it.own)), sumOf(this.played, (it) => of(it.other))]
  }
}

/** What Wikipedia calls them, to tell one from another with the same name. */
export type Trade = 'darts player' | 'boxer'

/** A photo that is free to use, for who names [by] and its [licence] with it. */
export interface Face { readonly url: string; readonly by: string; readonly licence: string }

const later = (a: Bout, b: Bout): number => a.stage.ordinal - b.stage.ordinal || a.round - b.round

const HOUR = 3_600_000

/**
 * A darts or tennis tournament, or a fight night: one tile on the Live TV page, with everything in it. [words] are
 * what guides call it, folded; [credit] names the source where its licence asks for that and [updated] when that was
 * last changed. [bracket] has the last eight of a darts tournament in the order of the draw: four quarter-finals, two
 * semi-finals and the final. [highest] is how often a player finished a leg from 170, the most there is, and [perfect]
 * who threw a leg in nine darts.
 */
export class Tournament {
  constructor(
    readonly id: string,
    readonly name: string,
    readonly kind: SportKind,
    readonly place: string | null,
    readonly words: string[],
    readonly sessions: Session[],
    readonly credit: string | null = null,
    readonly updated: number | null = null,
    readonly bracket: Bout[] = [],
    readonly highest: ReadonlyMap<string, number> = new Map(),
    readonly perfect: ReadonlySet<string> = new Set(),
  ) {}

  /** How far [s] is: one that runs late is over at the latest when the next begins. */
  private state(s: Session, now: number): EventState {
    return now >= s.end && this.sessions.some((it) => it.start > s.start && it.start <= now) ? EventState.DONE : s.state(now)
  }

  /** The session it is about at [now]: the one that is on, else the next, else the last one. */
  session(now: number): Session | null {
    return this.sessions.find((it) => this.state(it, now) !== EventState.DONE) ?? this.sessions[this.sessions.length - 1] ?? null
  }

  /**
   * The session the tile is for: one that just ended stays for as long as its result is news, unless the next
   * has begun or is close.
   */
  private tile(now: number): Session | null {
    const next = this.sessions.find((it) => this.state(it, now) !== EventState.DONE) ?? null
    const done = this.sessions.filter((it) => this.state(it, now) === EventState.DONE)
    const last = done[done.length - 1] ?? null
    if (next === null) return last
    if (last !== null && this.state(next, now) === EventState.PRE && now - last.end < 2 * HOUR && next.start - now > 2 * HOUR) return last
    return next
  }

  event(now: number): SportEvent | null {
    const s = this.tile(now)
    if (s === null) return null
    return new SportEvent(this.id, Sport.TOURNAMENT, this.id, this.name, s.start, s.end, this.state(s, now), '', null, null, null, this)
  }

  /** What is being played, else what comes next: what the tile has room for. */
  next(now: number): Bout[] {
    const bouts = this.session(now)?.bouts ?? []
    // Darts has one stage: what comes before a match that has begun is over, also without its result.
    let begun = 0
    if (this.kind === SportKind.DARTS) bouts.forEach((it, i) => { if (it.state !== EventState.PRE) begun = i + 1 })
    return bouts.filter((it) => it.state === EventState.LIVE).concat(bouts.slice(begun).filter((it) => it.state === EventState.PRE && it.sides.length === 2))
  }

  /** The match to name on the tile: a night's main event, else what is played now or next, else the last one of a session that is over. Says nothing about a result. */
  featured(now: number): Bout | null {
    const s = this.tile(now)
    if (s === null) return null
    if (this.kind === SportKind.FIGHTING) return s.bouts[s.bouts.length - 1] ?? null
    if (this.state(s, now) === EventState.DONE) {
      const both = s.bouts.filter((it) => it.sides.length === 2)
      return both[both.length - 1] ?? null
    }
    return this.next(now)[0] ?? null
  }

  /** What is played right before [b] on the same stage, so that [b] starts when it ends and not at the session's time. Darts has one stage; elsewhere null. */
  before(b: Bout): Bout | null {
    if (this.kind !== SportKind.DARTS) return null
    const bouts = this.sessions.find((s) => s.bouts.some((it) => it.id === b.id))?.bouts ?? []
    return bouts[bouts.findIndex((it) => it.id === b.id) - 1] ?? null
  }

  /** Who meets in [featured], by their surnames: "Smith – Bunting". */
  pair(now: number): string | null {
    const b = this.featured(now)
    return b !== null && b.one !== null && b.two !== null ? `${b.one.last} – ${b.two.last}` : null
  }

  private get bouts(): Bout[] {
    const all: Bout[] = []
    this.sessions.forEach((s) => all.push(...s.bouts))
    return all
  }

  /** What [name] played up to and with [until], or everything so far. */
  run(name: string, until: Bout | null = null): Run {
    const all = sortedWith(this.bouts.filter((b) => b.state === EventState.DONE && b.sides.length === 2 && b.sides.some((it) => it.name === name)), later)
      .map((b): Played => (b.one!.name === name ? { bout: b, own: b.one!, other: b.two! } : { bout: b, own: b.two!, other: b.one! }))
    return new Run(name, until === null ? all : all.filter((it) => later(it.bout, until) <= 0))
  }

  /**
   * The match a panel about [s] opens with: what is played now, else what comes next in it, else the last that was
   * played in it. Only then one of another session. Always with both players known.
   */
  opening(s: Session | null): Bout | null {
    const bouts = s?.bouts ?? []
    let begun = 0
    bouts.forEach((it, i) => { if (it.state !== EventState.PRE) begun = i + 1 })
    const two = (b: Bout) => b.sides.length === 2
    const last = (all: Bout[]) => all.filter((it) => it.state === EventState.DONE && two(it)).pop()
    const all = this.bouts
    return bouts.find((it) => it.state === EventState.LIVE && two(it)) ?? bouts.slice(begun).find(two) ?? last(bouts)
      ?? all.find((it) => it.state === EventState.PRE && it.start > (s?.start ?? 0) && two(it)) ?? last(all) ?? null
  }

  /** False for a night only the guide knows: channels and a time, no card and no results. */
  get known(): boolean {
    return this.averages.length > 0 || this.sessions.some((it) => it.bouts.length > 0)
  }

  /** The players by their average, best first: those still in it and those who are out alike. */
  get averages(): PlayerForm[] {
    const sides: Side[] = []
    this.sessions.forEach((s) => s.bouts.forEach((b) => {
      if (b.state === EventState.DONE) b.sides.forEach((it) => { if (it.average !== null) sides.push(it) })
    }))
    const forms = Array.from(groupBy(sides, (it) => it.name)).map(([name, all]) =>
      new PlayerForm(name, all.length, all.filter((it) => it.winner).length, all.reduce((sum, it) => sum + it.average!, 0) / all.length))
    return sortedByDescending(forms, (it) => it.average)
  }

  /** The rounds that have matches, first to last, each with its matches in the order they are played. */
  get rounds(): Array<[[Stage, number], Bout[]]> {
    const bouts: Bout[] = []
    this.sessions.forEach((s) => bouts.push(...s.bouts))
    const groups = Array.from(groupBy(bouts, (it) => `${it.stage.ordinal}/${it.round}`).values())
      .map((list): [[Stage, number], Bout[]] => [[list[0]!.stage, list[0]!.round], list])
    return sortedWith(groups, (a, b) => a[0][0].ordinal - b[0][0].ordinal || a[0][1] - b[0][1])
  }
}
