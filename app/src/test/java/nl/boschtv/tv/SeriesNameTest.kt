package nl.boschtv.tv

import nl.boschtv.tv.core.Titles
import nl.boschtv.tv.data.SeriesName
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The same cases as SeriesName.test.ts. */
class SeriesNameTest {
    @Test fun readsTheSeriesInAnEpisodesTitle() {
        assertEquals("Mayfair Witches", Titles.seriesOfEpisode("NL┃ Mayfair Witches (2023) - S01E02 - The Dark Place"))
        assertEquals("Mayfair Witches", Titles.seriesOfEpisode("Mayfair Witches S01 E02"))
        assertNull(Titles.seriesOfEpisode("S01E02 - The Dark Place"))
        assertNull(Titles.seriesOfEpisode("The Dark Place"))
        assertNull(Titles.seriesOfEpisode(""))
    }

    @Test fun takesTheSeriesMostEpisodesName() {
        assertEquals("Mayfair Witches", SeriesName.inEpisodes(listOf("Mayfair Witches - S01E01", "Mayfair Witches - S01E02", "Anne+ - S01E03")))
        assertNull(SeriesName.inEpisodes(listOf("Mayfair Witches - S01E01", "Anne+ - S01E02")))
        assertNull(SeriesName.inEpisodes(listOf("Mayfair Witches - S01E01", "Episode 2", "Episode 3")))
        assertNull(SeriesName.inEpisodes(emptyList()))
    }

    @Test fun knowsTheNameWithMoreAroundIt() {
        assertTrue(SeriesName.fits("Mayfair Witches", listOf("Mayfair Witches")))
        assertTrue(SeriesName.fits("Anne Rice's Mayfair Witches", listOf("Mayfair Witches")))
        assertFalse(SeriesName.fits("Dark Matter", listOf("Dark")))
        assertFalse(SeriesName.fits("Anne+", listOf("Mayfair Witches")))
        assertFalse(SeriesName.fits("Anne+", emptyList()))
    }
}
