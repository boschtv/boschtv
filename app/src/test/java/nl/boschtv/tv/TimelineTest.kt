package nl.boschtv.tv

import nl.boschtv.tv.player.TimelineUi
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDateTime
import java.time.ZoneId

/** The strip of days under the TV guide. */
class TimelineTest {
    private fun at(d: Int, h: Int, min: Int) = LocalDateTime.of(2026, 12, d, h, min).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()
    private val now = at(27, 14, 10)
    private fun opened() = TimelineUi().apply { open(0, now) }

    @Test fun `another day is the same time of day, and today is now`() {
        val g = opened()
        assertEquals(0, g.dayShown(now))
        g.pickDay(-1, now)
        assertEquals(at(26, 14, 10), g.cursor)
        assertEquals(-1, g.dayShown(now))
        g.cursor = at(28, 20, 30)
        g.pickDay(2, now)
        assertEquals(at(29, 20, 30), g.cursor)
        g.pickDay(0, now)
        assertEquals(now, g.cursor)
    }

    @Test fun `the strip stops at both ends`() {
        val g = opened()
        for (d in listOf(-3, -2, 4, 5)) {
            g.cursor = at(27, 23, 50)
            g.pickDay(d, now)
            assertEquals(d.coerceIn(-2, 4), g.dayShown(now))
            assertTrue(g.cursor in g.earliest..g.latest && g.cursor >= g.windowStart)
        }
    }
}
