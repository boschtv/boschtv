package nl.boschtv.tv

import nl.boschtv.tv.data.LiveSearch
import nl.boschtv.tv.data.sport.Driver
import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.F1Session
import nl.boschtv.tv.data.sport.MatchAlerts
import nl.boschtv.tv.data.sport.MatchAlerts.Change
import nl.boschtv.tv.data.sport.Moment
import nl.boschtv.tv.data.sport.MomentKind
import nl.boschtv.tv.data.sport.SessionKind
import nl.boschtv.tv.data.sport.Sport
import nl.boschtv.tv.data.sport.SportEvent
import nl.boschtv.tv.data.sport.Team
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LiveSearchAndAlertsTest {
    private fun has(q: String, text: String) = LiveSearch.all(LiveSearch.words(q), LiveSearch.fold(text))

    @Test fun `every word typed is found, in any order, without accents`() {
        assertTrue(has("ajax psv", "PSV - Ajax Eredivisie"))
        assertTrue(has("atletico", "PSV - Atlético Madrid"))
        assertTrue(has("europa", "FC Ararat-Armenia - N.E.C UEFA Europa League"))
        assertTrue(has("ziggo sport 2", "Ziggo Sport 2 HD"))
        assertFalse(has("ajax feyenoord", "PSV - Ajax"))
        // A word is found at the start of a word, not inside one ("az" is not in "Lazio").
        assertFalse(has("az", "Lazio - Roma"))
        assertTrue(has("az", "AZ - SK Sturm Graz"))
    }

    private fun team(name: String, score: Int?) = Team(name, name, name.take(3).uppercase(), name.take(3).uppercase(), emptyList(), null, score)
    private fun match(state: EventState, clock: String, h: Int?, a: Int?, moments: List<Moment> = emptyList()) =
        SportEvent("7", Sport.SOCCER, "ned.1", "Eredivisie", 0L, 0L, state, clock, team("Ajax", h), team("PSV", a), moments = moments)

    @Test fun `alerts tell kick-off, goals, red cards, half and full time, once each`() {
        val pre = match(EventState.PRE, "", null, null)
        assertEquals(emptyList<Change>(), MatchAlerts.changes(null, pre))
        val ko = match(EventState.LIVE, "1'", 0, 0)
        assertEquals(listOf(Change.KickOff), MatchAlerts.changes(pre, ko))
        val goal = Moment(MomentKind.GOAL, "23'", "Taylor", true, null)
        val scored = match(EventState.LIVE, "24'", 1, 0, listOf(goal))
        assertEquals(listOf(Change.Scored(goal)), MatchAlerts.changes(ko, scored))
        assertEquals(emptyList<Change>(), MatchAlerts.changes(scored, scored))
        val red = Moment(MomentKind.RED, "40'", "Til", false, null)
        val ht = match(EventState.LIVE, "HT", 1, 0, listOf(goal, red))
        assertEquals(listOf(Change.SentOff(red), Change.HalfTime), MatchAlerts.changes(scored, ht))
        val ft = match(EventState.DONE, "FT", 1, 0, listOf(goal, red))
        assertEquals(listOf(Change.FullTime), MatchAlerts.changes(ht, ft))
    }

    @Test fun `a goal on the scoreboard before its scorer is still a goal`() {
        val before = match(EventState.LIVE, "60'", 0, 0)
        val after = match(EventState.LIVE, "61'", 0, 1)
        val goals = MatchAlerts.changes(before, after).filterIsInstance<Change.Scored>()
        assertEquals(1, goals.size)
        // The away side's score went up: the alert says it is theirs.
        assertEquals(false, goals.single().moment.home)
    }

    @Test fun `a race says when it starts and who won`() {
        fun f1(state: EventState) = SportEvent("9", Sport.F1, "f1", "F1", 0L, 0L, state, "", f1 = F1Session("Abu Dhabi GP", SessionKind.RACE, 0, "Race", null,
            if (state == EventState.DONE) listOf(Driver(1, "Max Verstappen", "VER", null)) else emptyList()))
        assertEquals(listOf(Change.KickOff), MatchAlerts.changes(f1(EventState.PRE), f1(EventState.LIVE)))
        assertEquals(listOf(Change.Finished(Driver(1, "Max Verstappen", "VER", null))), MatchAlerts.changes(f1(EventState.LIVE), f1(EventState.DONE)))
    }

    @Test fun `saved alerts past their time are dropped`() {
        assertEquals(mapOf("1" to 200L), MatchAlerts.parse("1@200\n2@50\nbroken", 100L))
    }

    @Test fun `an alert for a match days ahead reads nothing until it is near`() {
        val start = 10L * 86_400_000L
        assertEquals(start, MatchAlerts.soonest(mapOf(MatchAlerts.key("0/espn 1", start) to start + 3_600_000L)))
        assertEquals(Long.MAX_VALUE, MatchAlerts.soonest(emptyMap()))
        // What the scoreboard says goes before the estimate.
        assertEquals(start + 5, MatchAlerts.soonest(mapOf("e:7" to start), mapOf("e:7" to start + 5)))
    }
}
