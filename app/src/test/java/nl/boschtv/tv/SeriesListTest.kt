package nl.boschtv.tv

import nl.boschtv.tv.data.SeriesList
import nl.boschtv.tv.data.SeriesPlace
import nl.boschtv.tv.data.db.ContentIds
import nl.boschtv.tv.data.db.ProgressEntity
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class SeriesListTest {
    private val all = SeriesList.parse(File("src/main/assets/filmseries.txt").readText())

    @Test fun theListIsWhole() {
        assertTrue(all.size > 200)
        assertEquals(all.size, all.map { it.id }.toSet().size)
        assertTrue(all.all { it.keys.size >= 2 && it.name.isNotBlank() })
        assertEquals("m:t671", all.first { it.id == 1241L }.keys.first())
    }

    @Test fun onlyWithTwoFilmsOrMore() {
        val some = SeriesList.parse("# x\n1|One|10,11\n2|Two|20,21,22\n\nbroken")
        assertEquals(listOf(2L), SeriesList.inCatalog(some, setOf("m:t10", "m:t20", "m:t22")).map { it.id })
    }

    @Test fun whatTmdbSplitsInTwoIsOneSeries() {
        // "The Ballad of Songbirds & Snakes" is in TMDB's "The Hunger Games Prequel Collection".
        val (id, keys) = SeriesList.whole(all, 1701563, listOf("m:t695721", "m:t1300968", "m:t9999999"))
        assertEquals(131635L, id)
        assertEquals(listOf("m:t70160", "m:t101299", "m:t131631", "m:t131634", "m:t695721", "m:t1300968", "m:t9999999"), keys)
        assertEquals(5L to listOf("m:t0"), SeriesList.whole(all, 5, listOf("m:t0")))
    }

    @Test fun keys() {
        assertEquals(1241L, SeriesList.idOf("c:1241"))
        assertNull(SeriesList.idOf("m:t1241"))
    }

    @Test fun theNameIsWithoutWhatTmdbPutsBehindIt() {
        assertEquals(listOf("The Godfather", "The Godfather", "Der Pate", "Alien", "Collection", "Star Wars"),
            listOf("The Godfather Collection", "The Godfather Collectie", "Der Pate Filmreihe", "Alien - Saga", "Collection", "Star Wars").map(SeriesList::shortName))
    }

    @Test fun thePageOpensAtTheFilmYouAreAt() {
        fun row(key: String, positionMs: Long, finished: Boolean) =
            ProgressEntity(1, ContentIds.movie(key), key, null, null, null, null, null, null, positionMs, 100, finished, 5)
        val keys = listOf("m:t1", "m:t2", "m:t3")
        assertEquals(0, SeriesList.at(keys, emptyList()))
        assertEquals(1, SeriesList.at(keys, listOf(row("m:t1", 0, true))))
        // The one being watched comes before an earlier one not seen yet.
        assertEquals(2, SeriesList.at(keys, listOf(row("m:t1", 0, true), row("m:t3", 40, false))))
        assertEquals(0, SeriesList.at(keys, keys.map { row(it, 0, true) }))
        assertEquals(0, SeriesList.at(emptyList(), emptyList()))
    }

    private val now = 1_800_000_000L
    private fun place(id: Long, liked: Float, busy: Boolean = false, seen: Boolean = false, daysAgo: List<Int> = listOf(400, 400)) =
        SeriesPlace(id, liked, busy, seen, daysAgo.map { now - it * 86_400L })

    @Test fun theOneYouAreInTheMiddleOfFirstThoseSeenWholeLast() {
        val all = listOf(place(1, 9f, seen = true), place(2, 1f), place(3, 0.5f, busy = true), place(4, 0.1f, daysAgo = listOf(400, 3)), place(5, 8f, busy = true, seen = true))
        assertEquals(listOf(3L, 4L, 2L, 1L, 5L), SeriesList.order(all, 0, now))
    }

    @Test fun theBestChangePlacesEveryDayAndTheOthersStay() {
        val all = (1..25).map { place(it.toLong(), 100f - it) }
        assertEquals((1L..25L).toList(), SeriesList.order(all, 0, now))
        assertEquals((8L..20L) + (1L..7L) + (21L..25L), SeriesList.order(all, 1, now))
        assertEquals((15L..20L) + (1L..14L) + (21L..25L), SeriesList.order(all, 2, now))
    }

    @Test fun aNewFilmBringsItsSeriesForwardForThreeWeeks() {
        fun first(daysAgo: List<Int>) = SeriesList.order(listOf(place(1, 2f), place(2, 1f, daysAgo = daysAgo)), 0, now).first()
        assertEquals(2L, first(listOf(400, 20)))
        assertEquals(1L, first(listOf(400, 22)))
        // A catalog put in anew, or without dates, has no new films.
        assertEquals(1L, first(listOf(2, 2)))
        assertEquals(1L, SeriesList.order(listOf(place(1, 2f), SeriesPlace(2, 1f, false, false, listOf(0, now))), 0, now).first())
    }

    @Test fun noMoreThanThreeWithANewFilmNewestFirst() {
        val all = listOf(place(9, 50f)) + (1..5).map { place(it.toLong(), it.toFloat(), daysAgo = listOf(400, it)) }
        assertEquals(listOf(1L, 2L, 3L, 9L, 5L, 4L), SeriesList.order(all, 0, now))
    }
}
