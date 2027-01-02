// Recorded ESPN answers from 2026-12-09 (Champions League evening, early second half), for the tests.
import { JsonObj, asObj } from '../../core/Json'
import championsLeague from './fixtures/champions-league.json'
import clubSeasonNba from './fixtures/club-season-nba.json'
import clubSeason from './fixtures/club-season.json'
import clubSquadNhl from './fixtures/club-squad-nhl.json'
import clubSquad from './fixtures/club-squad.json'
import conferenceLeague from './fixtures/conference-league.json'
import eredivisieTable from './fixtures/eredivisie-table.json'
import f1AbuDhabi from './fixtures/f1-abu-dhabi.json'
import f1SaoPauloSprint from './fixtures/f1-sao-paulo-sprint.json'
import f1Standings from './fixtures/f1-standings.json'
import nbaTable from './fixtures/nba-table.json'
import nba from './fixtures/nba.json'
import nflTable from './fixtures/nfl-table.json'
import nhlTable from './fixtures/nhl-table.json'
import nhl from './fixtures/nhl.json'
import rugbyPremTable from './fixtures/rugby-prem-table.json'
import rugbyPrem from './fixtures/rugby-prem.json'
import rugbyTop14Table from './fixtures/rugby-top14-table.json'
import scoreboardEuropaHalftime from './fixtures/scoreboard-europa-halftime.json'
import summaryArsenalRealFinal from './fixtures/summary-arsenal-real-final.json'
import summaryArsenalReal from './fixtures/summary-arsenal-real.json'
import summaryLineups from './fixtures/summary-lineups.json'
import summaryNba from './fixtures/summary-nba.json'
import summaryNfl from './fixtures/summary-nfl.json'
import summaryNhl from './fixtures/summary-nhl.json'
import summaryRugbyBefore from './fixtures/summary-rugby-before.json'
import summaryRugbyClub from './fixtures/summary-rugby-club.json'
import summaryRugby from './fixtures/summary-rugby.json'
import summaryShots from './fixtures/summary-shots.json'
import tennis from './fixtures/tennis.json'
import ufc from './fixtures/ufc.json'

const files: { [name: string]: unknown } = {
  'champions-league.json': championsLeague,
  'club-season-nba.json': clubSeasonNba,
  'club-season.json': clubSeason,
  'club-squad-nhl.json': clubSquadNhl,
  'club-squad.json': clubSquad,
  'conference-league.json': conferenceLeague,
  'eredivisie-table.json': eredivisieTable,
  'f1-abu-dhabi.json': f1AbuDhabi,
  'f1-sao-paulo-sprint.json': f1SaoPauloSprint,
  'f1-standings.json': f1Standings,
  'nba-table.json': nbaTable,
  'nba.json': nba,
  'nfl-table.json': nflTable,
  'nhl-table.json': nhlTable,
  'nhl.json': nhl,
  'rugby-prem-table.json': rugbyPremTable,
  'rugby-prem.json': rugbyPrem,
  'rugby-top14-table.json': rugbyTop14Table,
  'scoreboard-europa-halftime.json': scoreboardEuropaHalftime,
  'summary-arsenal-real-final.json': summaryArsenalRealFinal,
  'summary-arsenal-real.json': summaryArsenalReal,
  'summary-lineups.json': summaryLineups,
  'summary-nba.json': summaryNba,
  'summary-nfl.json': summaryNfl,
  'summary-nhl.json': summaryNhl,
  'summary-rugby-before.json': summaryRugbyBefore,
  'summary-rugby-club.json': summaryRugbyClub,
  'summary-rugby.json': summaryRugby,
  'summary-shots.json': summaryShots,
  'tennis.json': tennis,
  'ufc.json': ufc,
}

/** `fixture("champions-league.json")` of the Kotlin tests. */
export function fixture(name: string): JsonObj {
  return asObj(files[name]) as JsonObj
}

/** `at("2026-12-09T20:00:00Z")`: the instant as epoch milliseconds. */
export function at(iso: string): number {
  return Date.parse(iso)
}
