package nl.boschtv.tv

import nl.boschtv.tv.data.db.EpisodeEntity
import nl.boschtv.tv.data.newEpisodes
import nl.boschtv.tv.data.newSeason
import org.junit.Assert.assertNull
import org.junit.Assert.assertEquals
import org.junit.Test

class NewEpisodesTest {
    private val day = 86_400L
    private val now = 1_800_000_000L
    private fun ep(id: String, season: Int, added: Long) =
        EpisodeEntity(id, "s:t1", season, 1, "x", null, 0, null, null, addedTs = added)

    @Test fun newSeasonOnAnOldSeries() {
        val eps = listOf(ep("1", 1, now - 400 * day), ep("2", 1, now - 400 * day), ep("3", 2, now - 3 * day), ep("4", 2, now - 1 * day))
        assertEquals(setOf("3", "4"), newEpisodes(eps, now))
    }

    @Test fun aSeriesPutUpWholeIsNotNewEpisodes() {
        val eps = listOf(ep("1", 1, now - 5 * day), ep("2", 2, now - 5 * day + 3600))
        assertEquals(emptySet<String>(), newEpisodes(eps, now))
    }

    @Test fun olderThanTwoWeeksIsNotNew() {
        val eps = listOf(ep("1", 1, now - 400 * day), ep("2", 2, now - 20 * day))
        assertEquals(emptySet<String>(), newEpisodes(eps, now))
    }

    @Test fun unknownDatesSayNothing() {
        assertEquals(emptySet<String>(), newEpisodes(listOf(ep("1", 1, 0), ep("2", 2, 0)), now))
    }

    @Test fun aWholeNewSeasonIsANewSeason() {
        val eps = listOf(ep("1", 1, now - 400 * day), ep("2", 2, now - 3 * day), ep("3", 2, now - 2 * day))
        assertEquals(2, newSeason(eps, newEpisodes(eps, now)))
    }

    @Test fun moreEpisodesOfASeasonAreNotANewSeason() {
        val eps = listOf(ep("1", 2, now - 60 * day), ep("2", 2, now - 2 * day))
        assertNull(newSeason(eps, newEpisodes(eps, now)))
    }
}
