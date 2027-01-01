package nl.boschtv.tv

import nl.boschtv.tv.core.GuideGenre
import nl.boschtv.tv.data.LiveChannel
import nl.boschtv.tv.data.db.Airing
import nl.boschtv.tv.data.db.ChannelEntity
import nl.boschtv.tv.data.sport.Bout
import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.Follow
import nl.boschtv.tv.data.sport.Follows
import nl.boschtv.tv.data.sport.Goal
import nl.boschtv.tv.data.sport.LiveSport
import nl.boschtv.tv.data.sport.Session
import nl.boschtv.tv.data.sport.Side
import nl.boschtv.tv.data.sport.SideStats
import nl.boschtv.tv.data.sport.Sport
import nl.boschtv.tv.data.sport.SportEvent
import nl.boschtv.tv.data.sport.SportKind
import nl.boschtv.tv.data.sport.Stage
import nl.boschtv.tv.data.sport.Tournament
import nl.boschtv.tv.data.sport.Tries
import nl.boschtv.tv.ui.LiveRowData
import nl.boschtv.tv.ui.MatchTile
import nl.boschtv.tv.ui.ProgrammeTile
import nl.boschtv.tv.ui.ShortcutTile
import nl.boschtv.tv.ui.allSports
import nl.boschtv.tv.ui.goalText
import nl.boschtv.tv.ui.matchNow
import nl.boschtv.tv.ui.matchOn
import nl.boschtv.tv.ui.mySport
import nl.boschtv.tv.ui.placeOf
import nl.boschtv.tv.ui.rowRank
import nl.boschtv.tv.ui.sportRow
import nl.boschtv.tv.ui.statGroups
import nl.boschtv.tv.ui.statLines
import nl.boschtv.tv.ui.todayRow
import nl.boschtv.tv.ui.withTomorrow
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

    @Test fun `all the numbers by group, without what there is no number for`() {
        val h = SideStats(63.5, 10, 3, 4, 9, 1, 0, passes = Tries(371, 443), crosses = Tries(2, 8))
        val a = SideStats(36.5, 17, 7, 1, 12, 1, 0, passes = Tries(430, 494), crosses = Tries(0, 6))
        val groups = statGroups(h, a) { "s$it" }
        assertEquals(listOf(null, R.string.group_attack, R.string.group_passing, R.string.group_discipline).map { it?.let { id -> "s$id" } }, groups.map { it.title })
        assertEquals(listOf("443" to "494", "84%" to "87%", "2/8" to "0/6"), groups[2].lines.map { it.home to it.away })
        assertEquals("s${R.string.numbers_arrived}", groups[2].note)
        // No red card for either: no line about them.
        assertEquals(2, groups[3].lines.size)
        assertTrue(statGroups(side(), side()) { "" }.isEmpty())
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
        // The channel that may have it comes last.
        assertEquals(listOf("0/c1", "0/c2", "0/c4"), on("0/c1", 50))
        assertEquals(listOf("0/c1", "0/c3", "0/c4"), on("0/c1", 95))
        // The only one on air, and a channel that shows something else.
        assertEquals(listOf("0/c1", "0/c4"), on("0/c1", 5))
        assertEquals(emptyList<String>(), m.copy(versions = m.versions.filter { !it.guess }).channelsNow("0/c1", 5 * min))
        assertEquals(emptyList<String>(), on("0/c9", 50))
        assertEquals(emptyList<String>(), on(null, 50))
    }

    @Test fun `sport on now leaves out the matches, and with sports chosen the other sports`() {
        val rows = listOf(show(1, "Premier League", 0, 120), show(2, "Tennis: ATP", 0, 120), show(3, "NFL Total Access", 0, 60), show(4, "Darts: Premier League", 0, 120))
        val matches = listOf(onChannel(1, 5, 115))
        fun titles(chosen: Set<SportKind>) = sportRow(rows, matches, chosen).map { (it as ProgrammeTile).a.title }
        assertEquals(listOf("Tennis: ATP", "NFL Total Access", "Darts: Premier League"), titles(emptySet()))
        assertEquals(listOf("Darts: Premier League"), titles(setOf(SportKind.DARTS, SportKind.FOOTBALL)))
    }

    @Test fun `the same evening of darts is one tile`() {
        fun on(n: Long, name: String, title: String, from: Long = 0, to: Long = 240) = show(n, title, from, to).let { it.copy(ch = it.ch!!.copy(name = name)) }
        val worlds = "PDC World Darts Championship"
        val events = (1L..4L).map { on(it, "SKY SPORTS+ EVENT $it", worlds) }
        fun keys(items: List<ProgrammeTile>, matches: List<LiveSport.Match> = emptyList()) = sportRow(items, matches, emptySet()).map { (it as ProgrammeTile).ch!!.name }
        assertEquals(listOf("SKY SPORTS+ EVENT 1"), keys(events))
        assertEquals(listOf("Sky Sports Darts"), keys(events + on(9, "Sky Sports Darts", worlds)))
        // Another evening, and other darts.
        assertEquals(listOf("SKY SPORTS+ EVENT 1", "A", "B"), keys(events + on(8, "A", worlds, 240, 400) + on(9, "B", "Darts: Premier League")))
        // Football under one title is several matches.
        assertEquals(4, keys((1L..4L).map { on(it, "SKY SPORTS+ EVENT $it", "EFL Championship") }).size)
        // The evening has its own tile: nothing of the event channels, also under All sports.
        val evening = onChannel(20, 0, 240).let { m -> m.copy(event = m.event.copy(sport = Sport.TOURNAMENT, tournament = Tournament("pdc", worlds, SportKind.DARTS, null, emptyList(), emptyList()))) }
        assertEquals(emptyList<String>(), keys(events, listOf(evening)))
        assertEquals(listOf(MatchTile(evening)), allSports(listOf(LiveRowData("now/sport", "", events)), listOf(evening)) { "" }.single().items)
    }

    @Test fun `a championship whose matches are known has the guide's picture`() {
        val bout = Bout("b", Stage.ROUND, 1, 0, EventState.PRE, Side("Michael Smith"), Side("Stephen Bunting"))
        fun evening(vararg bouts: Bout) = onChannel(1, 0, 240).let { m ->
            m.copy(event = m.event.copy(sport = Sport.TOURNAMENT, tournament = Tournament("pdc", "PDC World Darts Championship", SportKind.DARTS, null, emptyList(), listOf(Session(0, 240 * min, bouts.toList())))),
                versions = listOf(null, "poster.jpg", "other.jpg").mapIndexed { n, image -> LiveSport.Version(channel(n + 1L), "nl", 0, 240 * min, image = image) })
        }
        assertEquals("poster.jpg", evening(bout).picture)
        // A night only the guide knows, and a match: they are drawn.
        assertEquals(null, evening().picture)
        assertEquals(null, evening(bout).let { m -> m.copy(event = m.event.copy(tournament = null)) }.picture)
    }

    private val darts = listOf(Follow(1, Follows.sportKey(SportKind.DARTS), ""))

    @Test fun `the matches are of your sports, and all of them with none chosen`() {
        val football = onChannel(1, 5, 115)
        assertEquals(listOf(football), mySport(listOf(football), emptyList()))
        assertEquals(emptyList<LiveSport.Match>(), mySport(listOf(football), darts))
        assertEquals(listOf(football), mySport(listOf(football), listOf(Follow(1, Follows.sportKey(SportKind.FOOTBALL), ""))))
    }

    @Test fun `today ends with the way to all sports, also when nothing of your own is on`() {
        val football = onChannel(1, 5, 115)
        assertEquals(listOf("m/m1", "s/sports"), todayRow(listOf(football), emptyList()) { "" }!!.items.map { it.key })
        assertEquals(listOf("s/sports"), todayRow(listOf(football), darts) { "" }!!.items.map { it.key })
        assertEquals(listOf("s/sports"), todayRow(emptyList(), darts, more = true) { "" }!!.items.map { it.key })
        assertNull(todayRow(emptyList(), darts) { "" })
    }

    @Test fun `what starts after tonight is not today, but first in the row of tomorrow`() {
        fun at(day: Int, hour: Int) = java.time.LocalDate.of(2026, 12, 31).plusDays(day.toLong()).atTime(hour, 30).atZone(java.time.ZoneId.systemDefault()).toInstant().toEpochMilli()
        val now = at(0, 16)
        fun on(day: Int, hour: Int) = onChannel(1, 5, 115).let { m -> m.copy(event = m.event.copy(start = at(day, hour), state = EventState.PRE)) }
        fun today(m: LiveSport.Match) = todayRow(listOf(m), emptyList(), now = now) { "" }!!.items
        assertEquals(listOf("m/m1", "s/sports"), today(on(0, 20)).map { it.key })
        assertEquals(listOf("m/m1", "s/sports"), today(on(1, 1)).map { it.key })   // tonight, after midnight
        assertEquals(listOf("s/sports"), today(on(1, 13)).map { it.key })
        assertEquals(0, (today(on(1, 13)).single() as ShortcutTile).count)

        val tennis = show(2, "Tennis: ATP", 0, 120)
        val rows = listOf(LiveRowData("now/tv", "", emptyList()), LiveRowData("tomorrow/sport", "", listOf(tennis)), LiveRowData("g/k/SPORT", "", emptyList()))
        val match = on(1, 13)
        assertEquals(listOf(rows[0], rows[1].copy(items = listOf(MatchTile(match), tennis)), rows[2]), withTomorrow(rows, listOf(match), emptyList(), now) { "" })
        assertEquals(listOf(rows[0], rows[1].copy(items = listOf(MatchTile(match))), rows[2]), withTomorrow(listOf(rows[0], rows[2]), listOf(match), emptyList(), now) { "" })
        assertEquals(rows, withTomorrow(rows, listOf(on(0, 20)), emptyList(), now) { "" })
        assertEquals(rows, withTomorrow(rows, listOf(match), darts, now) { "" })
    }

    @Test fun `the tile of all sports has the sports of today, or the usual ones without a count`() {
        val football = onChannel(1, 5, 115)
        fun tile(vararg sport: LiveSport.Match) = todayRow(sport.toList(), darts, more = true) { "" }!!.items.single() as ShortcutTile
        assertEquals(listOf(SportKind.FOOTBALL) to 2, tile(football, football).let { it.kinds to it.count })
        assertEquals(listOf(SportKind.FOOTBALL, SportKind.DARTS, SportKind.TENNIS) to 0, tile().let { it.kinds to it.count })
    }

    @Test fun `all sports has a row for each, with a match once and a tile once`() {
        val football = onChannel(1, 5, 115)
        val tennis = show(2, "Tennis: ATP", 0, 120)
        val rows = listOf(
            LiveRowData("now/sport", "", listOf(show(1, "Premier League", 5, 115), tennis, tennis, show(4, "Darts: Premier League", 0, 120))),
            LiveRowData("now/tv", "", listOf(show(5, "Darts: World Cup", 0, 60))))
        val all = allSports(rows, listOf(football)) { "" }
        assertEquals(setOf("all/FOOTBALL", "all/TENNIS", "all/DARTS"), all.map { it.id }.toSet())
        assertEquals(listOf(MatchTile(football)), all.first { it.id == "all/FOOTBALL" }.items)
        assertTrue(all.all { it.items.size == 1 })
    }

    @Test fun `the remote goes along with a programme that became a match of today, not to its neighbour`() {
        val football = onChannel(1, 5, 115)
        val was = show(1, "Premier League", 5, 115)
        val other = show(2, "Tennis: ATP", 0, 120)
        val today = LiveRowData("sport", "", listOf(MatchTile(football)))
        fun row(vararg t: ProgrammeTile) = LiveRowData("now/sport", "", t.toList())
        assertEquals("now/sport" to was.key, placeOf(listOf(today, row(was, other)), "now/sport", was.key, 0, was, listOf(football)))
        assertEquals("sport" to "m/m1", placeOf(listOf(today, row(other)), "now/sport", was.key, 0, was, listOf(football)))
        assertEquals("sport" to "m/m1", placeOf(listOf(today), "now/sport", was.key, 0, was, listOf(football)))
        // No match of it: the same place in the row.
        assertEquals("now/sport" to other.key, placeOf(listOf(today, row(other)), "now/sport", was.key, 3, was, emptyList()))
        assertNull(placeOf(listOf(today), "now/sport", was.key, 0, was, emptyList()))
    }

    @Test fun `a match that is on goes to the channel that shows it now`() {
        fun v(n: Long, start: Long, stop: Long) = LiveSport.Version(channel(n), "nl", start * min, stop * min)
        val m = onChannel(1, 0, 120).let { it.copy(event = it.event.copy(state = EventState.LIVE), versions = LiveSport.onNowFirst(listOf(v(1, 90, 150), v(2, 0, 120), v(3, 0, 130)), 60 * min)) }
        assertEquals(listOf("0/c2", "0/c3", "0/c1"), m.versions.map { it.channel.family })
        assertTrue(m.onAir(60 * min))
        // The one that starts later shows something else for now: its page, not the channel.
        assertEquals(listOf(false, false, true), m.versions.map { m.later(it, 60 * min) })
        assertEquals(false, m.copy(versions = listOf(v(1, 90, 150))).onAir(60 * min))
        assertEquals(true, m.copy(versions = listOf(v(1, 65, 150))).onAir(60 * min))
    }

    @Test fun `a match that runs late stays on its channel past the guide`() {
        fun v(n: Long, stop: Long, guess: Boolean = false) = LiveSport.Version(channel(n), "nl", 0, stop * min, guess)
        fun until(now: Long, vararg v: LiveSport.Version) = LiveSport.runningLate(v.toList(), now * min).map { it.until / min }
        // Both channels stay; one that stopped long before the others had another part of it, and a guess is no promise.
        assertEquals(listOf(265L, 265L), until(250, v(1, 240), v(2, 225)))
        assertEquals(listOf(265L, 100L, 240L), until(250, v(1, 240), v(2, 100), v(3, 240, guess = true)))
        assertEquals(listOf(240L), until(200, v(1, 240)))
        // Not for ever.
        assertEquals(listOf(240L), until(240 + 4 * 60 + 1, v(1, 240)))
        val m = onChannel(1, 0, 240).let { it.copy(versions = LiveSport.runningLate(listOf(v(1, 240), v(2, 240)), 250 * min)) }
        assertEquals(listOf("0/c1", "0/c2"), m.channelsNow("0/c1", 250 * min).map { it.channel.family })
        assertEquals(m, matchNow(listOf(m), "0/c1", 250 * min))
        assertNull(matchNow(listOf(m), "0/c1", 270 * min))
        assertNull(matchNow(listOf(m), "0/c9", 250 * min))
        // The next programme in the guide is a tile of its own.
        assertNull(matchOn(listOf(m), "0/c1", 240 * min, 300 * min))
    }

    @Test fun `possession adds up to 100`() {
        val l = statLines(SideStats(63.5, null, null, null, null, null, null), SideStats(36.5, null, null, null, null, null, null)) { "" }
        assertEquals("64%" to "36%", l.first().home to l.first().away)
    }

    @Test fun `possession of 0 and 0 is no number yet`() {
        assertTrue(statLines(side(0.0), side(0.0)) { "" }.isEmpty())
    }
}
