package nl.boschtv.tv

import nl.boschtv.tv.core.PlayTime
import org.junit.Assert.assertEquals
import org.junit.Test

/** Same cases as the smart TV app's PlayTime.test.ts. */
class PlayTimeTest {
    private val kept = ArrayList<Pair<String, Long>>()
    private var at = 0L
    private val time = PlayTime({ at }) { key, ms -> kept += key to ms / 1000 }.also { it.tick("a", true) }

    private fun play(key: String, seconds: Int, playing: Boolean = true) = repeat(seconds) { at += 1000; time.tick(key, playing) }

    @Test fun `passes on what plays every five minutes, and the rest when it stops`() {
        play("a", 400)
        time.stop()
        time.stop()
        assertEquals(listOf("a" to 300L, "a" to 100L), kept)
    }

    @Test fun `does not count a pause, nor a device that was asleep`() {
        play("a", 30)
        play("a", 600, playing = false)
        play("a", 31)
        at += 3_600_000
        play("a", 10)
        time.stop()
        assertEquals(listOf("a" to 69L), kept)
    }

    @Test fun `keeps titles apart`() {
        play("a", 20)
        play("b", 21)
        time.stop()
        assertEquals(listOf("a" to 20L, "b" to 20L), kept)
    }
}
