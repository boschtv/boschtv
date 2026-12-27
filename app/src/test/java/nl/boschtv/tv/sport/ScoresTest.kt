package nl.boschtv.tv.sport

import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.MatchAlerts.Change
import nl.boschtv.tv.data.sport.Moment
import nl.boschtv.tv.data.sport.MomentKind
import nl.boschtv.tv.data.sport.Scores
import nl.boschtv.tv.data.sport.Sport
import nl.boschtv.tv.data.sport.SportEvent
import org.junit.After
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ScoresTest {
    @After fun back() { Scores.hide.value = false; Scores.shown.value = emptySet() }

    private fun event(state: EventState) = SportEvent("1", Sport.SOCCER, "ned.1", "Eredivisie", 0, 1, state, "")
    private val goal = Change.Scored(Moment(MomentKind.GOAL, "10'", "X", true, null))

    @Test fun hiddenUntilAskedFor() {
        val e = event(EventState.LIVE)
        assertTrue(Scores.visible(e))
        Scores.hide.value = true
        assertFalse(Scores.visible(e))
        // Nothing happened yet: the time of the start may be seen.
        assertTrue(Scores.visible(event(EventState.PRE)))
        Scores.toggle(e)
        assertTrue(Scores.visible(e))
        Scores.toggle(e)
        assertFalse(Scores.visible(e))
    }

    @Test fun alertsGiveNothingAway() {
        val e = event(EventState.LIVE)
        assertTrue(Scores.tells(e, goal))
        Scores.hide.value = true
        assertFalse(Scores.tells(e, goal))
        assertTrue(Scores.tells(e, Change.HalfTime))
        assertTrue(Scores.tells(e, Change.KickOff))
    }
}
