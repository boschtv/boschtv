package nl.boschtv.tv.sport

import nl.boschtv.tv.data.sport.Follow
import nl.boschtv.tv.data.sport.Follows
import nl.boschtv.tv.data.sport.Leagues
import nl.boschtv.tv.data.sport.SportKind
import nl.boschtv.tv.data.sport.StatsLeagues
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class StatsLeaguesTest {
    private fun follows(vararg codes: String) = codes.map { Follow(1, Follows.leagueKey(Leagues.of(it)!!), it) }

    @Test fun whatYouFollowStartsOn() {
        assertEquals(setOf("ned.1", "eng.1"), StatsLeagues.starts(SportKind.FOOTBALL, follows("eng.1", "ned.1", "nba"), emptySet(), "nl"))
        assertEquals(setOf("ned.1", "uefa.champions"), StatsLeagues.starts(SportKind.FOOTBALL, emptyList(), setOf("ned.1", "uefa.champions"), "de"))
    }

    @Test fun nothingFollowedStartsWithTheBigOnes() {
        assertEquals(setOf("ned.1", "uefa.champions"), StatsLeagues.starts(SportKind.FOOTBALL, follows("nba"), emptySet(), "nl"))
        assertEquals(setOf("eng.1", "uefa.champions"), StatsLeagues.starts(SportKind.FOOTBALL, emptyList(), emptySet(), "tr"))
        for (kind in StatsLeagues.SPORTS) assertTrue(kind.name, StatsLeagues.starts(kind, emptyList(), emptySet(), "nl").isNotEmpty())
    }

    @Test fun switchesSurviveSaving() {
        val list = listOf(StatsLeagues.Switch(1, "ned.1", false), StatsLeagues.Switch(2, "rugby.top14", true))
        assertEquals(list, StatsLeagues.parse(StatsLeagues.lines(list)))
        assertTrue(StatsLeagues.parse("").isEmpty())
        assertTrue(StatsLeagues.parse("x\tned.1\t1\nned.1").isEmpty())
    }
}
