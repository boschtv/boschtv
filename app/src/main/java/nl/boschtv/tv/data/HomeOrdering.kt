package nl.boschtv.tv.data

import nl.boschtv.tv.data.db.ProgressEntity
import nl.boschtv.tv.data.db.RecentChannelEntity
import nl.boschtv.tv.core.Genre
import nl.boschtv.tv.core.Mix

/** Recent viewing affinity, not time watched: the existing history stores last-played timestamps. */
data class HomeSignals(val live: Float = 0f, val movies: Float = 0f, val series: Float = 0f, val genres: Map<Long, Float> = emptyMap())

private const val HOME_DAY = 86_400_000L

/**
 * One vote per viewing day and category prevents zapping and a long episode list dominating Home.
 * Unplayed next episodes are queued at position zero and must not count as viewing.
 */
fun deriveHomeSignals(progress: List<ProgressEntity>, recent: List<RecentChannelEntity>, now: Long): HomeSignals {
    fun affinity(times: List<Long>): Float = times.asSequence()
        .filter { it > 0 && it <= now && now - it < 28 * HOME_DAY }
        .groupBy { it / HOME_DAY }.values
        .sumOf { day -> 1.0 / (1.0 + (now - day.max()).toDouble() / (7 * HOME_DAY)) }.toFloat()
    val watched = progress.filter { it.positionMs >= 60_000 }
    return HomeSignals(
        live = affinity(recent.map { it.watchedAt }),
        movies = affinity(watched.filterNot { it.isEpisode }.map { it.updatedAt }),
        series = affinity(watched.filter { it.isEpisode }.map { it.updatedAt }),
    )
}

/**
 * Stable for a given history snapshot. Callers freeze that snapshot for a Home visit so
 * playback updates or asynchronous row refreshes cannot move the remote's focused row underneath it.
 * Returns only supplied keys, each once. Continue Watching and Top lists stay near the front; an
 * explicit Live-first preference puts its first two shortcuts before them. Recommender's
 * popularity/taste order remains the fallback: date/profile alone never promote
 * an unwatched genre. Only genres backed by positive viewing/ratings evidence may move above it.
 */
@Suppress("UNUSED_PARAMETER") // Keep the Home snapshot API; date/profile alone are not recommendation evidence.
fun orderHomeRows(
    rows: List<HomeRow>, liveKeys: List<String>, mode: String, profileId: Long, day: Long,
    signals: HomeSignals = HomeSignals(),
): List<String> {
    val vod = rows.distinctBy { it.id }
    val live = liveKeys.distinct().filterNot { key -> vod.any { it.id == key } }
    val pinned = vod.filter { it.id == "continue" } + vod.filter { it.id != "continue" && it.style == RowStyle.TOP }
    val pinnedKeys = pinned.map { it.id }
    val discoveries = vod.filterNot { it.id in pinnedKeys }
    if (mode == "live") return live.take(2) + pinnedKeys + live.drop(2) + discoveries.map { it.id }
    if (mode == "movies") {
        // Movie-first should feature movies, not bury Live behind the entire genre catalogue.
        val featured = if (pinned.any { it.style == RowStyle.TOP }) emptyList() else discoveries.take(2)
        return pinnedKeys + featured.map { it.id } + live + discoveries.drop(featured.size).map { it.id }
    }

    fun supportedGenre(row: HomeRow): Float {
        val mask = when {
            row.id.startsWith("genre-") -> Genre.entries.firstOrNull { it.name == row.id.removePrefix("genre-") }?.bit
            row.id.startsWith("mix-") -> Mix.entries.firstOrNull { it.name == row.id.removePrefix("mix-") }?.bits
            else -> null
        } ?: return 0f
        val strengths = Genre.of(mask).map { signals.genres[it.bit] ?: 0f }
        // A mix needs evidence for both genres, not just a common incidental genre on its cards.
        return strengths.minOrNull()?.takeIf { it >= .3f } ?: 0f
    }
    val result = ArrayList(pinnedKeys)
    val promoted = discoveries.filter { supportedGenre(it) > 0f }.sortedByDescending(::supportedGenre)
    val orderedVod = promoted + discoveries.filterNot { it in promoted }
    val vodAffinity = signals.movies + signals.series
    val liveFirst = signals.live > 0f && signals.live > vodAffinity
    // Live-heavy profiles see the guide sooner; VOD-heavy profiles retain more discoveries between
    // Live rows. Unknown history gets a modest blend, keeping the existing VOD ranking intact.
    val stride = when {
        liveFirst -> 1
        vodAffinity > signals.live && vodAffinity > 0f -> 4
        else -> 2
    }
    var liveIndex = 0
    if (liveFirst && live.isNotEmpty()) result += live[liveIndex++]
    orderedVod.forEachIndexed { index, row ->
        result += row.id
        if ((index + 1) % stride == 0 && liveIndex < live.size) result += live[liveIndex++]
    }
    result += live.drop(liveIndex)
    return result
}
