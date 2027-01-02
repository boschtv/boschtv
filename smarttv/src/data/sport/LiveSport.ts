import { GuideGenre } from '../../core/GuideGenre'
import { Language } from '../../core/Language'
import { maskOr } from '../../core/Kt'
import type { ContentPrefs } from '../../core/Taxonomy'
import { distinctBy, mapNotNull, sortedBy, sortedByDescending } from '../../kit/collections'
import { MutableStateFlow, type StateFlow } from '../../kit/flow'
import { TimeSlicer, orNull } from '../../kit/scope'
import { isBlank, substringBefore, toIntOrNull, toLongOrNull } from '../../kit/strings'
import type { AppDatabase } from '../db/AppDatabase'
import type { Airing, ProgrammeEntity } from '../db/Entities'
import { Latest } from '../Latest'
import type { LiveChannel, LiveChannels, Snapshot } from '../LiveChannels'
import type { Prefs } from '../Prefs'
import type { Boxing } from './Boxing'
import { Clubs, type Club, type ClubPlace, type Member } from './Clubs'
import type { Darts } from './Darts'
import type { Fight } from './Fight'
import type { Bout, Face, Tournament, Trade } from './Tournament'
import type { Espn } from './Espn'
import { EventChannels } from './EventChannels'
import type { F1Api } from './F1Api'
import { FightNight } from './FightNight'
import { FinishedEarly } from './FinishedEarly'
import { Follows, type Follow } from './Follows'
import { Game, type GameStats } from './Game'
import { GuideItem, MatchFinder, type EventVersion } from './MatchFinder'
import { SportTile } from './SportTile'
import { EventState, League, Leagues, MatchStats, Moment, Sport, SportEvent, SportKind, TableGroup, Team } from './Model'
import { MomentList } from './MomentList'
import { RaceBoard } from './RaceBoard'
import { SportRanking } from './SportRanking'
import { StatsLeagues } from './StatsLeagues'

const HOUR = 3_600_000

/** The guide item of a programme: its channel is the family ("0/npo1"), or the channel's id when it has none. */
function guideItem(a: Airing, content: ContentPrefs): GuideItem {
  return new GuideItem(
    a.family.length === 0 ? String(a.channelId) : a.family, a.channelName, content.countryOf(a.family)?.code ?? null, a.start, a.stop, a.title,
    a.subtitle, a.description, a.categories === null ? null : a.categories.split('|').join(' '), false, a.image,
  )
}

/**
 * Today's matches and races (ESPN) with the channels that show them (the guide): one match, many
 * versions, the viewer's own language first. What the Live TV page's sport row and the score in the
 * channel banner come from.
 */
export class LiveSport {
  private readonly day = new Latest<LiveSport.Match[]>(60_000, 10_000, [], (now) => this.find(now))

  /** The channels of a session that is over don't change: looked up once. */
  private readonly sessionsOver = new Map<string, LiveSport.Version[]>()

  private readonly again = new Latest<LiveSport.Repeat[]>(10 * 60_000, 60_000, [], (now) => this.findRepeats(now))

  constructor(
    private readonly espn: Espn,
    private readonly f1: F1Api,
    private readonly darts: Darts,
    private readonly boxing: Boxing,
    private readonly db: AppDatabase,
    private readonly live: LiveChannels,
    private readonly prefs: Prefs,
    private readonly follows: () => Follow[] = () => [],
  ) {}

  /** The day's events worth showing, best first (the clubs and drivers you follow before all else), each with the channels that carry it. Never throws. */
  async today(now: number = Date.now()): Promise<LiveSport.Match[]> {
    return Follows.first(await this.day.get(now), this.follows(), (it: LiveSport.Match) => it.event)
  }

  private readonly finished = new MutableStateFlow<LiveSport.Finished[]>([])

  /** The programmes that are finished before their time (FinishedEarly), as of today's list. */
  get over(): StateFlow<LiveSport.Finished[]> {
    return this.finished
  }

  /** Whether today's list could be made the last time: if not, ask again soon. */
  get settled(): boolean {
    return this.day.settled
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
    return this.again.get(now)
  }

  /** The repeat on [family] between [start] and [stop], if what is on there is a match shown again. */
  async repeatOn(family: string, start: number, stop: number): Promise<LiveSport.Repeat | null> {
    return (await this.repeats()).find((it) => it.channel.family === family && it.start < stop && it.stop > start) ?? null
  }

  /**
   * Whether a match ("Ajax - PSV") was or is on under the same name hours before [a]: then [a] shows it again. Not
   * for a title that names its sport: a tournament has one name for all its days ("Darts - World Championship").
   */
  async shownBefore(a: Airing): Promise<boolean> {
    if (!MatchFinder.twoSides(a.title) || SportTile.kindOf([], a.title) !== null) return false
    const all = await this.db.channels().airingsOf(a.title, a.start - 48 * 3_600_000, 24)
    return all.some((it) => it.start <= a.start - 3 * 3_600_000 && it.stop - it.start >= 40 * 60_000)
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
    const guide = await this.guide(now - 3 * HOUR, now + 12 * HOUR, content)
    const slice = new TimeSlicer()
    const again: Array<[GuideItem, SportEvent]> = []
    // Each programme by itself, so the guide can be taken in parts.
    for (let i = 0; i < guide.length; i += 1000) {
      if (slice.due()) await slice.rest()
      again.push(...MatchFinder.repeats(played, guide.slice(i, i + 1000)))
    }
    return mapNotNull(again, ([item, e]) => {
      const ch = this.channelOf(item.channelKey, snap)
      return ch === null ? null : new LiveSport.Repeat(e, ch, item.start, item.stop)
    })
  }

  private without(): number {
    return maskOr(maskOr(GuideGenre.ADULT, GuideGenre.KIDS), GuideGenre.NEWS)
  }

  private channelOf(key: string, snap: Snapshot): LiveChannel | null {
    return snap.byFamily.get(key) ?? this.channelById(snap, key)
  }

  private channelById(snap: { of(id: number): LiveChannel | null }, key: string): LiveChannel | null {
    const id = toLongOrNull(key)
    return id === null ? null : snap.of(id)
  }

  /** The match on a channel at [at] (its score goes in the banner), if the channel shows one. */
  async onChannel(family: string, at: number = Date.now()): Promise<LiveSport.Match | null> {
    return this.on(await this.today(), family, at)
  }

  /** The same from the last list there was, without waiting for a new one: a channel that opens knows at once what it can switch to. */
  knownOn(family: string, at: number = Date.now()): LiveSport.Match | null {
    return this.on(Follows.first(this.day.known, this.follows(), (it: LiveSport.Match) => it.event), family, at)
  }

  private on(list: LiveSport.Match[], family: string, at: number): LiveSport.Match | null {
    const has = (all: LiveSport.Version[]) => all.some((it) => it.channel.family === family && it.start <= at && it.until > at)
    const sure = list.find((m) => has(m.versions))
    if (sure !== undefined) return sure
    // A channel that only names the league: this match, if it is the only one it can be.
    const maybe = list.filter((m) => has(m.maybe))
    return maybe.length === 1 ? maybe[0]! : null
  }

  /** Goals, cards and the numbers of a soccer match; null when ESPN has none (yet) or can't be reached. */
  stats(m: LiveSport.Match): Promise<MatchStats | null> {
    return orNull(() => this.espn.summary(m.event))
  }

  /** Whether [e] has a panel with its numbers: football, basketball, American football, ice hockey and rugby. */
  static hasStats(e: SportEvent): boolean {
    const kind = Leagues.of(e.league)?.kind
    return e.sport === Sport.SOCCER || (kind !== undefined && Game.has(kind))
  }

  /** The numbers of a basketball, American football, ice hockey or rugby game; null when ESPN has none (yet) or can't be reached. */
  game(m: LiveSport.Match): Promise<GameStats | null> {
    return orNull(() => this.espn.game(m.event))
  }

  /** Every goal and card so far in today's soccer matches that can be watched again (your own clubs first, then the matches being played). */
  async moments(): Promise<LiveSport.MatchMoment[]> {
    const out: LiveSport.MatchMoment[] = []
    MomentList.sorted((await this.today()).filter((it) => it.event.sport === Sport.SOCCER && it.event.state !== EventState.PRE), this.follows(), (it: LiveSport.Match) => it.event)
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
    const known = (await this.today()).find((it) => it.event.id === m.event.id)
    if (known !== undefined) return known
    // Opened from the Stats page it need not be on any channel: then its league has the score.
    const league = Leagues.of(m.event.league)
    if (league === null || !LiveSport.hasStats(m.event) || m.event.state === EventState.DONE) return m
    const event = (await this.matches(league)).find((it) => it.id === m.event.id)
    return event === undefined ? m : new LiveSport.Match(event, m.versions, m.earlier, m.maybe)
  }

  /** A boxing night from the guide with its fights, when Wikipedia has a page about it; any other tournament as it is. */
  async night(t: Tournament): Promise<Tournament> {
    return (await orNull(() => this.boxing.night(t)))?.tour ?? t
  }

  /** What is known about one fight of [t]: of the UFC every one, of a boxing night the main event. */
  async fight(t: Tournament, b: Bout): Promise<Fight | null> {
    if (t.id.indexOf('ufc.') === 0) return orNull(() => this.espn.fight(t, b))
    const night = await orNull(() => this.boxing.night(t))
    return night !== null && night.tour.sessions[0]!.bouts.slice(-1)[0]?.id === b.id ? night.main : null
  }

  /** Photos of darts players or boxers, by name. */
  async faces(names: string[], trade: Trade = 'darts player'): Promise<Map<string, Face>> {
    return (await orNull(() => this.darts.faces(names, trade))) ?? new Map<string, Face>()
  }

  /** The clubs of [league], to follow one. */
  async teams(league: League): Promise<Team[]> {
    return (await orNull(() => this.espn.teams(league))) ?? []
  }

  /** The tables of [league], what it plays this round, and what it played lately and plays soon. Empty when there is nothing. */
  async tables(league: League): Promise<TableGroup[]> {
    return (await orNull(() => this.espn.tables(league))) ?? []
  }

  async round(league: League): Promise<SportEvent[]> {
    return (await orNull(() => this.espn.round(league))) ?? []
  }

  async matches(league: League): Promise<SportEvent[]> {
    return (await orNull(() => this.espn.matches(league))) ?? []
  }

  /** The darts world championship, while there is one to show. */
  worlds(now: number = Date.now()): Promise<Tournament | null> {
    return orNull(() => this.darts.worlds(now))
  }

  /** The leagues of [kind] the followed clubs play in: by code, with the name of the club. */
  async leaguesOf(kind: SportKind, follows: Follow[]): Promise<Map<string, string>> {
    const clubs = new Map(follows.filter((it) => it.key.indexOf(kind.name + ':') === 0).map((it): [string, string] => [it.key, it.name]))
    const out = new Map<string, string>()
    if (clubs.size === 0) return out
    await Promise.all(StatsLeagues.of(kind).map(async (l) => {
      const found = (await this.teams(l)).map((t) => clubs.get(Follows.key(kind, t))).find((it) => it !== undefined)
      if (found !== undefined) out.set(l.code, found)
    }))
    return out
  }

  /** Every match and session of today by the scoreboard, on a channel of the viewer or not; past midnight also last night's football. */
  async todays(now: number = Date.now()): Promise<SportEvent[]> {
    const late = this.lateOnes(now)
    return ((await orNull(() => this.espn.events())) ?? []).concat(await late)
  }

  /** The clubs in [follows] with the leagues each plays in. */
  clubs(follows: Follow[]): Promise<Club[]> {
    return Promise.all(Clubs.of(follows).map(async (club): Promise<Club> => {
      const found = mapNotNull(await Promise.all(StatsLeagues.of(club.kind).map(async (l): Promise<[League, Team] | null> => {
        const team = (await this.teams(l)).find((it) => Follows.key(club.kind, it) === club.key)
        return team === undefined ? null : [l, team]
      })), (it) => it)
      const team = found[0]?.[1] ?? null
      return { ...club, name: team?.shortName ?? club.name, logo: team?.logo ?? club.logo, color: SportTile.colours(team, null)[0], leagues: Clubs.ownFirst(found.map((it) => it[0])) }
    }))
  }

  /** Where [club] stands in the first of its leagues with a table. */
  async place(club: Club): Promise<ClubPlace | null> {
    for (const league of club.leagues) {
      for (const table of await this.tables(league)) {
        const row = table.rows.find((it) => it.teamId === club.id)
        if (row !== undefined) return { league, row }
      }
    }
    return null
  }

  /** What [club] played and plays this season. Today's match as the scoreboard has it: with its clock and score. */
  async season(club: Club): Promise<SportEvent[]> {
    const today = this.todays()
    let all = (await orNull(() => this.espn.season(club))) ?? []
    if (all.length === 0) all = ([] as SportEvent[]).concat(...(await Promise.all(club.leagues.map((l) => this.matches(l)))))
    return sortedBy(distinctBy((await today).concat(all).filter((it) => Clubs.plays(club, it)), (it) => it.id), (it) => it.start)
  }

  /** The players of [club], from the first of its leagues that has them. */
  async squad(club: Club): Promise<Member[]> {
    for (const l of club.leagues) {
      const squad = (await orNull(() => this.espn.squad(l, club))) ?? []
      if (squad.length > 0) return squad
    }
    return []
  }

  /** Football that began late yesterday is on after midnight too, and the scoreboard goes by the day. */
  private async lateOnes(now: number): Promise<SportEvent[]> {
    const clock = new Date(now)
    if (clock.getHours() >= 4) return []
    const yesterday = new Date(clock.getFullYear(), clock.getMonth(), clock.getDate() - 1)
    return ((await orNull(() => this.espn.events(yesterday))) ?? []).filter((it) => it.sport === Sport.SOCCER)
  }

  private async find(now: number): Promise<LiveSport.Match[]> {
    const other = orNull(() => this.espn.tournaments(now))
    const worlds = orNull(() => this.darts.worlds(now))
    const late = this.lateOnes(now)
    let failed: unknown = null
    const scores = await this.espn.events().catch((e: unknown): SportEvent[] => {
      failed = e ?? new Error('no scoreboard')
      return []
    })
    const tournaments = ((await other) ?? []).slice()
    const darts = await worlds
    if (darts !== null) tournaments.push(darts)
    // Nothing from anywhere is no answer: the last list stays, and it is asked again soon.
    if (failed !== null && tournaments.length === 0) throw failed
    const today = scores.concat(await late)
    const content = await this.prefs.contentNow()
    const snap = await this.live.snapshot()
    const scoreboard = SportRanking.rank(today.concat(mapNotNull(tournaments, (it) => it.event(now))), now)
    let first = now
    let last = scoreboard.length === 0 ? now : 0
    scoreboard.forEach((e) => {
      first = Math.min(first, e.start)
      last = Math.max(last, e.sport === Sport.TOURNAMENT ? e.end : e.start)
    })
    const from = first - 60 * 60_000
    const to = Math.max(now + 12 * HOUR, last) + 60 * 60_000
    // What pay-per-view channels say in their names, and every programme in that window, not only those marked
    // as sport: a provider's guide often has no categories.
    const onNames = mapNotNull(snap.all, (it) => EventChannels.read(it.family, it.main.name, content.countryOf(it.family)?.code ?? null, now))
    const guide = onNames.concat(await this.guide(from, to, content))
    const slice = new TimeSlicer()
    const taken = tournaments.filter((it) => it.kind === SportKind.FIGHTING)
    const nights = FightNight.nights(await slice.filter(guide, (it) => FightNight.maybe(it, taken, now)), taken, now)
    const events = nights.length === 0 ? scoreboard : SportRanking.rank(scoreboard.concat(mapNotNull(nights, (it) => it.event(now))), now)
    if (events.length === 0) {
      this.finished.value = []
      return []
    }
    const viewer = content.home === Language.FLEMISH ? 'nl-BE' : content.home.iso
    const then = content.steps.slice(1).map((it) => it.iso)
    // Matches no programme names, only their league (a full round on one night): its channels, marked as a guess.
    const versions = await MatchFinder.inTurns(events, guide, viewer, then, slice)
    const over = await FinishedEarly.find(FinishedEarly.events(today, tournaments, now), events, versions, guide, now, slice)
    const finished = await Promise.all(over.map(async ({ event, item }): Promise<LiveSport.Finished | null> => {
      const ch = this.channelOf(item.channelKey, snap)
      return ch === null ? null : { event, family: ch.family, start: item.start, stop: item.stop, next: await this.after(ch, item) }
    }))
    this.finished.value = mapNotNull(finished, (it) => it)
    const found = mapNotNull(events, (e) => {
      const all = this.onChannels(versions.get(e.id) ?? [], snap)
      if (all.length === 0) return null
      const sure = all.filter((it) => !it.guess)
      const list = sure.length > 0 ? sure : all
      return new LiveSport.Match(
        e, e.state === EventState.LIVE ? LiveSport.onNowFirst(LiveSport.runningLate(list, now), now) : list, [], sure.length > 0 ? all.filter((it) => it.guess) : [],
      )
    })
    return this.weekend(found, today, now, snap, content, viewer, then)
  }

  private async guide(from: number, to: number, content: ContentPrefs): Promise<GuideItem[]> {
    return new TimeSlicer().map(await this.db.channels().airings(from, to, 0, this.without(), 60_000), (a) => guideItem(a, content))
  }

  /** What the guide has after [item], from what is stored: nothing is asked of the provider. A second part under the same name is no other programme. */
  private async after(ch: LiveChannel, item: GuideItem): Promise<ProgrammeEntity | null> {
    for (const copy of ch.copies) {
      const next = (await this.db.channels().programmes(copy.id, item.stop - 60_000, 6))
        .find((it) => it.start >= item.stop - 60_000 && (it.title !== item.title || it.subtitle !== item.subtitle))
      if (next !== undefined) return next
    }
    return null
  }

  private onChannels(list: EventVersion[], snap: Snapshot): LiveSport.Version[] {
    return distinctBy(
      mapNotNull(list, (v) => {
        const ch = this.channelOf(v.channelKey, snap)
        return ch === null ? null : new LiveSport.Version(ch, v.language, v.start, v.stop, v.guess, v.switching, v.stop, v.image)
      }),
      (it) => it.channel.family,
    )
  }

  /**
   * A Grand Prix is one tile: the session that is on, else the next, else the last. The ones before it are in the
   * tile to watch again, as far as a channel has them.
   */
  private async weekend(
    found: LiveSport.Match[], today: SportEvent[], now: number, snap: Snapshot, content: ContentPrefs, viewer: string, then: string[],
  ): Promise<LiveSport.Match[]> {
    const sessions = found.filter((it) => it.event.sport === Sport.F1)
    if (sessions.length === 0) return found
    const coming = sortedBy(sessions.filter((it) => !it.over), (it) => it.event.start)
    const shown = coming[0] ?? sortedByDescending(sessions, (it) => it.event.start)[0]!
    const before = sortedByDescending(
      today.filter((it) => it.sport === Sport.F1 && it.state === EventState.DONE && it.id !== shown.event.id && now - it.start < 3 * 24 * HOUR),
      (it) => it.start,
    )
    const earlier: LiveSport.Match[] = []
    for (const e of before) {
      let list = this.sessionsOver.get(e.id)
      if (list === undefined) {
        const guide = await this.guide(e.start - 60 * 60_000, e.start + 60 * 60_000, content)
        list = this.onChannels((await MatchFinder.inTurns([e], guide, viewer, then)).get(e.id) ?? [], snap)
        this.sessionsOver.set(e.id, list)
      }
      const match = new LiveSport.Match(e, list)
      if (match.again !== null) earlier.push(match)
    }
    return found
      .filter((it) => it.event.sport !== Sport.F1 || it === shown)
      .map((it) => (it === shown ? new LiveSport.Match(it.event, it.versions, earlier, it.maybe) : it))
  }
}

export namespace LiveSport {
  /** A channel this close to its start is as good as on. */
  const SOON = 10 * 60_000

  /** What is on a channel ([family]) from [start] to [stop] by the guide, while the match or session it shows is over; [next]: what the guide has after it. */
  export interface Finished {
    event: SportEvent
    family: string
    start: number
    stop: number
    next: ProgrammeEntity | null
  }

  /** What is finished on [family] of the programme on from [start] to [stop]. */
  export function finishedOn(list: readonly Finished[], family: string, start: number, stop: number): Finished | null {
    return list.find((it) => it.family === family && it.start < stop && it.stop > start) ?? null
  }

  /** [guess]: the guide names only the league; the match may be on this channel or another of the round's. */
  export class Version {
    constructor(
      readonly channel: LiveChannel,
      readonly language: string | null,
      readonly start: number,
      readonly stop: number,
      readonly guess: boolean = false,
      readonly switching: boolean = false,
      /** Until when it is taken to be on this channel: later than the guide's [stop] when the match runs late. */
      readonly until: number = stop,
      /** The picture the guide has of it on this channel. */
      readonly image: string | null = null,
    ) {}

    /** The channel's name as it is shown: a pay-per-view channel without the event it carries. */
    get name(): string {
      return EventChannels.channelName(this.channel.name)
    }
  }

  export class Match {
    constructor(
      readonly event: SportEvent,
      readonly versions: Version[],
      /** A Grand Prix: the sessions of the weekend that were on before this one and can be watched again. */
      readonly earlier: Match[] = [],
      /** Channels that only name its league, next to the ones that do show it: they may have it too. */
      readonly maybe: Version[] = [],
    ) {}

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

    /** A tournament or a Grand Prix: more than one thing to watch, so its tile opens all of it. */
    get whole(): boolean {
      return this.event.tournament !== null || this.event.f1 !== null
    }

    /**
     * The guide's picture of a tournament: its own poster, from the first channel that has one. None for a match
     * (its clubs are its picture) or a night known only by its two fighters.
     */
    get picture(): string | null {
      return this.event.tournament?.known === true ? this.versions.find((it) => it.image !== null)?.image ?? null : null
    }

    /** On the channel now: its channel has begun, or is about to while the match is being played. */
    onAir(now: number = Date.now()): boolean {
      return !this.over && this.best.start <= now + (this.event.state === EventState.LIVE ? SOON : 0)
    }

    /** [v] shows something else still, also when the match itself is on already. */
    later(v: Version, now: number = Date.now()): boolean {
      return !this.over && v.start > now + (this.onAir(now) ? SOON : 0)
    }

    /**
     * The channels to switch between while watching it on [family]: all that show it now, then the ones that may
     * ([Version.guess]), or none when there is nothing to switch to.
     */
    channelsNow(family: string | null, now: number = Date.now()): Version[] {
      const on = sortedBy(this.versions.concat(this.maybe).filter((it) => it.start <= now && it.until > now), (it) => (it.guess ? 1 : 0))
      return on.length > 1 && on.some((it) => it.channel.family === family) ? on : []
    }

    /** Where a finished match can be watched from the start: the first of its channels with catch-up. */
    get again(): Version | null {
      return this.versions.find((it) => it.channel.archive) ?? null
    }
  }

  /** The channels that show it at [now] before those that start later or are done with it; further as they were. */
  export function onNowFirst(list: Version[], now: number): Version[] {
    return sortedBy(list, (it) => (it.start <= now && it.until > now ? 0 : 1))
  }

  /**
   * The channels of a match that is being played at [now], when the guide says some are done with it: a match takes as
   * long as it takes. A channel that was among the last to show it is taken to show it still; one that stopped long
   * before the others is not.
   */
  export function runningLate(list: Version[], now: number): Version[] {
    const last = Math.max(...list.filter((it) => !it.guess).map((it) => Math.min(it.stop, now)))
    return list.map((it) => (it.stop <= now && !it.guess && last - it.stop <= 1.5 * HOUR && now - it.stop <= 4 * HOUR
      ? new Version(it.channel, it.language, it.start, it.stop, it.guess, it.switching, now + 15 * 60_000, it.image) : it))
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
