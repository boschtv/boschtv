package nl.boschtv.tv

import nl.boschtv.tv.core.Genre
import nl.boschtv.tv.data.Watching
import nl.boschtv.tv.data.db.TitleCore
import nl.boschtv.tv.data.tmdbGenres
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class LighterSyncTest {
    private val core = TitleCore(
        key = "m:t603", kind = 0, sourceId = 12, name = "The Matrix", search = "the matrix", year = 1999,
        poster = "https://img/p.jpg", container = "mkv", addedTs = 1_700_000_000, rating = 7.9, lang = 0,
        pGenres = Genre.ACTION.bit, services = 0, flags = 0, topRank = 0, alts = null, pPlot = null, pBackdrop = null, gen = 1,
    )

    @Test fun fingerprintIgnoresWhenItWasSeen() {
        assertEquals(core.fingerprint(), core.copy(gen = 999).fingerprint())
        assertEquals(core.fingerprint(), core.copy(coreHash = 42).fingerprint())
        assertNotEquals(0L, core.fingerprint())
    }

    @Test fun fingerprintChangesWithWhatTheProviderSays() {
        val h = core.fingerprint()
        assertNotEquals(h, core.copy(sourceId = 13).fingerprint())          // another listing: episodes and details go
        assertNotEquals(h, core.copy(poster = "https://img/q.jpg").fingerprint())
        assertNotEquals(h, core.copy(pGenres = 0).fingerprint())
        assertNotEquals(h, core.copy(alts = "14;mkv;en").fingerprint())
        assertNotEquals(h, core.copy(topRank = 3).fingerprint())
        assertNotEquals(h, core.copy(rating = 8.0).fingerprint())
    }

    @Test fun fingerprintIsStableBetweenRuns() {
        // Stored in the database: the same title must give the same number on every start of the app.
        assertEquals(core.fingerprint(), core.copy().fingerprint())
        // Pinned: a different number here would make every TV rewrite its whole catalog once.
        assertEquals(7808447895933388613L, core.fingerprint())
    }

    @Test fun tmdbGenreIdsMapToOurs() {
        assertEquals(Genre.COMEDY.bit or Genre.ROMANCE.bit, tmdbGenres(listOf(35, 10749)))
        assertEquals(Genre.ACTION.bit or Genre.ADVENTURE.bit, tmdbGenres(listOf(10759)))        // series: Action & Adventure
        assertEquals(Genre.SCIFI.bit or Genre.FANTASY.bit, tmdbGenres(listOf(10765)))
        assertEquals(Genre.DRAMA.bit, tmdbGenres(listOf(10766)))                                 // Soap
        // Kids, News, Talk, TV Movie say nothing: kids' titles stay decided by the provider's categories.
        assertEquals(0L, tmdbGenres(listOf(10762, 10763, 10767, 10770)))
        assertEquals(0L, tmdbGenres(emptyList()))
    }

    @Test fun watchingCountsEveryOpenPlayer() {
        assertFalse(Watching.active)
        Watching.started(); Watching.started()
        assertTrue(Watching.active)
        Watching.stopped()
        assertTrue(Watching.active)
        Watching.stopped()
        assertFalse(Watching.active)
        Watching.stopped()            // never below zero: a stray stop does not hide the next player
        Watching.started()
        assertTrue(Watching.active)
        Watching.stopped()
    }

    @Test(expected = Watching.Started::class) fun interruptsOnlyWhileWatching() {
        Watching.interruptIfActive()  // nothing plays: no-op
        Watching.started()
        try { Watching.interruptIfActive() } finally { Watching.stopped() }
    }
}
