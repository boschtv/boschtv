import { combineFlows, MutableStateFlow, type StateFlow } from '../../kit/flow'
import { Mutex } from '../../kit/scope'
import { isBlank, lines as linesOf, toLongOrNull } from '../../kit/strings'
import type { Prefs } from '../Prefs'
import type { Profiles } from '../Profiles'
import { Follows, type Follow } from './Follows'
import { Leagues, SportKind, type League } from './Model'

/** [code] switched on or off by [profile]. */
export interface LeagueSwitch {
  readonly profile: number
  readonly code: string
  readonly on: boolean
}

/** The football league of a language's own country. */
const OWN: { [iso: string]: string } = { nl: 'ned.1', de: 'ger.1', es: 'esp.1', it: 'ita.1', fr: 'fra.1' }

function big(kind: SportKind, home: string): string[] {
  if (kind === SportKind.FOOTBALL) return [OWN[home] ?? 'eng.1', 'uefa.champions']
  if (kind === SportKind.RUGBY) return ['rugby.sixnations', 'rugby.prem']
  return StatsLeagues.of(kind).slice(0, 1).map((it) => it.code)
}

/**
 * Which competitions a profile sees on the Stats page. Only what was switched by hand is kept: the rest goes by what the
 * profile follows ([starts]), also when that changes later.
 */
export class StatsLeagues {
  /** The sports that have leagues to choose from, in the order of the page. */
  static readonly SPORTS: readonly SportKind[] = [SportKind.FOOTBALL, SportKind.BASKETBALL, SportKind.AMERICAN_FOOTBALL, SportKind.ICE_HOCKEY, SportKind.RUGBY]

  private readonly all = new MutableStateFlow<LeagueSwitch[]>([])
  private readonly lock = new Mutex()

  /** What the one watching now switched itself, by the code of the league. */
  readonly mine: StateFlow<Map<string, boolean>>

  constructor(private readonly prefs: Prefs, private readonly profiles: Profiles) {
    this.mine = combineFlows(this.all, profiles.active, (list, p) => new Map(list.filter((it) => it.profile === p?.id).map((it): [string, boolean] => [it.code, it.on])))
  }

  start(): Promise<void> {
    return this.lock.withLock(async () => {
      this.all.value = StatsLeagues.parse(await this.prefs.statsLeagues())
    })
  }

  async set(code: string, on: boolean): Promise<void> {
    const p = await this.profiles.id()
    await this.lock.withLock(async () => {
      this.all.value = this.all.value.filter((it) => !(it.profile === p && it.code === code)).concat({ profile: p, code, on })
      await this.prefs.saveStatsLeagues(StatsLeagues.lines(this.all.value))
    })
  }

  static of(kind: SportKind): League[] {
    return Leagues.toFollow.filter((it) => it.kind === kind)
  }

  /**
   * The leagues of [kind] that are on before anything is switched: those followed, and those a followed club plays in
   * ([clubs]: the codes). Nothing followed: the big ones, for football that of the viewer's own country ([home]) first.
   */
  static starts(kind: SportKind, follows: readonly Follow[], clubs: readonly string[], home: string): string[] {
    const own = StatsLeagues.of(kind).filter((l) => clubs.indexOf(l.code) >= 0 || follows.some((f) => f.key === Follows.leagueKey(l))).map((it) => it.code)
    return own.length > 0 ? own : big(kind, home)
  }

  static lines(list: readonly LeagueSwitch[]): string {
    return list.map((it) => `${it.profile}\t${it.code}\t${it.on ? '1' : '0'}`).join('\n')
  }

  static parse(saved: string): LeagueSwitch[] {
    const out: LeagueSwitch[] = []
    linesOf(saved).forEach((l) => {
      const p = l.split('\t')
      const profile = toLongOrNull(p[0] ?? '')
      if (p.length >= 3 && !isBlank(p[1]!) && profile !== null) out.push({ profile, code: p[1]!, on: p[2] === '1' })
    })
    return out
  }
}
