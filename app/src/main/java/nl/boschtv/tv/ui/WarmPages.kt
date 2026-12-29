package nl.boschtv.tv.ui

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import nl.boschtv.tv.AppContainer
import nl.boschtv.tv.core.Service
import nl.boschtv.tv.data.db.KIND_MOVIE
import nl.boschtv.tv.data.db.KIND_SERIES
import nl.boschtv.tv.data.Watching

/**
 * Makes the pages that were not opened yet ready in the background, once the page in front has its rows: Live TV,
 * Films, Series and every streaming service. Opened for the first time they showed nothing until all their rows
 * were worked out, which takes a TV seconds with a large catalogue. One page at a time, never while something
 * plays, and out of the way as soon as a page in front needs its rows.
 */
object WarmPages {
    private var job: Job? = null

    /** Called from the main thread, as is [pause]. */
    fun start(c: AppContainer, kids: Boolean) {
        job?.cancel()
        job = c.scope.launch {
            suspend fun turn() { delay(GAP_MS); Watching.awaitIdle() }
            delay(AFTER_MS)
            val profile = c.profiles.id()
            turn()
            // Not waited for: it is mostly waiting for the scoreboards.
            launch { quietly { warmSport(c) } }
            quietly { warmLiveTv(c) }
            val pages = listOf<Pair<Int?, Service?>>(KIND_MOVIE to null, KIND_SERIES to null) + c.catalog.services().map { null to it }
            for ((kind, service) in pages) {
                val name = pageName(c, profile, kind, service, kids)
                if (c.homeCache.kept(name, KEEP_MS)) continue
                turn()
                quietly {
                    val rows = c.recommender.home(kind, service?.bit ?: 0L, kids)
                    if (rows.isNotEmpty()) c.homeCache.save(name, rows)
                }
            }
        }
    }

    fun pause() { job?.cancel() }

    /** One page that cannot be made does not keep the others from being made. */
    private suspend fun quietly(make: suspend () -> Unit) {
        try { make() } catch (e: CancellationException) { throw e } catch (_: Exception) { }
    }

    /** After the page in front is there: its pictures come first. */
    private const val AFTER_MS = 3_000L
    private const val GAP_MS = 500L
    /** Older than this, a page is made again: what is new or popular has changed. */
    private const val KEEP_MS = 20 * 3600_000L
}
