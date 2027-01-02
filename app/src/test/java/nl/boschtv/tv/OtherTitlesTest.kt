package nl.boschtv.tv

import nl.boschtv.tv.core.Language
import nl.boschtv.tv.data.OTHER_LANGUAGE
import nl.boschtv.tv.data.OtherListing
import nl.boschtv.tv.data.OtherTitle
import nl.boschtv.tv.data.OtherTitles
import nl.boschtv.tv.data.Wanted
import nl.boschtv.tv.data.Years
import nl.boschtv.tv.data.db.KIND_MOVIE
import nl.boschtv.tv.data.db.KIND_SERIES
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** The same cases as OtherTitles.test.ts of the smart TV app. */
class OtherTitlesTest {
    @get:Rule val dir = TemporaryFolder()

    private fun film(id: Long, name: String, year: Int?, l: Language?, tmdb: String? = null, quality: String? = null, poster: String? = null) =
        OtherListing(KIND_MOVIE, id, name, year, l, tmdb, "mkv", quality, poster)

    private val sirat = film(1, "Sirât", 2025, Language.SPANISH, "1151272", poster = "https://image.tmdb.org/t/p/w600/a.jpg")
    private val all = listOf(
        sirat, film(2, "Sirat", 2025, Language.FRENCH, "1151272"), film(3, "Sirat", 2025, Language.SPANISH, "1151272", "4K"),
        film(4, "El Sirat", 2011, Language.ARABIC), film(5, "Dune", 2021, Language.OTHER, "438631"), film(6, "Dune", 2021, null),
        film(7, "خانه دوست", 1987, Language.PERSIAN),
    )
    private fun stored() = OtherTitles(dir.root, 1).also { o -> o.Writer(KIND_MOVIE).apply { all.forEach(::add); commit() } }

    @Test fun aListingComesBackAsItWas() {
        for (l in all + film(8, "Tab\there", null, null)) assertEquals(l.copy(name = l.name.replace('\t', ' ')), OtherTitles.listing(KIND_MOVIE, OtherTitles.line(l)))
        assertNull(OtherTitles.listing(KIND_MOVIE, "cut off\t12"))
    }

    @Test fun aTitleIsFoundOnceWithItsLanguages() {
        val found = stored().search(Wanted("sirat"))
        assertEquals(listOf("m:t1151272", "m:n:el sirat:2011"), found.map { it.key })
        assertEquals(listOf(Language.SPANISH, Language.FRENCH), found[0].languages)
        assertEquals(listOf(1L, 3L, 2L), found[0].listings.map { it.id })
    }

    @Test fun kindAndYearsCount() {
        val o = stored()
        assertEquals(emptyList<String>(), o.search(Wanted("sirat", kind = KIND_SERIES)).map { it.key })
        assertEquals(listOf("m:n:el sirat:2011"), o.search(Wanted("sirat", years = listOf(Years(2010, 2019)))).map { it.key })
        assertEquals(1, o.search(Wanted("دوست")).size)
        assertEquals(0, o.search(Wanted("s")).size)
    }

    @Test fun whatIsStoredPlaysInEachLanguage() {
        val core = stored().search(Wanted("sirat"))[0].core(5)
        assertEquals(OTHER_LANGUAGE, core.lang)
        assertEquals("https://image.tmdb.org/t/p/w600/a.jpg", core.poster)
        assertEquals("1;;main;es\n3;mkv;4K;same\n2;mkv;fr", core.alts)
        // The same again with the next update: nothing to write.
        assertEquals(core.coreHash, stored().of(KIND_MOVIE, setOf("m:t1151272"), setOf("sirat|2025")).single().core(6).coreHash)
    }

    @Test fun aLanguageThatIsNotKnownIsNotNamed() {
        // One without a number goes with the one of the same name and year that has it.
        val dune = stored().search(Wanted("dune")).single()
        assertEquals("m:t438631", dune.key)
        assertEquals(emptyList<Language>(), dune.languages)
        assertEquals("5;;main;other", dune.core(1).alts!!.lines().first())
    }

    @Test fun withoutCommitTheOldListStays() {
        val o = stored()
        o.Writer(KIND_MOVIE).apply { add(film(9, "Half", 2020, null)); drop() }
        assertEquals(2, o.search(Wanted("sirat")).size)
        o.clear()
        assertEquals(0, o.search(Wanted("sirat")).size)
        assertEquals(emptyList<String>(), dir.root.list()!!.toList())
    }

    @Test fun englishComesFirst() =
        assertEquals(listOf(Language.ENGLISH, Language.GERMAN), OtherTitle.of(listOf(film(1, "A", 2000, Language.GERMAN), film(2, "A", 2000, Language.ENGLISH))).single().languages)
}
