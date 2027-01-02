package nl.boschtv.tv

import nl.boschtv.tv.data.FilmByName
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The same cases as FilmByName.test.ts. */
class FilmByNameTest {
    private fun film(id: Long, year: Int?, vararg names: String) = FilmByName.Candidate(id, names.toList(), year)

    @Test fun takesTheFilmOfThatNameAndYear() {
        val halloween = listOf(film(1, 1978, "Halloween"), film(2, 2018, "Halloween"), film(3, 2007, "Halloween"), film(4, 2018, "Halloween Kills"))
        assertEquals(2L, FilmByName.pick("Halloween", 2018, halloween)?.id)
        assertEquals(3L, FilmByName.pick("Halloween", 2008, halloween)?.id)
        assertNull(FilmByName.pick("Halloween", 2026, halloween))
        assertNull(FilmByName.pick("Halloween", null, halloween))
        assertEquals(5L, FilmByName.pick("Spiderman", null, listOf(film(5, 2002, "Spider-Man")))?.id)
        assertEquals(6L, FilmByName.pick("Vaiana", 2016, listOf(film(6, 2016, "Vaiana", "Moana")))?.id)
    }

    @Test fun neverTakesAFilmThatOnlyLooksLikeIt() {
        val found = listOf(film(1, 2019, "Avengers: Endgame"), film(2, 2026, "Avengers: Doomsday"))
        assertNull(FilmByName.pick("Avengers: Endgame Encore", 2026, found))
        assertEquals(listOf(1L), FilmByName.releasesOf("Avengers: Endgame Encore", found).map { it.id })
        assertTrue(FilmByName.releasesOf("Avengers: Endgame", found).isEmpty())
        assertTrue(FilmByName.same("Avengers Endgame Encore", "Avengers Endgame: Encore"))
        assertFalse(FilmByName.same("", ""))
    }
}
