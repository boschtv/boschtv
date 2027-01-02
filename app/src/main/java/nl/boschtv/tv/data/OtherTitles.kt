package nl.boschtv.tv.data

import nl.boschtv.tv.core.Language
import nl.boschtv.tv.core.SearchText
import nl.boschtv.tv.core.Titles
import nl.boschtv.tv.data.db.KIND_MOVIE
import nl.boschtv.tv.data.db.KIND_SERIES
import nl.boschtv.tv.data.db.TitleCore
import java.io.BufferedWriter
import java.io.File
import java.util.zip.GZIPInputStream
import java.util.zip.GZIPOutputStream

/**
 * From here on [TitleCore.lang] is a language the viewer does not follow: a title found with "Search all
 * languages". It opens, plays and can be kept like any other, but no row, count or search of the app itself has it.
 */
const val OTHER_LANGUAGE = 90

/** What the provider lists in a language the viewer does not follow: no more than it takes to find and play it. */
data class OtherListing(
    val kind: Int, val id: Long, val name: String, val year: Int? = null, val language: Language? = null,
    val tmdb: String? = null, val container: String? = null, val quality: String? = null, val poster: String? = null,
) {
    val fold: String get() = Titles.fold(name)
}

/** One title among them: all its listings, the one that plays first in front. */
class OtherTitle(val key: String, val listings: List<OtherListing>) {
    /** The languages it is there in; those too broad to be one ("Asia") are not named. */
    val languages: List<Language> get() = listings.mapNotNull { l -> l.language?.takeIf { it.selectable } }.distinct()

    /** As it is stored once it has been found, each language a version of its own. */
    fun core(gen: Long): TitleCore {
        val spoken = languages
        val all = listings.map { l ->
            val at = spoken.indexOf(l.language)
            Listing(l.id, if (at < 0) Language.ENGLISH else l.language!!, at >= 0, l.quality, lang = OTHER_LANGUAGE + at.coerceAtLeast(0), container = l.container)
        }
        val first = listings.first()
        val main = all.first()
        val lines = if (first.kind == KIND_MOVIE) filmAlts(main, all.drop(1), MAX_COPIES) else seriesAlts(main, all.drop(1), MAX_COPIES)
        // The provider does not say what it is in, and nor do we.
        val alts = if (main.labelled) lines else listOf("${main.id};;$MAIN;other") + lines
        return TitleCore(
            key = key, kind = first.kind, sourceId = first.id, name = first.name, search = first.fold, year = first.year,
            poster = listings.firstNotNullOfOrNull { it.poster }, container = first.container, addedTs = 0, rating = 0.0, lang = OTHER_LANGUAGE,
            pGenres = 0, services = 0, flags = 0, topRank = 0, alts = alts.takeIf { it.isNotEmpty() }?.joinToString("\n"), pPlot = null, pBackdrop = null, gen = gen,
        ).let { it.copy(coreHash = it.fingerprint()) }
    }

    companion object {
        /**
         * [found] by title, under the keys the catalog uses. A listing without a TMDB number goes with the one of
         * that name and year that has it. English first, then as the provider has them; a plain file before a 4K one.
         */
        fun of(found: List<OtherListing>): List<OtherTitle> {
            fun named(l: OtherListing) = "${l.kind}|${l.fold}|${l.year ?: 0}"
            fun prefix(l: OtherListing) = if (l.kind == KIND_MOVIE) "m" else "s"
            val numbers = found.filter { it.tmdb != null }.groupBy(::named) { it.tmdb!! }.mapValues { it.value.distinct().singleOrNull() }
            return found.groupBy { l -> (l.tmdb ?: numbers[named(l)])?.let { "${prefix(l)}:t$it" } ?: "${prefix(l)}:n:${l.fold}:${l.year ?: 0}" }.map { (key, all) ->
                val order = all.mapNotNull { it.language }.distinct().sortedBy { if (it == Language.ENGLISH) 0 else if (it.selectable) 1 else 2 }
                OtherTitle(key, all.distinctBy { it.id }.sortedWith(compareBy({ order.indexOf(it.language).let { at -> if (at < 0) order.size else at } }, { it.quality != null })))
            }
        }
    }
}

/**
 * Everything the provider has in the languages the viewer does not follow, in a file of its own for films and one
 * for series. Too many to keep in the catalog (often several times what is in it), and only read for a search the
 * viewer asked for, so they are packed: some 50 bytes each.
 */
class OtherTitles(private val dir: File, private val subscription: Int) {
    private fun file(kind: Int) = File(dir, "other-$subscription-$kind.gz")

    /** Takes the place of what there was with [commit]; without it that stays. */
    inner class Writer(private val kind: Int) {
        private val fresh = File(dir, "other-$subscription-$kind.new")
        private val out: BufferedWriter
        init { dir.mkdirs(); out = GZIPOutputStream(fresh.outputStream().buffered(), 16 * 1024).bufferedWriter() }
        fun add(l: OtherListing) { out.write(line(l)); out.write("\n") }
        fun commit() { out.close(); fresh.renameTo(file(kind)) }
        fun drop() { runCatching { out.close() }; fresh.delete() }
    }

    private fun read(kinds: List<Int>, take: (String) -> Boolean): List<OtherListing> {
        val found = ArrayList<OtherListing>()
        for (kind in kinds) {
            val file = file(kind).takeIf { it.exists() } ?: continue
            // A file that cannot be read is written again with the next update.
            runCatching {
                GZIPInputStream(file.inputStream().buffered(), 32 * 1024).bufferedReader().useLines { lines ->
                    for (l in lines) if (take(l)) { listing(kind, l)?.let { found += it }; if (found.size >= MOST) break }
                }
            }
        }
        return found
    }

    /** What [w] finds by name, kind and year: names that begin with it first, then the newest. */
    fun search(w: Wanted): List<OtherTitle> {
        if (!w.typed) return emptyList()
        val typed = Titles.fold(w.text)
        val words = w.words
        val found = read(listOfNotNull(w.kind).ifEmpty { listOf(KIND_MOVIE, KIND_SERIES) }) { l ->
            if (w.named) SearchText.all(words, SearchText.fold(name(l))) else typed in folded(l)
        }.filter { l -> w.years.isEmpty() || w.years.any { y -> l.year != null && l.year in y.from..y.to } }
        return OtherTitle.of(found).sortedWith(compareBy({ !it.listings.first().fold.startsWith(typed) }, { -(it.listings.first().year ?: 0) }))
    }

    /** The titles under [keys], as the provider has them now; [names]: their name and year ("dune|2021"). */
    fun of(kind: Int, keys: Set<String>, names: Set<String>): List<OtherTitle> {
        if (keys.isEmpty()) return emptyList()
        val numbers = keys.mapNotNullTo(HashSet()) { k -> k.drop(2).takeIf { it.startsWith("t") }?.drop(1) }
        return OtherTitle.of(read(listOf(kind)) { l ->
            val p = l.split('\t')
            p.size == 9 && (p[5] in numbers || "${folded(l)}|${p[4].ifEmpty { "0" }}" in names)
        }).filter { it.key in keys }
    }

    fun clear() { dir.listFiles { f -> f.name.startsWith("other-$subscription-") }?.forEach { it.delete() } }

    companion object {
        /** More than this is no search result any more. */
        private const val MOST = 4000
        private const val TMDB = "https://image.tmdb.org/t/p/"
        private val breaks = Regex("""[\t\r\n]+""")

        /** The name as it is searched goes in only where it is not simply the name in small letters. */
        internal fun line(l: OtherListing): String {
            val name = l.name.replace(breaks, " ")
            return listOf(
                l.fold.takeIf { it != name.lowercase() }, l.id, l.language?.name, l.container, l.year, l.tmdb, l.quality,
                l.poster?.replace(breaks, "")?.let { if (it.startsWith(TMDB)) "~" + it.drop(TMDB.length) else it }, name,
            ).joinToString("\t") { it?.toString().orEmpty() }
        }

        internal fun listing(kind: Int, line: String): OtherListing? {
            val p = line.split('\t').takeIf { it.size == 9 } ?: return null
            fun at(i: Int) = p[i].ifEmpty { null }
            return OtherListing(
                kind, p[1].toLongOrNull() ?: return null, p[8], at(4)?.toIntOrNull(), at(2)?.let { n -> Language.entries.find { it.name == n } }, at(5), at(3), at(6),
                at(7)?.let { if (it.startsWith("~")) TMDB + it.drop(1) else it },
            )
        }

        private fun name(line: String) = line.substring(line.lastIndexOf('\t') + 1)
        private fun folded(line: String): String = line.substringBefore('\t').ifEmpty { name(line).lowercase() }
    }
}
