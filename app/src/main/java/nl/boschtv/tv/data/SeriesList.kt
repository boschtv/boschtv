package nl.boschtv.tv.data

import nl.boschtv.tv.data.db.ContentIds
import nl.boschtv.tv.data.db.ProgressEntity

/** A film series the app knows by itself: TMDB's number, its English name, and its films, oldest first. */
class KnownSeries(val id: Long, val name: String, val keys: List<String>)

/**
 * The film series with a tile of their own (assets/filmseries.txt), best known first. Which films belong together
 * has to be known before anything can be asked of TMDB: asking film by film for a whole catalog would take tens of
 * thousands of requests.
 */
object SeriesList {
    /** What the key of a film series' tile starts with; a title's starts with its kind. */
    const val KEY = "c:"

    /** The film series a tile's key stands for; null for a title. */
    fun idOf(key: String): Long? = if (key.startsWith(KEY)) key.substring(KEY.length).toLongOrNull() else null

    fun parse(text: String): List<KnownSeries> = text.lineSequence().filter { it.isNotBlank() && !it.startsWith("#") }.mapNotNull { l ->
        val p = l.trim().split('|')
        if (p.size < 3) null else KnownSeries(p[0].toLongOrNull() ?: return@mapNotNull null, p[1], p[2].split(',').map { "m:t$it" })
    }.toList()

    /** Those with at least [min] films in the catalog: [has] says which films it has. */
    fun inCatalog(all: List<KnownSeries>, has: Set<String>, min: Int = 2): List<KnownSeries> = all.filter { s -> s.keys.count { it in has } >= min }

    /**
     * TMDB's film series [id] with [keys] as the app shows it: with the films of our own list, which has together what
     * TMDB splits in two ("The Hunger Games" and "The Hunger Games Prequel"). Gives the number of the whole and its
     * films, oldest first; films only TMDB knows came out since, and go last.
     */
    fun whole(all: List<KnownSeries>, id: Long, keys: List<String>): Pair<Long, List<String>> {
        val ours = all.firstOrNull { it.id == id } ?: all.firstOrNull { s -> keys.any { it in s.keys } } ?: return id to keys
        return ours.id to (ours.keys + keys).distinct()
    }

    /** What TMDB puts behind the name of every film series; the page of one says it already. */
    private val SUFFIX = Regex("""[\s:–-]+(collection|collectie|filmreihe|colección|saga|koleksiyonu|\[seri])$""", RegexOption.IGNORE_CASE)

    /** TMDB's name of a film series without "Collection" behind it, in every language of the app. */
    fun shortName(name: String): String = name.replace(SUFFIX, "").ifEmpty { name }

    /**
     * The film of a series you are at, as its place in [keys]: the one being watched, else the first not seen yet,
     * else (all seen) the first again. [progress] is what the profile has of these films.
     */
    fun at(keys: List<String>, progress: List<ProgressEntity>): Int {
        val of = progress.associateBy { it.contentId }
        val mine = keys.map { of[ContentIds.movie(it)] }
        val half = mine.indexOfFirst { it != null && !it.finished && it.positionMs > 0 }
        return if (half >= 0) half else mine.indexOfFirst { it?.finished != true }.coerceAtLeast(0)
    }
}
