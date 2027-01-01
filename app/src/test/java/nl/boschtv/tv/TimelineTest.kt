package nl.boschtv.tv

import nl.boschtv.tv.data.LiveChannel
import nl.boschtv.tv.player.TimelineUi
import nl.boschtv.tv.player.dayLabel
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDateTime
import java.time.ZoneId
import java.util.Locale

/** The strip of days and the lists of channels under the TV guide. */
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

    @Test fun `another list opens at the channel that plays, and the strip stops at both ends`() {
        fun ch(n: Int) = LiveChannel("f$n", "Channel $n", null, emptyList(), n, emptyList())
        val g = opened()
        g.toLists()
        assertFalse(g.onLists)    // nothing to choose
        g.lists = listOf("a" to "A", "b" to "B")
        g.show("a", listOf(ch(1), ch(2), ch(3)), "f3")
        assertEquals(2, g.row)
        g.toLists()
        assertTrue(g.onDays && g.onLists)
        assertEquals(null, g.nextList(-1))
        assertEquals("b", g.nextList(1))
        g.show("b", listOf(ch(4), ch(5)), "f3")
        assertEquals(0, g.row)
        assertEquals("b", g.listShown)
        assertEquals(null, g.nextList(1))
        g.leaveStrips()
        assertFalse(g.onDays || g.onLists)
    }

    @Test fun `a day within a week goes by its name, one further off by its date`() {
        val before = Locale.getDefault()
        Locale.setDefault(Locale.ENGLISH)
        try {
            assertEquals("", dayLabel(at(27, 23, 59), now))
            assertEquals("Wednesday ", dayLabel(at(30, 12, 0), now))
            assertEquals("Monday ", dayLabel(at(21, 12, 0), now))
            assertEquals("Sun 20 Dec ", dayLabel(at(20, 12, 0), now))
        } finally {
            Locale.setDefault(before)
        }
    }
}
