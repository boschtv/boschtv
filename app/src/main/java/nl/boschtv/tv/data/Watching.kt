package nl.boschtv.tv.data

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update

/**
 * Whether a film, series, channel or trailer is on screen. Background downloads (catalog, guide,
 * descriptions, posters) wait for it to end, so they never compete with the picture and sound for
 * the connection or the processor. A player counts from the moment it shows until it is left.
 */
object Watching {
    private val open = MutableStateFlow(0)

    val active: Boolean get() = open.value > 0

    fun started() = open.update { it + 1 }
    fun stopped() = open.update { (it - 1).coerceAtLeast(0) }

    /** Returns at once when nothing plays; otherwise when the last player is left. */
    suspend fun awaitIdle() { open.first { it == 0 } }

    /** Thrown inside an interruptible download the moment something starts playing. */
    class Started : RuntimeException("Something started playing")

    fun interruptIfActive() { if (active) throw Started() }
}
