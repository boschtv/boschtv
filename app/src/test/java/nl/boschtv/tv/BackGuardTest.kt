package nl.boschtv.tv

import nl.boschtv.tv.player.BackGuard
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class BackGuardTest {
    @Test fun `held a little long is one step`() {
        val g = BackGuard()
        assertFalse(g.skips(1000, 0)); g.acts(1000, 1000); g.shown(1016)
        assertTrue(g.skips(1000, 1))
        assertTrue(g.skips(1000, 2))
        assertFalse("its release", g.skips(1000, 0))
    }

    @Test fun `presses made while the TV was busy do not all count`() {
        val g = BackGuard()
        // Pressed at 1000, 1400 and 1800, all handled at 2000; the panel is gone from the screen at 2200.
        assertFalse(g.skips(1000, 0)); g.acts(1000, 2000)
        assertTrue(g.skips(1400, 0))
        g.shown(2200)
        assertTrue(g.skips(1800, 0))
        assertTrue(g.skips(2100, 0))
        assertFalse(g.skips(2300, 0))
    }

    @Test fun `quick presses count when the screen keeps up`() {
        val g = BackGuard()
        for (t in listOf(1000L, 1150L, 1300L)) { assertFalse(g.skips(t, 0)); g.acts(t, t + 5); g.shown(t + 25) }
    }

    @Test fun `a screen that never shows does not lock the viewer in`() {
        val g = BackGuard()
        g.acts(1000, 1000)
        assertTrue(g.skips(2000, 0))
        assertFalse(g.skips(4100, 0))
    }
}
