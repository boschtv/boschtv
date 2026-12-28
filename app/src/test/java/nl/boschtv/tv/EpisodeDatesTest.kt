package nl.boschtv.tv

import nl.boschtv.tv.data.AirDate
import nl.boschtv.tv.data.Card
import nl.boschtv.tv.data.DatedEpisode
import nl.boschtv.tv.data.DayTile
import nl.boschtv.tv.data.EpisodeDates
import nl.boschtv.tv.data.episodeName
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.LocalDate

class EpisodeDatesTest {
    private val today = LocalDate.parse("2026-12-27")
    private fun series(key: String) = Card(key, 2, key, null, null, null, 0.0, 0, 0, 0, 0, 0, null)
    private fun ep(key: String, s: Int, n: Int, day: String, here: Boolean = false, seen: Boolean = false) =
        DatedEpisode(series(key), AirDate(s, n, LocalDate.parse(day), "Part $n", ""), here, seen)

    @Test fun lines() {
        val a = AirDate(2, 9, today, "Heads | Tails", "/x.jpg")
        assertEquals(a, EpisodeDates.parse(EpisodeDates.line(a)))
        assertNull(EpisodeDates.parse("asked=1766800000000"))
        assertNull(EpisodeDates.parse(""))
    }

    /** Oldest day first, one tile per series; not the specials, nor what is too long ago or too far ahead. */
    @Test fun days() {
        val all = listOf(
            ep("B", 1, 3, "2026-12-31"), ep("A", 4, 1, "2026-12-31"), ep("A", 4, 2, "2026-12-31"), ep("A", 4, 3, "2026-12-31"),
            ep("A", 3, 10, "2026-12-20"), ep("A", 3, 9, "2026-12-19"), ep("A", 0, 1, "2026-12-28"), ep("B", 1, 9, "2027-02-08"),
        )
        val days = EpisodeDates.days(all, today)
        assertEquals(listOf("2026-12-20", "2026-12-31"), days.map { it.first.toString() })
        assertEquals(listOf("A" to 1..3, "B" to 3..3), days[1].second.map { it.series.key to it.first.airs.number..it.last.airs.number })
    }

    /** One tile per series: what you missed in the last days before what is still to come. */
    @Test fun next() {
        val all = listOf(
            ep("A", 1, 1, "2026-12-26", here = true), ep("A", 1, 2, "2027-01-02"),
            ep("B", 1, 1, "2026-12-26", here = true, seen = true), ep("B", 1, 2, "2026-12-28"),
            ep("C", 1, 1, "2026-12-22"), ep("C", 1, 2, "2026-12-29"),
        )
        assertEquals(listOf("2026-12-26 A 1", "2026-12-28 B 2", "2026-12-29 C 2"),
            EpisodeDates.next(all, today).map { (day, t) -> "$day ${t.series.key} ${t.first.airs.number}" })
    }

    /** On the calendar's own tile: today and the six days after it, a series twice on a day once. */
    @Test fun thisWeek() {
        fun on(vararg ahead: Long) = EpisodeDates.thisWeek(ahead.mapIndexed { i, d -> ep("A", 1, i + 1, today.plusDays(d).toString()) }, today)
        assertEquals(0, on(-1, 7))
        assertEquals(2, on(-1, 0, 0, 6, 7))
    }

    /** Not out, or not on this line: that is what the tile says, and OK does not open the series. */
    @Test fun waits() {
        fun tile(first: DatedEpisode, last: DatedEpisode = first) = DayTile(first.series, first, last)
        assertEquals(true, EpisodeDates.waits(tile(ep("A", 1, 2, "2026-12-28"))))
        assertEquals(true, EpisodeDates.waits(tile(ep("A", 1, 1, "2026-12-26"))))
        assertEquals(false, EpisodeDates.waits(tile(ep("A", 1, 1, "2026-12-26", here = true))))
        assertEquals(false, EpisodeDates.waits(tile(ep("A", 1, 1, "2026-12-26", seen = true))))
        // Two together, and the first of them is here.
        assertEquals(false, EpisodeDates.waits(tile(ep("A", 1, 1, "2026-12-26", here = true), ep("A", 1, 2, "2026-12-26"))))
        assertEquals("", episodeName(tile(ep("A", 1, 2, "2026-12-28"))))
        val named = ep("A", 1, 2, "2026-12-28").let { it.copy(airs = it.airs.copy(name = "The Long Drive")) }
        assertEquals("The Long Drive", episodeName(tile(named)))
        assertEquals("", episodeName(tile(named, ep("A", 1, 3, "2026-12-28"))))
    }
}
