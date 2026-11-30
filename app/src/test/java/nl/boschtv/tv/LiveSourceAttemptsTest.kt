package nl.boschtv.tv

import nl.boschtv.tv.player.liveSourceAttempts
import org.junit.Assert.assertEquals
import org.junit.Test

class LiveSourceAttemptsTest {
    @Test fun clickedFeedPrecedesHigherQualityCopiesAndEveryFallbackIsTried() {
        assertEquals(
            listOf(3L to "m3u8", 3L to "ts", 1L to "m3u8", 1L to "ts", 2L to "m3u8", 2L to "ts", 4L to "m3u8", 4L to "ts"),
            liveSourceAttempts(listOf(1, 2, 3, 4, 3).map(Int::toLong), 3, "m3u8"),
        )
    }

    @Test fun manualSelectionUsesOnlyThatFeedButCanChangeContainer() {
        assertEquals(listOf(5L to "ts", 5L to "m3u8"), liveSourceAttempts(listOf(5), 5, "ts"))
    }

    @Test fun unknownPreferredFeedCannotIntroduceAnUnrelatedChannel() {
        assertEquals(listOf(1L to "m3u8", 1L to "ts"), liveSourceAttempts(listOf(1), 99, "m3u8"))
    }
}
