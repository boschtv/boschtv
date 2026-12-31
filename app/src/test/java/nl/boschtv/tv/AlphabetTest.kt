package nl.boschtv.tv

import nl.boschtv.tv.core.Alphabet
import nl.boschtv.tv.core.ContentPrefs
import nl.boschtv.tv.core.Country
import nl.boschtv.tv.core.Language
import nl.boschtv.tv.core.SearchText
import nl.boschtv.tv.core.TvCountry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AlphabetTest {
    private fun prefs(languages: List<Language>, vararg tv: TvCountry) = ContentPrefs(languages, tv.toList())
    private fun has(q: String, text: String) = SearchText.all(SearchText.words(q), SearchText.fold(text))

    @Test fun `a Dutch viewer has A to Z and nothing else`() {
        assertEquals(listOf(Alphabet.LATIN), Alphabet.offered(ContentPrefs()))
        assertEquals("nl-NL", Alphabet.LATIN.speech(ContentPrefs()))
        assertEquals("abcdefghijklmnopqrstuvwxyz1234567890", Alphabet.LATIN.rows.flatten().joinToString(""))
    }

    @Test fun `an alphabet comes with a language or a country, not with a country for sport only`() {
        assertEquals(listOf(Alphabet.LATIN, Alphabet.PERSIAN), Alphabet.offered(prefs(listOf(Language.DUTCH, Language.PERSIAN))))
        assertEquals(listOf(Alphabet.LATIN, Alphabet.GREEK), Alphabet.offered(prefs(listOf(Language.DUTCH), TvCountry(Country.GREECE))))
        assertEquals(listOf(Alphabet.LATIN), Alphabet.offered(prefs(listOf(Language.DUTCH), TvCountry(Country.GREECE, sportOnly = true))))
        assertEquals(listOf(Alphabet.LATIN, Alphabet.RUSSIAN, Alphabet.HEBREW),
            Alphabet.offered(prefs(listOf(Language.RUSSIAN), TvCountry(Country.ISRAEL), TvCountry(Country.RUSSIA))))
    }

    @Test fun `the last one used is kept while it is offered`() {
        val both = Alphabet.offered(prefs(listOf(Language.PERSIAN)))
        assertEquals(Alphabet.PERSIAN, Alphabet.chosen("PERSIAN", both))
        assertEquals(Alphabet.LATIN, Alphabet.chosen(null, both))
        assertEquals(Alphabet.LATIN, Alphabet.chosen("PERSIAN", listOf(Alphabet.LATIN)))
    }

    @Test fun `speak listens in the language of the letters`() {
        val p = prefs(listOf(Language.PERSIAN, Language.ENGLISH))
        assertEquals("fa-IR", Alphabet.PERSIAN.speech(p))
        assertEquals("en-US", Alphabet.LATIN.speech(p))
        assertEquals("en-US", Alphabet.LATIN.speech(prefs(listOf(Language.PERSIAN))))
    }

    @Test fun `right to left starts at the right, digits stay in order`() {
        val rows = Alphabet.PERSIAN.rows
        assertEquals("ا", rows[0][Alphabet.PERSIAN.first])
        assertEquals("ب", rows[0][4])
        assertEquals(listOf("1", "2", "3", "4", "ی", "ه"), rows[5])
        assertEquals(listOf("5", "6", "7", "8", "9", "0"), rows[6])
        for (a in Alphabet.entries) {
            assertTrue(a.rows.size <= 7 && a.rows.all { it.size <= 6 })
            assertEquals(a.rows.flatten().size, a.rows.flatten().distinct().size)
        }
    }

    @Test fun `Persian and Arabic letters, marks, digits and spaces`() {
        assertTrue(has("یک", "يك"))
        assertTrue(has("شبکه ۳", "شبكة 3"))
        assertTrue(has("احمد", "أَحْمَد"))
        assertTrue(has("ارامش", "آرامش"))
        assertTrue(has("محمد", "محـــمد"))
        for (written in listOf("می‌شود", "می شود", "میشود")) for (typed in listOf("می شود", "میشود")) assertTrue("$typed in $written", has(typed, written))
        assertTrue(has("کتاب ها", "کتابها"))
        assertTrue(has("جزيرة", "قناة الجزيرة"))
        assertFalse(has("شهرزاد", "شهر بی زاد"))
    }

    @Test fun `Hebrew, Greek and Russian`() {
        assertTrue(has("שלום", "שָׁלוֹם"))
        assertTrue(has("שלומ", "שלום"))
        assertTrue(has("צהל", "צה״ל"))
        assertTrue(has("צהל", "צה\"ל"))
        assertTrue(has("ουρανος", "Ουρανός"))
        assertTrue(has("ΟΥΡΑΝΟΣ", "ουρανός"))
        assertTrue(has("елка", "Ёлка"))
        assertTrue(has("ёлка", "Елка"))
        assertFalse(has("кино", "Не никого"))
    }

    /** What SQLite's GLOB does with these patterns, for the test. */
    private fun globbed(q: String, text: String) = Regex(SearchText.glob(SearchText.words(q))!!.replace("*", "[\\s\\S]*")).matches(text)

    @Test fun `the pattern for the database misses nothing the rules find`() {
        assertNull(SearchText.glob(SearchText.words("ajax 2")))
        for ((q, text) in listOf("احمد" to "أَحْمَد", "میشود" to "می‌شود", "شبکه ۳" to "شبكة 3", "ouranos ουρανος" to "Ouranos ΟΥΡΑΝΌΣ", "ёлка" to "ЁЛКА",
            "צהל" to "צה״ל", "שלום" to "שָׁלוֹם", "یک" to "يك", "جزيرة" to "الجزيره")) {
            assertTrue(q, has(q, text))
            assertTrue(q, globbed(q, text))
        }
        assertFalse(globbed("кино", "Иванов"))
    }
}
