package nl.boschtv.tv

import androidx.media3.common.Player
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import nl.boschtv.tv.data.household.Given
import nl.boschtv.tv.data.household.Seat
import nl.boschtv.tv.data.household.SharedStream
import nl.boschtv.tv.data.household.Using
import nl.boschtv.tv.data.household.Watcher
import nl.boschtv.tv.player.Elsewhere
import nl.boschtv.tv.player.ElsewherePlayer
import nl.boschtv.tv.player.ElsewhereWindow
import nl.boschtv.tv.player.ElsewhereWindow.Kind
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** The same tests as smarttv/src/player/Elsewhere.test.ts, with shorter times. */
class ElsewhereTest {
    private val tv = Watcher("tv", "Living room TV", quiet = false)
    private val page = Watcher("page", "Bedroom TV", quiet = true)
    private val place = Given("m:1", "floris", 61_000)

    private inner class World(scope: CoroutineScope, var others: List<Watcher>, var quiet: Boolean) : SharedStream, ElsewherePlayer {
        var uses = Using.NOTHING
        val took = ArrayList<String>()
        val went = ArrayList<Pair<Given?, Boolean>>()

        /** What the screen showed at the moment the stream stopped. */
        val stops = ArrayList<ElsewhereWindow?>()
        var left = 0
        var asked = 0
        var screen: ElsewhereWindow? = null
        lateinit var give: (String) -> Given?

        override val possible = true
        override val taken get() = others.any { !it.quiet }
        override fun enter(give: (String) -> Given?): Seat {
            this.give = give
            return object : Seat {
                override fun uses(what: Using) { uses = what }
                override fun leave() { left++ }
            }
        }
        override suspend fun inTheWay(): List<Watcher> { asked++; return others }
        override suspend fun take(others: List<Watcher>): Given? {
            took += others.map { it.id }
            this.others = emptyList()
            return place
        }

        override fun quiet() = quiet
        override fun stop(): Given? { stops += screen; e.playback(Player.STATE_IDLE); return place }
        override fun go(given: Given?, back: Boolean) { went += given to back }
        override fun shown(window: ElsewhereWindow?) { screen = window }

        val e: Elsewhere = Elsewhere(this, scope, this, LOADING, KNOWN)
    }

    private fun world(vararg others: Watcher, quiet: Boolean = false, test: suspend World.() -> Unit) = runBlocking {
        val scope = CoroutineScope(coroutineContext + Job())
        try {
            World(scope, others.toList(), quiet).test()
        } finally {
            scope.cancel()
        }
    }

    @Before fun forget() = Elsewhere.forget()

    @Test fun `asks nothing while both streams play`() = world(tv) {
        e.playback(Player.STATE_BUFFERING)
        delay(LOADING / 3)
        e.playback(Player.STATE_READY)
        delay(LOADING * 2)
        assertNull(screen)
        assertEquals(Using.WATCHING, uses)
        assertEquals(0, stops.size + asked)
    }

    @Test fun `leaves an error alone when nobody else watches`() = world {
        assertFalse(e.refusal())
        assertEquals(0, stops.size)
    }

    @Test fun `asks when the provider refuses, and goes on where the other one was`() = world(tv) {
        e.playback(Player.STATE_IDLE)
        assertTrue(e.refusal())
        assertEquals(ElsewhereWindow(Kind.ASK, "Living room TV"), screen)
        assertEquals(emptyList<String>(), took)
        e.here()
        assertEquals(listOf("tv"), took)
        assertEquals(listOf(place to false), went)
        assertNull(screen)
    }

    @Test fun `asks when the picture does not come, sooner once the provider is known to refuse`() {
        world(tv) {
            e.playback(Player.STATE_BUFFERING)
            delay(LOADING / 2)
            assertNull(screen)
            delay(LOADING)
            assertEquals(Kind.ASK, screen?.kind)
            assertEquals(0, stops.size)
            assertTrue(e.refusal())
        }
        world(tv) {
            e.playback(Player.STATE_BUFFERING)
            delay((KNOWN + LOADING) / 2)
            assertEquals(Kind.ASK, screen?.kind)
        }
    }

    @Test fun `asks after a few refusals in a row, while the player still tries`() = world(tv) {
        e.playback(Player.STATE_BUFFERING)
        repeat(2) { e.loadFailed() }
        delay(20)
        assertNull(screen)
        e.loadFailed()
        delay(20)
        assertEquals(Kind.ASK, screen?.kind)
        assertEquals(0, stops.size)
        e.playback(Player.STATE_READY)
        assertNull(screen)
        // Counted anew after a picture.
        e.playback(Player.STATE_BUFFERING)
        repeat(2) { e.loadFailed() }
        delay(20)
        assertNull(screen)
    }

    @Test fun `asks as soon as somebody starts to watch while the player still tries`() = world {
        e.playback(Player.STATE_BUFFERING)
        repeat(4) { e.loadFailed() }
        delay(20)
        assertNull(screen)
        others = listOf(tv)
        e.loadFailed()
        delay(20)
        assertEquals(Kind.ASK, screen?.kind)
    }

    @Test fun `takes the question back when the provider was only slow`() = world(tv) {
        e.playback(Player.STATE_BUFFERING)
        delay(LOADING * 3 / 2)
        assertEquals(Kind.ASK, screen?.kind)
        e.playback(Player.STATE_READY)
        assertNull(screen)
        assertEquals(0, stops.size)
        assertEquals(Using.WATCHING, uses)
    }

    @Test fun `stops loading itself before the other one is asked`() = world(tv) {
        e.playback(Player.STATE_BUFFERING)
        delay(LOADING * 3 / 2)
        e.here()
        assertEquals(1, stops.size)
        assertEquals(listOf(place to false), went)
    }

    @Test fun `asks when two devices keep taking the stream from each other`() = world(tv) {
        repeat(3) {
            e.playback(Player.STATE_READY)
            e.playback(Player.STATE_BUFFERING)
            e.stalled()
            delay(20)
        }
        assertEquals(Kind.ASK, screen?.kind)
    }

    @Test fun `gives its stream away, says so first, and takes it back`() = world {
        e.playback(Player.STATE_READY)
        assertEquals(place, give("iPhone"))
        val gone = ElsewhereWindow(Kind.GONE, "iPhone")
        assertEquals(gone, screen)
        assertEquals(listOf(gone), stops)
        assertEquals(Using.NOTHING, uses)
        others = listOf(Watcher("phone", "iPhone", quiet = false))
        e.here()
        assertEquals(listOf("phone"), took)
        assertEquals(listOf(place to true), went)
    }

    @Test fun `takes the stream of a silent picture without a question`() = world(page) {
        assertFalse(e.refusal())
        assertEquals(listOf("page"), took)
        assertNull(screen)
    }

    @Test fun `a silent picture makes way without a word, and comes when somebody watches it`() = world(tv, quiet = true) {
        assertTrue(e.refusal())
        assertNull(screen)
        assertTrue(e.yielded)
        quiet = false
        assertTrue(e.wanted())
        assertEquals(listOf(null to false), went)
    }

    @Test fun `a silent picture does not take the stream back from the one it was given to`() = world {
        e.playback(Player.STATE_READY)
        give("iPhone")
        others = listOf(tv)
        quiet = true
        e.notHere()
        assertNull(screen)
        assertTrue(e.makesWay())
        e.dismiss()
        assertTrue(e.makesWay())
        others = emptyList()
        e.dismiss()
        assertFalse(e.makesWay())
    }

    @Test fun `keeps the question while the app is away`() = world {
        e.playback(Player.STATE_READY)
        give("iPhone")
        e.leave()
        assertEquals(1, left)
        assertFalse(e.refusal())
        e.enter()
        assertEquals(Kind.GONE, screen?.kind)
    }

    private companion object {
        const val LOADING = 400L
        const val KNOWN = 100L
    }
}
