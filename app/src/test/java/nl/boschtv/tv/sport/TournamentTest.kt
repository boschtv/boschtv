package nl.boschtv.tv.sport

import nl.boschtv.tv.data.sport.DartsParser
import nl.boschtv.tv.data.sport.EspnParser
import nl.boschtv.tv.data.sport.EventChannels
import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.FightNight
import nl.boschtv.tv.data.sport.GuideItem
import nl.boschtv.tv.data.sport.MatchFinder
import nl.boschtv.tv.data.sport.SportKind
import nl.boschtv.tv.data.sport.Stage
import nl.boschtv.tv.data.sport.Tournament
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TournamentTest {
    private val page = TournamentTest::class.java.getResourceAsStream("/darts/worlds.txt")!!.reader().readText()
    private fun worlds(now: String) = DartsParser.worlds(2027, page, at(now))!!
    private fun item(title: String, start: String, stop: String, channel: String = "a", subtitle: String? = null, category: String? = null) =
        GuideItem(channel, "Channel $channel", "NL", at(start), at(stop), title, subtitle, null, category)

    @Test fun dartsSchedule() {
        val t = worlds("2026-12-27T10:00:00Z")
        assertEquals(listOf("2026-12-11T19:00:00Z", "2027-01-01T12:30:00Z", "2027-01-01T19:00:00Z", "2027-01-03T19:00:00Z").map(::at), t.sessions.map { it.start })
        val first = t.sessions[0].bouts[0]
        assertEquals("Joe Cullen", first.one!!.name)
        assertEquals("J. Cullen", first.one!!.shortName)
        assertEquals(3, first.one!!.score)
        assertEquals(1, first.two!!.score)
        assertEquals(listOf(3, 3, 1, 3), first.one!!.parts)
        assertEquals(listOf(2, 0, 3, 0), first.two!!.parts)
        assertEquals(96.96, first.one!!.average!!, 0.001)
        assertTrue(first.one!!.winner && !first.two!!.winner)
        assertEquals(EventState.DONE, first.state)
        assertTrue(t.sessions[0].bouts.all { it.stage == Stage.ROUND && it.round == 1 })
        // Nobody knows yet who play the quarter-finals.
        assertEquals(List(2) { Stage.QUARTER_FINAL }, t.sessions[1].bouts.map { it.stage })
        assertTrue(t.sessions[1].bouts.all { it.sides.isEmpty() && it.state == EventState.PRE })
        assertEquals(Stage.FINAL, t.sessions[3].bouts.single().stage)
        assertEquals(t.averages.map { it.average }.sortedDescending(), t.averages.map { it.average })
    }

    @Test fun theSessionItIsAbout() {
        assertEquals(at("2027-01-01T12:30:00Z"), worlds("2026-12-27T10:00:00Z").event(at("2026-12-27T10:00:00Z"))!!.start)
        val on = at("2027-01-01T13:00:00Z")
        assertEquals(EventState.LIVE, worlds("2027-01-01T13:00:00Z").event(on)!!.state)
        assertEquals(EventState.DONE, worlds("2027-01-05T13:00:00Z").event(at("2027-01-05T13:00:00Z"))!!.state)
        assertNull(DartsParser.worlds(2027, "== Schedule ==\nTo be announced.\n== Draw ==", on))
    }

    /** 28 December, 16:26: two results in the bracket, none in the schedule yet, and the third match being played. */
    @Test fun resultsFromTheBracket() {
        val drawn = TournamentTest::class.java.getResourceAsStream("/darts/drawn.txt")!!.reader().readText()
        fun day(now: String, text: String = drawn) = DartsParser.worlds(2027, text, at(now))!!
        fun states(t: Tournament) = t.sessions.map { s -> s.bouts.map { it.state } }
        val (pre, live, done) = listOf(EventState.PRE, EventState.LIVE, EventState.DONE)
        val now = "2026-12-28T16:26:00Z"
        val t = day(now)
        assertEquals(listOf(listOf(done, done, live), listOf(pre, pre, pre)), states(t))
        val (soutar, self, hood) = t.sessions[0].bouts
        assertEquals(listOf(4, 1), soutar.sides.map { it.score })
        assertEquals(listOf(99.41, 87.54), soutar.sides.map { it.average })
        assertTrue(soutar.one!!.winner && !soutar.two!!.winner)
        assertEquals(listOf("Archie Self" to 2, "Andrew Gilding" to 4), self.sides.map { it.name to it.score })
        assertTrue(self.two!!.winner && !self.one!!.winner)
        assertEquals(listOf<Int?>(null, null), hood.sides.map { it.score })
        assertEquals(listOf("Hood", "Anderson"), t.featured(at(now))!!.sides.map { it.last })
        assertEquals("Hood – Anderson", t.pair(at(now)))
        assertEquals(EventState.LIVE, t.event(at(now))!!.state)
        assertEquals("Alan Soutar", t.averages.first().name)
        // Nobody wrote anything down: by the clock. Never a result, and what must be over is not what comes next.
        val empty = drawn.substringBefore("==Draw==")
        assertEquals(listOf(pre, pre, pre), states(day("2026-12-28T12:29:00Z", empty))[0])
        assertEquals(listOf(live, pre, pre), states(day("2026-12-28T12:31:00Z", empty))[0])
        assertEquals(listOf(pre, live, pre), states(day("2026-12-28T14:00:00Z", empty))[0])
        assertEquals(listOf("105"), day("2026-12-28T14:00:00Z", empty).next(at("2026-12-28T14:00:00Z")).drop(1).map { it.id })
        assertEquals(listOf(pre, pre, pre), states(day("2026-12-28T16:26:00Z", empty))[0])
        // The evening began: nothing of the afternoon is on any more.
        assertEquals(listOf(listOf(done, done, pre), listOf(live, pre, pre)), states(day("2026-12-28T19:05:00Z")))
        // A match under way in the bracket.
        val under = day("2026-12-28T13:00:00Z", drawn.replace("| RD3-score01= 4\n| RD3-seed02 = 30", "| RD3-score01= 2\n| RD3-seed02 = 30"))
        assertEquals(EventState.LIVE to listOf(2, 1), under.sessions[0].bouts[0].let { b -> b.state to b.sides.map { it.score } })
    }

    @Test fun aSessionThatRunsLate() {
        val hour = 3_600_000L
        val t = worlds("2027-01-01T13:00:00Z")
        val s = t.sessions[1]
        // Its two matches, one played and one still to come.
        val half = s.copy(bouts = listOf(s.bouts[0].copy(state = EventState.DONE), s.bouts[1]))
        assertEquals(EventState.LIVE, half.state(s.end + 1))
        assertEquals(EventState.LIVE, half.state(s.end + hour))
        assertEquals(EventState.DONE, half.state(s.end + 4 * hour))
        // Played, or nothing known of it: over at the time planned.
        assertEquals(EventState.DONE, half.copy(bouts = half.bouts.map { it.copy(state = EventState.DONE) }).state(s.end + 1))
        assertEquals(EventState.DONE, s.state(s.end + 1))
        // The evening's matches began: the afternoon is over, whatever the page still says.
        val late = t.copy(sessions = t.sessions.map { if (it.start == s.start) half else it })
        assertEquals(s.start, late.event(s.end + 1)!!.start)
        val evening = maxOf(t.sessions[2].start, s.end) + 1
        assertEquals(t.sessions[2].start, late.event(evening)!!.start)
    }

    @Test fun dartsOnAChannel() {
        val e = worlds("2027-01-01T13:00:00Z").event(at("2027-01-01T13:00:00Z"))!!
        fun shows(i: GuideItem) = MatchFinder.matches(e, i)
        assertTrue(shows(item("WK Darts", "2027-01-01T12:00:00Z", "2027-01-01T16:30:00Z")))
        assertTrue(shows(item("Darts: PDC World Darts Championship", "2027-01-01T13:30:00Z", "2027-01-01T17:00:00Z")))
        assertTrue(!shows(item("Darts: Premier League", "2027-01-01T12:30:00Z", "2027-01-01T16:30:00Z")))
        assertTrue(!shows(item("WK Darts: samenvatting", "2027-01-01T12:30:00Z", "2027-01-01T16:30:00Z")))
        assertTrue(!shows(item("WK Darts", "2027-01-01T19:00:00Z", "2027-01-01T23:30:00Z")))
        // What other channels call it, and the shows about it.
        assertTrue(shows(item("WK Darts 2027", "2027-01-01T12:30:00Z", "2027-01-01T16:30:00Z")))
        assertTrue(shows(item("Live: WK Darts 2027", "2027-01-01T12:30:00Z", "2027-01-01T16:30:00Z")))
        assertTrue(shows(item("Darten: Wereldkampioenschap", "2027-01-01T12:30:00Z", "2027-01-01T16:30:00Z")))
        assertTrue(shows(item("Live: Darts", "2027-01-01T12:30:00Z", "2027-01-01T16:30:00Z")))
        assertTrue(!shows(item("Darts Helden", "2027-01-01T12:30:00Z", "2027-01-01T16:30:00Z")))
        assertTrue(!shows(item("Live: Darts Highlights", "2027-01-01T12:30:00Z", "2027-01-01T16:30:00Z")))
        // Two programmes on one channel are one version, from the first to the last.
        val v = MatchFinder.find(listOf(e), listOf(item("WK Darts", "2027-01-01T12:30:00Z", "2027-01-01T14:00:00Z"), item("WK Darts", "2027-01-01T14:00:00Z", "2027-01-01T16:00:00Z")))[e.id]!!.single()
        assertEquals(at("2027-01-01T12:30:00Z") to at("2027-01-01T16:00:00Z"), v.start to v.stop)
        // With the picture of the first that has one.
        assertEquals("poster.jpg", MatchFinder.find(listOf(e), listOf(item("WK Darts", "2027-01-01T12:30:00Z", "2027-01-01T14:00:00Z"), item("WK Darts", "2027-01-01T14:00:00Z", "2027-01-01T16:00:00Z").copy(image = "poster.jpg")))[e.id]!!.single().image)
        // A row of event channels with the same programme is no choice.
        fun on(vararg names: String) = MatchFinder.find(listOf(e), names.map { item("WK Darts", "2027-01-01T12:30:00Z", "2027-01-01T16:30:00Z").copy(channelKey = it, channelName = it) })[e.id]!!.map { it.channelName }
        assertEquals(listOf("Viaplay TV+", "Sky Sports Darts"), on("SKY SPORTS+ EVENT 1", "Viaplay TV+", "SKY SPORTS+ EVENT 2", "Sky Sports Darts"))
        assertEquals(listOf("SKY SPORTS+ EVENT 1"), on("SKY SPORTS+ EVENT 1", "SKY SPORTS+ EVENT 2"))
    }

    @Test fun tennis() {
        val t = EspnParser.tennis(fixture("tennis.json")).single()
        assertEquals("Rolex Paris Masters", t.name)
        assertEquals(SportKind.TENNIS, t.kind)
        assertEquals(listOf("rolex paris masters", "rolex", "paris"), t.words)
        assertTrue(t.sessions.flatMap { it.bouts }.all { it.group == "Men's Singles" })
        val final = t.rounds.last()
        assertEquals(Stage.FINAL, final.first.first)
        val won = final.second.single().sides.single { it.winner }
        assertTrue(won.score!! >= 2 && won.parts.size >= 2 && won.flag != null)
    }

    @Test fun ufc() {
        val t = EspnParser.ufc(fixture("ufc.json")).single()
        assertEquals(SportKind.FIGHTING, t.kind)
        assertEquals(4, t.sessions.single().bouts.size)
        assertTrue(t.sessions.single().bouts.all { it.group != null && it.one!!.record != null })
    }

    private fun night(name: String) = nl.boschtv.tv.data.sport.Tournament("ufc.1", name, SportKind.FIGHTING, null, listOf(nl.boschtv.tv.data.sport.Names.fold(name.substringBefore(':')), "ufc"), emptyList())

    @Test fun whichNight() {
        val t = night("UFC 335: Oliveira vs. Lopes")
        assertTrue(FightNight.shows(t, "UFC 335") && FightNight.shows(t, "Vechtsport: UFC") && FightNight.shows(t, "MMA: Charles Oliveira vs Diego Lopes"))
        assertTrue(!FightNight.shows(t, "UFC 300") && !FightNight.shows(t, "Boksen: Fury vs Joshua"))
        assertTrue(!FightNight.shows(night("UFC Fight Night: Rodriguez vs. Garcia"), "UFC 335"))
    }

    @Test fun nightsOfTheGuide() {
        val now = at("2027-01-09T18:00:00Z")
        val guide = listOf(
            item("Boksen: Tyson Fury - Anthony Joshua", "2027-01-09T20:00:00Z", "2027-01-09T23:30:00Z", "a"),
            item("Boxing: Anthony Joshua vs Tyson Fury", "2027-01-09T19:30:00Z", "2027-01-10T00:30:00Z", "b"),
            item("Boxing: Ali v Frazier", "2027-01-09T20:00:00Z", "2027-01-09T22:00:00Z", "c"),
        )
        val t = FightNight.nights(guide, emptyList(), now).single()
        assertEquals("Anthony Joshua vs Tyson Fury", t.name)
        val e = t.event(now)!!
        assertEquals(setOf("a", "b"), MatchFinder.find(listOf(e), guide)[e.id]!!.map { it.channelKey }.toSet())
    }

    /** A pay-per-view channel gives two names and no sport: with the guide's boxing night beside it, it is that night. */
    @Test fun nightOnPayPerView() {
        val now = at("2026-12-20T12:00:00Z")
        fun channel(key: String, name: String) = EventChannels.read(key, name, null, now)!!
        val ppv = channel("p", "EVENT 2 | FURY VS JOSHUA UK SUN 20 DEC 8:00PM")
        assertEquals(0, FightNight.nights(listOf(ppv), emptyList(), now).size)
        val t = FightNight.nights(listOf(ppv, item("Boxing: Tyson Fury - Anthony Joshua", "2026-12-20T20:00:00Z", "2026-12-20T23:00:00Z", "a")), emptyList(), now).single()
        assertEquals("Tyson Fury - Anthony Joshua", t.name)
        assertEquals(1, FightNight.nights(listOf(channel("q", "BOXING 1 | FURY VS JOSHUA UK SUN 20 DEC 8:00PM")), emptyList(), now).size)
    }

    @Test fun eventChannels() {
        val now = at("2026-12-20T12:00:00Z")
        fun read(name: String) = EventChannels.read("x", name, null, now)
        read("NL| EVENT 2 | FURY VS JOSHUA UK SUN 20 DEC 8:00PM ET SUN 20 DEC 3:00PM")!!.let { assertEquals("FURY VS JOSHUA", it.title); assertEquals(at("2026-12-20T20:00:00Z"), it.start) }
        read("Player A vs Player B @ Dec 20 1:00 PM ET")!!.let { assertEquals("Player A vs Player B", it.title); assertEquals(at("2026-12-20T18:00:00Z"), it.start) }
        assertNotNull(read("UFC event 01 : CAGE FURY FC 163 start:2026-12-20 02:55:00 stop:2026-12-20 08:00:00")!!.also { assertEquals("CAGE FURY FC 163", it.title) })
        assertNull(read("NL| EVENT 2 | FURY VS JOSHUA UK SAT 24 MAY 8:00PM ET SAT 24 MAY 3:00PM"))
        assertNull(read("PPV EVENT 1 HD"))
        assertNull(read("Sports 1 | 14:00 Nottingham Forest vs Brest"))
    }

    /** Under the event's own title only the channel is named. */
    @Test fun channelWithoutItsEvent() {
        assertEquals("PPV EVENT 2", EventChannels.channelName("PPV EVENT 2 | ADAMS VS SILVA UK SUN 27 DEC 8:00PM"))
        assertEquals("PPV EVENT 1", EventChannels.channelName("PPV EVENT 1 | ADAMS VS SILVA @ Dec 27 21:00 PM CET"))
        assertEquals("EVENT 04", EventChannels.channelName("EVENT 04: Adams vs Silva (2026-12-27 20:00:00)"))
        assertEquals("Sport 2", EventChannels.channelName("Sport 2"))
    }
}
