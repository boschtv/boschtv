package nl.boschtv.tv.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import nl.boschtv.tv.core.Titles
import nl.boschtv.tv.data.db.Airing
import nl.boschtv.tv.data.db.KIND_MOVIE
import nl.boschtv.tv.data.sport.FightNight
import java.util.concurrent.ConcurrentHashMap

/**
 * Posters and ratings for the films on TV, so the Live TV page can show them as the film pages do. Your
 * own library first (then "Watch now" is possible as well), else TMDB by title and year. Kept for as long
 * as the app runs; the guide's own picture stays the wide one. Fight nights (UFC, boxing) are looked up too,
 * by their own rules: see [FightNight].
 */
class LiveArt(private val catalog: Catalog, private val trends: Trends) {
    data class Art(val poster: String?, val backdrop: String?, val rating: Double, val plot: String?, val libraryKey: String?)

    private val known = ConcurrentHashMap<String, Art>()
    /** Goes up when a batch of look-ups found something: the page builds its rows again. */
    val version = MutableStateFlow(0)

    /** A fight night with its day: "UFC Fight Night" is another one each week. */
    private fun keyOf(a: Airing) = Titles.fold(a.title) + "|" + (if (FightNight.isOne(a)) "d" + a.start / 86_400_000L else a.year ?: "")

    /** What is known for this film now, without asking anyone. */
    fun of(a: Airing): Art? = known[keyOf(a)]?.takeIf { it !== NONE }

    /** The official picture of a fight night; null for any other programme. */
    fun fight(a: Airing?): String? = a?.takeIf(FightNight::isOne)?.let(::of)?.backdrop

    /** Looks up the films not asked about yet, a few at a time. */
    suspend fun fetch(films: List<Airing>) = withContext(Dispatchers.IO) {
        val todo = films.filter { !known.containsKey(keyOf(it)) }.distinctBy(::keyOf).take(120)
        if (todo.isEmpty()) return@withContext
        val gate = Semaphore(6)
        val found = coroutineScope {
            todo.map { a -> async { gate.withPermit { look(a)?.also { known[keyOf(a)] = it } } } }.awaitAll()
        }
        if (found.any { it != null && it !== NONE }) version.value++
    }

    private suspend fun look(a: Airing): Art? {
        if (FightNight.isOne(a)) return runCatching { trends.fightOnTv(a.title, a.start) }.getOrNull()
        val mine = runCatching { catalog.search(a.title, 8) }.getOrDefault(emptyList()).firstOrNull { c ->
            c.kind == KIND_MOVIE && Titles.sameTitle(a.title, listOf(c.title)) && (a.year == null || c.year == null || kotlin.math.abs(a.year - c.year) <= 1)
        }
        if (mine != null) return Art(mine.poster, mine.backdrop, mine.rating, mine.plot, mine.key)
        return runCatching { trends.filmOnTv(a.title, a.year) }.getOrNull()
    }

    companion object {
        /** Asked, and nobody knows this film: not asked again. */
        val NONE = Art(null, null, 0.0, null, null)
    }
}
