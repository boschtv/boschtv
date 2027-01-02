package nl.boschtv.tv.sport

import nl.boschtv.tv.data.sport.Clubs
import nl.boschtv.tv.data.sport.EspnParser
import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.Follow
import nl.boschtv.tv.data.sport.Leagues
import nl.boschtv.tv.data.sport.Role
import nl.boschtv.tv.data.sport.Sport
import nl.boschtv.tv.data.sport.SportEvent
import nl.boschtv.tv.data.sport.SportKind
import nl.boschtv.tv.data.sport.Team
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ClubsTest {
    private fun match(id: String, start: Long, state: EventState, home: String = "1", league: String = "ned.1") =
        SportEvent(id, Sport.SOCCER, league, "", start, start + 1, state, "", Team(home, "Club $home", "C$home", "C$home", emptyList(), null, null), Team("99", "Away", "Away", "AWA", emptyList(), null, null))

    private val ajax = listOf(Follow(1, "FOOTBALL:139", "Ajax", "https://x/139.png"))

    @Test fun theSeasonOfAClubInEveryCompetition() {
        val season = EspnParser.soccer(fixture("club-season.json"))
        assertEquals(listOf("club.friendly", "ned.1", "ned.1", "ned.1", "ned.1", "ned.1"), season.map { it.league })
        assertEquals(Leagues.of("ned.1")!!.name, season[1].leagueName)
        // The score is an object here, and there is none before the match.
        assertEquals(listOf(null to null, 0 to 0, 2 to 1, 4 to 0), listOf(season[0], season[3], season[4], season[5]).map { it.home?.score to it.away?.score })
        assertEquals(listOf("401875507", "401875520", "401875528"), Clubs.results(season).map { it.id })
        assertEquals(listOf("401934397", "401875499", "401875492"), Clubs.coming(season).map { it.id })
        assertTrue(season.all(Clubs.of(ajax).single()::plays))
    }

    @Test fun anAmericanSeasonHasItsLeague() {
        val season = EspnParser.other(fixture("club-season-nba.json"), Leagues.of("nba")!!)
        assertEquals(listOf("nba", "nba"), season.map { it.league })
        assertEquals(setOf(111, 116), setOf(season[0].home?.score, season[0].away?.score))
    }

    @Test fun theSquadWithItsScorers() {
        val squad = EspnParser.squad(fixture("club-squad.json"))
        assertEquals(listOf(Role.KEEPER, Role.KEEPER, Role.DEFENDER, Role.DEFENDER, Role.MIDFIELDER, Role.MIDFIELDER, Role.FORWARD, Role.FORWARD), squad.map { it.role })
        assertEquals(setOf("Tolu Arokodare", "Julian Brandt"), Clubs.scorers(squad).take(2).map { it.name }.toSet())
        assertTrue(Clubs.scorers(squad).all { it.goals > 0 })
        assertTrue(squad.first().photo!!.startsWith("https://"))
    }

    @Test fun aSquadByLineIsOneList() {
        val squad = EspnParser.squad(fixture("club-squad-nhl.json"))
        assertEquals(5, squad.size)
        assertTrue(squad.all { it.role == null && it.position != null })
    }

    @Test fun todayHasYourClubsFirstThenWhatIsOn() {
        val events = listOf(match("done", 10, EventState.DONE), match("later", 60, EventState.PRE), match("soon", 50, EventState.PRE), match("live", 40, EventState.LIVE),
            match("liveKnown", 41, EventState.LIVE, league = "eng.1"), match("mine", 70, EventState.PRE, home = "139"), match("justDone", 20, EventState.DONE))
        assertEquals(listOf("mine", "liveKnown", "live", "soon", "later", "justDone", "done"), Clubs.today(events, ajax) { it.league == "eng.1" }.map { it.id })
    }

    @Test fun whatIsShownStaysWhereItIs() {
        val shown = listOf(match("a", 1, EventState.LIVE), match("b", 2, EventState.PRE))
        val now = listOf(match("c", 0, EventState.LIVE), match("b", 2, EventState.LIVE), match("a", 1, EventState.DONE))
        assertEquals(listOf("a" to EventState.DONE, "b" to EventState.LIVE, "c" to EventState.LIVE), Clubs.refreshed(shown, now).map { it.id to it.state })
    }

    @Test fun onlyClubsAreClubs() {
        val follows = ajax + Follow(1, "LEAGUE:ned.1", "Eredivisie") + Follow(1, "SPORT:FOOTBALL", "Football") + Follow(1, "DRIVER:max verstappen", "Max Verstappen") + Follow(1, "BASKETBALL:13", "Lakers")
        assertEquals(listOf(SportKind.FOOTBALL to "139", SportKind.BASKETBALL to "13"), Clubs.of(follows).map { it.kind to it.id })
        assertEquals(listOf("ned.1", "uefa.champions"), Clubs.ownFirst(listOf(Leagues.of("uefa.champions")!!, Leagues.of("ned.1")!!)).map { it.code })
    }
}
