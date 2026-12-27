package nl.boschtv.tv.sport

import com.squareup.moshi.JsonReader
import nl.boschtv.tv.core.JsonObj
import nl.boschtv.tv.core.asObj
import nl.boschtv.tv.data.sport.EspnParser
import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.Leagues
import nl.boschtv.tv.data.sport.MomentKind
import nl.boschtv.tv.data.sport.SessionKind
import nl.boschtv.tv.data.sport.Sport
import okio.buffer
import okio.source
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

/** Recorded ESPN answers from 2026-12-09, Champions League evening, early second half. */
internal fun fixture(name: String): JsonObj =
    EspnParserTest::class.java.getResourceAsStream("/espn/$name")!!.source().buffer().use { JsonReader.of(it).readJsonValue().asObj()!! }

internal fun at(iso: String) = Instant.parse(iso).toEpochMilli()

class EspnParserTest {
    private val cl = EspnParser.soccer(fixture("champions-league.json"), Leagues.soccer.first { it.code == "uefa.champions" })

    @Test fun championsLeagueScoreboard() {
        assertEquals(9, cl.size)
        val m = cl.first { it.id == "401915367" }
        assertEquals(Sport.SOCCER, m.sport)
        assertEquals("Champions League", m.leagueName)
        assertEquals(EventState.LIVE, m.state)
        assertEquals("53'", m.clock)
        assertEquals(at("2026-12-09T20:00:00Z"), m.start)
        assertEquals("Arsenal", m.home!!.name)
        assertEquals(2, m.home!!.score)
        assertEquals("Real Madrid", m.away!!.name)
        assertEquals(4, m.away!!.score)
        assertEquals("RMA", m.away!!.abbreviation)
        assertTrue(m.home!!.logo!!.startsWith("https://"))
    }

    @Test fun finishedMatchAndNicknames() {
        val betis = cl.first { it.id == "401915283" }
        assertEquals(EventState.DONE, betis.state)
        assertEquals("FT", betis.clock)
        assertEquals(0, betis.home!!.score)
        val inter = cl.first { it.id == "401915368" }.away!!
        assertEquals("Internazionale", inter.name)
        assertTrue("Inter" in inter.aliases && "Inter Milan" in inter.aliases)
        assertTrue("Atletico de Madrid" in cl.first { it.id == "401915366" }.away!!.aliases)
    }

    @Test fun leagueFromTheAnswerWhenNotGiven() {
        assertEquals("uefa.champions", EspnParser.soccer(fixture("champions-league.json")).first().league)
    }

    @Test fun f1WeekendIsOneEventPerSession() {
        val s = EspnParser.f1(fixture("f1-abu-dhabi.json"))
        assertEquals(listOf("Practice 1", "Practice 2", "Practice 3", "Qualifying", "Race"), s.map { it.f1!!.name })
        assertTrue(s.all { it.sport == Sport.F1 && it.state == EventState.DONE && it.home == null })
        val race = s.last()
        assertEquals("Abu Dhabi Grand Prix", race.f1!!.grandPrix)
        assertEquals("Yas Marina Circuit", race.f1!!.circuit)
        // The lap is only worth telling while it is driven.
        assertNull(race.f1!!.lap)
        assertEquals(SessionKind.RACE, race.f1!!.kind)
        assertEquals(at("2026-12-06T13:00:00Z"), race.start)
        assertEquals(listOf("Max Verstappen", "Oscar Piastri", "Kimi Antonelli"), race.f1!!.top.map { it.name })
        assertEquals("Netherlands", race.f1!!.top.first().country)
        assertEquals(2, s[1].f1!!.number)
    }

    @Test fun sprintWeekend() {
        val s = EspnParser.f1(fixture("f1-sao-paulo-sprint.json"))
        assertEquals(listOf(SessionKind.PRACTICE, SessionKind.SPRINT_QUALIFYING, SessionKind.SPRINT, SessionKind.QUALIFYING, SessionKind.RACE),
            s.map { it.f1!!.kind })
        assertEquals("São Paulo Grand Prix", s.first().f1!!.grandPrix)
    }

    @Test fun eredivisieTable() {
        val t = EspnParser.table(fixture("eredivisie-table.json"))
        assertEquals(18, t.size)
        assertEquals((1..18).toList(), t.map { it.rank })
        val psv = t.first()
        assertEquals("PSV Eindhoven", psv.team)
        assertEquals("PSV", psv.shortName)
        assertEquals(listOf(15, 11, 2, 2, 50, 17, 33, 35), listOf(psv.played, psv.won, psv.drawn, psv.lost, psv.goalsFor, psv.goalsAgainst, psv.goalDifference, psv.points))
        assertEquals("Champions League", psv.note)
        assertEquals("Ajax Amsterdam", t[1].team)
    }

    @Test fun matchSummary() {
        val s = EspnParser.summary(fixture("summary-arsenal-real.json"))!!
        assertEquals(51.7, s.home.possession!!, 0.01)
        assertEquals(listOf(9, 3, 4, 8, 1, 0), with(s.home) { listOf(shots, onTarget, corners, fouls, yellowCards, redCards) })
        assertEquals(listOf(8, 5, 3, 3), with(s.away) { listOf(shots, onTarget, corners, fouls) })
        assertEquals(6, s.goals.size)
        assertEquals(2, s.goals.count { it.home })
        val first = s.goals.first()
        assertEquals("Kylian Mbappé", first.scorer)
        assertEquals("2'", first.minute)
        assertFalse(first.home)
        assertEquals("45'+3'", s.goals.last().minute)
        assertEquals("Jude Bellingham", s.goals.last().scorer)
        assertTrue(s.redCards.isEmpty())
    }

    @Test fun momentsHaveTheirClockTime() {
        val s = EspnParser.summary(fixture("summary-arsenal-real-final.json"))!!
        val m = s.moments
        assertEquals(6, m.count { it.kind == MomentKind.GOAL })
        assertEquals(5, m.count { it.kind == MomentKind.YELLOW })
        val first = m.first()
        assertEquals(MomentKind.GOAL, first.kind)
        assertEquals("2'", first.minute)
        assertEquals("Kylian Mbappé", first.player)
        assertFalse(first.home)
        assertEquals(java.time.Instant.parse("2026-12-09T20:02:15Z").toEpochMilli(), first.at)
        val card = m.first { it.kind == MomentKind.YELLOW }
        assertEquals("25'", card.minute)
        assertTrue(card.home)
        assertEquals(m.sortedBy { it.at }, m)
    }

    @Test fun scoreboardMomentsAndHalfTime() {
        val ev = EspnParser.soccer(fixture("scoreboard-europa-halftime.json"))
        val az = ev.first { it.home?.name?.startsWith("AZ") == true }
        assertTrue(az.atBreak)
        assertTrue(az.secondHalf)
        assertTrue(az.copy(clock = "67'").secondHalf)
        assertFalse(az.copy(clock = "45'+2'").secondHalf)
        assertFalse(az.copy(clock = "12'").secondHalf)
        assertEquals(listOf("26'", "29'", "31'", "33'"), az.moments.map { it.minute })
        assertTrue(az.moments.all { it.kind == MomentKind.YELLOW && it.at == null })
        assertEquals("Ro-Zangelo Daal", az.moments.first().player)
        assertTrue(az.moments.first().home)
        val jag = ev.first { it.away?.name?.contains("Palace") == true }
        val pen = jag.moments.last()
        assertEquals(MomentKind.GOAL, pen.kind)
        assertTrue(pen.penalty)
        assertEquals("45'+5'", pen.minute)
        assertEquals(3, jag.moments.count { it.kind == MomentKind.GOAL })
    }

    @Test fun f1Championship() {
        val s = EspnParser.f1Standings(fixture("f1-standings.json"))
        assertEquals("Kimi Antonelli", s.drivers.first().name)
        assertEquals("ANT", s.drivers.first().abbreviation)
        assertEquals(442, s.drivers.first().points)
        assertEquals("Mercedes", s.constructors.first().name)
        assertEquals(736, s.constructors.first().points)
        assertNull(s.constructors.first().abbreviation)
    }

    @Test fun nonsenseGivesNothing() {
        assertTrue(EspnParser.soccer(JsonObj(mapOf("events" to "oops"))).isEmpty())
        assertTrue(EspnParser.f1(JsonObj(emptyMap())).isEmpty())
        assertTrue(EspnParser.table(JsonObj(emptyMap())).isEmpty())
        assertNull(EspnParser.summary(JsonObj(emptyMap())))
    }
}
