package nl.boschtv.tv

import nl.boschtv.tv.data.filmLength
import org.junit.Assert.assertEquals
import org.junit.Test

class FilmLengthTest {
    @Test fun providerLengthWhenItFits() = assertEquals(7200L, filmLength(7200, 125, null))

    @Test fun tmdbWhenProviderSaysFarLess() = assertEquals(181 * 60L, filmLength(120, 181, null))

    @Test fun shortFilmStaysShort() = assertEquals(150L, filmLength(150, 3, null))

    @Test fun playerMeasurementWins() = assertEquals(10_860L, filmLength(120, 181, 10_860_000))

    @Test fun tmdbWhenProviderSaysNothing() = assertEquals(90 * 60L, filmLength(0, 90, null))

    @Test fun nothingKnown() = assertEquals(0L, filmLength(0, null, null))
}
