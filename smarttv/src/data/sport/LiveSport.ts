import { GuideGenre } from '../../core/GuideGenre'
import { Language } from '../../core/Language'
import { maskOr } from '../../core/Kt'
import type { ContentPrefs } from '../../core/Taxonomy'
import { distinctBy, mapNotNull, sortedByDescending } from '../../kit/collections'
import { Mutex, orNull, reportError } from '../../kit/scope'
import { isBlank, substringBefore, toIntOrNull, toLongOrNull } from '../../kit/strings'
import type { AppDatabase } from '../db/AppDatabase'
import type { Airing } from '../db/Entities'
import type { LiveChannel, LiveChannels } from '../LiveChannels'
import type { Prefs } from '../Prefs'
import type { Espn } from './Espn'
import type { F1Api } from './F1Api'
import { GuideItem, MatchFinder } from './MatchFinder'
import { EventState, MatchStats, Moment, Sport, SportEvent } from './Model'
import { RaceBoard } from './RaceBoard'
import { SportRanking } from './SportRanking'

const HOUR = 3_600_000

/** The guide item of a programme: its channel is the family ("0/npo1"), or the channel's id when it has none. */
function guideItem(a: Airing, content: ContentPrefs): GuideItem {
  return new GuideItem(
    a.family.length === 0 ? String(a.channelId) : a.family, a.channelName, content.countryOf(a.family)?.code ?? null, a.start, a.stop, a.title,
    a.subtitle, a.description, a.categories === null ? null : a.categories.split('|').join(' '),
  )
}

/**
 * Today's matches and races (ESPN) with the channels that show them (the guide): one match, many
 * versions, the viewer's own language first. What the Live TV page's sport row and the score in the
 * channel banner come from.
 */
export class LiveSport {
  private readonly lock = new Mutex()
  private cached: [number, LiveSport.Match[]] | null = null

  private readonly repeatLock = new Mutex()
  private repeatsCached: [number, LiveSport.Repeat[]] | null = null

  constructor(
    private readonly espn: Espn,
    private readonly f1: F1Api,
    private readonly db: AppDatabase,
    private readonly live: LiveChannels,
    private readonly prefs: Prefs,
  ) {}

  /** The day's events worth showing, best first, each with the channels that carry it. Never throws. */
  today(now: number = Date.now()): Promise<LiveSport.Match[]> {
    return this.lock.withLock(async () => {
      if (this.cached !== null && now - this.cached[0] < 60_000) return this.cached[1]
      let found: LiveSport.Match[]
      try {
        found = await this.find(now)
      } catch (e) {
        reportError(e)
        found = this.cached === null ? [] : this.cached[1]
      }
      this.cached = [now, found]
      return found
    })
  }

  /**
   * Where the Formula 1 season stands: the sessions of this weekend, and the championship. Straight from the
   * scoreboard, not from what a channel shows: Formula 1's own channels have no guide to find a session in.
   */
  async race(now: number = Date.now()): Promise<RaceBoard> {
    const [weekend, standings, last, season] = await Promise.all([
      orNull(async () => (await this.espn.events()).filter((it) => it.sport === Sport.F1)), orNull(() => this.espn.f1Standings()),
      orNull(() => this.f1.lastRace()), orNull(() => this.f1.season()),
    ])
    return new RaceBoard(weekend ?? [], standings, now, last, season ?? [])
  }

  /** Repeats of matches of the last three days, on from three hours ago to twelve hours ahead. Never throws. */
  repeats(now: number = Date.now()): Promise<LiveSport.Repeat[]> {
    return this.repeatLock.withLock(async () => {
      if (this.repeatsCached !== null && now - this.repeatsCached[0] < 10 * 60_000) return this.repeatsCached[1]
      let found: LiveSport.Repeat[]
      try {
        found = await this.findRepeats(now)
      } catch (e) {
        reportError(e)
        found = this.repeatsCached === null ? [] : this.repeatsCached[1]
      }
      this.repeatsCached = [now, found]
      return found
    })
  }

  /** The repeat on [family] between [start] and [stop], if what is on there is a match shown again. */
  async repeatOn(family: string, start: number, stop: number): Promise<LiveSport.Repeat | null> {
    return (await this.repeats()).find((it) => it.channel.family === family && it.start < stop && it.stop > start) ?? null
  }

  private async findRepeats(now: number): Promise<LiveSport.Repeat[]> {
    const today = new Date()
    const all: SportEvent[] = []
    for (let i = 0; i <= 2; i++) {
      // The day i days back, in the TV's own time zone.
      all.push(...(await this.espn.events(new Date(today.getFullYear(), today.getMonth(), today.getDate() - i))))
    }
    const played = distinctBy(all.filter((it) => it.sport === Sport.SOCCER && it.state === EventState.DONE), (it) => it.id)
    if (played.length === 0) return []
    const content = await this.prefs.contentNow()
    const snap = await this.live.snapshot()
    const guide = (await this.db.channels().airings(now - 3 * HOUR, now + 12 * HOUR, 0, this.without(), 60_000)).map((a) => guideItem(a, content))
    return mapNotNull(MatchFinder.repeats(played, guide), ([item, e]) => {
      const ch = snap.byFamily.get(item.channelKey) ?? this.channelById(snap, item.channelKey)
      return ch === null ? null : new LiveSport.Repeat(e, ch, item.start, item.stop)
    })
  }

  private without(): number {
    return maskOr(maskOr(GuideGenre.ADULT, GuideGenre.KIDS), GuideGenre.NEWS)
  }

  private channelById(snap: { of(id: number): LiveChannel | null }, key: string): LiveChannel | null {
    const id = toLongOrNull(key)
    return id === null ? null : snap.of(id)
  }

  /** The match on a channel at [at] (its score goes in the banner), if the channel shows one. */
  async onChannel(family: string, at: number = Date.now()): Promise<LiveSport.Match | null> {
    return (await this.today()).find((m) => m.versions.some((it) => it.channel.family === family && it.start <= at && it.stop > at)) ?? null
  }

  /** Goals, cards and the numbers of a soccer match; null when ESPN has none (yet) or can't be reached. */
  stats(m: LiveSport.Match): Promise<MatchStats | null> {
    return orNull(() => this.espn.summary(m.event))
  }

  /** Every goal and card so far in today's soccer matches that can be watched again (newest match first). */
  async moments(): Promise<LiveSport.MatchMoment[]> {
    const out: LiveSport.MatchMoment[] = []
    sortedByDescending((await this.today()).filter((it) => it.event.sport === Sport.SOCCER && it.event.state !== EventState.PRE), (it) => it.event.start)
      .forEach((m) => {
        const ch = m.versions.find((it) => it.channel.archive)?.channel
        if (ch === undefined) return
        m.event.moments.forEach((it) => out.push(new LiveSport.MatchMoment(m, it, ch)))
      })
    return out
  }

  /** When [mm] happened, by the clock: the scoreboard has only the minute, the match's summary the time. */
  async timeOf(mm: LiveSport.MatchMoment): Promise<number | null> {
    if (mm.moment.at !== null) return mm.moment.at
    const s = await this.stats(mm.match)
    return s?.moments.find((it) => it.kind === mm.moment.kind && it.minute === mm.moment.minute && (isBlank(mm.moment.player) || it.player === mm.moment.player))?.at ?? null
  }

  /** The match again with its latest score and clock (today's list is refreshed once a minute). */
  async fresh(m: LiveSport.Match): Promise<LiveSport.Match> {
    return (await this.today()).find((it) => it.event.id === m.event.id) ?? m
  }

  private async find(now: number): Promise<LiveSport.Match[]> {
    const events = SportRanking.rank(await this.espn.events(), now)
    if (events.length === 0) return []
    const content = await this.prefs.contentNow()
    const snap = await this.live.snapshot()
    let first = events[0]!.start
    let last = first
    events.forEach((e) => {
      if (e.start < first) first = e.start
      if (e.start > last) last = e.start
    })
    const from = first - 60 * 60_000
    const to = last + 60 * 60_000
    // Every programme in that window, not only those marked as sport: a provider's guide often has no categories.
    const guide = (await this.db.channels().airings(from, to, 0, this.without(), 60_000)).map((a) => guideItem(a, content))
    const viewer = content.home === Language.FLEMISH ? 'nl-BE' : content.home.iso
    const then = content.steps.slice(1).map((it) => it.iso)
    const named = MatchFinder.find(events, guide, viewer, then)
    // Matches no programme names, only their league (a full round on one night): its channels, marked as a guess.
    const versions = new Map(named)
    MatchFinder.round(events, guide, named, viewer, then).forEach((v, id) => versions.set(id, v))
    return mapNotNull(events, (e) => {
      const list = distinctBy(
        mapNotNull(versions.get(e.id) ?? [], (v) => {
          const ch = snap.byFamily.get(v.channelKey) ?? this.channelById(snap, v.channelKey)
          return ch === null ? null : new LiveSport.Version(ch, v.language, v.start, v.stop, v.guess, v.switching)
        }),
        (it) => it.channel.family,
      )
      return list.length === 0 ? null : new LiveSport.Match(e, list)
    })
  }
}

export namespace LiveSport {
  /** [guess]: the guide names only the league; the match may be on this channel or another of the round's. */
  export class Version {
    constructor(
      readonly channel: LiveChannel,
      readonly language: string | null,
      readonly start: number,
      readonly stop: number,
      readonly guess: boolean = false,
      readonly switching: boolean = false,
    ) {}
  }

  export class Match {
    constructor(readonly event: SportEvent, readonly versions: Version[]) {}

    /** Which channel shows it is not known for sure: the tile says so, and OK offers them all. */
    get unsure(): boolean {
      return this.versions.some((it) => it.guess)
    }

    /** The channel to watch it on: the first in the viewer's language that is on air. */
    get best(): Version {
      return this.versions[0] as Version
    }

    /** Over: what its channels show now is something else. */
    get over(): boolean {
      return this.event.state === EventState.DONE
    }

    /** On the channel now: live, or its channel has begun the build-up. */
    onAir(now: number = Date.now()): boolean {
      return !this.over && (this.event.state === EventState.LIVE || this.best.start <= now)
    }

    /** Where a finished match can be watched from the start: the first of its channels with catch-up. */
    get again(): Version | null {
      return this.versions.find((it) => it.channel.archive) ?? null
    }
  }

  /** A match shown again after it was played: the guide says only "UEFA Europa League". */
  export class Repeat {
    constructor(readonly event: SportEvent, readonly channel: LiveChannel, readonly start: number, readonly stop: number) {}
  }

  /** A goal or a card of a match on one of the viewer's channels with catch-up: one line of the Moments list. */
  export class MatchMoment {
    constructor(readonly match: Match, readonly moment: Moment, readonly channel: LiveChannel) {}

    /** The same moment from one minute to the next, as the list is refreshed. */
    get key(): string {
      return `${this.match.event.id}|${this.moment.kind}|${this.moment.minute}|${this.moment.player}`
    }
  }
}
