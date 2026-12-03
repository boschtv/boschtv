package nl.boschtv.tv.data

import nl.boschtv.tv.data.db.EpisodeEntity

/**
 * The episodes of a series that are new: added in the last [days] days, and clearly after the series' first
 * episodes. A series the provider put up whole last week is not "new episodes"; a third season added
 * to it last week is.
 */
fun newEpisodes(episodes: List<EpisodeEntity>, nowSecs: Long = System.currentTimeMillis() / 1000, days: Int = 14): Set<String> {
    val dated = episodes.filter { it.addedTs > 0 }
    if (dated.isEmpty()) return emptySet()
    val first = dated.minOf { it.addedTs }
    return dated.filter { nowSecs - it.addedTs < days * 86_400L && it.addedTs - first > 2 * 86_400L }.map { it.id }.toSet()
}
