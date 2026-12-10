package nl.boschtv.tv

import nl.boschtv.tv.data.LiveChannel
import nl.boschtv.tv.data.db.ChannelEntity
import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.LiveSport
import nl.boschtv.tv.data.sport.Sport
import nl.boschtv.tv.data.sport.SportEvent
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** A match that is over must not show its channel live: by then that channel shows something else. */
class FinishedMatchTest {
    private val now = 1_765_400_000_000L
    private val hour = 3_600_000L

    private fun channel(id: Long, archive: Boolean) = LiveChannel("0/zs$id", "Ziggo Sport $id", null,
        listOf(ChannelEntity(id, "Ziggo Sport $id", "ziggo sport $id", null, "nl", null, 1, 1, archive, 0, "0/zs$id")), 1, emptyList())

    private fun match(state: EventState, vararg channels: LiveChannel) = LiveSport.Match(
        SportEvent("1", Sport.SOCCER, "uefa.europa", "Europa League", now - 3 * hour, now - hour, state, ""),
        channels.map { LiveSport.Version(it, "nl", now - 3 * hour, now - hour) })

    @Test fun finishedMatchIsNotOnAirAndPlaysFromItsStart() {
        val m = match(EventState.DONE, channel(4, archive = false), channel(5, archive = true))
        assertTrue(m.over)
        assertFalse(m.onAir(now))
        assertEquals(5L, m.again?.channel?.main?.id)
        assertEquals(now - 3 * hour, m.again?.start)
    }

    @Test fun finishedMatchWithoutCatchUpCannotBeWatched() {
        assertNull(match(EventState.DONE, channel(4, archive = false)).again)
    }

    @Test fun liveMatchIsOnAir() {
        val m = match(EventState.LIVE, channel(5, archive = true))
        assertFalse(m.over)
        assertTrue(m.onAir(now))
    }
}
