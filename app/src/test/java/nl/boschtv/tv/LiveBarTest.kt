package nl.boschtv.tv

import nl.boschtv.tv.player.LiveBar
import org.junit.Assert.assertEquals
import org.junit.Test

/** The same cases as smarttv's LiveBar.test.ts. */
class LiveBarTest {
    private fun m(minutes: Int) = minutes * 60_000L

    @Test fun `at the live moment the picture and live are in one place`() =
        assertEquals(LiveBar(0.5f, 0.5f, null, 0), LiveBar.of(m(600), m(660), m(630), m(630), false))

    @Test fun `behind live in the programme that is on`() =
        assertEquals(LiveBar(0.25f, 0.5f, null, m(15)), LiveBar.of(m(600), m(660), m(615), m(630), false))

    @Test fun `from the start of a programme that is on shows live too`() =
        assertEquals(LiveBar(0f, 0.5f, null, m(30)), LiveBar.of(m(600), m(660), m(600), m(630), true))

    @Test fun `behind live in the programme before, the bar runs on to live`() =
        assertEquals(LiveBar(0.5f, 1f, 0.75f, m(40)), LiveBar.of(m(600), m(660), m(640), m(680), false))

    @Test fun `a programme that is over has no live moment, only what is left of it`() =
        assertEquals(LiveBar(0.25f, null, null, m(45)), LiveBar.of(m(600), m(660), m(615), m(900), true))

    @Test fun `without a guide it is the half hour`() =
        assertEquals(LiveBar(0.5f, 0.75f, null, m(7) + 30_000), LiveBar.of(null, null, m(615), m(622) + 30_000, false))

    @Test fun `never a time left below zero`() =
        assertEquals(0L, LiveBar.of(m(600), m(660), m(631), m(630), false).left)
}
