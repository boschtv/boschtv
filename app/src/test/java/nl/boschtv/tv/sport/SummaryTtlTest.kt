package nl.boschtv.tv.sport

import nl.boschtv.tv.data.sport.Espn
import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.Sport
import nl.boschtv.tv.data.sport.SportEvent
import org.junit.Assert.assertEquals
import org.junit.Test

class SummaryTtlTest {
    private val min = 60_000L
    private fun kept(before: Int, state: EventState = EventState.PRE) =
        Espn.summaryTtl(SportEvent("7", Sport.SOCCER, "eng.1", "Premier League", 600 * min, 720 * min, state, ""), (600 - before) * min) / min

    @Test fun `the line-ups are looked for every minute from an hour and a half before kick-off`() {
        assertEquals(listOf(30L, 30L, 10L, 1L, 1L, 1L), listOf(300, 120, 100, 90, 60, -5).map { kept(it) })
        assertEquals(1L, kept(-30, EventState.LIVE))
        assertEquals(30L, kept(-130, EventState.DONE))
    }
}
