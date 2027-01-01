package nl.boschtv.tv

import nl.boschtv.tv.core.Genre
import nl.boschtv.tv.core.Mix
import nl.boschtv.tv.data.Card
import nl.boschtv.tv.data.genreArt
import org.junit.Assert.assertEquals
import org.junit.Test

class GenreArtTest {
    private fun card(key: String, genres: Long, backdrop: String? = key) = Card(key, 1, key, 2026, null, backdrop, 7.0, genres, 0, 0, 0, 0, null)

    @Test fun `a mix chooses before its genres, and no picture is there twice`() {
        val cards = listOf(card("both", Mix.ROMCOM.bits), card("comedy", Genre.COMEDY.bit), card("none", Genre.ROMANCE.bit, null))
        assertEquals(mapOf(Mix.ROMCOM.bits to "both", Genre.COMEDY.bit to "comedy"),
            genreArt(listOf(Genre.COMEDY.bit, Genre.ROMANCE.bit, Mix.ROMCOM.bits), cards))
    }
}
