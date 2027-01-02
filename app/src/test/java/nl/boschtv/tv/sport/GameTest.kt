package nl.boschtv.tv.sport

import nl.boschtv.tv.R
import nl.boschtv.tv.core.asObj
import nl.boschtv.tv.data.sport.Chance
import nl.boschtv.tv.data.sport.EspnParser
import nl.boschtv.tv.data.sport.Game
import nl.boschtv.tv.data.sport.GameScore
import nl.boschtv.tv.data.sport.GameStats
import nl.boschtv.tv.data.sport.Scored
import nl.boschtv.tv.data.sport.SportKind
import nl.boschtv.tv.ui.gameGroups
import nl.boschtv.tv.ui.periodName
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** What ESPN's summary of a basketball, American football, ice hockey or rugby game says. */
class GameTest {
    private val nba = Game.read(fixture("summary-nba.json"), SportKind.BASKETBALL)!!
    private val nfl = Game.read(fixture("summary-nfl.json"), SportKind.AMERICAN_FOOTBALL)!!
    private val nhl = Game.read(fixture("summary-nhl.json"), SportKind.ICE_HOCKEY)!!

    private fun number(g: GameStats, label: Int) = gameGroups(g) { "$it" }.flatMap { it.lines }.firstOrNull { it.label == "$label" }?.let { "${it.home} ${it.away}" }

    @Test fun basketballHasItsPointsByQuarterTheChanceToWinAndEveryPlayer() {
        assertEquals(listOf(31, 23, 34, 27), nba.home.periods)
        assertEquals(listOf(23, 34, 14, 26), nba.away.periods)
        assertEquals(listOf("20-13", "8-27"), listOf(nba.home.record, nba.away.record))
        assertEquals(Chance(0.0, 0.889), nba.chance.first())
        assertEquals(Chance(4.0, 1.0), nba.chance.last())
        assertEquals(listOf("points Joe 20 Mathurin 20", "rebounds Duren 11 Queen 10", "assists Jenkins 7 Queen 6"),
            nba.best.map { "${it.what} ${it.home?.name} ${it.home?.value} ${it.away?.name} ${it.away?.value}" })
        assertEquals(emptyList<GameScore>(), nba.scores)
        val players = nba.home.tables.first()
        assertEquals(listOf("MIN", "PTS", "REB", "AST", "3P", "+/-"), players.columns)
        assertEquals("I. Joe", players.rows.first().name)
        assertEquals("17", players.rows.first().number)
        assertEquals(listOf("31", "20", "4", "4", "1-5", "+20"), players.rows.first().values)
    }

    @Test fun americanFootballHasWhoScoredAndTheSacksOfTheSideThatMadeThem() {
        assertEquals(9, nfl.scores.size)
        val last = nfl.scores.last()
        assertEquals(listOf(4, "3:27", false, 9, 26), listOf(last.period, last.clock, last.home, last.homeScore, last.awayScore))
        assertEquals(listOf("passing", "rushing", "receiving", "defending"), nfl.home.tables.map { it.what })
        // Atlanta lost the ball to four sacks and Tampa Bay to one.
        assertEquals("1 4", number(nfl, R.string.game_sacks))
        assertEquals("106 70", number(nfl, R.string.game_penalty_yards))
        assertEquals("3/11 10/17", number(nfl, R.string.game_third_downs))
        assertEquals("20:50 39:10", number(nfl, R.string.game_ball_time))
        // Neither side went for it on a fourth down.
        assertNull(number(nfl, R.string.game_fourth_downs))
    }

    @Test fun iceHockeyHasItsGoalsWithTheScoreTheyMadeAndTheGoalkeepersApart() {
        assertTrue(nhl.chance.isEmpty())
        assertEquals(GameScore(2, "4:03", true, "Emil Heineman", 1, 0), nhl.scores.first())
        assertEquals("3 2-4", nhl.scores.last().let { "${it.period} ${it.homeScore}-${it.awayScore}" })
        assertEquals(listOf("points", "saves"), nhl.best.map { it.what })
        assertEquals(listOf("skaters", "goalies"), nhl.away.tables.map { it.what })
        assertEquals("0/1 1/3", number(nhl, R.string.game_power_play))
    }

    @Test fun rugbyHasItsScoresOneByOneThePointsOfEachHalfAndTheNumbersOfTheLargeTournaments() {
        val g = Game.read(fixture("summary-rugby.json"), SportKind.RUGBY)!!
        assertEquals(listOf(19, 24) to listOf(7, 14), g.home.periods to g.away.periods)
        assertEquals(
            listOf(
                GameScore(1, "3'", true, "Jamie Osborne", 7, 0, Scored.CONVERTED_TRY),
                GameScore(1, "7'", false, "Darcy Graham", 7, 7, Scored.CONVERTED_TRY),
                GameScore(1, "11'", true, "Dan Sheehan", 14, 7, Scored.CONVERTED_TRY),
                GameScore(1, "19'", true, "Robert Baloucoune", 19, 7, Scored.TRY),
            ),
            g.scores.take(4),
        )
        assertEquals(43 to 21, g.scores.last().let { it.homeScore to it.awayScore })
        assertEquals("44% 56%", number(g, R.string.stat_possession))
        assertTrue(number(g, R.string.game_scrums)!!.matches(Regex("\\d+/\\d+ \\d+/\\d+")))
    }

    @Test fun aRugbyClubMatchWithoutNumbersCountsWhatWasScoredAndWhoCameOnForWhom() {
        val g = Game.read(fixture("summary-rugby-club.json"), SportKind.RUGBY)!!
        assertEquals(listOf(14, 20) to listOf(5, 0), g.home.periods to g.away.periods)
        assertTrue(number(g, R.string.game_tries)!!.endsWith(" 1"))
        val side = g.home.lineUp!!
        assertEquals(listOf("15", "11 12 13 14", "10 9 8", "6 4 5 7", "1 2 3"), side.rows.map { row -> row.joinToString(" ") { it.number!! } })
        assertEquals(8, side.bench.size)
        val everyone = (side.rows.flatten() + side.bench).associateBy { it.name }
        assertTrue(everyone.getValue("Will Knight").goals >= 2)
        assertEquals("Ciaran Knight", everyone.getValue("Afolabi Fasogbon").forName)
        assertTrue(everyone.getValue("Freddie Thomas").yellow)
    }

    @Test fun aRugbyMatchToComeHasTheFifteensAndTheFormAndNoScores() {
        val g = Game.read(fixture("summary-rugby-before.json"), SportKind.RUGBY)!!
        assertTrue(g.home.periods.isEmpty() && g.scores.isEmpty() && gameGroups(g) { "$it" }.isEmpty())
        assertEquals(5 to 5, g.home.lineUp!!.rows.size to g.away.form.size)
    }

    @Test fun aRugbyCountryHasItsFlag() {
        val at = "https://a.espncdn.com/i/teamlogos"
        assertEquals("$at/countries/500/sco.png", EspnParser.onDark("$at/rugby/teams/500/2.png"))
        assertEquals("$at/rugby/teams/500/25900.png", EspnParser.onDark("$at/rugby/teams/500/25900.png"))
    }

    @Test fun aGameWithoutNumbersAndASportThatHasNone() {
        assertNull(Game.read(mapOf("boxscore" to emptyMap<String, Any>(), "header" to mapOf("competitions" to listOf(mapOf("competitors" to listOf(mapOf("homeAway" to "home", "id" to "1")))))).asObj()!!, SportKind.BASKETBALL))
        assertEquals(listOf(true, true, true, false), listOf(SportKind.BASKETBALL, SportKind.ICE_HOCKEY, SportKind.RUGBY, SportKind.FOOTBALL).map { Game.has(it) })
    }

    @Test fun theLogoOfAnAmericanClubIsTheOneForADarkGround() {
        val at = "https://a.espncdn.com/i/teamlogos"
        assertEquals("$at/nhl/500-dark/scoreboard/wsh.png", EspnParser.onDark("$at/nhl/500/scoreboard/wsh.png"))
        assertEquals("$at/soccer/500/139.png", EspnParser.onDark("$at/soccer/500/139.png"))
    }

    @Test fun overtimeAndTheShootOutHaveTheirOwnNames() {
        assertEquals(listOf("Q4", "OT", "2OT"), listOf(4, 5, 6).map { periodName(SportKind.BASKETBALL, it) { n -> "Q$n" } })
        assertEquals(listOf("3", "OT", "SO"), listOf(3, 4, 5).map { periodName(SportKind.ICE_HOCKEY, it) { n -> "Q$n" } })
    }
}
