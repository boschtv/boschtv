package nl.boschtv.tv

import nl.boschtv.tv.core.GuideGenre
import nl.boschtv.tv.data.LiveChannel
import nl.boschtv.tv.data.db.Airing
import nl.boschtv.tv.data.db.ChannelEntity
import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.Goal
import nl.boschtv.tv.data.sport.LiveSport
import nl.boschtv.tv.data.sport.SideStats
import nl.boschtv.tv.data.sport.Sport
import nl.boschtv.tv.data.sport.SportEvent
import nl.boschtv.tv.data.sport.SportKind
import nl.boschtv.tv.ui.ProgrammeTile
import nl.boschtv.tv.ui.goalText
import nl.boschtv.tv.ui.matchOn
import nl.boschtv.tv.ui.rowRank
import nl.boschtv.tv.ui.sportRow
import nl.boschtv.tv.ui.statLines
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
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

    @Test fun `sport on now comes first of the programmes`() {
        assertEquals(listOf("continue", "now/sport", "now/tv", "favorites"), listOf("favorites", "now/tv", "now/sport", "continue").sortedBy(::rowRank))
    }

    private val min = 60_000L
    private fun channel(n: Long) = LiveChannel("0/c$n", "Channel $n", null, listOf(ChannelEntity(n, "Channel $n", "channel $n", null, "nl", null, 1, 1, false, 0, "0/c$n")), 1, emptyList())
    private fun onChannel(n: Long, from: Long, to: Long) =
        LiveSport.Match(SportEvent("m$n", Sport.SOCCER, "eng.1", "Premier League", from * min, to * min, EventState.PRE, ""), listOf(LiveSport.Version(channel(n), "nl", from * min, to * min)))
    private fun show(n: Long, title: String, from: Long, to: Long) =
        ProgrammeTile(Airing(n, "Channel $n", null, "0/c$n", from * min, to * min, title, null, null, null, GuideGenre.SPORT, null, null, null), channel(n))

    @Test fun `the programme before a match is not that match`() {
        val m = onChannel(1, 235, 360)
        // Darts until the football starts, on the same channel.
        assertNull(matchOn(listOf(m), "0/c1", 0, 235 * min))
        assertNull(matchOn(listOf(m), "0/c1", 0, 230 * min))
        assertEquals(m, matchOn(listOf(m), "0/c1", 235 * min, 360 * min))
        assertNull(matchOn(listOf(m), "0/c1", 360 * min, 400 * min))
    }

    @Test fun `the other channels of what is watched`() {
        val m = onChannel(1, 0, 100).let { it.copy(versions = it.versions + listOf(
            LiveSport.Version(channel(2), "nl-BE", 10 * min, 90 * min), LiveSport.Version(channel(3), "nl-BE", 60 * min, 200 * min),
            LiveSport.Version(channel(4), "nl-BE", 0, 100 * min, guess = true))) }
        fun on(family: String?, at: Long) = m.channelsNow(family, at * min).map { it.channel.family }
        assertEquals(listOf("0/c1", "0/c2"), on("0/c1", 50))
        assertEquals(listOf("0/c1", "0/c3"), on("0/c1", 95))
        // The only one on air, and a channel that shows something else.
        assertEquals(emptyList<String>(), on("0/c1", 5))
        assertEquals(emptyList<String>(), on("0/c9", 50))
        assertEquals(emptyList<String>(), on(null, 50))
    }

    @Test fun `sport on now leaves out the matches and puts your sports first`() {
        val rows = listOf(show(1, "Premier League", 0, 120), show(2, "Tennis: ATP", 0, 120), show(3, "NFL Total Access", 0, 60), show(4, "Darts: Premier League", 0, 120))
        val matches = listOf(onChannel(1, 5, 115))
        fun titles(chosen: Set<SportKind>) = sportRow(rows, matches, chosen).map { (it as ProgrammeTile).a.title }
        assertEquals(listOf("Tennis: ATP", "NFL Total Access", "Darts: Premier League"), titles(emptySet()))
        assertEquals(listOf("Darts: Premier League", "Tennis: ATP", "NFL Total Access"), titles(setOf(SportKind.DARTS, SportKind.FOOTBALL)))
    }

    @Test fun `possession adds up to 100`() {
        val l = statLines(SideStats(63.5, null, null, null, null, null, null), SideStats(36.5, null, null, null, null, null, null)) { "" }
        assertEquals("64%" to "36%", l.first().home to l.first().away)
    }

    @Test fun `possession of 0 and 0 is no number yet`() {
        assertTrue(statLines(side(0.0), side(0.0)) { "" }.isEmpty())
    }
}
