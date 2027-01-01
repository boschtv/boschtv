package nl.boschtv.tv

import nl.boschtv.tv.data.Listed
import nl.boschtv.tv.data.WrongNumbers
import org.junit.Assert.assertEquals
import org.junit.Test

/** The same cases as WrongNumbers.test.ts. */
class WrongNumbersTest {
    private data class Film(override val key: String, override val name: String, override val year: Int?) : Listed

    private fun strays(vararg films: Film): List<String> {
        val wrong = WrongNumbers<Film>()
        for (f in films) wrong.suspect(f, films.filter { it.key == f.key && it != f })
        for (f in films) wrong.see(f)
        return wrong.found().map { "${it.name} ${it.year}" }.sorted()
    }

    private val endgame = Film("m:t299534", "Avengers: Endgame", 2019)
    private val doomsday = Film("m:t1003596", "Avengers: Doomsday", 2026)
    private val encore = Film("m:t1003596", "Avengers: Endgame Encore", 2026)

    @Test fun anEditionOfAnotherFilmIsInTheWrongPlace() {
        assertEquals(listOf("Avengers: Endgame Encore 2026"), strays(endgame, doomsday, encore))
        assertEquals(listOf("Avengers: Endgame Encore 2026"), strays(encore, doomsday, endgame))
        // Also where the viewer's languages leave out the film whose number it is.
        assertEquals(listOf("Avengers: Endgame Encore 2026"), strays(endgame, encore))
    }

    @Test fun alsoWithoutThatOtherFilmInTheList() {
        assertEquals(listOf("Avengers: Endgame Encore 2026"), strays(doomsday, encore))
        assertEquals(listOf("Avengers: Endgame Encore 2026"), strays(encore, doomsday))
        for (name in listOf("Avengers Endgame Encore 2026", "Avengers: Endgame - Encore Re-Release", "Avengers: Endgame Extended Cut")) {
            assertEquals(listOf("$name null"), strays(doomsday, Film("m:t1003596", name, null)))
        }
        val edition = Film("m:t1003596", "Avengers: Endgame Encore Edition", 2026)
        assertEquals(listOf("Avengers: Endgame Encore 2026", "Avengers: Endgame Encore Edition 2026"), strays(encore, doomsday, edition))
    }

    @Test fun theSameNameAndYearUnderAnotherNumber() {
        val there = Film("m:t1003596", "Avengers: Endgame", 2019)
        assertEquals(listOf("Avengers: Endgame 2019"), strays(endgame, doomsday, there))
        assertEquals(listOf("Avengers: Endgame 2019", "Avengers: Endgame Encore 2026"), strays(endgame, doomsday, there, encore))
    }

    @Test fun aTranslatedNameStays() {
        assertEquals(
            emptyList<String>(),
            strays(
                Film("m:t150540", "Inside Out", 2015), Film("m:t150540", "Binnenstebuiten", 2015),
                Film("m:t1022789", "Inside Out 2", 2024), Film("m:t1022789", "Binnenstebuiten 2", 2024),
                Film("m:t36668", "X-Men: The Last Stand", 2006), Film("m:t36668", "X-Men 3: Het laatste verbond", 2006), Film("m:t76640", "The Last Stand", 2013),
                // Two films of one name, each with a translation.
                Film("m:t1", "Silent Night", 2021), Film("m:t1", "Stille nacht", 2021), Film("m:t2", "Silent Night", 2023), Film("m:t2", "Stille nacht", 2023),
            ),
        )
    }

    @Test fun anEditionOfTheFilmItselfStays() {
        assertEquals(emptyList<String>(), strays(endgame, Film("m:t299534", "Avengers: Endgame Extended Edition", 2019)))
        assertEquals(emptyList<String>(), strays(Film("m:t1", "Encore", 1951), Film("m:t2", "Uncut Gems", 2019), Film("m:t3", "Gems", 2000)))
        // Nothing else goes by this number, or only other editions of it: nothing says it is another film.
        assertEquals(emptyList<String>(), strays(encore))
        assertEquals(emptyList<String>(), strays(encore, Film("m:t1003596", "Avengers: Endgame Extended Cut", 2019)))
        // Beside a translation there is one name that is the film's own.
        assertEquals(emptyList<String>(), strays(Film("m:t1", "Dune 2 IMAX", 2024), Film("m:t1", "Dune Part 2", 2024), Film("m:t1", "Çöl Gezegeni 2", 2024)))
    }

    @Test fun namesThatAreAllAnotherFilmsAreLeftAlone() {
        assertEquals(
            emptyList<String>(),
            strays(Film("m:t1", "Heat", 1995), Film("m:t1", "Ronin", 1998), Film("m:t2", "Heat", 1995), Film("m:t3", "Ronin", 1998)),
        )
    }
}
