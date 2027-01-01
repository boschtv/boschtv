package nl.boschtv.tv

import nl.boschtv.tv.core.Genre
import nl.boschtv.tv.data.Part
import nl.boschtv.tv.data.Sort
import nl.boschtv.tv.data.Wanted
import nl.boschtv.tv.data.Years
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Same cases as the smart TV app's Wanted.test.ts. */
class WantedTest {
    @Test fun `this year and the last by themselves, then what is left of the decade, then whole decades`() {
        val all = Years.choices(2027)
        assertEquals(listOf(Years(2027, 2027), Years(2026, 2026), Years(2020, 2025), Years(2010, 2019)), all.take(4))
        assertEquals(Years(1900, 1909), all.last())
    }

    @Test fun `no year is missed or counted twice, whatever year it is`() {
        for (now in 2027..2041) {
            val years = Years.choices(now).flatMap { it.from..it.to }
            assertEquals((1900..now).toList(), years.sorted())
        }
    }

    @Test fun `one letter is not a question yet, a filter or an order is`() {
        assertFalse(Wanted().asked)
        assertFalse(Wanted("b").asked)
        assertTrue(Wanted("ba").asked)
        assertTrue(Wanted(kind = 0).asked)
        assertTrue(Wanted(sort = Sort.RATING).asked)
        assertFalse(Wanted(sort = Sort.MATCH).asked)
    }

    @Test fun `the best match comes first only with something typed`() {
        assertEquals(Sort.MATCH, Wanted("batman").order)
        assertEquals(Sort.NEW, Wanted(genres = Genre.HORROR.bit).order)
        assertEquals(Sort.NEW, Wanted(genres = Genre.HORROR.bit, sort = Sort.MATCH).order)
        assertEquals(Sort.RATING, Wanted("batman", sort = Sort.RATING).order)
    }

    @Test fun `years stay newest first, and choosing one again takes it off`() {
        val w = Wanted().toggle(Years(1930, 1939)).toggle(Years(1940, 1949))
        assertEquals(listOf(Years(1940, 1949), Years(1930, 1939)), w.years)
        assertEquals(listOf(Years(1930, 1939)), w.toggle(Years(1940, 1949)).years)
    }

    @Test fun `a filter can be dropped by itself`() {
        val w = Wanted("bat", kind = 0).toggle(Genre.HORROR).toggle(Years(1930, 1939))
        assertEquals(listOf(Part.YEARS, Part.GENRES, Part.KIND), w.parts)
        assertEquals(listOf(Part.YEARS, Part.KIND), w.without(Part.GENRES).parts)
        assertEquals(Wanted("bat"), w.plain())
    }

    @Test fun `sport and children's titles show when asked for by name, and a child finds nothing else`() {
        assertEquals(0L, Wanted("batman").query().genresNone)
        assertEquals(Genre.SPORT.bit or Genre.KIDS.bit, Wanted(kind = 0).query().genresNone)
        assertEquals(Genre.KIDS.bit, Wanted("batman", kids = true).query().genresAny)
    }
}
