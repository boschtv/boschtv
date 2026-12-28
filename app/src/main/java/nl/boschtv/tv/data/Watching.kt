package nl.boschtv.tv.data

import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update

/**
 * Whether a film, series, channel or trailer is on screen. Background downloads (catalog, guide,
 * descriptions, posters) wait for it to end, so they never compete with the picture and sound for
 * the connection or the processor. A player counts from the moment it shows until it is left.
 */
object Watching {
    private val open = MutableStateFlow(0)

    val active: Boolean get() = open.value > 0

    /** Each time the last player is left. */
    val left: Flow<Unit> = open.drop(1).filter { it == 0 }.map { }

    fun started() = open.update { it + 1 }
    fun stopped() = open.update { (it - 1).coerceAtLeast(0) }

    /** Returns at once when nothing plays; otherwise when the last player is left. */
    suspend fun awaitIdle() { open.first { it == 0 } }

    /** Thrown inside an interruptible download the moment something starts playing. */
    class Started : RuntimeException("Something started playing")

    fun interruptIfActive() { if (active) throw Started() }

    /** When the app last came to the screen (device clock since boot); 0 = not since it started. */
    @Volatile var openedAt = 0L
        private set

    fun opened() { openedAt = android.os.SystemClock.elapsedRealtime() }

    /** Opened less than [START_GRACE_MS] ago: most likely something is about to be chosen. */
    fun justOpened(now: Long = android.os.SystemClock.elapsedRealtime()) = openedAt != 0L && now - openedAt < START_GRACE_MS

    const val START_GRACE_MS = 60_000L
}

/** What a background update should do with the catalog now. */
enum class CatalogUpdate {
    /** Fresh enough: leave it. */
    NOT_DUE,
    /** Due, but something plays or the app just opened: try again a little later. */
    LATER,
    /** Due: update now, and stop if something starts playing. */
    NOW,
    /** Days old: update now even while something plays (slowly, in the background). */
    NOW_ANYWAY,
}

const val CATALOG_DUE_MS = 6 * 3600_000L
const val CATALOG_OVERDUE_MS = 3 * 24 * 3600_000L

/**
 * The one rule for when the catalog is updated in the background, by the app on start and by the
 * background job alike. [ageMs]: since the last complete update. [reformat]: the app reads provider names
 * differently than when the catalog was made. [unfinished]: the last update was cut off.
 */
fun catalogUpdate(ageMs: Long, reformat: Boolean, unfinished: Boolean, watching: Boolean, justOpened: Boolean): CatalogUpdate = when {
    ageMs < CATALOG_DUE_MS && !reformat && !unfinished -> CatalogUpdate.NOT_DUE
    ageMs >= CATALOG_OVERDUE_MS -> CatalogUpdate.NOW_ANYWAY
    watching || justOpened -> CatalogUpdate.LATER
    else -> CatalogUpdate.NOW
}
