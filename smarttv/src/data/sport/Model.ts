import { KEnum, Regex, toIntOrNull } from '../../core/Kt'
import { equalsIgnoreCase } from '../../kit/strings'

export type SportName = 'SOCCER' | 'F1' | 'OTHER'

export class Sport extends KEnum<SportName> {
  static readonly entries: Sport[] = []
  private constructor(name: SportName) {
    super(name, Sport.entries.length)
    Sport.entries.push(this)
  }
  static readonly SOCCER = new Sport('SOCCER')
  static readonly F1 = new Sport('F1')
  static readonly OTHER = new Sport('OTHER')
}

/** Which sport it is to look at: what a tile's own design goes by ([SportTile]). */
export type SportKindName =
  | 'FOOTBALL' | 'MOTORSPORT' | 'TENNIS' | 'DARTS' | 'SNOOKER' | 'CYCLING' | 'GOLF'
  | 'BASKETBALL' | 'ICE_HOCKEY' | 'HOCKEY' | 'RUGBY' | 'AMERICAN_FOOTBALL' | 'FIGHTING' | 'WINTER' | 'ATHLETICS' | 'OTHER'

export class SportKind extends KEnum<SportKindName> {
  static readonly entries: SportKind[] = []
  private constructor(name: SportKindName) {
    super(name, SportKind.entries.length)
    SportKind.entries.push(this)
  }
  static readonly FOOTBALL = new SportKind('FOOTBALL')
  static readonly MOTORSPORT = new SportKind('MOTORSPORT')
  static readonly TENNIS = new SportKind('TENNIS')
  static readonly DARTS = new SportKind('DARTS')
  static readonly SNOOKER = new SportKind('SNOOKER')
  static readonly CYCLING = new SportKind('CYCLING')
  static readonly GOLF = new SportKind('GOLF')
  static readonly BASKETBALL = new SportKind('BASKETBALL')
  static readonly ICE_HOCKEY = new SportKind('ICE_HOCKEY')
  static readonly HOCKEY = new SportKind('HOCKEY')
  static readonly RUGBY = new SportKind('RUGBY')
  static readonly AMERICAN_FOOTBALL = new SportKind('AMERICAN_FOOTBALL')
  static readonly FIGHTING = new SportKind('FIGHTING')
  static readonly WINTER = new SportKind('WINTER')
  static readonly ATHLETICS = new SportKind('ATHLETICS')
  static readonly OTHER = new SportKind('OTHER')
}

export type EventStateName = 'PRE' | 'LIVE' | 'DONE'

export class EventState extends KEnum<EventStateName> {
  static readonly entries: EventState[] = []
  private constructor(name: EventStateName) {
    super(name, EventState.entries.length)
    EventState.entries.push(this)
  }
  static readonly PRE = new EventState('PRE')
  static readonly LIVE = new EventState('LIVE')
  static readonly DONE = new EventState('DONE')
}

/** One side of a match. [aliases] are the other names guides use for the club ("Inter" for "Internazionale"). */
export class Team {
  constructor(
    readonly id: string,
    readonly name: string,
    readonly shortName: string,
    readonly abbreviation: string,
    readonly aliases: string[],
    readonly logo: string | null,
    readonly score: number | null,
    /** The club's colours as ESPN has them ("e20520"), for its side of a tile; null where it has none. */
    readonly color: string | null = null,
    readonly alternateColor: string | null = null,
  ) {}
}

export type SessionKindName = 'PRACTICE' | 'QUALIFYING' | 'SPRINT_QUALIFYING' | 'SPRINT' | 'RACE'

export class SessionKind extends KEnum<SessionKindName> {
  static readonly entries: SessionKind[] = []
  private constructor(name: SessionKindName) {
    super(name, SessionKind.entries.length)
    SessionKind.entries.push(this)
  }
  static readonly PRACTICE = new SessionKind('PRACTICE')
  static readonly QUALIFYING = new SessionKind('QUALIFYING')
  static readonly SPRINT_QUALIFYING = new SessionKind('SPRINT_QUALIFYING')
  static readonly SPRINT = new SessionKind('SPRINT')
  static readonly RACE = new SessionKind('RACE')
}

/** A driver's place in a session: [position] 1 is the fastest or the winner. */
export class Driver {
  constructor(
    readonly position: number,
    readonly name: string,
    readonly shortName: string,
    readonly country: string | null,
  ) {}
}

/**
 * One session of a Grand Prix weekend. [number] tells the practice sessions apart (1 to 3), 0 otherwise.
 * [order] is everyone from first to last, empty before the start; [lap] the one being driven, in a race.
 */
export class F1Session {
  constructor(
    readonly grandPrix: string,
    readonly kind: SessionKind,
    readonly number: number,
    readonly name: string,
    readonly circuit: string | null,
    readonly order: Driver[],
    readonly lap: number | null = null,
  ) {}

  /** The podium, as far as there is one. */
  get top(): Driver[] {
    return this.order.slice(0, 3)
  }
}

export type MomentKindName = 'GOAL' | 'YELLOW' | 'RED'

export class MomentKind extends KEnum<MomentKindName> {
  static readonly entries: MomentKind[] = []
  private constructor(name: MomentKindName) {
    super(name, MomentKind.entries.length)
    MomentKind.entries.push(this)
  }
  static readonly GOAL = new MomentKind('GOAL')
  static readonly YELLOW = new MomentKind('YELLOW')
  static readonly RED = new MomentKind('RED')
}

/**
 * A goal or a card, with the clock time it happened ([at], from ESPN's "wallclock"): what a replay
 * jumps back to on a channel with catch-up. [at] is null where ESPN gives no time.
 */
export class Moment {
  constructor(
    readonly kind: MomentKind,
    readonly minute: string,
    readonly player: string,
    readonly home: boolean,
    readonly at: number | null,
    readonly penalty: boolean = false,
    readonly ownGoal: boolean = false,
  ) {}
}

const digits = new Regex('\\d+')

export interface SportEventFields {
  id: string
  sport: Sport
  league: string
  leagueName: string
  start: number
  end: number
  state: EventState
  clock: string
  home: Team | null
  away: Team | null
  f1: F1Session | null
  moments: Moment[]
}

/**
 * A match or an F1 session. [league] is ESPN's code ("ned.1", "uefa.champions", "f1"). [end] is an
 * estimate: ESPN only gives the start. [clock] is ESPN's own text ("61'", "HT", "FT"); empty before
 * the start. Soccer has [home] and [away], F1 has [f1].
 */
export class SportEvent implements SportEventFields {
  constructor(
    readonly id: string,
    readonly sport: Sport,
    readonly league: string,
    readonly leagueName: string,
    readonly start: number,
    readonly end: number,
    readonly state: EventState,
    readonly clock: string,
    readonly home: Team | null = null,
    readonly away: Team | null = null,
    readonly f1: F1Session | null = null,
    /** Goals and cards so far, from the scoreboard: the minute, not yet the clock time ([Moment.at] is null). */
    readonly moments: Moment[] = [],
  ) {}

  /** `copy(state = EventState.LIVE)` */
  copy(c: Partial<SportEventFields>): SportEvent {
    return new SportEvent(
      c.id ?? this.id, c.sport ?? this.sport, c.league ?? this.league, c.leagueName ?? this.leagueName,
      c.start ?? this.start, c.end ?? this.end, c.state ?? this.state, c.clock ?? this.clock,
      c.home !== undefined ? c.home : this.home, c.away !== undefined ? c.away : this.away,
      c.f1 !== undefined ? c.f1 : this.f1, c.moments ?? this.moments,
    )
  }

  /** Two sides against each other, with a score: football and the other team sports. */
  get teams(): boolean {
    return this.home !== null && this.away !== null
  }

  /** The break of a match: half time, or the match is over. */
  get atBreak(): boolean {
    return this.state === EventState.DONE || equalsIgnoreCase(this.clock, 'HT')
  }

  /** In the second half (or at half time): the next break is full time. Read from ESPN's clock ("67'", "HT"), which only football has. */
  get secondHalf(): boolean {
    if (this.sport !== Sport.SOCCER) return false
    if (equalsIgnoreCase(this.clock, 'HT')) return true
    const m = digits.find(this.clock)
    const n = (m === null ? null : toIntOrNull(m.value)) ?? 0
    return n > 45 && this.clock.indexOf("45'") !== 0
  }

  get title(): string {
    return this.f1 !== null ? `${this.f1.grandPrix} · ${this.f1.name}` : `${this.home?.name ?? ''} - ${this.away?.name ?? ''}`
  }
}

/** Numbers for one side of a match; null where ESPN has none (yet). */
export class SideStats {
  constructor(
    readonly possession: number | null,
    readonly shots: number | null,
    readonly onTarget: number | null,
    readonly corners: number | null,
    readonly fouls: number | null,
    readonly yellowCards: number | null,
    readonly redCards: number | null,
  ) {}
}

/** [minute] as ESPN writes it ("45'+3'"). */
export class Goal {
  constructor(
    readonly minute: string,
    readonly scorer: string,
    readonly home: boolean,
    readonly penalty: boolean,
    readonly ownGoal: boolean,
  ) {}
}

export class RedCard {
  constructor(readonly minute: string, readonly player: string, readonly home: boolean) {}
}

export class MatchStats {
  constructor(
    readonly home: SideStats,
    readonly away: SideStats,
    readonly goals: Goal[],
    readonly redCards: RedCard[],
    /** Goals and cards in the order they happened. */
    readonly moments: Moment[] = [],
  ) {}
}

/** A line of a league table. [note] is what the place leads to ("Champions League", "Relegation"). */
export class TableRow {
  constructor(
    readonly rank: number,
    readonly team: string,
    readonly shortName: string,
    readonly abbreviation: string,
    readonly logo: string | null,
    readonly played: number,
    readonly won: number,
    readonly drawn: number,
    readonly lost: number,
    readonly goalsFor: number,
    readonly goalsAgainst: number,
    readonly points: number,
    readonly note: string | null,
  ) {}

  get goalDifference(): number {
    return this.goalsFor - this.goalsAgainst
  }
}

/** A driver or a team in the championship. [abbreviation] is the three-letter code ("VER"), when ESPN has one. */
export class Standing {
  constructor(readonly rank: number, readonly name: string, readonly abbreviation: string | null, readonly points: number) {}
}

export class F1Standings {
  constructor(readonly drivers: Standing[], readonly constructors: Standing[]) {}
}

/** A competition worth showing to a Dutch viewer. [path] is where ESPN keeps it ("rugby/180659"), for the sports that are not football. */
export class League {
  constructor(
    readonly code: string,
    readonly name: string,
    readonly path: string = '',
    readonly kind: SportKind = SportKind.FOOTBALL,
    readonly minutes: number = 120,
  ) {}
}

export const Leagues = {
  /** Dutch first, then the European cups, the big five, and the national-team tournaments (empty when not on). */
  soccer: [
    new League('ned.1', 'Eredivisie'),
    new League('ned.2', 'Keuken Kampioen Divisie'),
    new League('ned.cup', 'KNVB Beker'),
    new League('uefa.champions', 'Champions League'),
    new League('uefa.europa', 'Europa League'),
    new League('uefa.europa.conf', 'Conference League'),
    new League('eng.1', 'Premier League'),
    new League('esp.1', 'LaLiga'),
    new League('ger.1', 'Bundesliga'),
    new League('ita.1', 'Serie A'),
    new League('fra.1', 'Ligue 1'),
    new League('fifa.world', 'World Cup'),
    new League('uefa.euro', 'European Championship'),
    new League('uefa.nations', 'Nations League'),
    new League('fifa.worldq.uefa', 'World Cup qualifying'),
    new League('uefa.euroq', 'Euro qualifying'),
    new League('uefa.super_cup', 'UEFA Super Cup'),
    new League('fifa.friendly', 'Friendly'),
  ] as League[],

  f1: new League('f1', 'Formula 1', '', SportKind.MOTORSPORT),

  /** The other team sports ESPN has with crests, colours and scores. [League.minutes] is about how long one takes on air. */
  other: [
    new League('nba', 'NBA', 'basketball/nba', SportKind.BASKETBALL, 150),
    new League('nfl', 'NFL', 'football/nfl', SportKind.AMERICAN_FOOTBALL, 200),
    new League('nhl', 'NHL', 'hockey/nhl', SportKind.ICE_HOCKEY, 160),
    new League('rugby.sixnations', 'Six Nations', 'rugby/180659', SportKind.RUGBY),
    new League('rugby.worldcup', 'Rugby World Cup', 'rugby/164205', SportKind.RUGBY),
    new League('rugby.championship', 'The Rugby Championship', 'rugby/244293', SportKind.RUGBY),
    new League('rugby.test', 'Rugby Test Match', 'rugby/289234', SportKind.RUGBY),
    new League('rugby.champions', 'Rugby Champions Cup', 'rugby/271937', SportKind.RUGBY),
    new League('rugby.urc', 'United Rugby Championship', 'rugby/270557', SportKind.RUGBY),
    new League('rugby.prem', 'Prem Rugby', 'rugby/267979', SportKind.RUGBY),
    new League('rugby.top14', 'Top 14', 'rugby/270559', SportKind.RUGBY),
  ] as League[],

  topFive: new Set(['eng.1', 'esp.1', 'ger.1', 'ita.1', 'fra.1']),
  tournaments: new Set(['fifa.world', 'uefa.euro', 'uefa.nations', 'fifa.worldq.uefa', 'uefa.euroq']),
}
