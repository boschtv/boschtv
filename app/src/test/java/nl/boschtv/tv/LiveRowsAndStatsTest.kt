package nl.boschtv.tv

import nl.boschtv.tv.data.sport.Goal
import nl.boschtv.tv.data.sport.SideStats
import nl.boschtv.tv.ui.goalText
import nl.boschtv.tv.ui.rowRank
import nl.boschtv.tv.ui.statLines
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class LiveRowsAndStatsTest {
    private fun side(possession: Double? = null, shots: Int? = null, onTarget: Int? = null) =
        SideStats(possession, shots, onTarget, null, null, null, null)

    @Test fun `stat lines leave out what ESPN has no number for`() {
        val lines = statLines(side(58.0, 9, 3), side(42.0, 4, null)) { "s$it" }
        assertEquals(3, lines.size)
        assertEquals("58%", lines[0].home)
        assertEquals("42%", lines[0].away)
        assertEquals(0.58f, lines[0].homeShare, 0.001f)
        assertEquals("3", lines[2].home)
        assertEquals("0", lines[2].away)
        assertEquals(1f, lines[2].homeShare, 0.001f)
    }

    @Test fun `no numbers at all gives no lines and an even bar never divides by zero`() {
        assertTrue(statLines(side(), side()) { "" }.isEmpty())
        assertEquals(0.5f, statLines(side(shots = 0), side(shots = 0)) { "" }.single().homeShare, 0.001f)
    }

    @Test fun `a goal reads minute, scorer and how`() {
        assertEquals("23' Pavlidis", goalText(Goal("23'", "Pavlidis", home = true, penalty = false, ownGoal = false)))
        assertEquals("45'+2' Parrott (P)", goalText(Goal("45'+2'", "Parrott", home = true, penalty = true, ownGoal = false)))
        assertEquals("? (OG)", goalText(Goal("", "", home = false, penalty = false, ownGoal = true)))
    }

    @Test fun `programmes on now and tonight come before the film genres`() {
        val ids = listOf("g/k/SPORT", "films/64", "tv/series", "films/now", "tonight/shows", "now/tv", "continue", "tv/music")
        val sorted = ids.sortedBy(::rowRank)
        assertEquals(listOf("continue", "now/tv", "films/now", "tonight/shows", "tv/series", "films/64", "tv/music", "g/k/SPORT"), sorted)
    }

    @Test fun `the channel rows come before the films`() {
        val ids = listOf("films/now", "popular", "tonight/tv", "g/k/GENERAL", "films/64", "favorites", "now/tv", "continue", "g/k/SPORT")
        val sorted = ids.sortedBy(::rowRank)
        assertEquals(listOf("continue", "now/tv", "favorites", "g/k/GENERAL", "popular", "tonight/tv", "films/now", "films/64", "g/k/SPORT"), sorted)
    }

    @Test fun `possession adds up to 100`() {
        val l = statLines(SideStats(63.5, null, null, null, null, null, null), SideStats(36.5, null, null, null, null, null, null)) { "" }
        assertEquals("64%" to "36%", l.first().home to l.first().away)
    }
}
