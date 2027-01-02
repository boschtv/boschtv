package nl.boschtv.tv.sport

import nl.boschtv.tv.data.sport.AlertChoice
import nl.boschtv.tv.data.sport.AlertKind
import nl.boschtv.tv.data.sport.AlertLook
import nl.boschtv.tv.data.sport.Follow
import nl.boschtv.tv.data.sport.Follows
import nl.boschtv.tv.data.sport.MatchAlerts
import nl.boschtv.tv.data.sport.MatchAlerts.Change
import nl.boschtv.tv.data.sport.Moment
import nl.boschtv.tv.data.sport.MomentKind
import nl.boschtv.tv.data.sport.SportKind
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AlertChoiceTest {
    private val goal = Change.Scored(Moment(MomentKind.GOAL, "23'", "Bakker", true, null))
    private val red = Change.SentOff(Moment(MomentKind.RED, "40'", "Smit", false, null))

    @Test fun everythingUntilChosenOtherwise() {
        for (c in listOf(Change.KickOff, goal, red, Change.HalfTime, Change.FullTime, Change.Finished(null), Change.Resumed)) assertTrue(AlertChoice().tells(c))
        val few = AlertChoice().with(AlertKind.GOALS, false).with(AlertKind.END, false)
        assertFalse(few.tells(goal)); assertFalse(few.tells(Change.FullTime)); assertFalse(few.tells(Change.Finished(null)))
        assertTrue(few.tells(red))
        // The second half of a match you left comes whatever was chosen.
        assertTrue(AlertChoice(emptySet()).tells(Change.Resumed))
        // The reminder before the start only when asked for, whichever sport.
        assertFalse(AlertChoice().tells(Change.Soon))
        assertTrue(AlertChoice().with(AlertKind.BEFORE, true).tells(Change.Soon))
        assertEquals(AlertChoice(), few.with(AlertKind.GOALS, true).with(AlertKind.END, true))
    }

    @Test fun keptAndReadBack() {
        val all = mapOf("e:1" to AlertChoice(), "a:espn|12" to AlertChoice(setOf(AlertKind.GOALS, AlertKind.END), AlertLook.LINE, score = false), MatchAlerts.LAST to AlertChoice(emptySet(), AlertLook.LIST))
        assertEquals(all, AlertChoice.parseAll(AlertChoice.lines(all)))
        assertEquals(emptyMap<String, AlertChoice>(), AlertChoice.parseAll(""))
        assertEquals(emptyMap<String, AlertChoice>(), AlertChoice.parseAll("e:1\tnonsense\n\t\ne:2\tsg:BANNER:1"))
    }

    @Test fun onlyWhatASportHas() {
        assertEquals(AlertKind.entries, AlertChoice.offered(SportKind.FOOTBALL))
        assertEquals(AlertKind.entries, AlertChoice.offered(null))
        assertEquals(listOf(AlertKind.BEFORE, AlertKind.START, AlertKind.END), AlertChoice.offered(SportKind.BASKETBALL))
        // Only goals the last time: a basketball match would say nothing at all.
        val goals = AlertChoice(setOf(AlertKind.GOALS), AlertLook.LINE)
        assertEquals(AlertChoice(look = AlertLook.LINE), goals.fitting(SportKind.BASKETBALL))
        assertEquals(goals, goals.fitting(SportKind.FOOTBALL))
    }

    @Test fun twoChoicesForOneMatch() {
        val quiet = AlertChoice(setOf(AlertKind.GOALS), AlertLook.LIST, score = false)
        val card = AlertChoice(setOf(AlertKind.END))
        assertNull(AlertChoice.together(listOf(quiet, card), red))
        assertEquals(AlertLook.LIST, AlertChoice.together(listOf(quiet, card), goal)?.look)
        val both = AlertChoice.together(listOf(quiet, AlertChoice()), goal)!!
        assertEquals(AlertLook.CARD, both.look); assertFalse(both.score)
    }

    @Test fun theSportOfWhatYouFollow() {
        assertEquals(SportKind.FOOTBALL, Follows.sportOf(Follow(1, "FOOTBALL:6", "Club 6")))
        assertEquals(SportKind.AMERICAN_FOOTBALL, Follows.sportOf(Follow(1, "AMERICAN_FOOTBALL:6", "Club 6")))
        assertEquals(SportKind.MOTORSPORT, Follows.sportOf(Follow(1, Follows.driverKey("Max Verstappen"), "Max Verstappen")))
        // Each profile its own.
        assertEquals("f:2:FOOTBALL:6", MatchAlerts.followKey(Follow(2, "FOOTBALL:6", "Club 6")))
    }
}
