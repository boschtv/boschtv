import { compareBy, distinctBy, mapNotNull, sortedBy, sortedByDescending, sortedWith } from '../../kit/collections'
import { Follows, type Follow } from './Follows'
import { LiveSport } from './LiveSport'
import { EventState, type League, type SportEvent, type SportKind, type TableRow } from './Model'
import { SportTile } from './SportTile'
import { StatsLeagues } from './StatsLeagues'

/** A followed club for the Stats page. [leagues]: where it plays, its own country before Europe. [color]: its own one, dark enough for white text. */
export interface Club {
  readonly key: string
  readonly kind: SportKind
  readonly id: string
  readonly name: string
  readonly logo: string | null
  readonly color: string
  readonly leagues: League[]
}

/** Where a club stands: its line in the table of [league]. */
export interface ClubPlace {
  readonly league: League
  readonly row: TableRow
}

/** Where a football player plays, from the back to the front; null in any other sport. */
export type Role = 'KEEPER' | 'DEFENDER' | 'MIDFIELDER' | 'FORWARD'

/** A player of a club. [position] as ESPN says it ("Center"), [goals] those of this season in football. */
export interface Member {
  readonly id: string
  readonly name: string
  readonly number: string | null
  readonly role: Role | null
  readonly position: string | null
  readonly photo: string | null
  readonly goals: number
}

/** How many names there are under "Top scorers". */
const SCORERS = 5

const order = (e: SportEvent): number => (e.state === EventState.LIVE ? 0 : e.state === EventState.PRE ? 1 : 2)

/** What the rows "Today" and "Your clubs" of the Stats page go by. */
export const Clubs = {
  /** The clubs in [follows], by what is known without asking ESPN. */
  of(follows: Follow[]): Club[] {
    return mapNotNull(follows, (f): Club | null => {
      const kind = Follows.sportOf(f)
      if (kind === null || StatsLeagues.SPORTS.indexOf(kind) < 0 || Follows.isLeague(f) || Follows.isSport(f)) return null
      return { key: f.key, kind, id: f.key.slice(f.key.indexOf(':') + 1), name: f.name, logo: f.logo, color: SportTile.colours(null, null)[0], leagues: [] }
    })
  },

  /** Whether [club] plays in [e]. */
  plays(club: Club, e: SportEvent): boolean {
    return Follows.clubs(e).some(([key]) => key === club.key)
  },

  /**
   * Today's matches with numbers to show: those of a followed club first, then what is being played, what is to come
   * and what is over. Within those the competitions the viewer has something with ([known]) before the others.
   */
  today(events: SportEvent[], follows: Follow[], known: (e: SportEvent) => boolean): SportEvent[] {
    const mine = new Set(follows.map((it) => it.key))
    return sortedWith(
      distinctBy(events.filter((it) => it.teams && LiveSport.hasStats(it)), (it) => it.id),
      compareBy<SportEvent>(
        (e) => (Follows.clubs(e).some(([key]) => mine.has(key)) ? 0 : 1), order, (e) => (known(e) ? 0 : 1),
        (e) => (e.state === EventState.DONE ? -e.start : e.start),
      ),
    )
  },

  /** The matches as they are now, each where it stood: nothing moves from under the remote. What is new comes last. */
  refreshed(shown: SportEvent[], now: SportEvent[]): SportEvent[] {
    const by = new Map(now.map((it): [string, SportEvent] => [it.id, it]))
    const had = new Set(shown.map((it) => it.id))
    return shown.map((it) => by.get(it.id) ?? it).concat(now.filter((it) => !had.has(it.id)))
  },

  /** What the club played, the latest first; a match under way is the first of them. */
  results(season: SportEvent[]): SportEvent[] {
    return sortedByDescending(season.filter((it) => it.state !== EventState.PRE), (it) => it.start)
  },

  /** What it plays next, the first one first. */
  coming(season: SportEvent[]): SportEvent[] {
    return sortedBy(season.filter((it) => it.state === EventState.PRE), (it) => it.start)
  },

  /** Its own country's competitions before the European ones: that is the table and the squad a club is known by. */
  ownFirst(leagues: League[]): League[] {
    return sortedBy(leagues, (it) => (it.code.indexOf('uefa.') === 0 ? 1 : 0))
  },

  /** Who scored most, when anyone did. */
  scorers(squad: Member[]): Member[] {
    return sortedByDescending(squad.filter((it) => it.goals > 0), (it) => it.goals).slice(0, SCORERS)
  },

  /** The squad by role, from the keepers to the forwards; the players without one last. */
  byRole(squad: Member[]): Array<[Role | null, Member[]]> {
    return ROLES.map((role): [Role | null, Member[]] => [role, squad.filter((it) => it.role === role)]).filter(([, members]) => members.length > 0)
  },
}

const ROLES: ReadonlyArray<Role | null> = ['KEEPER', 'DEFENDER', 'MIDFIELDER', 'FORWARD', null]
