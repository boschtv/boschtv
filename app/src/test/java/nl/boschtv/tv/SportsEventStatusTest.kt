package nl.boschtv.tv

import nl.boschtv.tv.data.*
import nl.boschtv.tv.data.db.ChannelEntity
import nl.boschtv.tv.data.db.ProgrammeEntity
import org.junit.Assert.*
import org.junit.Test

class SportsEventStatusTest {
    private val now = 10_000_000L
    private fun programme(title: String, description: String? = null, start: Long = now - 30_000, stop: Long = now + 3600_000, categories: String? = null) =
        ProgrammeEntity(1, start, stop, title, description, categories = categories)
    private fun soccer(state: String = "in", starts: Long = now - 10_000, fetched: Long = now) =
        SportScore("match", "Ajax – PSV", starts, state, "", listOf(listOf("Ajax"), listOf("PSV")), fetched, sport = "soccer")
    private fun racing(state: String = "in", starts: Long = now - 10_000) =
        SportScore("race", "Qatar Grand Prix", starts, state, "", emptyList(), now, session = "Race", sport = "racing")

    @Test fun freshMatchedInProgressFixtureConfirmsLiveWithinBroadcastWindow() {
        val p = programme("Eredivisie", "Ajax - PSV")
        assertTrue(confirmedLiveSport(p, soccer(), now))
        assertFalse(confirmedLiveSport(p.copy(stop = now), soccer(), now))
        assertFalse(confirmedLiveSport(p.copy(start = now + 1000), soccer(), now))
        assertFalse(confirmedLiveSport(p.copy(description = "AZ - Utrecht"), soccer(), now))
    }

    @Test fun completedOrStaleScoresNeverLabelCurrentBroadcastLive() {
        val p = programme("Live voetbal: Ajax - PSV")
        assertNull(sportsEventStatus(p, soccer("post"), now))
        assertNull(sportsEventStatus(p, soccer(fetched = now - 120_001), now))
        assertNull(sportsEventStatus(p, soccer("pre"), now))
    }

    @Test fun explicitGuideLiveFixtureWorksWithoutScoreCoverageButOnAirAloneDoesNot() {
        assertTrue(confirmedLiveSport(programme("Live voetbal: Ajax - PSV"), null, now))
        assertTrue(confirmedLiveSport(programme("Eredivisie", "Rechtstreeks verslag: Ajax - PSV"), null, now))
        assertFalse(confirmedLiveSport(programme("Voetbal: Ajax - PSV"), null, now))
        assertFalse(confirmedLiveSport(programme("Live voetbal"), null, now))
        assertFalse(confirmedLiveSport(programme("Formule 1"), null, now))
        assertTrue(confirmedLiveSport(programme("Live Formule 1 GP Qatar: race"), null, now))
    }

    @Test fun studioDocumentaryAndReplayScreenshotsAreNotSportEventsOrScoreMatches() {
        val titles = listOf("Voetbal Geeft", "Football Greatest Stage", "Ziggo Sport Race Café: Na de GP", "Grand Prix Insights", "Faster Food", "Formula 1")
        titles.forEach { assertNull(it, sportsEventStatus(programme(it, "Een serie over voetbal en Formule 1"), null, now)) }
        val documentary = programme("Ajax - PSV", categories = "Sports / Documentary")
        assertNull(matchedScore(listOf(soccer()), documentary))
        assertFalse(confirmedLiveSport(documentary, soccer(), now))
        val studio = programme("F1 Race Café", "Live Formule 1 race")
        assertNull(matchedScore(listOf(racing()), studio))
        assertFalse(confirmedLiveSport(studio, racing(), now))
        assertNull(sportsEventStatus(programme("Live voetbal: Ajax - PSV herhaling"), soccer(), now))
    }

    @Test fun genericGrandPrixOrMotoGpCannotMatchFormulaOneScore() {
        assertNull(matchedScore(listOf(racing()), programme("MotoGP Grand Prix race")))
        assertNull(matchedScore(listOf(racing()), programme("Grand Prix race")))
        assertNotNull(matchedScore(listOf(racing()), programme("Formule 1 GP Qatar: race")))
    }

    @Test fun upcomingMatchesStaySeparateAndRemindersUseFixtureStartAfterBuildup() {
        val channel = ChannelEntity(1, "ESPN 1", "", null, "sports", "espn.nl", 1, 1, false, 1)
        val event = LiveHighlight(channel, programme("Eredivisie", "Ajax - PSV"), 100)
        val score = soccer("pre", starts = now + 60_000)
        val schedule = liveTopicSchedule(listOf(event), listOf(score), LiveSportTopic.FOOTBALL, now)
        assertTrue(schedule.live.isEmpty())
        assertEquals(now + 60_000, schedule.upcoming.single().programme.start)
        assertFalse(confirmedLiveSport(event.programme, score, now))
    }

    @Test fun onlyActualEventsReceiveSportsBoostInTopNow() {
        val channels = listOf(ChannelEntity(1, "Ziggo Sport 3", "", null, "sports", "ziggo3.nl", 1, 1, false, 1))
        val studio = programme("Formula 1 Race Café", "Live Formule 1 race")
        val rows = topLiveHighlights(channels, listOf(studio), now, setOf(1), scores = listOf(racing()))
        assertEquals(40, rows.single().priority)
        assertEquals(0, eventPriority("Football Greatest Stage"))
    }
}
