import { sortedBy } from '../../kit/collections'
import { combineFlows, MutableStateFlow, type StateFlow } from '../../kit/flow'
import { Mutex } from '../../kit/scope'
import { isBlank, lines as linesOf, toLongOrNull } from '../../kit/strings'
import type { Prefs } from '../Prefs'
import type { Profiles } from '../Profiles'
import { EventState, Leagues, SportKind, type SportEvent, type Team } from './Model'
import { Names } from './Names'
import { SportTile } from './SportTile'

const SPORT = 'SPORT:'

/** A club or driver someone follows ([profile]). [alerts]: also told about the matches; off until switched on. */
export interface Follow {
  readonly profile: number
  readonly key: string
  readonly name: string
  readonly logo: string | null
  readonly alerts: boolean
}

export function follow(profile: number, key: string, name: string, logo: string | null = null, alerts: boolean = false): Follow {
  return { profile, key, name, logo, alerts }
}

function kindOf(e: SportEvent): SportKind {
  return Leagues.other.find((it) => it.code === e.league)?.kind ?? SportKind.FOOTBALL
}

function line(f: Follow): string {
  return [String(f.profile), f.key, f.alerts ? '1' : '0', f.logo ?? '', f.name].map((it) => it.replace(/[\t\n]/g, ' ')).join('\t')
}

/**
 * The sports, clubs and drivers a profile follows: their matches come first on the Live TV page, and with alerts on every
 * match of theirs tells you about its goals without switching it on match by match.
 */
export class Follows {
  private readonly all = new MutableStateFlow<Follow[]>([])
  private readonly lock = new Mutex()

  /** What the one watching now follows, in the order it was chosen. */
  readonly mine: StateFlow<Follow[]>

  constructor(private readonly prefs: Prefs, private readonly profiles: Profiles) {
    this.mine = combineFlows(this.all, profiles.active, (list, p) => list.filter((it) => it.profile === p?.id))
  }

  start(): Promise<void> {
    return this.lock.withLock(async () => {
      this.all.value = Follows.parse(await this.prefs.sportFollows())
    })
  }

  /** Follows it, or no longer. */
  toggle(key: string, name: string, logo: string | null): Promise<void> {
    return this.change((list, p) => list.some((it) => it.profile === p && it.key === key)
      ? list.filter((it) => !(it.profile === p && it.key === key))
      : list.concat(follow(p, key, name, logo)))
  }

  alerts(key: string, on: boolean): Promise<void> {
    return this.change((list, p) => list.map((it) => (it.profile === p && it.key === key ? { ...it, alerts: on } : it)))
  }

  private async change(f: (list: Follow[], profile: number) => Follow[]): Promise<void> {
    const p = await this.profiles.id()
    await this.lock.withLock(async () => {
      this.all.value = f(this.all.value, p)
      await this.prefs.saveSportFollows(Follows.lines(this.all.value))
    })
  }

  /** ESPN numbers the clubs per sport: 6 is another team in football than in basketball. */
  static key(kind: SportKind, team: Team): string {
    return `${kind.name}:${team.id}`
  }

  static driverKey(name: string): string {
    return `DRIVER:${Names.fold(name)}`
  }

  /** The two clubs of a match, by [key]; empty for anything else. */
  static clubs(e: SportEvent): Array<[string, Team]> {
    if (!e.teams) return []
    return [e.home!, e.away!].filter((it) => !isBlank(it.id)).map((it): [string, Team] => [Follows.key(kindOf(e), it), it])
  }

  /** Whether one of [follows] plays or drives in [e]. A driver drives in every session. */
  static concerns(e: SportEvent, follows: Follow[]): boolean {
    if (e.f1 !== null) return follows.some((it) => it.key.indexOf('DRIVER:') === 0)
    return Follows.clubs(e).some(([k]) => follows.some((it) => it.key === k))
  }

  static sportKey(kind: SportKind): string {
    return SPORT + kind.name
  }

  /** Whether [f] is a whole sport, not a club or driver. */
  /** The sport of a club or driver you follow. */
  static sportOf(f: Follow): SportKind | null {
    if (f.key.indexOf('DRIVER:') === 0) return SportKind.MOTORSPORT
    return SportKind.entries.find((it) => f.key.indexOf(it.name + ':') === 0) ?? null
  }

  static isSport(f: Follow): boolean {
    return f.key.indexOf(SPORT) === 0
  }

  /** The sports chosen; empty when none are, and then all count the same. */
  static sports(follows: Follow[]): Set<SportKind> {
    return new Set(SportKind.entries.filter((k) => follows.some((it) => it.key === Follows.sportKey(k))))
  }

  /**
   * Followed clubs and drivers first, until they are over; the rest keeps its order. With sports chosen those
   * come next, then the other sports, and what is over last.
   */
  static first<T>(list: T[], follows: Follow[], event: (item: T) => SportEvent): T[] {
    if (follows.length === 0) return list
    const chosen = Follows.sports(follows)
    return sortedBy(list, (it) => {
      const e = event(it)
      if (e.state !== EventState.DONE && Follows.concerns(e, follows)) return 0
      if (chosen.size === 0) return 1
      if (e.state === EventState.DONE) return 3
      return chosen.has(SportTile.kindOfEvent(e)) ? 1 : 2
    })
  }

  static lines(list: Follow[]): string {
    return list.map(line).join('\n')
  }

  static parse(saved: string): Follow[] {
    const out: Follow[] = []
    linesOf(saved).forEach((l) => {
      const parts = l.split('\t')
      const p = parts.length > 5 ? parts.slice(0, 4).concat(parts.slice(4).join('\t')) : parts
      if (p.length < 5 || isBlank(p[1])) return
      const profile = toLongOrNull(p[0])
      if (profile === null) return
      out.push(follow(profile, p[1]!, p[4]!, isBlank(p[3]) ? null : p[3]!, p[2] === '1'))
    })
    return out
  }
}
