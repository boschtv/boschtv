package nl.boschtv.tv.data

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import nl.boschtv.tv.data.db.AppDatabase
import nl.boschtv.tv.data.db.KIND_MOVIE

/**
 * Fills in what the big area above the rows shows (description, picture, genres) just before it is
 * needed, instead of for the whole catalog in advance: the tile you rest on, then the next few in its
 * row. Only titles that lack something are asked about, one request at a time, and nothing is asked
 * while focus keeps moving. What is found is stored, so every title is asked about once.
 */
class Prefetch(
    scope: CoroutineScope,
    private val db: AppDatabase,
    private val catalog: Catalog,
    private val trends: Trends,
) {
    private val wanted = MutableStateFlow<List<String>>(emptyList())
    private val _filled = MutableStateFlow<Map<String, Card>>(emptyMap())
    /** Tiles completed since their row was built, by key: shown instead of the row's own copy. */
    val filled: StateFlow<Map<String, Card>> = _filled

    /** [keys]: the selected tile first, then the ones after it. Replaces what was wanted before. */
    fun want(keys: List<String>) { wanted.value = keys }

    init {
        scope.launch(Dispatchers.IO) {
            wanted.collectLatest { keys ->
                delay(350)   // still moving through the row: nothing yet
                for (key in keys) {
                    if (runCatching { fill(key) }.getOrDefault(false)) {
                        val card = catalog.title(key)?.toCard() ?: continue
                        _filled.update { (if (it.size > 300) emptyMap() else it) + (key to card) }
                    }
                }
            }
        }
    }

    /** True when something new was stored for [key]. */
    private suspend fun fill(key: String): Boolean {
        val t = db.catalog().title(key) ?: return false
        var changed = trends.lookUpOne(key)
        // A film whose description or picture TMDB could not give: the provider's own page, once.
        val now = if (changed) db.catalog().title(key) ?: t else t
        val noPlot = (now.lPlot ?: now.dPlot ?: now.pPlot) == null
        if (now.kind == KIND_MOVIE && now.enriched == 0 && (noPlot || now.backdrop() == null)) {
            if (runCatching { catalog.fetchMovie(now) }.isSuccess) changed = true
        }
        return changed
    }
}
