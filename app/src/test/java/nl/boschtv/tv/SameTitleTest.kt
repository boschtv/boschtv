package nl.boschtv.tv

import nl.boschtv.tv.core.Titles
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SameTitleTest {
    private fun same(provider: String, vararg tmdb: String?) = Titles.sameTitle(provider, tmdb.toList())

    @Test fun anotherFilmsIdIsRejected() {
        assertFalse(same("Avengers: Endgame Encore", "Avengers: Doomsday", "Avengers: Doomsday"))
        assertFalse(same("The Batman", "Joker", "Joker"))
    }

    @Test fun theSameTitleWrittenDifferently() {
        assertTrue(same("Avengers: Endgame Encore", "Avengers: Endgame", "Avengers: Endgame"))
        assertTrue(same("Marshals (A Yellowstone Story)", "Marshals: A Yellowstone Story", null))
        assertTrue(same("Frozen 2", "Frozen II", "Frozen II"))
        assertTrue(same("Fast & Furious", "Fast and Furious", null))
        assertTrue(same("Spiderman: No Way Home", "Spider-Man: No Way Home", null))
        assertTrue(same("Mission: Impossible - Dead Reckoning Part 1", "Mission: Impossible - Dead Reckoning Part One", null))
        assertTrue(same("The Office US", "The Office", null))
    }

    @Test fun localOrOriginalNameCounts() {
        assertTrue(same("Inside Out 2", "Binnenstebuiten 2", "Inside Out 2"))
        assertTrue(same("Vaiana 2", "Vaiana 2", "Moana 2"))
        assertTrue(same("Parasite", "Parasite", "기생충"))
    }

    @Test fun nothingToCompareIsNoReason() {
        assertTrue(same("Some Film", null, null))
        assertTrue(same("", "Anything"))
    }
}
