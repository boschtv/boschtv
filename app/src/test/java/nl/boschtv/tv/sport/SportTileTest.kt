package nl.boschtv.tv.sport

import nl.boschtv.tv.data.sport.EspnParser
import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.GuideItem
import nl.boschtv.tv.data.sport.Leagues
import nl.boschtv.tv.data.sport.MatchAlerts
import nl.boschtv.tv.data.sport.MatchFinder
import nl.boschtv.tv.data.sport.Sport
import nl.boschtv.tv.data.sport.SportEvent
import nl.boschtv.tv.data.sport.SportKind
import nl.boschtv.tv.data.sport.SportTile
import nl.boschtv.tv.data.sport.Team
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The other team sports from recorded ESPN answers of 2026-12-26, and how a sport tile looks without a picture. */
class SportTileTest {
    private fun league(code: String) = Leagues.other.first { it.code == code }
    private val nba = EspnParser.other(fixture("nba.json"), league("nba"))
    private val jazz = nba.first { it.id == "401910189" }
    private val panthers = EspnParser.other(fixture("nhl.json"), league("nhl")).single()
    private val rugby = EspnParser.other(fixture("rugby-prem.json"), league("rugby.prem"))
    private val bristol = rugby.first { it.id == "604649" }
    private val arsenal = EspnParser.soccer(fixture("champions-league.json")).first { it.id == "401915367" }

    private fun team(color: String?, alternate: String? = null) = Team("1", "A", "A", "A", emptyList(), null, null, color, alternate)

    @Test fun otherSportsAreReadWithScoresAndColours() {
        assertEquals(Sport.OTHER, jazz.sport)
        assertEquals("NBA", jazz.leagueName)
        assertEquals(EventState.LIVE, jazz.state)
        assertEquals("4:06 - 3rd", jazz.clock)
        assertEquals("Utah Jazz", jazz.home!!.name)
        assertEquals(69, jazz.home!!.score)
        assertEquals(86, jazz.away!!.score)
        assertEquals("4e008e", jazz.home!!.color)
        assertEquals("79a3dc", jazz.home!!.alternateColor)
        assertEquals(jazz.start + 150 * 60_000L, jazz.end)
        assertTrue(jazz.moments.isEmpty())
        assertEquals("", nba.first { it.state == EventState.PRE }.clock)
        assertNull(nba.first { it.state == EventState.PRE }.home!!.score)
        // A club without a crest or a colour is still a match.
        assertNull(bristol.home!!.logo)
        assertEquals(EventState.DONE, bristol.state)
    }

    @Test fun aGameClockIsNotAFootballMinute() {
        val late = jazz.copy(clock = "59:00 - 2nd")
        assertFalse(late.secondHalf)
        assertTrue(arsenal.secondHalf)
    }

    private fun item(title: String, e: SportEvent, category: String?, subtitle: String? = null) =
        GuideItem("k", "Sport 1", "NL", e.start - 5 * 60_000L, e.start + 150 * 60_000L, title, subtitle, null, category)

    @Test fun theGuideHasToNameBothTeamsInFull() {
        assertTrue(MatchFinder.matches(jazz, item("NBA: Utah Jazz - Indiana Pacers", jazz, "Basketbal")))
        assertTrue(MatchFinder.matches(jazz, item("NBA", jazz, null, "Pacers @ Jazz")))
        // The city alone: every American league has a team there.
        assertFalse(MatchFinder.matches(jazz, item("Utah - Indiana", jazz, "Sport")))
        // With the league named the cities are enough.
        assertTrue(MatchFinder.matches(panthers, item("NHL: Florida - Tampa Bay", panthers, "Sport")))
        assertTrue(MatchFinder.matches(panthers, item("Live NHL Ice Hockey | Tampa Bay at Florida", panthers, null)))
        assertFalse(MatchFinder.matches(panthers, item("NHL: Florida - Boston", panthers, "Sport")))
        assertTrue(MatchFinder.matches(panthers, item("NHL: Florida Panthers - Tampa Bay Lightning", panthers, "Hockey")))
        // Another sport by its own words.
        assertFalse(MatchFinder.matches(panthers, item("Panthers - Lightning", panthers, "Rugby")))
        assertFalse(MatchFinder.matches(bristol, item("Bristol Rugby - Newcastle Falcons", bristol, "Basketball")))
    }

    @Test fun aLeagueNameAloneIsNoGuess() {
        val guide = listOf(item("NBA", jazz, "Basketbal"))
        assertTrue(MatchFinder.round(listOf(jazz), guide, emptyMap()).isEmpty())
    }

    @Test fun onlyTheStartAndTheEndAreNews() {
        val pre = jazz.copy(state = EventState.PRE)
        val more = jazz.copy(home = jazz.home!!.copy(score = 72))
        val done = jazz.copy(state = EventState.DONE)
        assertEquals(listOf(MatchAlerts.Change.KickOff), MatchAlerts.changes(pre, jazz))
        assertEquals(emptyList<MatchAlerts.Change>(), MatchAlerts.changes(jazz, more))
        assertEquals(listOf(MatchAlerts.Change.FullTime), MatchAlerts.changes(jazz, done))
    }

    @Test fun whichSportAProgrammeIs() {
        fun kind(title: String, vararg categories: String) = SportTile.kindOf(categories.toList(), title)
        assertEquals(SportKind.DARTS, kind("World Darts Championship"))
        assertEquals(SportKind.DARTS, kind("World Grand Prix", "Darts"))
        assertEquals(SportKind.AMERICAN_FOOTBALL, kind("Colts - Bengals", "American Football"))
        assertEquals(SportKind.FOOTBALL, kind("Studio", "Sport", "Voetbal"))
        assertEquals(SportKind.BASKETBALL, kind("Basketball Champions League"))
        assertEquals(SportKind.ICE_HOCKEY, kind("NHL: Bruins - Islanders"))
        assertEquals(SportKind.HOCKEY, kind("Hoofdklasse", "Hockey"))
        assertEquals(SportKind.MOTORSPORT, kind("Formule 1: Grand Prix van Abu Dhabi"))
        assertEquals(SportKind.CYCLING, kind("Veldrijden: Wereldbeker"))
        assertEquals(SportKind.WINTER, kind("NK Schaatsen"))
        assertEquals(SportKind.OTHER, kind("Tafeltennis"))
        assertEquals(SportKind.FOOTBALL, kind("Fußball", "Fußball"))
        // A word inside another word is not the sport.
        assertNull(kind("Skippy"))
        assertNull(kind("Journaal", "Nieuws"))
    }

    @Test fun aChannelNamedAfterARaceShowsSomethingElse() {
        fun on(title: String, categories: String? = null) = nl.boschtv.tv.data.db.ProgrammeEntity(1, 0, 1, title, null, categories = categories)
        assertEquals(true, SportTile.otherSport(null, on("World Darts Championship")))
        assertEquals(true, SportTile.otherSport(null, on("Studio", "Sport|Voetbal")))
        assertEquals(false, SportTile.otherSport(null, on("Formule 1: Grand Prix van Abu Dhabi")))
        // The scoreboard goes before the guide; not known is not another sport.
        assertEquals(true, SportTile.otherSport(arsenal, on("Formule 1: Grand Prix van Abu Dhabi")))
        assertEquals(false, SportTile.otherSport(null, on("Journaal", "Nieuws")))
        assertEquals(false, SportTile.otherSport(null, null))
    }

    @Test fun anEventsKindIsItsLeagues() {
        assertEquals(SportKind.BASKETBALL, SportTile.kindOf(jazz))
        assertEquals(SportKind.RUGBY, SportTile.kindOf(bristol))
        assertEquals(SportKind.FOOTBALL, SportTile.kindOf(arsenal))
    }

    @Test fun eachClubInItsOwnColour() {
        assertEquals("#4a0e7c" to "#133867", SportTile.colours(jazz.home, jazz.away))
        // Two red clubs: the second one's other colour.
        assertEquals("#7c0e1b" to "#153065", SportTile.colours(team("e20520"), team("d01317", "1d428a")))
        // No colour, white, grey or black: the calm blue.
        assertEquals("#2b3350" to "#1f2540", SportTile.colours(team("", null), team("000000", "ffffff")))
        assertEquals("#2b3350" to "#1f2540", SportTile.colours(null, team("9ca0a3")))
    }

    @Test fun theOtherSideFadesIntoTheNight() {
        assertEquals("#0a0a24", SportTile.faded("#0a0a24"))
        assertEquals("#600717", SportTile.faded("#ff0000"))
    }
}
