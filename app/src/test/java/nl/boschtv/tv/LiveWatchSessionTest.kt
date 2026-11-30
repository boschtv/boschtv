package nl.boschtv.tv

import nl.boschtv.tv.player.LiveWatchSession
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class LiveWatchSessionTest {
    @Test fun shortZapNeverQualifies() {
        val visit = LiveWatchSession()
        visit.setPlaying(true, 0)
        assertNull(visit.checkpoint(119_999, force = true))
        assertEquals(120_000L, visit.checkpoint(120_000))
    }

    @Test fun pausedAndBufferingTimeDoesNotCount() {
        val visit = LiveWatchSession()
        visit.setPlaying(true, 0)
        visit.setPlaying(false, 45_000)
        assertNull(visit.checkpoint(180_000, force = true))
        visit.setPlaying(true, 180_000)
        assertNull(visit.checkpoint(254_999))
        assertEquals(120_000L, visit.checkpoint(255_000))
    }

    @Test fun pausedExitDoesNotRefreshLastWatch() {
        val visit = LiveWatchSession()
        visit.setPlaying(true, 0)
        assertEquals(120_000L, visit.checkpoint(120_000))
        visit.setPlaying(false, 130_000)
        assertEquals(130_000L, visit.checkpoint(130_000, force = true))
        assertNull(visit.checkpoint(600_000, force = true))
    }

    @Test fun ongoingPlaybackRefreshesEveryMinuteAndFlushesNewTimeOnExit() {
        val visit = LiveWatchSession()
        visit.setPlaying(true, 0)
        assertEquals(120_000L, visit.checkpoint(120_000))
        assertNull(visit.checkpoint(179_999))
        assertEquals(180_000L, visit.checkpoint(180_000))
        visit.setPlaying(false, 185_000)
        assertEquals(185_000L, visit.checkpoint(185_000, force = true))
        assertNull(visit.checkpoint(185_000, force = true))
    }

    @Test fun briefRevisitDoesNotReuseEarlierQualification() {
        val previous = LiveWatchSession()
        previous.setPlaying(true, 0)
        assertEquals(120_000L, previous.checkpoint(120_000, force = true))
        val revisit = LiveWatchSession()
        revisit.setPlaying(true, 240_000)
        revisit.setPlaying(false, 260_000)
        assertNull(revisit.checkpoint(260_000, force = true))
    }
}
