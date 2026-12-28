package nl.boschtv.tv.data

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import nl.boschtv.tv.data.db.EpisodeEntity

/**
 * Episode photos of the provider that turn out not to load: only the tile that draws one finds out. It shows the
 * series' picture at once, and TMDB's photo of the episode as soon as that is found, which is kept in the library.
 * [complete] fills in an episode without a photo ([Trends.completeEpisodes]); a whole season is one request there,
 * so the tiles of a row are asked for together.
 */
class EpisodePhotos(
    private val scope: CoroutineScope,
    private val complete: suspend (List<EpisodeEntity>) -> List<EpisodeEntity>,
    private val store: suspend (List<EpisodeEntity>) -> Unit,
    private val waitMs: Long = 300,
) {
    private val _instead = MutableStateFlow<Map<String, String?>>(emptyMap())
    /** For every link that did not load this session: the photo to show instead, null while (or when) there is none. */
    val instead: StateFlow<Map<String, String?>> = _instead
    private val waiting = ArrayList<EpisodeEntity>()
    private var job: Job? = null

    /** [e]'s photo did not load. */
    fun missing(e: EpisodeEntity) {
        val url = e.image?.ifBlank { null } ?: return
        synchronized(waiting) {
            if (url in _instead.value) return
            _instead.update { it + (url to null) }
            waiting += e
            if (job == null) job = scope.launch { findAll() }
        }
    }

    /** [eps] as the provider lists them, without the photos known not to load. */
    fun without(eps: List<EpisodeEntity>): List<EpisodeEntity> {
        val gone = _instead.value
        return if (gone.isEmpty()) eps else eps.map { if (it.image in gone) it.copy(image = null) else it }
    }

    private suspend fun findAll() {
        while (true) {
            delay(waitMs)
            val batch = synchronized(waiting) {
                if (waiting.isEmpty()) { job = null; return }
                waiting.toList().also { waiting.clear() }
            }
            batch.groupBy { it.titleKey }.values.forEach { eps ->
                runCatching {
                    val old = eps.associate { it.id to it.image!! }
                    val found = complete(eps.map { it.copy(image = null) }).filter { !it.image.isNullOrBlank() }
                    if (found.isEmpty()) return@runCatching
                    _instead.update { it + found.associate { e -> old.getValue(e.id) to e.image } }
                    store(found)
                }
            }
        }
    }

    companion object {
        /** The photo to show for [e], given what is known in [instead]; null = none. */
        fun of(e: EpisodeEntity, instead: Map<String, String?>): String? {
            val url = e.image?.ifBlank { null } ?: return null
            return if (url in instead) instead[url] else url
        }
    }
}
