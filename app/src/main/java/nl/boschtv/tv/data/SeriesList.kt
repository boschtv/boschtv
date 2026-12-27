package nl.boschtv.tv.data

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
}
