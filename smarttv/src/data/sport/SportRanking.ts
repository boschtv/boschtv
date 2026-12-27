import { compareBy, distinctBy, sortedWith } from '../../kit/collections'
import { EventState, Leagues, SessionKind, SportEvent, SportKind, Team } from './Model'
import { Names } from './Names'
import { Stage } from './Tournament'

const HOUR = 3600_000

const dutchClubs = new Set([
  'ajax', 'ajax amsterdam', 'psv', 'psv eindhoven', 'feyenoord', 'az', 'az alkmaar', 'fc twente', 'twente', 'fc utrecht',
  'utrecht', 'heerenveen', 'sc heerenveen', 'nec', 'nec nijmegen', 'go ahead eagles', 'sparta rotterdam', 'fortuna sittard',
  'pec zwolle', 'heracles almelo', 'nac breda', 'fc groningen', 'groningen', 'willem ii', 'excelsior', 'telstar',
  'fc volendam', 'rkc waalwijk', 'vitesse', 'almere city', 'netherlands',
])

function isDutch(t: Team | null): boolean {
  return t !== null && (dutchClubs.has(Names.fold(t.name)) || dutchClubs.has(Names.fold(t.shortName)))
}

/** Order of the "Live sport" row, for a Dutch viewer. */
export const SportRanking = {
  /**
   * What is on now first, then what starts soon, then the rest of the day, then results of the last few
   * hours. Within each: Dutch clubs and the Eredivisie, the Champions League, the other European cups,
   * the big five leagues, the rest. An F1 race sits with the Dutch matches, qualifying and sprint with
   * the Champions League, practice below the big five. The World Darts Championship comes with the Champions League, its last days on top;
   * a fight night with the European cups, tennis below the big five. Finished events older than three hours and
   * events more than a day away are left out.
   */
  rank(events: SportEvent[], now: number = Date.now()): SportEvent[] {
    const group = (e: SportEvent): number => {
      switch (e.state) {
        case EventState.LIVE: return 0
        case EventState.PRE: return e.start - now < 3 * HOUR ? 1 : 2
        default: return 3
      }
    }
    const kept = events.filter((e) => {
      switch (e.state) {
        case EventState.LIVE: return true
        case EventState.PRE: return e.start - now < 24 * HOUR
        default: return now - e.end < 3 * HOUR
      }
    })
    return sortedWith(
      distinctBy(kept, (e) => e.id),
      compareBy<SportEvent>((e) => group(e), (e) => SportRanking.weight(e), (e) => (e.state === EventState.DONE ? -e.start : e.start)),
    )
  },

  /** Lower comes first. */
  weight(e: SportEvent): number {
    if (e.f1 !== null) {
      switch (e.f1.kind) {
        case SessionKind.RACE: return 0
        case SessionKind.QUALIFYING:
        case SessionKind.SPRINT: return 1
        case SessionKind.SPRINT_QUALIFYING: return 2
        default: return 4
      }
    }
    const t = e.tournament
    if (t !== null) {
      const bouts = t.sessions.find((it) => it.start === e.start)?.bouts ?? []
      const late = bouts.some((it) => it.stage === Stage.QUARTER_FINAL || it.stage === Stage.SEMI_FINAL || it.stage === Stage.FINAL)
      if (t.kind === SportKind.DARTS) return late ? 0 : 1
      if (t.kind === SportKind.FIGHTING) return 2
      return late ? 3 : 4
    }
    // The second division has clubs of the first one's past (Vitesse, NAC): it stays below the European cups.
    if (e.league === 'ned.2') return 2
    if (e.league === 'ned.1' || e.league === 'ned.cup' || isDutch(e.home) || isDutch(e.away)) return 0
    if (e.league === 'uefa.champions' || Leagues.tournaments.has(e.league)) return 1
    if (e.league === 'uefa.europa' || e.league === 'uefa.europa.conf') return 2
    if (Leagues.topFive.has(e.league)) return 3
    return 5
  },
}
