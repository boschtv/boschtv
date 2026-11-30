package nl.boschtv.tv

import nl.boschtv.tv.data.*
import nl.boschtv.tv.data.db.ProfileEntity
import org.junit.Assert.*
import org.junit.Test

class ProfileHomeTest {
    private fun profile() = ProfileEntity(id = 1, name = "Viewer", avatar = "Aa", color = 0)

    @Test fun newAndMigratedProfilesDefaultToVodWithoutLiveHighlightsOrHiddenTabs() {
        val p = profile()
        assertEquals("vod", p.homeMode)
        assertEquals(HomeDestination.VOD, p.homeDestination)
        assertFalse(p.showLiveHighlights)
        assertEquals("", p.hiddenTabs)
        assertTrue(ProfileHome.optionalTabs.all(p::isHomeTabVisible))
    }

    @Test fun unknownOrNotYetLoadedProfileHasSafeVodLandingPage() {
        assertEquals(HomeDestination.VOD, profileHome(null))
        assertEquals(HomeDestination.VOD, profileHome(profile().copy(homeMode = "obsolete")))
        assertEquals(HomeDestination.LIVE, profileHome(profile().copy(homeMode = "live")))
    }

    @Test fun optionalMenuKeysRoundTripInStableOrderAndNeverHideRequiredDestinations() {
        val p = profile().copy(hiddenTabs = " kids, home, settings, movies, live, mylist, search, profile, kids,unknown ")
        assertEquals(setOf("kids", "movies", "mylist"), p.hiddenHomeTabs)
        assertEquals("movies,kids,mylist", ProfileHome.storeHiddenTabs(p.hiddenHomeTabs))
        assertFalse(p.isHomeTabVisible("kids"))
        assertTrue(p.isHomeTabVisible("series"))
        listOf("home", "vod", "live", "search", "settings", "profile").forEach { assertTrue(it, p.isHomeTabVisible(it)) }
        assertEquals("kids", ProfileHome.withTabVisibility("kids", "home", false))
    }

    @Test fun changingOneMenuTabPreservesOthersAndCanRestoreHiddenTabs() {
        val stored = ProfileHome.withTabVisibility("movies,kids", "genres", false)
        assertEquals("movies,genres,kids", stored)
        assertEquals("movies,genres", ProfileHome.withTabVisibility(stored, "kids", true))
        assertEquals("movies,genres,kids", ProfileHome.withTabVisibility(stored, "kids", false))
    }

    @Test fun profileEditsAndIndependentProfileChoicesKeepHomePreferences() {
        val live = profile().copy(homeMode = "live", showLiveHighlights = true, hiddenTabs = "kids")
        val edited = live.copy(name = "New name", avatar = "art:bottts/01", color = 2)
        assertEquals(live.homeDestination, edited.homeDestination)
        assertEquals(live.showLiveHighlights, edited.showLiveHighlights)
        assertEquals(live.hiddenHomeTabs, edited.hiddenHomeTabs)
        val other = profile().copy(id = 2)
        assertEquals(HomeDestination.VOD, other.homeDestination)
        assertTrue(other.isHomeTabVisible("kids"))
        assertFalse(other.showLiveHighlights)
    }
}
