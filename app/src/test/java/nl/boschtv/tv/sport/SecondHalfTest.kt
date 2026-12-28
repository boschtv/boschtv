package nl.boschtv.tv.sport

import nl.boschtv.tv.data.LiveChannel
import nl.boschtv.tv.data.db.ChannelEntity
import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.SecondHalf
import nl.boschtv.tv.data.sport.Sport
import nl.boschtv.tv.data.sport.SportEvent
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SecondHalfTest {
    private val min = 60_000L
    private val ch = LiveChannel("0/c1", "Channel 1", null, listOf(ChannelEntity(1, "Channel 1", "channel 1", null, "nl", null, 1, 1, false, 0, "0/c1")), 1, emptyList())
    private fun match(clock: String, state: EventState = EventState.LIVE, id: String = "7", sport: Sport = Sport.SOCCER) =
        SportEvent(id, sport, "eng.1", "Premier League", 0, 120 * min, state, clock)
    private fun SecondHalf.watch(e: SportEvent, from: Int, to: Int) { for (m in from..to) watching(e, ch, m * min) }

    @Test fun `left at half time after a while, told once when it goes on`() {
        val s = SecondHalf()
        s.watch(match("30'"), 0, 12)
        s.watching(match("HT"), ch, 13 * min)
        assertTrue(s.left(14 * min))
        assertEquals(emptyList<Any>(), s.started(listOf(match("HT")), 20 * min))
        assertEquals(listOf("46'" to ch), s.started(listOf(match("46'")), 28 * min).map { it.first.clock to it.second })
        assertFalse(s.waiting)
        assertEquals(emptyList<Any>(), s.started(listOf(match("47'")), 29 * min))
    }

    @Test fun `the scoreboard is a little behind, so the last minutes are the break too`() {
        assertTrue(SecondHalf.nearBreak(match("45'+2'")))
        assertTrue(SecondHalf.nearBreak(match("43'")))
        assertFalse(SecondHalf.nearBreak(match("30'")))
        assertFalse(SecondHalf.nearBreak(match("60'")))
        assertFalse(SecondHalf.nearBreak(match("FT", EventState.DONE)))
        assertFalse(SecondHalf.nearBreak(match("HT", sport = Sport.OTHER)))
    }

    @Test fun `not for a look in passing, nor for leaving in the middle of a half`() {
        val short = SecondHalf()
        short.watch(match("HT"), 0, 5)
        assertFalse(short.left(6 * min))
        val middle = SecondHalf()
        middle.watch(match("30'"), 0, 20)
        assertFalse(middle.left(21 * min))
        // A TV that slept did not watch.
        val slept = SecondHalf()
        slept.watching(match("HT"), ch, 0)
        assertFalse(slept.left(60 * min))
    }

    @Test fun `another match on is leaving too, and coming back is not being away`() {
        val s = SecondHalf()
        s.watch(match("HT"), 0, 12)
        s.watching(match("20'", id = "8"), ch, 13 * min)
        assertTrue(s.waiting)
        s.watching(match("HT"), ch, 14 * min)
        assertFalse(s.waiting)
        // The time of before the look elsewhere counts.
        assertTrue(s.left(15 * min))
    }

    @Test fun `given up when it is over or takes too long`() {
        fun away() = SecondHalf().apply { watch(match("HT"), 0, 12); left(12 * min) }
        away().let { it.started(listOf(match("FT", EventState.DONE)), 20 * min); assertFalse(it.waiting) }
        away().let { it.started(emptyList(), 30 * min); assertTrue(it.waiting); it.started(emptyList(), 60 * min); assertFalse(it.waiting) }
    }
}
