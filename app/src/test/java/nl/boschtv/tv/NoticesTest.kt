package nl.boschtv.tv

import nl.boschtv.tv.data.Notices
import nl.boschtv.tv.data.sport.MatchAlerts
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class NoticesTest {
    private val now = 1_765_000_000_000L

    @Test fun keepsWhatWasSaved() {
        val list = listOf(Notices.Notice(now - 60_000, "⚽ Goal\tPSV", "PSV 1 – 0 Ajax\nESPN 1", "espn1"), Notices.Notice(now - 120_000, "NOS Journaal", "NPO 1 · 20:00", null))
        val back = Notices.parse(Notices.format(list), now)
        assertEquals(2, back.size)
        assertEquals("⚽ Goal PSV", back[0].title)
        assertEquals("PSV 1 – 0 Ajax ESPN 1", back[0].line)
        assertEquals("espn1", back[0].family)
        assertNull(back[1].family)
    }

    @Test fun dropsOldOnesAndKeepsForty() {
        val old = Notices.Notice(now - 8 * 86_400_000L, "old", "", null)
        val many = (1..50).map { Notices.Notice(now - it * 1000L, "n$it", "", null) }
        val kept = Notices.keep(many + old, now)
        assertEquals(40, kept.size)
        assertEquals("n1", kept.first().title)
    }

    @Test fun ignoresBrokenLines() {
        assertEquals(0, Notices.parse("garbage\nnot\ta\tnumber", now).size)
    }

    @Test fun alertNamesRoundTrip() {
        val names = MatchAlerts.parseNames("e:123\tElche - Sevilla · Ziggo Sport 2 · 21:00\na:ziggo2|1765\tPSV - Ajax\nbroken")
        assertEquals("Elche - Sevilla · Ziggo Sport 2 · 21:00", names["e:123"])
        assertEquals("PSV - Ajax", names["a:ziggo2|1765"])
        assertEquals(2, names.size)
    }
}
