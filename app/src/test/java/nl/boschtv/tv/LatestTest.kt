package nl.boschtv.tv

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull
import nl.boschtv.tv.data.Latest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LatestTest {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    @Test fun `a page that stops waiting does not end the lookup`() = runBlocking {
        val gate = CompletableDeferred<Unit>()
        var asked = 0
        val latest = Latest(scope, 60_000, 10_000, "") { asked++; gate.await(); "darts" }
        assertNull(withTimeoutOrNull(50) { latest.get(0) })
        assertEquals("", latest.known)
        val player = async { latest.get(1_000) }
        gate.complete(Unit)
        assertEquals("darts", player.await())
        assertEquals("darts", latest.get(59_000))
        assertEquals(1, asked)
    }

    @Test fun `the last answer is there while a new one is looked up`() = runBlocking {
        val gate = CompletableDeferred<Unit>()
        val latest = Latest(scope, 60_000, 10_000, "") { now -> if (now > 0) gate.await(); "at $now" }
        latest.get(0)
        val next = async { latest.get(61_000) }
        assertEquals("at 0", latest.known)
        gate.complete(Unit)
        assertEquals("at 61000", next.await())
    }

    @Test fun `a failed lookup keeps the last answer and is tried again soon`() = runBlocking {
        var fail = true
        val latest = Latest(scope, 60_000, 10_000, "none") { now -> if (fail) error("down") else "at $now" }
        assertEquals("none", latest.get(0))
        assertFalse(latest.settled)
        fail = false
        assertEquals("none", latest.get(9_000))
        assertEquals("at 10000", latest.get(10_000))
        assertTrue(latest.settled)
        fail = true
        assertEquals("at 10000", latest.get(70_000))
    }
}
