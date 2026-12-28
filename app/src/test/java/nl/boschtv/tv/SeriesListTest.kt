package nl.boschtv.tv

import nl.boschtv.tv.data.SeriesList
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
}
