package nl.boschtv.tv

import nl.boschtv.tv.data.LiveContinuationPolicy
import nl.boschtv.tv.data.db.RecentChannelEntity
import org.junit.Assert.*
import org.junit.Test

class LiveContinuationPolicyTest {
    private val now = 1_800_000_000_000L

    @Test fun onlyMeasuredPlaybackOfAtLeastTwoMinutesQualifies() {
        assertFalse(LiveContinuationPolicy.qualifies(-1))
        assertFalse(LiveContinuationPolicy.qualifies(10_000))
        assertFalse(LiveContinuationPolicy.qualifies(119_999))
        assertTrue(LiveContinuationPolicy.qualifies(120_000))
        assertTrue(LiveContinuationPolicy.qualifies(3_600_000))
    }

    @Test fun migratedHistoryRemainsUnqualifiedWithoutInventingWatchDuration() {
        val legacy = RecentChannelEntity(1, "npo1|npo1.nl", "npo1.nl", now)
        assertEquals(0L, legacy.watchedMs)
        assertFalse(LiveContinuationPolicy.eligible(legacy.watchedMs, legacy.watchedAt, now))
    }

    @Test fun qualifyingWatchExpiresAtTwentyFourHoursAndRejectsFutureTimestamps() {
        val watchedAt = now - LiveContinuationPolicy.MAX_AGE_MS
        assertTrue(LiveContinuationPolicy.eligible(120_000, watchedAt + 1, now))
        assertFalse(LiveContinuationPolicy.eligible(120_000, watchedAt, now))
        assertFalse(LiveContinuationPolicy.eligible(3_600_000, watchedAt - 1, now))
        assertFalse(LiveContinuationPolicy.eligible(120_000, now + 1, now))
        assertTrue(LiveContinuationPolicy.eligible(120_000, now, now))
    }
}
