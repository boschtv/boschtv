package nl.boschtv.tv

import nl.boschtv.tv.core.GuideGenre
import nl.boschtv.tv.core.SportTitles
import org.junit.Assert.assertEquals
import org.junit.Test

class SportTitlesTest {
    private val sport = GuideGenre.SPORT or GuideGenre.FOOTBALL

    @Test fun `a match is titled by its clubs`() {
        assertEquals("FC Ararat-Armenia - N.E.C" to "UEFA Europa League", SportTitles.of("UEFA Europa League", "FC Ararat-Armenia - N.E.C", sport))
        assertEquals("AZ - SK Sturm Graz" to "UEFA Europa League", SportTitles.of("UEFA Europa League", "AZ - SK Sturm Graz", sport))
        assertEquals("Sinner – Alcaraz" to "ATP Finals", SportTitles.of("ATP Finals", "Sinner – Alcaraz", GuideGenre.SPORT))
    }

    @Test fun `anything else keeps its title`() {
        assertEquals("Studio Sport" to null, SportTitles.of("Studio Sport", null, sport))
        assertEquals("Tour de France" to "Etappe 3 - Deel 2", SportTitles.of("Tour de France", "Etappe 3 - Deel 2", GuideGenre.SPORT))
        assertEquals("Eredivisie" to "1 - 0", SportTitles.of("Eredivisie", "1 - 0", sport))
        assertEquals("Wie is de Mol?" to "Amsterdam - Parijs", SportTitles.of("Wie is de Mol?", "Amsterdam - Parijs", 0L))
    }
}
