package nl.boschtv.tv

import nl.boschtv.tv.data.LiveHighlight
import nl.boschtv.tv.data.LiveSportTopic
import nl.boschtv.tv.data.SportScore
import nl.boschtv.tv.data.liveTopicEvents
import nl.boschtv.tv.data.db.ChannelEntity
import nl.boschtv.tv.data.db.ProgrammeEntity
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LiveSportTopicTest {
    private val now = 10_000_000L
    private fun programme(title: String, description: String? = null, start: Long = now, stop: Long = start + 3600_000L) =
        ProgrammeEntity(1, start, stop, title, description)
    private fun score(sport: String, session: String? = null) =
        SportScore("match", "Ajax – PSV", now, "in", "", listOf(listOf("Ajax"), listOf("PSV")), now, session = session, sport = sport)

    @Test fun footballUsesFixtureMetadataAndGuideDescription() {
        assertTrue(LiveSportTopic.FOOTBALL.accepts(programme("Ajax – PSV"), score("soccer")))
        assertTrue(LiveSportTopic.FOOTBALL.accepts(programme("Ajax – PSV", "Voetbal uit de Eredivisie")))
        assertTrue(LiveSportTopic.FOOTBALL.accepts(programme("Arsenal – Liverpool", "Premier League")))
        assertFalse(LiveSportTopic.FOOTBALL.accepts(programme("Ajax – PSV")))
    }

    @Test fun americanFootballAndOtherSportsStayOutOfFootball() {
        assertFalse(LiveSportTopic.FOOTBALL.accepts(programme("NFL Football"), score("football")))
        assertFalse(LiveSportTopic.FOOTBALL.accepts(programme("College Football")))
        assertFalse(LiveSportTopic.FOOTBALL.accepts(programme("American Football: Super Bowl")))
        assertFalse(LiveSportTopic.FOOTBALL.accepts(programme("Premier League Darts")))
        assertFalse(LiveSportTopic.FOOTBALL.accepts(programme("Champions League", "Handbal")))
    }

    @Test fun formulaOneRequiresItsOwnIdentityOrMatchedSession() {
        assertTrue(LiveSportTopic.FORMULA_ONE.accepts(programme("Formule 1: kwalificatie")))
        assertTrue(LiveSportTopic.FORMULA_ONE.accepts(programme("F1: race")))
        assertTrue(LiveSportTopic.FORMULA_ONE.accepts(programme("Grand Prix", "Formula One race")))
        assertTrue(LiveSportTopic.FORMULA_ONE.accepts(programme("Grand Prix race"), score("racing", "Race")))
        assertFalse(LiveSportTopic.FORMULA_ONE.accepts(programme("Grand Prix race")))
    }

    @Test fun motoGpNeverBecomesFormulaOneEvenWithErroneousScoreMatch() {
        val moto = programme("MotoGP: Grand Prix race")
        assertFalse(LiveSportTopic.FORMULA_ONE.accepts(moto))
        assertFalse(LiveSportTopic.FORMULA_ONE.accepts(moto, score("racing", "Race")))
        assertFalse(LiveSportTopic.FORMULA_ONE.accepts(programme("Grand Prix race", "Moto2"), score("racing", "Race")))
        assertFalse(LiveSportTopic.FORMULA_ONE.accepts(programme("Formula 2: race"), score("racing", "Race")))
    }

    @Test fun recapsDoNotFillLiveSportRails() {
        assertFalse(LiveSportTopic.FOOTBALL.accepts(programme("Eredivisie highlights")))
        assertFalse(LiveSportTopic.FORMULA_ONE.accepts(programme("Formule 1", "Herhaling van de race")))
    }

    @Test fun railKeepsLiveThenUpcomingWithinOneDayAndRemovesDuplicates() {
        val channel = ChannelEntity(1, "ESPN", "", null, "sports", null, 1, 1, false, 1)
        fun event(start: Long, title: String = "Live voetbal: Ajax – PSV") = LiveHighlight(channel, programme(title, start = start), 70)
        val live = event(now - 60_000)
        val soon = event(now + 60_000)
        val later = event(now + 120_000)
        val ended = event(now - 3600_000)
        val tooLate = event(now + 24 * 3600_000L + 1)
        assertEquals(listOf(live, soon, later), liveTopicEvents(
            listOf(later, ended, tooLate, soon, live, live, event(now, "MotoGP")),
            emptyList(), LiveSportTopic.FOOTBALL, now,
        ))
    }
}
