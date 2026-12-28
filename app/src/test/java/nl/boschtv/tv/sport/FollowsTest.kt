package nl.boschtv.tv.sport

import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.F1Session
import nl.boschtv.tv.data.sport.Follow
import nl.boschtv.tv.data.sport.Follows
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
}
