package nl.boschtv.tv.sport

import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.F1Session
import nl.boschtv.tv.data.sport.Follow
import nl.boschtv.tv.data.sport.Follows
import nl.boschtv.tv.data.sport.Leagues
import nl.boschtv.tv.data.sport.SessionKind
import nl.boschtv.tv.data.sport.Sport
import nl.boschtv.tv.data.sport.SportEvent
import nl.boschtv.tv.data.sport.SportKind
import nl.boschtv.tv.data.sport.Team
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class FollowsTest {
    private fun team(id: String) = Team(id, "Club $id", "C$id", "C$id", emptyList(), null, null)
    private fun match(id: String, home: String, away: String, state: EventState = EventState.PRE, league: String = "ned.1") =
        SportEvent(id, if (league != "ned.1") Sport.OTHER else Sport.SOCCER, league, "", 0, 1, state, "", team(home), team(away))

    @Test fun keptAndReadBack() {
        val list = listOf(Follow(1, "FOOTBALL:6", "Club\t6", "https://x/6.png", true), Follow(2, "DRIVER:max verstappen", "Max Verstappen"))
        assertEquals(listOf(list[0].copy(name = "Club 6"), list[1]), Follows.parse(Follows.lines(list)))
        assertEquals(emptyList<Follow>(), Follows.parse(""))
    }

    @Test fun followedFirstUntilOver() {
        val all = listOf(match("a", "1", "2", EventState.LIVE), match("b", "3", "4"), match("c", "5", "6"), match("d", "6", "7", EventState.DONE))
        val mine = listOf(Follow(1, "FOOTBALL:6", "Club 6"))
        assertEquals(listOf("c", "a", "b", "d"), Follows.first(all, mine) { it }.map { it.id })
        assertEquals(all, Follows.first(all, emptyList()) { it })
    }

    @Test fun chosenSportsBeforeTheOthers() {
        val all = listOf(match("nfl", "1", "2", league = "nfl"), match("over", "3", "4", EventState.DONE), match("voetbal", "5", "6"), match("nba", "7", "8", league = "nba"))
        fun order(vararg f: Follow) = Follows.first(all, f.toList()) { it }.map { it.id }
        val football = Follow(1, Follows.sportKey(SportKind.FOOTBALL), "FOOTBALL")
        assertEquals(listOf("voetbal", "nfl", "nba", "over"), order(football))
        // A club you follow still goes before a whole sport.
        assertEquals(listOf("nba", "voetbal", "nfl", "over"), order(football, Follow(1, "BASKETBALL:8", "Club 8")))
        assertEquals(setOf(SportKind.FOOTBALL), Follows.sports(listOf(football, Follow(1, "BASKETBALL:8", "Club 8"))))
        assertFalse(Follows.concerns(all[2], listOf(football)))
    }

    @Test fun numbersArePerSport() {
        val mine = listOf(Follow(1, "FOOTBALL:6", "Club 6"))
        assertTrue(Follows.concerns(match("a", "6", "2"), mine))
        assertFalse(Follows.concerns(match("a", "6", "2", league = "nba"), mine))
    }

    @Test fun driversDriveInEverySession() {
        val race = SportEvent("r", Sport.F1, "f1", "", 0, 1, EventState.PRE, "", f1 = F1Session("GP", SessionKind.RACE, 0, "Race", null, emptyList()))
        assertTrue(Follows.concerns(race, listOf(Follow(1, Follows.driverKey("Max Verstappen"), "Max Verstappen"))))
        assertFalse(Follows.concerns(race, listOf(Follow(1, "FOOTBALL:6", "Club 6"))))
    }

    @Test fun aWholeCompetition() {
        val eredivisie = Leagues.toFollow.first { it.code == "ned.1" }
        val whole = Follow(1, Follows.leagueKey(eredivisie), "Eredivisie")
        val club = Follow(1, "FOOTBALL:6", "Club 6")
        assertTrue(Follows.isLeague(whole))
        assertFalse(Follows.isLeague(club))
        assertEquals(eredivisie, Follows.leagueOf(whole))
        assertEquals(SportKind.FOOTBALL, Follows.sportOf(whole))
        assertTrue(Follows.concerns(match("a", "1", "2"), listOf(whole)))
        assertFalse(Follows.concerns(match("a", "1", "2", league = "nba"), listOf(whole)))
        // A club you follow goes first, then its competition, then the rest; what is over does not.
        val all = listOf(match("nba", "1", "2", league = "nba"), match("over", "3", "4", EventState.DONE), match("b", "3", "4"), match("c", "5", "6"))
        assertEquals(listOf("c", "b", "nba", "over"), Follows.first(all, listOf(whole, club)) { it }.map { it.id })
        // What was chosen for the club goes before what was chosen for the competition.
        assertEquals(listOf(club), Follows.closest(all[3], listOf(whole, club)))
        assertEquals(listOf(whole), Follows.closest(all[2], listOf(whole, club)))
        assertEquals(emptyList<Follow>(), Follows.closest(all[0], listOf(whole, club)))
    }

    @Test fun logosOfCompetitions() {
        val eredivisie = Leagues.of("ned.1")!!
        assertTrue(eredivisie.logo(true)!!.contains("/soccer/500-dark/11.png"))
        assertTrue(eredivisie.logo(false)!!.contains("/soccer/500/11.png"))
        assertEquals(null, Leagues.of("rugby.worldcup")!!.logo(true))
        assertEquals(null, Leagues.of("pdc"))
    }
}
