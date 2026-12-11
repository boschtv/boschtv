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

    @Test fun `the provider's guide names the match only in the description`() {
        val europa = GuideGenre.of(emptyList(), "UEFA Europa League")
        assertEquals("AZ - SK Sturm Graz" to "UEFA Europa League", SportTitles.of("UEFA Europa League", null, europa,
            "Verslag van de wedstrijd AZ - SK Sturm Graz, gespeeld in de competitiefase van de UEFA Europa League."))
        assertEquals("FC Ararat-Armenia - N.E.C" to "UEFA Europa League", SportTitles.of("UEFA Europa League", null, europa,
            "Verslag van de wedstrijd FC Ararat-Armenia - N.E.C., gespeeld in de competitiefase van de UEFA Europa League."))
        val conference = GuideGenre.of(emptyList(), "UEFA Conference League")
        assertEquals("Aarhus GF - FC Twente" to "UEFA Conference League", SportTitles.of("UEFA Conference League", null, conference,
            "Verslag van de wedstrijd Aarhus GF - FC Twente, gespeeld in de competitiefase van de UEFA Conference League."))
        assertEquals("Ajax - PSV" to "Eredivisie", SportTitles.of("Eredivisie", null, GuideGenre.SPORT, "Live de wedstrijd tussen Ajax tegen PSV in de Johan Cruijff ArenA."))
    }

    @Test fun `a summary or a studio keeps its title`() {
        val sport = GuideGenre.of(emptyList(), "UEFA Champions League Hoogtepunten")
        assertEquals("UEFA Champions League Hoogtepunten" to null, SportTitles.of("UEFA Champions League Hoogtepunten", null, sport,
            "Hoogtepunten van de wedstrijden gespeeld in de UEFA Champions League."))
        assertEquals("Studio Sport" to null, SportTitles.of("Studio Sport", null, GuideGenre.SPORT, "Met alle wedstrijden van de dag."))
    }

    @Test fun `a dash under a race, a show or a documentary is not a match`() {
        fun of(t: String, s: String, cats: String) = SportTitles.of(t, s, GuideGenre.of(cats.split(","), t, s), null, cats.replace(",", " "))
        assertEquals("Superprestige Veldrijden" to "Ruddervoorde - Mannen", of("Superprestige Veldrijden", "Ruddervoorde - Mannen", "Sport,Wielrennen"))
        assertEquals("FIS Wereldbeker Langlaufen" to "Davos - Mannen en Vrouwen Teamsprint Vrije Stijl", of("FIS Wereldbeker Langlaufen", "Davos - Mannen en Vrouwen Teamsprint Vrije Stijl", "Sport,Wintersport"))
        assertEquals("The Darts Show" to "All Access - World Cup Glory!", of("The Darts Show", "All Access - World Cup Glory!", "Sport,Darts"))
        assertEquals("De sterkste man" to "Finland - Iceman (2026)", of("De sterkste man", "Finland - Iceman (2026)", "Sport,Krachtsport"))
        assertEquals("Bundesliga Specials" to "Bayern Unleashed - Records In Red", of("Bundesliga Specials", "Bayern Unleashed - Records In Red", "Sport,Voetbal"))
        assertEquals("ESPN DOC" to "Cor van der Hart - Mister Fortuna", of("ESPN DOC", "Cor van der Hart - Mister Fortuna", "Sport,Documentaire"))
        assertEquals("New England Patriots - Minnesota Vikings" to "NFL", of("NFL", "New England Patriots - Minnesota Vikings", "Sport,American football"))
        assertEquals("Chelsea v London City Lionesses" to "Live: WSL", of("Live: WSL", "Chelsea v London City Lionesses", "Sport,Voetbal"))
        assertEquals("PSV - Telstar Voorbeschouwing" to "ESPN Live", of("ESPN Live", "PSV - Telstar Voorbeschouwing", "Sport,Voetbal"))
    }
}
