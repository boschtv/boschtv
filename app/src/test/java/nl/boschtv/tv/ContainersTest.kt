package nl.boschtv.tv

import nl.boschtv.tv.core.Containers
import org.junit.Assert.assertEquals
import org.junit.Test

/** The same cases as smarttv's Containers.test.ts. */
class ContainersTest {
    private fun m(minutes: Int) = minutes * 60_000L

    @Test fun `one channel that only comes in the other container says nothing about the next`() {
        val c = Containers()
        c.played("ts", "a", 0)
        c.played("m3u8", "b", m(1))
        assertEquals("ts", c.first(m(1)))
    }

    @Test fun `two channels in a row - the next starts on the other container, for ten minutes`() {
        val c = Containers()
        c.played("ts", "a", 0)
        c.played("m3u8", "b", m(1))
        c.played("m3u8", "c", m(2))
        assertEquals("m3u8", c.first(m(3)))
        assertEquals("ts", c.first(m(11)))
        c.played("ts", "d", m(4))
        assertEquals("ts", c.first(m(4)))
    }

    @Test fun `a line that never played its own container uses the other after one channel`() {
        val c = Containers()
        c.played("m3u8", "a", m(1))
        assertEquals("m3u8", c.first(m(2)))
        assertEquals("ts", c.first(m(12)))
        c.played("m3u8", "a", m(12))
        assertEquals("m3u8", c.first(m(13)))
    }

    @Test fun `an account without MPEG-TS starts on HLS`() {
        val c = Containers()
        c.begin("m3u8")
        assertEquals("m3u8", c.first(0))
    }
}
