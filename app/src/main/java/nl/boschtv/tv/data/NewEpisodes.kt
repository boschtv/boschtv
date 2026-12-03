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

/** The season that came in whole among [fresh] (a new season, not a few more episodes of one), or null. */
fun newSeason(episodes: List<EpisodeEntity>, fresh: Set<String>): Int? =
    episodes.groupBy { it.season }.filter { (_, eps) -> eps.all { it.id in fresh } }.keys.maxOrNull()

/**
 * Series with something new in, as far as their episode lists are known here (a series is looked at when
 * opened, and the ones you watch every hour): for the label on their tile at home.
 */
object WhatsNew {
    @Volatile var seasons: Set<String> = emptySet(); private set
    @Volatile var episodes: Set<String> = emptySet(); private set

    fun update(byTitle: Map<String, List<EpisodeEntity>>) {
        val s = HashSet<String>(); val e = HashSet<String>()
        for ((key, eps) in byTitle) {
            val fresh = newEpisodes(eps)
            if (fresh.isEmpty()) continue
            if (newSeason(eps, fresh) != null) s += key else e += key
        }
        seasons = s; episodes = e
    }
}
