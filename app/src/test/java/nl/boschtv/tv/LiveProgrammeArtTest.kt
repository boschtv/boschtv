package nl.boschtv.tv

import nl.boschtv.tv.data.liveProgrammeArtTitle
import nl.boschtv.tv.data.ProgrammeArtIdentity
import nl.boschtv.tv.data.exactProgrammeArtIdentity
import org.junit.Assert.*
import org.junit.Test

class LiveProgrammeArtTest {
    @Test fun explicitEpisodeSuffixesResolveToTheProgramme() {
        assertEquals("Father Brown", liveProgrammeArtTitle("Father Brown - S12E03: The Evidence"))
        assertEquals("My Life Is Murder", liveProgrammeArtTitle("My Life Is Murder (seizoen 3, aflevering 2)"))
        assertEquals("CSI: NY", liveProgrammeArtTitle("CSI New York - S01E02"))
        assertEquals("CSI: NY", liveProgrammeArtTitle("CSI: NY"))
    }

    @Test fun programmeNamesAndSubtitlesRemainSpecific() {
        assertEquals("Father Brown: The Hammer of God", liveProgrammeArtTitle("Father Brown: The Hammer of God"))
        assertEquals("Law & Order: Special Victims Unit", liveProgrammeArtTitle("Law & Order: Special Victims Unit"))
        assertEquals("My Life Is Murder", liveProgrammeArtTitle("My Life Is Murder"))
    }

    @Test fun sportsAndGenericNewsNeverBorrowFilmPosters() {
        listOf("Formule 1", "Eredivisie", "UEFA Champions League", "NOS Journaal", "BBC News", "Weather").forEach {
            assertNull(it, liveProgrammeArtTitle(it))
        }
        assertEquals("The Newsroom", liveProgrammeArtTitle("The Newsroom"))
    }

    @Test fun fallbackRequiresOneExactShowAndRespectsRemakeYears() {
        val shows = listOf(ProgrammeArtIdentity(1, "Father Brown", 1974), ProgrammeArtIdentity(2, "Father Brown", 2013), ProgrammeArtIdentity(3, "My Life Is Murder", 2019))
        assertNull(exactProgrammeArtIdentity("Father Brown", null, shows))
        assertEquals(2L, exactProgrammeArtIdentity("Father Brown", 2013, shows))
        assertEquals(3L, exactProgrammeArtIdentity("My Life Is Murder - S02E01", null, shows))
        assertNull(exactProgrammeArtIdentity("My Life Murder", null, shows))
        assertNull(exactProgrammeArtIdentity("Eredivisie", null, listOf(ProgrammeArtIdentity(4, "Eredivisie", 2020))))
    }
}
