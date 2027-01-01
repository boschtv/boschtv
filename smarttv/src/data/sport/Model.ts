import { KEnum, Regex, toIntOrNull } from '../../core/Kt'
import { equalsIgnoreCase } from '../../kit/strings'
import type { Tournament } from './Tournament'

export type SportName = 'SOCCER' | 'F1' | 'TOURNAMENT' | 'OTHER'

export class Sport extends KEnum<SportName> {
  static readonly entries: Sport[] = []
  private constructor(name: SportName) {
    super(name, Sport.entries.length)
    Sport.entries.push(this)
  }
  static readonly SOCCER = new Sport('SOCCER')
  static readonly F1 = new Sport('F1')
  static readonly TOURNAMENT = new Sport('TOURNAMENT')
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
    /** Where an American club or a rugby club is from ("Edmonton"), for a guide that says no more than that. */
    readonly place: string | null = null,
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
  tournament: Tournament | null
  moments: Moment[]
}

/**
 * A match or an F1 session. [league] is ESPN's code ("ned.1", "uefa.champions", "f1"). [end] is an
 * estimate: ESPN only gives the start. [clock] is ESPN's own text ("61'", "HT", "FT"); empty before
 * the start. Soccer has [home] and [away], F1 has [f1], a tournament has [tournament].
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
    /** A darts or tennis tournament or a fight night: [start] and [end] are then those of the session it is about now. */
    readonly tournament: Tournament | null = null,
    /** Goals and cards so far, from the scoreboard: the minute, not yet the clock time ([Moment.at] is null). */
    readonly moments: Moment[] = [],
  ) {}

  /** `copy(state = EventState.LIVE)` */
  copy(c: Partial<SportEventFields>): SportEvent {
    return new SportEvent(
      c.id ?? this.id, c.sport ?? this.sport, c.league ?? this.league, c.leagueName ?? this.leagueName,
      c.start ?? this.start, c.end ?? this.end, c.state ?? this.state, c.clock ?? this.clock,
      c.home !== undefined ? c.home : this.home, c.away !== undefined ? c.away : this.away,
      c.f1 !== undefined ? c.f1 : this.f1,
      c.tournament !== undefined ? c.tournament : this.tournament, c.moments ?? this.moments,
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
    if (this.f1 !== null) return `${this.f1.grandPrix} · ${this.f1.name}`
    return this.tournament?.name ?? `${this.home?.name ?? ''} - ${this.away?.name ?? ''}`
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
    readonly offsides: number | null = null,
    readonly saves: number | null = null,
    readonly blocked: number | null = null,
    readonly passes: Tries | null = null,
    readonly crosses: Tries | null = null,
    readonly longBalls: Tries | null = null,
    readonly tackles: Tries | null = null,
    readonly interceptions: number | null = null,
    readonly clearances: number | null = null,
  ) {}
}

/** Something tried [all] times that worked [good] times: passes that arrived, tackles that were won. */
export class Tries {
  constructor(readonly good: number, readonly all: number) {}

  /** What part worked, 0 to 100; null when nothing was tried. */
  get percent(): number | null {
    return this.all <= 0 ? null : Math.round((100 * this.good) / this.all)
  }
}

export enum ShotEnd { GOAL = 'GOAL', TARGET = 'TARGET', OFF = 'OFF', BLOCKED = 'BLOCKED' }

/**
 * A shot and where it was taken: [x] 0 to 100 towards the goal that is attacked, [y] 0 to 100 from the right of the side
 * that attacks to its left. [minute] as ESPN writes it ("45'+3'").
 */
export class Shot {
  constructor(
    readonly minute: string,
    readonly player: string,
    readonly home: boolean,
    readonly end: ShotEnd,
    readonly x: number,
    readonly y: number,
  ) {}
}

export enum Form { WON = 'WON', DRAWN = 'DRAWN', LOST = 'LOST' }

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
    /** From about an hour before the start; null until then. */
    readonly homeLineUp: LineUp | null = null,
    readonly awayLineUp: LineUp | null = null,
    /** Every shot in the order they came; empty where ESPN has no positions. */
    readonly shots: Shot[] = [],
    /** Each side's matches before this one, at most five, the last one last. */
    readonly homeForm: Form[] = [],
    readonly awayForm: Form[] = [],
  ) {}
}

/** Who plays for one side: [rows] from the goalkeeper forward, each from left to right as the side itself sees it. */
export class LineUp {
  constructor(
    readonly formation: string | null,
    readonly rows: Player[][],
    readonly bench: Player[],
    /** The shirt, "ffffff". */
    readonly color: string | null,
    /** The second colour of the shirt. */
    readonly trim: string | null = null,
    /** Plays in the home shirt, the one everybody knows. */
    readonly homeKit: boolean = false,
    readonly teamId: string = '',
  ) {}

  /** Whether nearly everyone has a photo. A few photos between shirts would look broken: then it is shirts for all. */
  get photos(): boolean {
    const all = this.rows.reduce<Player[]>((a, r) => a.concat(r), [])
    return all.length > 0 && all.filter((it) => it.photo !== null).length >= all.length - 2
  }
}

/** [off] and [on]: the minute he was replaced or came on. [forName]: whom he came on for. */
export class Player {
  constructor(
    readonly name: string,
    readonly shortName: string,
    readonly number: string | null,
    readonly off: string | null = null,
    readonly on: string | null = null,
    readonly forName: string | null = null,
    readonly goals: number = 0,
    readonly yellow: boolean = false,
    readonly red: boolean = false,
    readonly photo: string | null = null,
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
    readonly teamId: string = '',
    /** Lost after extra time, which ice hockey counts apart. */
    readonly lostLate: number = 0,
  ) {}

  get goalDifference(): number {
    return this.goalsFor - this.goalsAgainst
  }
}

/**
 * One table of a competition: most have one, American leagues one for each half of the country ([short]: "East").
 * [season] is ESPN's year for it, [seasonName] how it is written ("2026–27").
 */
export class TableGroup {
  constructor(
    readonly name: string, readonly short: string, readonly season: number | null, readonly seasonName: string | null, readonly rows: TableRow[],
  ) {}
}

/** A driver or a team in the championship. [abbreviation] is the three-letter code ("VER"), when ESPN has one. */
export class Standing {
  constructor(readonly rank: number, readonly name: string, readonly abbreviation: string | null, readonly points: number) {}
}

export class F1Standings {
  constructor(readonly drivers: Standing[], readonly constructors: Standing[]) {}
}

/**
 * A competition worth showing to a Dutch viewer. [path] is where ESPN keeps it ("rugby/180659"), for the sports that are
 * not football. [art] is where its logo is, with % for the version; null for one without a logo that can be read.
 */
export class League {
  constructor(
    readonly code: string,
    readonly name: string,
    readonly path: string = '',
    readonly kind: SportKind = SportKind.FOOTBALL,
    readonly minutes: number = 120,
    readonly art: string | null = null,
  ) {}

  /** Plays nearly every day: a month of it is too much to ask for at once. */
  get daily(): boolean {
    return this.kind === SportKind.BASKETBALL || this.kind === SportKind.ICE_HOCKEY
  }

  /** Its logo, small; [dark]: the version for a dark background. */
  logo(dark: boolean): string | null {
    return this.art === null ? null : 'https://a.espncdn.com/combiner/i?img=/' + this.art.replace('%', dark ? '500-dark' : '500') + '&w=96&h=96&transparent=true'
  }
}

/** Dutch first, then the European cups, the big five, and the national-team tournaments (empty when not on). */
const soccer: League[] = [
  new League('ned.1', 'Eredivisie', '', SportKind.FOOTBALL, 120, 'i/leaguelogos/soccer/%/11.png'),
  new League('ned.2', 'Keuken Kampioen Divisie', '', SportKind.FOOTBALL, 120, 'i/leaguelogos/soccer/%/105.png'),
  new League('ned.cup', 'KNVB Beker', '', SportKind.FOOTBALL, 120, 'i/leaguelogos/soccer/%/2196.png'),
  new League('uefa.champions', 'Champions League', '', SportKind.FOOTBALL, 120, 'i/leaguelogos/soccer/%/2.png'),
  new League('uefa.europa', 'Europa League', '', SportKind.FOOTBALL, 120, 'i/leaguelogos/soccer/%/2310.png'),
  new League('uefa.europa.conf', 'Conference League', '', SportKind.FOOTBALL, 120, 'i/leaguelogos/soccer/%/20296.png'),
  new League('eng.1', 'Premier League', '', SportKind.FOOTBALL, 120, 'i/leaguelogos/soccer/%/23.png'),
  new League('esp.1', 'LaLiga', '', SportKind.FOOTBALL, 120, 'i/leaguelogos/soccer/%/15.png'),
  new League('ger.1', 'Bundesliga', '', SportKind.FOOTBALL, 120, 'i/leaguelogos/soccer/%/10.png'),
  new League('ita.1', 'Serie A', '', SportKind.FOOTBALL, 120, 'i/leaguelogos/soccer/%/12.png'),
  new League('fra.1', 'Ligue 1', '', SportKind.FOOTBALL, 120, 'i/leaguelogos/soccer/%/9.png'),
  new League('fifa.world', 'World Cup', '', SportKind.FOOTBALL, 120, 'i/leaguelogos/soccer/%/4.png'),
  new League('uefa.euro', 'European Championship', '', SportKind.FOOTBALL, 120, 'i/leaguelogos/soccer/%/74.png'),
  new League('uefa.nations', 'Nations League', '', SportKind.FOOTBALL, 120, 'i/leaguelogos/soccer/%/2395.png'),
  new League('fifa.worldq.uefa', 'World Cup qualifying', '', SportKind.FOOTBALL, 120, 'i/leaguelogos/soccer/%/67.png'),
  new League('uefa.euroq', 'Euro qualifying', '', SportKind.FOOTBALL, 120, 'i/leaguelogos/soccer/%/56.png'),
  new League('uefa.super_cup', 'UEFA Super Cup', '', SportKind.FOOTBALL, 120, 'i/leaguelogos/soccer/%/1272.png'),
  new League('fifa.friendly', 'Friendly', '', SportKind.FOOTBALL, 120, 'i/leaguelogos/soccer/%/53.png'),
]

const f1 = new League('f1', 'Formula 1', '', SportKind.MOTORSPORT, 120, 'i/teamlogos/leagues/%/f1.png')

/** The other team sports ESPN has with crests, colours and scores. [League.minutes] is about how long one takes on air. */
const other: League[] = [
  new League('nba', 'NBA', 'basketball/nba', SportKind.BASKETBALL, 150, 'i/teamlogos/leagues/%/nba.png'),
  new League('nfl', 'NFL', 'football/nfl', SportKind.AMERICAN_FOOTBALL, 200, 'i/teamlogos/leagues/%/nfl.png'),
  new League('nhl', 'NHL', 'hockey/nhl', SportKind.ICE_HOCKEY, 160, 'i/teamlogos/leagues/%/nhl.png'),
  new League('rugby.sixnations', 'Six Nations', 'rugby/180659', SportKind.RUGBY, 120, 'guid/3c68c9b2-7e7c-3a78-9f96-cb954d22809d/logos/default-dark.png'),
  new League('rugby.worldcup', 'Rugby World Cup', 'rugby/164205', SportKind.RUGBY),
  new League('rugby.championship', 'The Rugby Championship', 'rugby/244293', SportKind.RUGBY),
  new League('rugby.test', 'Rugby Test Match', 'rugby/289234', SportKind.RUGBY),
  new League('rugby.champions', 'Rugby Champions Cup', 'rugby/271937', SportKind.RUGBY),
  new League('rugby.urc', 'United Rugby Championship', 'rugby/270557', SportKind.RUGBY),
  new League('rugby.prem', 'Prem Rugby', 'rugby/267979', SportKind.RUGBY),
  new League('rugby.top14', 'Top 14', 'rugby/270559', SportKind.RUGBY),
]

export const Leagues = {
  soccer,
  f1,
  other,

  /** The competition with this [code] (SportEvent.league), when it is one of these. */
  of: (code: string): League | null => soccer.concat(f1, other).find((it) => it.code === code) ?? null,

  /** What can be followed whole, and where a club to follow is picked from. */
  toFollow: [f1,
    ...soccer.filter((it) => ['ned.1', 'ned.2', 'eng.1', 'esp.1', 'ger.1', 'ita.1', 'fra.1', 'ned.cup', 'uefa.champions', 'uefa.europa', 'uefa.europa.conf', 'uefa.nations'].indexOf(it.code) >= 0),
    ...other.filter((it) => ['nba', 'nfl', 'nhl', 'rugby.sixnations', 'rugby.prem', 'rugby.top14'].indexOf(it.code) >= 0),
  ] as League[],

  topFive: new Set(['eng.1', 'esp.1', 'ger.1', 'ita.1', 'fra.1']),
  tournaments: new Set(['fifa.world', 'uefa.euro', 'uefa.nations', 'fifa.worldq.uefa', 'uefa.euroq']),
}
