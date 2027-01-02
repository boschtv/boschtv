package nl.boschtv.tv.data

import nl.boschtv.tv.data.db.ContentIds
import nl.boschtv.tv.data.db.ProgressEntity

/** A film series the app knows by itself: TMDB's number, its English name, and its films, oldest first. */
class KnownSeries(val id: Long, val name: String, val keys: List<String>)

/** A film series in the row of all of them: how well it suits you, whether you are [busy] with it or saw it whole, and when each of its films came in (seconds). */
class SeriesPlace(val id: Long, val liked: Float, val busy: Boolean, val seen: Boolean, val added: List<Long>)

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

    /** How long a film series with a new film stands at the front, and how many of them at most. */
    private const val FRESH_S = 21 * 86_400L
    private const val FRESH = 3
    /** The best ones, which change places every day, and by how many: about a screen full. */
    private const val BEST = 20
    private const val TURN = 7

    /** Whether the provider got a film in [s] lately. One whose films all came in lately says nothing: a whole catalog is sometimes put in anew. */
    private fun fresh(s: SeriesPlace, now: Long) = s.added.any { it > now - FRESH_S } && s.added.any { it in 1..now - FRESH_S }

    /**
     * The order of the row with all film series on [day]: those you are in the middle of, those with a new film,
     * then the best by taste, which move on a screen full every day, the others, and last those you saw whole.
     */
    fun order(all: List<SeriesPlace>, day: Long, now: Long): List<Long> {
        val (seen, open) = all.sortedByDescending { it.liked }.partition { it.seen }
        val (busy, others) = open.partition { it.busy }
        val fresh = others.filter { fresh(it, now) }.sortedByDescending { it.added.max() }.take(FRESH)
        val rest = others - fresh.toSet()
        val best = rest.take(BEST)
        val turn = if (best.isEmpty()) 0 else (day * TURN).mod(best.size)
        return (busy + fresh + best.drop(turn) + best.take(turn) + rest.drop(BEST) + seen).map { it.id }
    }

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
