package nl.boschtv.tv.data

import nl.boschtv.tv.data.db.ContentIds
import nl.boschtv.tv.data.db.EpisodeEntity
import nl.boschtv.tv.data.db.ProgressEntity

/**
 * The seasons of one series to tick off without playing them, or all of it at once. Switched on by mistake, switching it
 * off brings back how it was when this was opened ([before]), half-watched episodes included.
 */
class WatchedSeasons internal constructor(private val library: Library, private val episodes: List<EpisodeEntity>, private val before: List<ProgressEntity>) {
    val seasons: List<Int> = episodes.map { it.season }.distinct().sorted()

    /** The episodes of [season]; null: of all seasons. */
    fun of(season: Int?): List<EpisodeEntity> = if (season == null) episodes else episodes.filter { it.season == season }

    /** How many episodes of [season] are seen, by the [rows] there are now. */
    fun seen(season: Int?, rows: Collection<ProgressEntity> = before): Int {
        val done = rows.filter { it.finished }.mapTo(HashSet()) { it.contentId }
        return of(season).count { ContentIds.of(it) in done }
    }

    suspend fun set(season: Int?, on: Boolean) {
        val eps = of(season)
        val wasOn = seen(season) == eps.size
        when {
            on != wasOn && on -> library.markWatched(eps)
            on != wasOn -> library.markNotWatched(eps)
            else -> library.putBack(eps, before)
        }
    }
}
