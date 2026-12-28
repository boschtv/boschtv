package nl.boschtv.tv.data.household

import nl.boschtv.tv.core.Titles
import nl.boschtv.tv.data.db.AppDatabase

/**
 * The same film or series can be known under another key at another provider ("m:t27205" at one that gives TMDB
 * numbers, "m:n:inception:2010" at one that does not). This finds the key this TV's catalog uses for it.
 */
data class KnownTitle(val key: String, val name: String, val search: String, val year: Int?)

/** The catalog, as far as this needs it. */
interface TitleLook {
    suspend fun byKeys(keys: Collection<String>): List<KnownTitle>

    /** By [KnownTitle.search]. */
    suspend fun byNames(names: Collection<String>): List<KnownTitle>
}

data class Named(val key: String, val name: String, val year: Int?, val tmdb: Long?)

private val BY_NUMBER = Regex("[ms]:t(\\d+)(:nl)?")
private val BY_NAME = Regex("[ms]:n:(.*):(\\d+)(?::nl)?")

/** "s:t1399:nl" → 1399; null for a key made of a name. */
fun tmdbOf(key: String): Long? = BY_NUMBER.matchEntire(key)?.groupValues?.get(1)?.toLongOrNull()

/** What a key says by itself, for a title this catalog does not have. */
fun namedByKey(key: String): Named {
    val m = BY_NAME.matchEntire(key)?.groupValues
    return Named(key, m?.get(1).orEmpty(), m?.get(2)?.toIntOrNull()?.takeIf { it != 0 }, tmdbOf(key))
}

private fun dubbed(key: String) = key.endsWith(":nl")

/** Remembers what it found until the catalog changes; [look] has to come before [of]. */
class Homes(private val titles: TitleLook) {
    private val homes = HashMap<Named, String>()
    private val found = HashMap<String, KnownTitle?>()

    /** The catalog changed: look again. */
    fun forget() {
        homes.clear()
        found.clear()
    }

    fun knows(item: Named): Boolean = item in homes

    /** The key [item] has here; its own when the catalog does not have it (or has two it could be). */
    fun of(item: Named): String = homes.getValue(item)

    /** The title of a key that came out of [of]; null when the catalog does not have it. */
    fun title(key: String): KnownTitle? = found[key]

    suspend fun look(items: Collection<Named>) {
        val new = items.filterTo(LinkedHashSet()) { it !in homes }
        titlesOf(new.flatMapTo(LinkedHashSet()) { listOfNotNull(it.key, byNumber(it)) })
        val left = new.filter { item ->
            val home = listOfNotNull(item.key, byNumber(item)).firstOrNull { found[it] != null } ?: item.key.takeIf { item.name.isEmpty() }
            if (home != null) homes[item] = home
            home == null
        }
        val named = titles.byNames(left.mapTo(LinkedHashSet()) { Titles.fold(it.name) }).groupBy { nameKey(it.key, it.search, it.year) }
        for (item in left) {
            val title = named[nameKey(item.key, Titles.fold(item.name), item.year)]?.singleOrNull()
            val tmdb = item.tmdb ?: tmdbOf(item.key)
            val other = title?.let { tmdbOf(it.key) }
            homes[item] = if (title == null || (tmdb != null && other != null && other != tmdb)) item.key else title.key.also { found[it] = title }
        }
    }

    private suspend fun titlesOf(keys: Set<String>) {
        val new = keys.filter { it !in found }
        val there = titles.byKeys(new).associateBy { it.key }
        for (k in new) found[k] = there[k]
    }

    private fun byNumber(item: Named): String? =
        (item.tmdb ?: tmdbOf(item.key))?.let { "${item.key[0]}:t$it${if (dubbed(item.key)) ":nl" else ""}" }
}

private data class NameKey(val kind: Char, val dubbed: Boolean, val search: String, val year: Int)

private fun nameKey(key: String, search: String, year: Int?) = NameKey(key[0], dubbed(key), search, year ?: 0)

/** The titles of the catalog in use. */
class CatalogTitles(private val db: AppDatabase) : TitleLook {
    // The database takes no more than 999 at once.
    override suspend fun byKeys(keys: Collection<String>) = keys.chunked(900).flatMap { db.catalog().namesOf(it) }
    override suspend fun byNames(names: Collection<String>) = names.chunked(900).flatMap { db.catalog().namedAs(it) }
}
