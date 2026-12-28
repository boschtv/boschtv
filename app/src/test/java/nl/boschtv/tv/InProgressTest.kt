package nl.boschtv.tv

import nl.boschtv.tv.data.db.ProgressEntity
import nl.boschtv.tv.data.furthestSeen
import nl.boschtv.tv.data.inProgress
import nl.boschtv.tv.data.resumeMs
import nl.boschtv.tv.data.seenAll
import nl.boschtv.tv.player.NextGuard
import nl.boschtv.tv.player.seenToCredits
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class InProgressTest {
    private val length = 2_400_000L
    private fun row(season: Int, number: Int, part: Double, at: Long, finished: Boolean = false) =
        ProgressEntity(1, "e:a:$season:$number", "a", season, number, null, null, null, null, (length * part).toLong(), length, finished, at)
    private fun seen(season: Int, number: Int, at: Long) = row(season, number, 1.0, at, true)
    private fun at(vararg rows: ProgressEntity) = inProgress(rows.toList())?.let { it.season to it.number }

    @Test fun lookingIntoAnOldEpisodeDoesNotMoveYouBack() {
        // All seen, then an old one opened for a moment: nothing to continue.
        assertNull(at(seen(2, 9, 90), seen(2, 10, 100), row(1, 3, 0.05, 200)))
        // The new episode that came in since is what to continue with, whichever was touched last.
        assertEquals(2 to 11, at(seen(2, 10, 100), row(1, 3, 0.05, 200), row(2, 11, 0.0, 150)))
        assertEquals(2 to 11, at(seen(2, 10, 100), row(2, 11, 0.5, 150), row(1, 3, 0.05, 200)))
    }

    @Test fun reallyWatchingAnOldEpisodeCounts() {
        assertEquals(1 to 3, at(seen(2, 10, 100), row(1, 3, 0.5, 200)))
        // Left there before the later ones were seen: passed by.
        assertNull(at(seen(2, 10, 100), row(1, 3, 0.5, 50)))
    }

    @Test fun watchingOnFromAnOldEpisodeCountsFromItsFirstMinutes() {
        assertEquals(1 to 4, at(seen(2, 10, 100), seen(1, 3, 200), row(1, 4, 0.05, 210)))
    }

    @Test fun watchingASeenEpisodeAgainShowsThatOne() {
        fun again(number: Int, part: Double, at: Long) = row(1, number, part, at, true)
        // Two skipped by accident and marked as seen, the fourth waiting: back in the second, that is the one.
        assertEquals(1 to 2, at(seen(1, 1, 10), again(2, 0.3, 50), seen(1, 3, 30), row(1, 4, 0.0, 31)))
        // It was seen to the end again, and the third comes up from its start.
        assertEquals(1 to 3, at(seen(1, 1, 10), seen(1, 2, 60), again(3, 0.0, 61), row(1, 4, 0.0, 31)))
        // Left there before the later ones were seen: passed by.
        assertEquals(1 to 4, at(again(2, 0.3, 20), seen(1, 3, 30), row(1, 4, 0.0, 31)))
        assertEquals(length / 2, again(2, 0.5, 1).resumeMs)
        assertEquals(0, seen(1, 2, 1).resumeMs)
    }

    @Test fun anOrdinarySeriesContinuesWhereItWasLeft() {
        assertEquals(1 to 1, at(row(1, 1, 0.05, 10)))
        assertEquals(1 to 3, at(seen(1, 1, 10), seen(1, 2, 20), row(1, 3, 0.05, 30)))
        assertEquals(1 to 3, at(seen(1, 1, 10), seen(1, 2, 20), row(1, 3, 0.0, 20)))
    }

    @Test fun checkmarksTakenOffContinueAtTheFirstOfThem() {
        assertEquals(1 to 6, at(seen(1, 5, 50), row(1, 6, 0.0, 51), row(1, 7, 0.0, 52), row(1, 8, 0.05, 60)))
    }

    @Test fun furthestIsByPlaceNotByTime() {
        assertEquals(2, furthestSeen(listOf(seen(2, 1, 10), seen(1, 9, 99)))?.season)
    }

    @Test fun aSeriesSeenToItsEndOpensAtTheEnd() {
        fun ep(season: Int, number: Int) = nl.boschtv.tv.data.db.EpisodeEntity("$season-$number", "a", season, number, "", null, 0, null, null)
        val eps = listOf(ep(1, 1), ep(1, 2), ep(2, 1), ep(2, 2))
        fun all(vararg rows: ProgressEntity) = seenAll(eps, rows.toList())?.id
        assertEquals("2-2", all(seen(1, 1, 10), seen(2, 2, 20)))
        // A look into an old episode changes nothing; ticking off an older one at the same moment neither.
        assertEquals("2-2", all(seen(2, 2, 20), row(1, 1, 0.05, 30)))
        assertEquals("2-2", all(seen(1, 1, 20), seen(2, 2, 20)))
        // Something to go on with: not started, not there yet, or watching it all again.
        assertNull(all())
        assertNull(all(seen(2, 1, 10)))
        assertNull(all(seen(2, 2, 10), row(1, 1, 0.5, 20)))
        assertNull(all(seen(2, 2, 10), seen(1, 1, 20)))
        assertNull(seenAll(emptyList(), listOf(seen(2, 2, 10))))
    }

    @Test fun aFilmIsItsOnlyRow() {
        val film = ProgressEntity(1, "m:f", "f", null, null, null, null, 5, "mkv", 100_000, 6_000_000, false, 5)
        assertEquals(film, inProgress(listOf(film)))
        assertNull(inProgress(listOf(film.copy(finished = true, positionMs = 5_900_000))))
        // Being watched again.
        assertEquals(100_000L, inProgress(listOf(film.copy(finished = true)))?.positionMs)
    }

    @Test fun manyPressesAreOneEpisode() {
        val g = NextGuard()
        assertFalse(g.holdsNext(0))
        g.begin(1000)
        for (t in 1100L..4000L step 200) assertTrue(g.holdsOk(t))
        g.playing(4000); g.playing(4500)
        assertTrue(g.holdsOk(4600))
        assertTrue(g.holdsOk(5200))   // playing for a while, but still the same burst
        assertFalse(g.holdsOk(6000))
        assertFalse(g.holdsNext(6050))
    }

    @Test fun anEpisodeThatDoesNotStartGivesTheKeysBack() {
        val g = NextGuard(); g.begin(0)
        assertTrue(g.holdsOk(9_900))
        assertFalse(g.holdsOk(10_100))
    }

    @Test fun onAnotherButtonOkIsTheViewersAgain() {
        val g = NextGuard(); g.begin(0); g.move()
        assertFalse(g.holdsOk(500))
        assertTrue(g.holdsNext(600))
    }

    @Test fun leavingInTheCreditsIsSeen() {
        assertTrue(seenToCredits(2_200_000, length, 2_150_000))
        assertFalse(seenToCredits(2_100_000, length, 2_150_000))
        assertFalse(seenToCredits(1_300_000, length, 1_200_000))   // "credits" halfway: not trusted
        assertFalse(seenToCredits(2_200_000, length, null))
        assertFalse(seenToCredits(2_200_000, 0, 2_150_000))
    }
}
