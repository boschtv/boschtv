package nl.boschtv.tv

import nl.boschtv.tv.core.Genre
import nl.boschtv.tv.data.Card
import nl.boschtv.tv.data.Stats
import nl.boschtv.tv.data.db.WatchedEntity
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.YearMonth
import java.time.ZoneId

/** Same cases as the smart TV app's Stats.test.ts. */
class WatchStatsTest {
    private val zone = ZoneId.of("Europe/Amsterdam")
    private fun card(key: String, title: String, vararg genres: Genre) =
        Card(key, 0, title, 2020, null, null, 0.0, genres.fold(0L) { a, g -> a or g.bit }, 0, 0, 0, 0, null)
    private val cards = listOf(card("m:1", "Alien", Genre.HORROR), card("s:1", "Friends", Genre.COMEDY, Genre.ROMANCE)).associateBy { it.key }
    private fun sat(key: String, at: String, minutes: Int, done: Int = 0) =
        WatchedEntity(1, key, LocalDateTime.parse(at).atZone(zone).toEpochSecond() / 60, minutes * 60_000L, done, true)
    private fun of(vararg w: WatchedEntity) = Stats.of(w.toList(), cards, zone)

    @Test fun `nothing watched is empty`() {
        val s = of()
        assertTrue(s.empty)
        assertTrue(s.months.isEmpty())
        assertNull(s.longest)
    }

    @Test fun `counts films, episodes and live TV apart`() {
        val s = of(sat("m:1", "2027-01-01T20:00", 117, 1), sat("s:1", "2027-01-02T20:00", 66, 3), sat("l:NPO 1", "2027-01-02T18:00", 30))
        assertEquals(213L, s.minutes)
        assertEquals(30L, s.live)
        assertEquals(1, s.films)
        assertEquals(3, s.episodes)
        assertEquals(listOf("Alien" to 117L, "Friends" to 66L), s.titles.map { it.first.title to it.second })
        assertEquals(listOf("NPO 1" to 30L), s.channels)
        assertEquals(mapOf(Genre.HORROR to 117L, Genre.COMEDY to 66L, Genre.ROMANCE to 66L), s.genres.toMap())
        assertEquals("Friends" to 3, s.binge?.let { it.first.title to it.second })
    }

    @Test fun `an evening past midnight belongs to the day it began, in local time`() {
        val s = of(sat("m:1", "2027-01-01T00:10", 50), sat("s:1", "2027-01-08T23:50", 100))
        // Both on a Friday.
        assertEquals(listOf(0L, 0L, 0L, 0L, 150L, 0L, 0L), s.weekdays)
        assertEquals(LocalDate.of(2027, 1, 8) to 100L, s.longest)
    }

    @Test fun `days in a row, also over the change of the clock`() {
        assertEquals(3, of(sat("m:1", "2027-03-27T20:00", 5), sat("m:1", "2027-03-28T20:00", 5), sat("m:1", "2027-03-29T20:00", 5), sat("m:1", "2027-04-02T20:00", 5)).streak)
    }

    @Test fun `a month without anything is there too, and only the last twelve`() {
        assertEquals(listOf(YearMonth.of(2027, 1) to 5L, YearMonth.of(2027, 2) to 0L, YearMonth.of(2027, 3) to 7L),
            of(sat("m:1", "2027-01-05T20:00", 5), sat("m:1", "2027-03-05T20:00", 7)).months)
        val long = of(sat("m:1", "2027-01-05T20:00", 5), sat("m:1", "2028-06-05T20:00", 7)).months
        assertEquals(12, long.size)
        assertEquals(YearMonth.of(2028, 6), long.last().first)
    }

    @Test fun `what left the catalog counts, without a name`() {
        val s = of(sat("s:9", "2027-01-01T20:00", 90, 4))
        assertEquals(90L, s.minutes)
        assertEquals(4, s.episodes)
        assertTrue(s.titles.isEmpty())
        assertNull(s.binge)
    }
}
