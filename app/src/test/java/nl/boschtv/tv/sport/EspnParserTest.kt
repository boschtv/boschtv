package nl.boschtv.tv.sport

import com.squareup.moshi.JsonReader
import nl.boschtv.tv.core.JsonObj
import nl.boschtv.tv.core.asObj
import nl.boschtv.tv.data.sport.EspnParser
import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.Football
import nl.boschtv.tv.data.sport.Form
import nl.boschtv.tv.data.sport.Formation
import nl.boschtv.tv.data.sport.Leagues
import nl.boschtv.tv.data.sport.LineUp
import nl.boschtv.tv.data.sport.Moment
import nl.boschtv.tv.data.sport.MomentKind
import nl.boschtv.tv.data.sport.SessionKind
import nl.boschtv.tv.data.sport.ShotEnd
import nl.boschtv.tv.data.sport.Sport
import nl.boschtv.tv.data.sport.Tries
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
        val t = EspnParser.tables(fixture("eredivisie-table.json")).single().rows
        assertEquals(18, t.size)
        assertEquals((1..18).toList(), t.map { it.rank })
        val psv = t.first()
        assertEquals("PSV Eindhoven", psv.team)
        assertEquals("PSV", psv.shortName)
        assertEquals(listOf(15, 11, 2, 2, 50, 17, 33, 35), listOf(psv.played, psv.won, psv.drawn, psv.lost, psv.goalsFor, psv.goalsAgainst, psv.goalDifference, psv.points))
        assertEquals("Champions League", psv.note)
        assertEquals("Ajax Amsterdam", t[1].team)
    }

    @Test fun tablesOfOtherSports() {
        val nba = EspnParser.tables(fixture("nba-table.json"))
        assertEquals(listOf("East", "West"), nba.map { it.short })
        assertEquals(listOf("Eastern Conference", "2026–27", 2027), nba[0].let { listOf(it.name, it.seasonName, it.season) })
        // ESPN gives them in no order: the seed is the place.
        assertEquals(nba[0].rows.map { it.rank }.sorted(), nba[0].rows.map { it.rank })
        assertTrue(nba[0].rows.all { it.played == it.won + it.lost && it.played > 0 })
        val hurricanes = EspnParser.tables(fixture("nhl-table.json"))[0].rows.first { it.teamId == "7" }
        assertEquals(listOf(40, 31, 6, 3, 65), hurricanes.run { listOf(played, won, lost, lostLate, points) })
        val bills = EspnParser.tables(fixture("nfl-table.json"))[0].rows.first { it.teamId == "2" }
        assertEquals(listOf(15, 13, 2, 0), bills.run { listOf(played, won, lost, drawn) })
        val prem = EspnParser.tables(fixture("rugby-prem-table.json")).single()
        assertEquals("2026–27", prem.seasonName)
        assertEquals(listOf(1, 8, 6, 0, 2, 32), prem.rows.first().run { listOf(rank, played, won, drawn, lost, points) })
        // A league ESPN no longer keeps up gives the table of years ago.
        assertEquals(2023, EspnParser.tables(fixture("rugby-top14-table.json")).single().season)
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

    @Test fun lineUps() {
        val s = EspnParser.summary(fixture("summary-lineups.json"))!!
        val away = s.awayLineUp!!
        assertEquals("5-4-1", away.formation)
        // From the goalkeeper forward, each row from left to right.
        assertEquals(listOf("K. De Leeuw", "N. Tjoe-A-On, K. Boogaard, M. Dekker, M. Lemmens, H. ter Avest", "V. van Crooij, T. Vilhena, C. Twigt, E. Gürbüz", "D. Haen"),
            away.rows.map { r -> r.joinToString { it.shortName } })
        assertEquals("59'", away.rows[2].last().off)
        val on = away.bench.first { it.name == "Jaden Slory" }
        assertEquals("59'" to "Eser Gürbüz", on.on to on.forName)
        assertEquals("ffffff", s.homeLineUp!!.color)
        // Not known yet: no line-up, the rest of the summary as before.
        assertEquals(null, EspnParser.summary(fixture("summary-arsenal-real.json"))!!.homeLineUp)
    }

    @Test fun shotsPassesAndForm() {
        val s = EspnParser.summary(fixture("summary-shots.json"))!!
        assertEquals(listOf(10, 17), listOf(true, false).map { h -> s.shots.count { it.home == h } })
        assertEquals(listOf(s.home.shots, s.away.shots), listOf(10, 17))
        assertEquals(listOf(1, 4), listOf(true, false).map { h -> s.shots.count { it.home == h && it.end == ShotEnd.GOAL } })
        // The one against the post went wide.
        assertEquals(5, s.shots.count { it.home && it.end == ShotEnd.OFF })
        assertEquals(Tries(373, 443), s.home.passes)
        assertEquals(84, s.home.passes!!.percent)
        assertEquals(listOf(Tries(0, 6), Tries(17, 37), Tries(11, 18)), listOf(s.away.crosses, s.away.longBalls, s.away.tackles))
        assertEquals(listOf(2, 2, 6, 7, 13), listOf(s.away.offsides, s.away.saves, s.away.blocked, s.away.interceptions, s.away.clearances))
        assertEquals(listOf(Form.DRAWN, Form.LOST, Form.LOST, Form.LOST, Form.WON), s.homeForm)
        assertEquals(listOf(Form.WON, Form.LOST, Form.LOST, Form.LOST, Form.WON), s.awayForm)
        assertTrue(s.homeLineUp!!.photos)
        // A league without positions: no shots, the rest as before.
        assertTrue(EspnParser.summary(fixture("summary-lineups.json"))!!.shots.isEmpty())
    }

    @Test fun fiveMinutesAndShooters() {
        assertEquals(listOf(0, 0, 1, 8, 9, 17, 18), listOf("1'", "5'", "6'", "45'+2'", "46'", "90'+6'", "91'").map { Football.slot(it) })
        assertEquals(null, Football.slot(""))
        val s = EspnParser.summary(fixture("summary-shots.json"))!!
        assertEquals(18, Football.perSlot(s, true).size)
        assertEquals(listOf(10, 17), listOf(Football.perSlot(s, true).sum(), Football.perSlot(s, false).sum()))
        val most = Football.shooters(s)
        assertEquals(3, most.size)
        assertTrue(most[0].shots >= most[1].shots && most[1].shots >= most[2].shots && most[2].shots > 1)
    }

    /** No mark covers another, and the words only stand where nothing else does. */
    @Test fun marksOverTheBars() {
        fun goal(minute: String, player: String, home: Boolean = true) = Moment(MomentKind.GOAL, minute, player, home, null)
        val s = EspnParser.summary(fixture("summary-shots.json"))!!.copy(moments = listOf(goal("20'", "Kane"), goal("21'", "Saka"), Moment(MomentKind.YELLOW, "21'", "Rice", true, null), goal("90'+4'", "Messi", false)))
        val home = Football.marks(s, true, 400f)
        assertEquals(listOf("Kane", "Saka", "Rice"), home.map { it.moment.player })
        assertEquals(86.67f, home[0].x, 0.01f)
        assertEquals(106.11f, home[1].x, 0.01f)
        assertEquals(127.11f, home[2].x, 0.01f)
        // Kane's name has room at the left only, Saka's nowhere.
        assertEquals(listOf("Kane 20'", null, null), home.map { it.label })
        assertEquals(true, home[0].before)
        val away = Football.marks(s, false, 400f).single()
        assertEquals(393f, away.x, 0.01f)
        assertEquals("Messi 90'+4'" to true, away.label to away.before)
    }

    @Test fun shirts() {
        fun of(id: String, color: String?, trim: String?, home: Boolean = true) =
            Football.shirt(LineUp(null, emptyList(), emptyList(), color, trim, home, id))
        assertEquals(Football.Shirt(Football.Pattern.HALVES, "#ff0000", "#ffffff", "#ffffff"), of("142", "ff0000", "ffffff"))
        // Ajax: a white shirt with a red band, whichever colour comes first.
        assertEquals(of("139", "ffffff", "ff0000").let { it.main to it.second }, of("139", "ff0000", "ffffff").let { it.main to it.second })
        // Away from home, or without a second colour, nothing is drawn on it.
        assertEquals(Football.Pattern.PLAIN, of("142", "000000", "ffffff", home = false).pattern)
        assertEquals(Football.Shirt(Football.Pattern.PLAIN, "#ffffff", "#ffffff", "#1c2340"), of("148", "ffffff", null))
        assertEquals("#ffffff", of("1", null, null).main)
        assertTrue(Football.keeper(of("1", "ffff00", null)).main != Football.keeper(of("1", "ff0000", null)).main)
    }

    @Test fun formations() {
        fun rows(formation: String?, vararg p: String) = Formation.rows(formation, p.map { it to it }).drop(1).joinToString(" | ") { it.joinToString(" ") }
        assertEquals("LB CD-L CD-R RB | LM RM | AM-L AM AM-R | F", rows("4-2-3-1", "G", "RB", "LB", "LM", "CD-R", "CD-L", "AM-R", "RM", "F", "AM", "AM-L"))
        assertEquals("CD-L CD CD-R | SW | LM CM-L CM-R RM | CF-L CF-R", rows("3-1-4-2", "G", "RM", "LM", "CD", "CD-R", "CD-L", "CM-R", "SW", "CF-R", "CF-L", "CM-L"))
        // The one in the middle is the striker, the two behind him are a row of their own.
        assertEquals("CD-L CD CD-R | LM CM-L CM-R RM | CF-L CF-R | F", rows("3-4-2-1", "G", "RM", "LM", "CD-L", "CD", "CD-R", "CM-R", "CM-L", "F", "CF-R", "CF-L"))
        // A formation that does not add up: by position.
        assertEquals("LB CD-L CD-R RB | LM CM RM | LF F RF", rows("4-3", "G", "RB", "LB", "CM", "CD-R", "CD-L", "RM", "LM", "F", "RF", "LF"))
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
        assertTrue(EspnParser.tables(JsonObj(emptyMap())).isEmpty())
        assertNull(EspnParser.summary(JsonObj(emptyMap())))
    }
}
