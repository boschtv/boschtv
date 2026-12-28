/**
 * Differences from Kotlin: the `CoroutineScope` is a [Scope]; the "watch" job is a child scope that is
 * forgotten when its loop ends (a Kotlin `Job` knows it is complete, a [Scope] does not).
 */
import { MutableStateFlow, SharedFlow } from '../../kit/flow'
import type { StateFlow } from '../../kit/flow'
import { Mutex, Scope, orNull, reportError } from '../../kit/scope'
import { isBlank, lines, substringAfterLast, substringBeforeLast, toLongOrNull, removePrefix, equalsIgnoreCase } from '../../kit/strings'
import type { LiveSport } from './LiveSport'
import type { Prefs } from '../Prefs'
import { Follows, type Follow } from './Follows'
import { Scores } from './Scores'
import { SecondHalf } from './SecondHalf'
import type { LiveChannel } from '../LiveChannels'
import { Driver, EventState, Moment, MomentKind, Sport, SportEvent } from './Model'
import { hm } from '../../player/TimelineClock'

const HOUR = 3_600_000

const clean = (s: string): string => s.split('\n').join(' ').split('\t').join(' ')

/**
 * Alerts for a match (or an F1 session) you switched them on for: the kick-off, every goal and red card,
 * half time and full time with the score; for a race its start and its winner. Shown wherever you are
 * in the app. Only today's scoreboard is read, once a minute, and only while some alert is on.
 * One comes by itself: the second half of a match you were watching and left at half time ([SecondHalf]).
 */
export class MatchAlerts {
  private readonly _on = new MutableStateFlow<Map<string, number>>(new Map())
  /**
   * What has alerts on, with until when: a match of today by its scoreboard id ([key] of the event), or a
   * match further ahead by its airing ([key] of a channel and start), found on the scoreboard on its day.
   */
  readonly on: StateFlow<Map<string, number>> = this._on
  private readonly _alerts = new SharedFlow<MatchAlerts.Alert>()
  readonly alerts: SharedFlow<MatchAlerts.Alert> = this._alerts
  private readonly _names = new MutableStateFlow<Map<string, string>>(new Map())
  /** What each alert that is on is called ("Elche - Sevilla · Ziggo Sport 2 · 21:00"), for the list of them. */
  readonly names: StateFlow<Map<string, string>> = this._names
  private readonly _matchOf = new MutableStateFlow<Map<string, string>>(new Map())
  /** Today's match each alert is for (scoreboard id): one match switched on twice (its tile, its airing) is one line. */
  readonly matchOf: StateFlow<Map<string, string>> = this._matchOf
  /** The guide's name for an airing ("Heracles - Ajax · ESPN 1 · Sat 20:00"), for an alert of a match not today. */
  airingName: ((family: string, start: number) => Promise<string | null>) | null = null

  private readonly lock = new Mutex()
  private readonly last = new Map<string, SportEvent>()
  private job: Scope | null = null
  private readonly second = new SecondHalf()

  constructor(
    private readonly sport: LiveSport,
    private readonly prefs: Prefs,
    private readonly scope: Scope,
    private readonly follows: StateFlow<Follow[]>,
  ) {}

  start(): Scope {
    return this.scope.launch(async () => {
      await this.lock.withLock(async () => {
        this._on.value = MatchAlerts.parse(await this.prefs.matchAlerts(), Date.now())
        const on = this._on.value
        const names = new Map<string, string>()
        MatchAlerts.parseNames(await this.prefs.alertNames()).forEach((v, k) => {
          if (on.has(k)) names.set(k, v)
        })
        this._names.value = names
      })
      this.watch()
      this.scope.invokeOnCancel(this.follows.subscribe(() => {
        this.nextLook = 0
        this.watch()
      }))
      // Alerts switched on before they had names (2.25.5): named from the scoreboard and the guide.
      if (Array.from(this._on.value.keys()).some((it) => isBlank(this._names.value.get(it) ?? null))) {
        await orNull(() => this.fillNames())
      }
    })
  }

  /**
   * Names every alert that has none ("Elche - Sevilla · Ziggo Sport 2 · 21:00") and notes which of today's
   * matches each is for. [today] when it was just read; else it is read now.
   */
  async fillNames(today: LiveSport.Match[] | null = null): Promise<void> {
    const keys = new Set(this._on.value.keys())
    if (keys.size === 0) return
    const list = today ?? (await orNull(() => this.sport.today())) ?? []
    const found = new Map<string, string>()
    const of = new Map<string, string>()
    for (const m of list) {
      for (const k of MatchAlerts.keysOf(m)) {
        if (!keys.has(k)) continue
        of.set(k, m.event.id)
        const ch = m.versions.find((it) => k === MatchAlerts.key(it.channel.family, it.start)) ?? m.versions[0]
        found.set(k, [m.event.title, ch?.channel.name, hm(m.event.start)].filter((s): s is string => s !== undefined).join(' · '))
      }
    }
    for (const k of keys) {
      if (found.has(k) || !isBlank(this._names.value.get(k) ?? null) || k.indexOf('a:') !== 0) continue
      const family = substringBeforeLast(removePrefix(k, 'a:'), '|')
      const start = toLongOrNull(substringAfterLast(k, '|'))
      if (start === null) continue
      const name = this.airingName === null ? null : await orNull(() => this.airingName!(family, start))
      if (name !== null) found.set(k, name)
    }
    this._matchOf.value = of
    await this.lock.withLock(async () => {
      const missing = new Map<string, string>()
      found.forEach((v, k) => {
        if (isBlank(this._names.value.get(k) ?? null) && this._on.value.has(k)) missing.set(k, v)
      })
      if (missing.size === 0) return
      const names = new Map(this._names.value)
      missing.forEach((v, k) => names.set(k, v))
      this._names.value = names
      await this.saveNames()
    })
  }

  /** On for [key] when it was off, off when it was on, kept until [until]. Returns whether it is on now. */
  async toggle(key: string, until: number, event: SportEvent | null = null, name: string | null = null): Promise<boolean> {
    const on = await this.lock.withLock(async () => {
      const now = Date.now()
      const map = new Map(this._on.value)
      let on: boolean
      if (map.has(key)) {
        map.delete(key)
        on = false
      } else {
        map.set(key, until)
        on = true
      }
      const label = name ?? event?.title ?? null
      if (on && label !== null && !isBlank(label)) {
        const names = new Map(this._names.value)
        names.set(key, label)
        this._names.value = names
      }
      if (event !== null) {
        if (on) this.last.set(event.id, event)
        else this.last.delete(event.id)
      }
      const kept = new Map<string, number>()
      map.forEach((v, k) => {
        if (v > now) kept.set(k, v)
      })
      await this.set(kept)
      return on
    })
    this.watch()
    return on
  }

  private async set(map: Map<string, number>): Promise<void> {
    this._on.value = map
    const names = new Map<string, string>()
    this._names.value.forEach((v, k) => {
      if (map.has(k)) names.set(k, v)
    })
    this._names.value = names
    await this.prefs.saveMatchAlerts(Array.from(map.entries()).map(([k, v]) => `${k}@${v}`).join('\n'))
    await this.saveNames()
  }

  private async saveNames(): Promise<void> {
    await this.prefs.saveAlertNames(Array.from(this._names.value.entries()).map(([k, v]) => `${k}\t${clean(v)}`).join('\n'))
  }

  /** What the player shows now, about once a minute: a match on a channel, or no match ([event] null). */
  watching(event: SportEvent | null, channel: LiveChannel | null): void {
    if (event !== null && channel !== null) this.second.watching(event, channel, Date.now())
    else this.left()
  }

  /** The player went to another channel or closed: left at half time, you are told when the second half starts. */
  left(): void {
    if (this.second.left(Date.now())) this.watch()
  }

  private watch(): void {
    if (this.job !== null || this._on.value.size === 0 && this.told().length === 0 && !this.second.waiting) return
    const job = this.scope.launch(async (s) => {
      try {
        while (this._on.value.size > 0 || this.told().length > 0 || this.second.waiting) {
          // Nothing of it starts within the half hour: the scoreboard is not read yet (a match on Sunday
          // asks nothing on Friday).
          if (MatchAlerts.soonest(this._on.value) - Date.now() < 30 * 60_000 || this.second.waiting || this.told().length > 0 && Date.now() >= this.nextLook) {
            try {
              await this.check()
            } catch (e) {
              reportError(e)
            }
          }
          await s.delay(60_000)
        }
      } finally {
        if (this.job === s) this.job = null
      }
    })
    this.job = job
  }

  /** The clubs and drivers with alerts on. */
  private told(): Follow[] {
    return this.follows.value.filter((it) => it.alerts)
  }

  /** Whether [e] has alerts because of a club or driver you follow. */
  followed(e: SportEvent, list: Follow[] = this.follows.value): boolean {
    return Follows.concerns(e, list.filter((it) => it.alerts))
  }

  /** When to read the scoreboard again for the clubs followed: each minute while one plays, else just before the next match, at most half an hour from now. */
  private nextLook = 0

  private async check(): Promise<void> {
    const now = Date.now()
    const today = await this.sport.today(now)
    this.second.started(today.map((it) => it.event), now).forEach(([e, ch]) => this._alerts.emit(new MatchAlerts.Alert(e, MatchAlerts.Change.Resumed, ch)))
    const told = this.told()
    const next = today.filter((it) => it.event.state !== EventState.DONE && Follows.concerns(it.event, told)).map((it) => it.event.start - 30 * 60_000)
    this.nextLook = Math.min(...next, now + 30 * 60_000)
    await this.lock.withLock(async () => {
      const map = this._on.value
      const done = new Set<string>()
      for (const m of today) {
        const keys = MatchAlerts.keysOf(m)
        if (!keys.some((it) => map.has(it)) && !Follows.concerns(m.event, told)) continue
        const before = this.last.get(m.event.id) ?? null
        this.last.set(m.event.id, m.event)
        const ch: LiveChannel = (m.versions.find((it) => it.start <= now && it.until > now) ?? m.best).channel
        MatchAlerts.changes(before, m.event).filter((it) => Scores.tells(m.event, it)).forEach((it) => this._alerts.emit(new MatchAlerts.Alert(m.event, it, m.unsure ? null : ch, !m.unsure)))
        if (m.event.state === EventState.DONE) keys.forEach((it) => done.add(it))
      }
      // Over, or past the time it was kept for: off.
      const keep = new Map<string, number>()
      map.forEach((until, key) => {
        if (until > now && !done.has(key)) keep.set(key, until)
      })
      if (keep.size !== map.size) await this.set(keep)
    })
    await this.fillNames(today)
  }

  static key(e: SportEvent): string
  static key(family: string, start: number): string
  static key(a: SportEvent | string, start?: number): string {
    return typeof a === 'string' ? `a:${a}|${start}` : `e:${a.id}`
  }

  /** A goal or card of a match, to find it again: "GOAL|11'|Edhy Zuliani". */
  static momentKey(m: Moment): string {
    return `${m.kind}|${m.minute}|${m.player}`
  }

  /** The goal or card an alert is about, if any. */
  static momentOf(c: MatchAlerts.Change): Moment | null {
    if (c instanceof MatchAlerts.Change.Scored) return c.moment
    if (c instanceof MatchAlerts.Change.SentOff) return c.moment
    return null
  }

  /** A match by its scoreboard id and by each of its airings. */
  static keysOf(m: LiveSport.Match): string[] {
    return [MatchAlerts.key(m.event)].concat(m.versions.map((it) => MatchAlerts.key(it.channel.family, it.start)))
  }

  /** Until when to keep an alert for [e]: its end (an estimate), with time for extra time and a delay. */
  static until(e: SportEvent): number {
    return Math.max(e.end, e.start + 4 * HOUR) + HOUR
  }

  /** When the first of these starts, as far as known: an airing's start, a match's estimated one. */
  static soonest(map: Map<string, number>): number {
    let min: number | null = null
    map.forEach((until, key) => {
      const t = key.indexOf('a:') === 0 ? toLongOrNull(substringAfterLast(key, '|')) ?? 0 : until - 6 * HOUR
      if (min === null || t < min) min = t
    })
    return min ?? Number.MAX_VALUE
  }

  static parseNames(saved: string): Map<string, string> {
    const out = new Map<string, string>()
    lines(saved).forEach((line) => {
      const at = line.indexOf('\t')
      if (at < 0) return
      const name = line.slice(0, at)
      if (isBlank(name)) return
      out.set(name, line.slice(at + 1))
    })
    return out
  }

  static parse(saved: string, now: number): Map<string, number> {
    const out = new Map<string, number>()
    lines(saved).forEach((line) => {
      if (line.indexOf('@') < 0) return
      const id = substringBeforeLast(line, '@')
      if (isBlank(id)) return
      const until = toLongOrNull(substringAfterLast(line, '@'))
      if (until === null || until <= now) return
      out.set(id, until)
    })
    return out
  }

  /**
   * What happened between two looks at a match. Nothing the first time ([before] null) but a kick-off
   * that is under way already is not news: only what changes while the alert is on.
   */
  static changes(before: SportEvent | null, now: SportEvent): MatchAlerts.Change[] {
    if (before === null) return []
    const out: MatchAlerts.Change[] = []
    const { Change } = MatchAlerts
    if (before.state === EventState.PRE && now.state !== EventState.PRE) out.push(Change.KickOff)
    if (now.f1 === null && now.sport !== Sport.SOCCER) {
      // A basket every half minute is no news: only that it began and how it ended.
      if (before.state !== EventState.DONE && now.state === EventState.DONE) out.push(Change.FullTime)
    } else if (now.f1 === null) {
      const seen = new Set(before.moments.map((it) => MatchAlerts.momentKey(it)))
      now.moments.filter((it) => !seen.has(MatchAlerts.momentKey(it))).forEach((m) => {
        if (m.kind === MomentKind.GOAL) out.push(new Change.Scored(m))
        else if (m.kind === MomentKind.RED) out.push(new Change.SentOff(m))
      })
      // A goal ESPN counts before it lists the scorer: the score changed with no new moment.
      const goals = out.filter((it) => it instanceof Change.Scored).length
      const scoreUp = (now.home?.score ?? 0) + (now.away?.score ?? 0) - (before.home?.score ?? 0) - (before.away?.score ?? 0)
      // Whose it is, from which side's score went up.
      const homeUp = (now.home?.score ?? 0) - (before.home?.score ?? 0) - out.filter((it) => it instanceof Change.Scored && it.moment.home).length
      const extra = Math.max(scoreUp - goals, 0)
      for (let i = 0; i < extra; i++) out.push(new Change.Scored(new Moment(MomentKind.GOAL, '', '', i < homeUp, null)))
      if (!equalsIgnoreCase(before.clock, 'HT') && equalsIgnoreCase(now.clock, 'HT')) out.push(Change.HalfTime)
      if (before.state !== EventState.DONE && now.state === EventState.DONE) out.push(Change.FullTime)
    } else if (before.state !== EventState.DONE && now.state === EventState.DONE) {
      out.push(new Change.Finished(now.f1.top[0] ?? null))
    }
    return out
  }
}

export namespace MatchAlerts {
  /** What happened in a match; `name` tells the kinds apart (Kotlin's sealed `Change`). */
  export abstract class Change {
    abstract readonly name: 'KickOff' | 'Scored' | 'SentOff' | 'HalfTime' | 'Resumed' | 'FullTime' | 'Finished'
  }

  export namespace Change {
    class Plain extends Change {
      constructor(readonly name: 'KickOff' | 'HalfTime' | 'Resumed' | 'FullTime') {
        super()
      }
    }
    export const KickOff: Change = new Plain('KickOff')
    export class Scored extends Change {
      readonly name = 'Scored' as const
      constructor(readonly moment: Moment) {
        super()
      }
    }
    export class SentOff extends Change {
      readonly name = 'SentOff' as const
      constructor(readonly moment: Moment) {
        super()
      }
    }
    export const HalfTime: Change = new Plain('HalfTime')
    /** A match you left at half time goes on (see [SecondHalf]). */
    export const Resumed: Change = new Plain('Resumed')
    export const FullTime: Change = new Plain('FullTime')
    /** An F1 session over, with who won it (or was fastest). */
    export class Finished extends Change {
      readonly name = 'Finished' as const
      constructor(readonly winner: Driver | null) {
        super()
      }
    }
  }

  /**
   * What to show: the match as it is now, what happened, and the channel it is on.
   * [sure]: the match is known to be on [channel]; not when the guide names only its league (then [channel] is a guess).
   */
  export class Alert {
    constructor(readonly event: SportEvent, readonly change: Change, readonly channel: LiveChannel | null, readonly sure: boolean = true) {}
  }
}
