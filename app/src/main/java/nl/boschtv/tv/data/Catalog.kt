package nl.boschtv.tv.data

import nl.boschtv.tv.R
import nl.boschtv.tv.ui.Texts
import androidx.compose.runtime.Immutable
import androidx.room.withTransaction
import androidx.sqlite.db.SimpleSQLiteQuery
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.withContext
import nl.boschtv.tv.core.EpisodeCopy
import kotlinx.coroutines.sync.withLock
import nl.boschtv.tv.core.FileInfo
import nl.boschtv.tv.core.Genre
import nl.boschtv.tv.core.JsonObj
import nl.boschtv.tv.core.Language
import nl.boschtv.tv.core.SearchText
import nl.boschtv.tv.core.Service
import nl.boschtv.tv.core.Titles
import nl.boschtv.tv.core.asObj
import nl.boschtv.tv.data.db.AppDatabase
import nl.boschtv.tv.data.db.EpisodeEntity
import nl.boschtv.tv.data.db.KIND_MOVIE
import nl.boschtv.tv.data.db.ROW_COLUMNS
import nl.boschtv.tv.data.db.Tally
import nl.boschtv.tv.data.db.TitleEntity
import nl.boschtv.tv.data.db.TitleRow
import nl.boschtv.tv.data.xtream.XtreamClient

/** One tile. Everything a row, grid or the hero needs is in here, so focusing a tile never hits the network. */
@Immutable
data class Card(
    val key: String, val kind: Int, val title: String, val year: Int?, val poster: String?, val backdrop: String?,
    val rating: Double, val genres: Long, val services: Long, val flags: Int, val lang: Int, val addedTs: Long,
    val plot: String?, val progress: Float? = null, val label: String? = null, val wideImage: String? = null,
    /** TMDB's title logo, shown instead of the name in text at the top of the screen; "" = none, null = not known yet. */
    val logo: String? = null,
    /** TMDB's backdrop with the title in it, for a wide tile; "" = none, null = not known yet. */
    val keyArt: String? = null,
    /** A second backdrop without text, so a wide tile does not show the same picture as the big one above. */
    val altBackdrop: String? = null,
    /** An episode you cannot watch yet: its tile says so, and OK on it tells when it comes. */
    val soon: Soon? = null,
) {
    /**
     * The word on the tile, if there is something new: a new season or new episodes of a series you know,
     * else NEW for a title that just came in.
     */
    val newBadge: String? get() = when {
        kind == nl.boschtv.tv.data.db.KIND_SERIES && key in WhatsNew.seasons -> nl.boschtv.tv.ui.Texts.get(nl.boschtv.tv.R.string.new_season).uppercase()
        kind == nl.boschtv.tv.data.db.KIND_SERIES && key in WhatsNew.episodes -> nl.boschtv.tv.ui.Texts.get(nl.boschtv.tv.R.string.new_episodes).uppercase()
        isNew -> nl.boschtv.tv.ui.Texts.get(nl.boschtv.tv.R.string.label_new)
        else -> null
    }
    val isNew get() = addedTs > 0 && System.currentTimeMillis() / 1000 - addedTs < 10 * 86400 &&
        (year == null || year >= java.time.Year.now().value - 1)
}

fun TitleRow.toCard() = Card(key, kind, name, year, poster, backdrop, rating, genres, services, flags, lang, addedTs, plot, logo = logo, keyArt = keyArt, altBackdrop = altBackdrop)
fun TitleEntity.toCard() = Card(
    key, kind, name, year, tPoster?.ifEmpty { null } ?: poster, backdrop(), rating, genres, services, flags, lang, addedTs, lPlot ?: dPlot ?: pPlot,
    logo = tLogo,
    keyArt = tCard,
    altBackdrop = tAlt,
)

/** The big picture: the provider's (from the title's own page, then its list), else TMDB's. */
/** TMDB's picture first (no text on it, voted best); the provider's only when TMDB has none. */
fun TitleEntity.backdrop(): String? = tBackdrop ?: dBackdrop ?: pBackdrop

/**
 * How long a film is, in seconds, as shown on its page. Providers sometimes give the length of a trailer
 * or a wrong number for a full film, so: what the player measured when it was played; else TMDB's running
 * time when the provider's is less than half of it; else the provider's; else TMDB's. 0 when nobody says.
 */
fun filmLength(providerSecs: Long, tmdbMinutes: Int?, playedMs: Long?): Long {
    val tmdb = (tmdbMinutes ?: 0) * 60L
    return when {
        playedMs != null && playedMs >= 60_000 -> playedMs / 1000
        tmdb > 0 && providerSecs < tmdb / 2 -> tmdb
        providerSecs > 0 -> providerSecs
        else -> tmdb
    }
}

enum class Sort { NEW, RATING, YEAR, AZ, TOP, /** What fits best with what was typed: names that begin with it first. */ MATCH }

/** Declarative catalog filter; the single place SQL for title lists is built. */
@Immutable
data class TitleQuery(
    val kind: Int? = null,
    val genresAll: Long = 0,
    val genresAny: Long = 0,
    val genresNone: Long = Genre.SPORT.bit or Genre.KIDS.bit,
    val services: Long = 0,
    val flags: Int = 0,
    val dutchOnly: Boolean = false,
    val dutchFirst: Boolean = true,
    val year: Int? = null,
    val minYear: Int? = null,
    val maxYear: Int? = null,
    /** Any of these. */
    val years: List<Years> = emptyList(),
    val minRating: Double = 0.0,
    val text: String? = null,
    /** A GLOB on the name as the provider wrote it, for text in another alphabet than A to Z ([SearchText.glob]). */
    val name: String? = null,
    val sort: Sort = Sort.NEW,
    val limit: Int = 30,
    val offset: Int = 0,
) {
    private fun where(args: MutableList<Any>): String {
        val w = ArrayList<String>()
        w += "lang < $OTHER_LANGUAGE"
        kind?.let { w += "kind = ?"; args += it }
        if (genresAll != 0L) { w += "(genres & ?) = ?"; args += genresAll; args += genresAll }
        if (genresAny != 0L) { w += "(genres & ?) != 0"; args += genresAny }
        // "Not sport" must not hide a title that is sport plus something else we asked for.
        val none = genresNone and (genresAll or genresAny).inv()
        if (none != 0L) { w += "(genres & ?) = 0"; args += none }
        if (services != 0L) { w += "(services & ?) != 0"; args += services }
        if (flags != 0) { w += "(flags & ?) != 0"; args += flags }
        if (dutchOnly) w += "lang = 0"
        year?.let { w += "year = ?"; args += it }
        minYear?.let { w += "year >= ?"; args += it }
        maxYear?.let { w += "year <= ?"; args += it }
        if (years.isNotEmpty()) { w += years.joinToString(" OR ", "(", ")") { "year BETWEEN ? AND ?" }; for (y in years) { args += y.from; args += y.to } }
        if (minRating > 0) { w += "rating >= ?"; args += minRating }
        if (sort == Sort.TOP) w += "topRank > 0"
        // A series TMDB has another name for than the provider is found by that too ([Trends.namesAt]).
        text?.let {
            w += "(search LIKE ? OR `key` IN (SELECT substr(listId, 7) FROM trending WHERE listId >= 'named:' AND listId < 'named;' AND titleKey LIKE ?))"
            args += "%$it%"; args += "%$it%"
        }
        name?.let { w += "name GLOB ?"; args += it }
        return if (w.isEmpty()) "" else " WHERE " + w.joinToString(" AND ")
    }

    fun select(): SimpleSQLiteQuery {
        val args = ArrayList<Any>()
        val lead = if (dutchFirst) "lang, " else ""
        val order = when {
            sort == Sort.MATCH -> if (text != null) "(search LIKE ?) DESC, lang, rating DESC" else "lang, rating DESC"
            sort == Sort.NEW -> "${lead}addedTs DESC"
            sort == Sort.RATING -> "${lead}rating DESC, addedTs DESC"
            sort == Sort.YEAR -> "year DESC, addedTs DESC"
            sort == Sort.AZ -> "search"
            else -> "topRank"
        }
        val sql = StringBuilder("SELECT $ROW_COLUMNS FROM titles").append(where(args)).append(" ORDER BY ").append(order)
        if (sort == Sort.MATCH && text != null) args += "$text%"
        sql.append(" LIMIT ? OFFSET ?"); args += limit; args += offset
        return SimpleSQLiteQuery(sql.toString(), args.toTypedArray())
    }

    fun count(): SimpleSQLiteQuery {
        val args = ArrayList<Any>()
        return SimpleSQLiteQuery("SELECT COUNT(*) FROM titles" + where(args), args.toTypedArray())
    }

    /** How many titles there are of each value of [column]. */
    fun tally(column: String): SimpleSQLiteQuery {
        val args = ArrayList<Any>()
        return SimpleSQLiteQuery("SELECT $column AS value, COUNT(*) AS n FROM titles${where(args)} GROUP BY $column", args.toTypedArray())
    }
}

/**
 * One file of a title. [desc]: for a [COPY], what it is ("en 4K", "multi", or empty: the same one elsewhere); for a
 * sharper version [SAME], or "multi" when the provider says it carries several languages.
 */
data class Version(val streamId: Long, val container: String?, val label: String, val desc: String? = null) {
    /**
     * What is heard in it, as far as the provider says: "dub:fa", "tr" or "en"; "original" for the film's own
     * sound, which a copy with subtitles in the picture has too; null for a copy it says nothing about.
     */
    val sound: String? get() = (if (label == COPY) desc.orEmpty().substringBefore(' ') else label).let {
        when {
            it == "original" || it.startsWith("sub:") -> "original"
            it.startsWith("dub") || Language.ofToken(it) != null -> it
            else -> null
        }
    }
}

/**
 * What is heard in the [playing] version. A sharper file in exactly the language of the title's own one sounds like
 * that, and so does a copy that is the same one elsewhere (see [Version.desc]).
 */
fun soundOf(all: List<Version>, playing: Int): String? {
    val v = all.getOrNull(playing) ?: return null
    val same = if (v.label == COPY) v.desc.isNullOrEmpty() || v.desc in SHARPER else v.label in SHARPER && v.desc == SAME
    return v.sound ?: if (same) all[0].sound else null
}

/** The language a dubbed version is spoken in ("fa"), or null when [sound] is no dub. A plain "dub" is a Dutch one. */
fun dubbedIn(sound: String?): String? = when {
    sound == null || !sound.startsWith("dub") -> null
    ':' in sound -> Language.ofToken(sound.substringAfter(':'))?.iso
    else -> Language.DUTCH.iso
}

/**
 * Label of a series' other listings among a title's versions; these are never offered as a choice. A series'
 * listing labelled with a quality ("4K") is: the same language, sharper, chosen with its own button.
 */
const val COPY = "copy"

/** Label of the line that says what a title's own file is watched in ("dub:fa"), when it is not simply the viewer's language. */
const val MAIN = "main"

/** Marks a film's sharper version from a listing in exactly its language: the same subtitles (see filmAlts in Sync). */
const val SAME = "same"

class Catalog(
    private val db: AppDatabase,
    private val client: XtreamClient,
    private val prefs: Prefs,
    /** What is known of the provider's files: resolution, codec, HDR, weight. */
    val files: FileInfos,
    private val others: OtherTitles,
) {
    /** Fills in what the provider left out of an episode list (name, picture, description); set by the app when it can. */
    var completeEpisodes: (suspend (List<EpisodeEntity>) -> List<EpisodeEntity>)? = null
    /** What a series is really called, judged by the titles of its episodes ([SeriesName]); set by the app when it can. */
    var realName: (suspend (TitleEntity, List<String>) -> SeriesName.Real?)? = null
    /** TMDB's names for series it knows by another one than the provider, by key; set by the app when it can. */
    var otherNames: (suspend (List<String>) -> Map<String, List<String>>)? = null
    /** Told when a series goes by its real name from now on ([realName]). */
    var onRenamed: ((key: String) -> Unit)? = null
    /** Goes up when a series has its real name and what belongs to it: results on screen are looked up again. */
    val renamed = MutableStateFlow(0)
    /** Told when the list of a series was read again and has episodes it did not have, whoever asked for it. */
    var newEpisodes: ((key: String, added: List<EpisodeEntity>) -> Unit)? = null

    private val dao get() = db.catalog()

    suspend fun isEmpty(): Boolean = withContext(Dispatchers.IO) { dao.titleCount() == 0 && db.channels().count() == 0 }

    suspend fun cards(q: TitleQuery): List<Card> = withContext(Dispatchers.IO) { dao.rows(q.select()).map { it.toCard() } }
    suspend fun count(q: TitleQuery): Int = withContext(Dispatchers.IO) { dao.count(q.count()) }
    suspend fun byKeys(keys: List<String>): Map<String, Card> = withContext(Dispatchers.IO) {
        keys.chunked(500).flatMap { dao.rowsByKeys(it) }.associate { it.key to it.toCard() }
    }
    /** [byKeys], without what was only found with "Search all languages": for the app's own rows. */
    suspend fun listed(keys: List<String>): Map<String, Card> = byKeys(keys).filterValues { it.lang < OTHER_LANGUAGE }
    suspend fun title(key: String): TitleEntity? = withContext(Dispatchers.IO) { dao.title(key) }

    /** The titles with [text] in their name, the best first. */
    suspend fun search(text: String, limit: Int = 60): List<Card> = Wanted(text).let { if (it.typed) find(it, limit) else emptyList() }

    /** What the search page shows for [w]. */
    suspend fun find(w: Wanted, limit: Int = 60, offset: Int = 0): List<Card> =
        if (w.named) named(w).drop(offset).take(limit) else withOtherNames(cards(w.query(limit, offset)), w.text)

    /** A series found by TMDB's name for it shows that one, with the provider's behind it: "Money Heist (Haus des Geldes)". */
    private suspend fun withOtherNames(found: List<Card>, text: String): List<Card> {
        val typed = Titles.fold(text)
        val odd = found.filter { it.kind != KIND_MOVIE && typed.isNotEmpty() && typed !in Titles.fold(it.title) }
        val names = (if (odd.isEmpty()) null else otherNames?.invoke(odd.map { it.key })) ?: return found
        return found.map { c ->
            val n = if (c in odd) names[c.key]?.firstOrNull { typed in Titles.fold(it) } else null
            if (n == null) c else c.copy(title = "$n (${c.title})")
        }
    }

    private val settled = java.util.Collections.synchronizedSet(HashSet<String>())

    /**
     * Reads the episodes of the series among [found] that TMDB has another name for, as those tell which name is
     * right ([realName]): without opening them first. The first few, and each once per session.
     */
    suspend fun settleNames(found: List<Card>) {
        val series = found.filter { it.kind != KIND_MOVIE && it.key !in settled }.take(20)
        val names = (if (series.isEmpty()) null else otherNames?.invoke(series.map { it.key })) ?: return
        for (c in series.filter { !names[it.key].isNullOrEmpty() }.take(3)) {
            detail(c.key)
            // Only now: typing on stops it halfway.
            settled += c.key
        }
    }

    /** A title in languages the viewer does not follow, and which. */
    class Elsewhere(val card: Card, val languages: List<Language>)

    /**
     * What [w] finds in the languages the viewer does not follow, without what the catalog has already. They are
     * stored as they are shown: a title opens, plays and is kept by its key.
     */
    suspend fun elsewhere(w: Wanted, limit: Int = 60): List<Elsewhere> = withContext(Dispatchers.IO) {
        val found = others.search(w).take(4 * limit)
        val here = found.map { it.key }.chunked(500).flatMap { dao.rowsByKeys(it) }.filter { it.lang < OTHER_LANGUAGE }.mapTo(HashSet()) { it.key }
        // In the catalog under a number that one of the two listings does not have.
        val alike = dao.namedHere(found.map { it.listings.first().fold }.distinct()).groupBy({ "${it.key[0]}|${it.search}|${it.year ?: 0}" }) { it.key }
        val new = found.filter { t ->
            val same = t.listings.first().let { alike["${t.key[0]}|${it.fold}|${it.year ?: 0}"] }.orEmpty()
            t.key !in here && same.none { ":n:" in it || ":n:" in t.key }
        }.take(limit)
        val stored = dao.fingerprints(new.map { it.key }).associate { it.key to it.coreHash }
        val fresh = new.map { it.core(System.currentTimeMillis()) }.filter { stored[it.key] != it.coreHash }
        if (fresh.isNotEmpty()) dao.upsertTitles(fresh)
        val cards = dao.rowsByKeys(new.map { it.key }).associate { it.key to it.toCard() }
        new.mapNotNull { t -> cards[t.key]?.let { Elsewhere(it, t.languages) } }
    }

    suspend fun total(w: Wanted): Int = if (w.named) named(w).size else count(w.query())

    private suspend fun named(w: Wanted): List<Card> {
        // The database finds more than was asked: what stays is what the rules of the language say.
        val found = cards(w.query(limit = 2000))
        return withContext(Dispatchers.Default) {
            val words = w.words
            val fits = found.map { it to SearchText.fold(it.title) }.filter { (_, name) -> SearchText.all(words, name) }
            (if (w.order == Sort.MATCH) fits.sortedBy { (_, name) -> !name.startsWith(words.first()) } else fits).map { it.first }
        }
    }

    /** How many titles there are of each value of a column, for the lines of a filter. */
    private suspend fun tally(w: Wanted, column: String, value: (Card) -> Long?): List<Tally> =
        if (w.named) named(w).groupingBy(value).eachCount().map { Tally(it.key, it.value) }
        else withContext(Dispatchers.IO) { dao.tally(w.query().tally(column)) }

    /** What each kind would show with the other choices as they are; null is both. */
    suspend fun kindCounts(w: Wanted): Map<Int?, Int> {
        val found = tally(w.without(Part.KIND), "kind") { it.kind.toLong() }
        return found.associate<Tally, Int?, Int> { it.value?.toInt() to it.n } + (null to found.sumOf { it.n })
    }

    /** The years with something in them, next to the other choices, and how much. */
    suspend fun yearCounts(w: Wanted, thisYear: Int): Map<Years, Int> {
        val found = tally(w.without(Part.YEARS), "year") { it.year?.toLong() }
        return Years.choices(thisYear).associateWith { y -> found.sumOf { t -> if (t.value != null && t.value in y.from..y.to) t.n else 0 } }.filterValues { it > 0 }
    }

    /** What would be left with each genre as well; one that is chosen already counts what there is now. */
    suspend fun genreCounts(w: Wanted): Map<Genre, Int> {
        val q = w.query()
        val found = if (w.named) tally(w, "genres") { it.genres }
            else withContext(Dispatchers.IO) { dao.tally(q.copy(genresNone = 0).tally("genres")) }
        return Genre.entries.associateWith { g ->
            // Sport and children's titles stay out, except for what asks for them.
            val hidden = q.genresNone and (q.genresAll or q.genresAny or g.bit).inv()
            found.sumOf { t -> val m = t.value ?: 0L; if (m and g.bit != 0L && m and hidden == 0L) t.n else 0 }
        }.filterValues { it > 0 }
    }

    /** Services that actually have content on this line, most titles first. */
    @Volatile private var serviceCache: List<Service>? = null
    @Volatile private var genreCache: FloatArray? = null
    fun invalidate() { serviceCache = null; genreCache = null }

    /** How much of this catalog each genre takes up ([genreBase]): what taste is measured against. */
    suspend fun genreShares(): FloatArray = genreCache ?: withContext(Dispatchers.IO) {
        genreBase(dao.genreMasks()).also { genreCache = it }
    }

    suspend fun services(): List<Service> = serviceCache ?: withContext(Dispatchers.IO) {
        val counts = IntArray(Service.entries.size)
        for (m in dao.serviceMasks()) for (s in Service.entries) if (m and s.bit != 0L) counts[s.ordinal]++
        Service.entries.filter { counts[it.ordinal] >= 12 }.also { serviceCache = it }
    }

    fun versions(t: TitleEntity): List<Version> = buildList {
        val main = alts(t).firstOrNull { it.label == MAIN }?.desc
        val sound = if (t.lang == 0) "original" else "en"
        // Several languages in it says nothing about what is heard first.
        add(if (main == "multi") Version(t.sourceId, t.container, sound, main) else Version(t.sourceId, t.container, main ?: sound))
        alts(t).filter { it.label != COPY && it.label != MAIN }.forEach(::add)
    }.distinctBy { it.streamId }   // a provider that lists the film in several categories under one id

    /**
     * The sharper versions of [t] in exactly the language of the one that plays, so with the same subtitles,
     * best first ("Dolby Vision", then "4K"). A series: the sharper listing offered as a choice. A film: a 4K
     * file from a listing made for its language; never a "MULTI" one or another language.
     */
    fun sharper(t: TitleEntity): List<Version> =
        (if (t.kind == KIND_MOVIE) alts(t).filter { it.label in SHARPER && it.desc == SAME } else versions(t).drop(1).filter { it.label in SHARPER })
            .sortedBy { SHARPER.indexOf(it.label) }

    /** Every file the provider has of [t]: the [versions] first, then its other copies; for the player's version list. */
    fun allVersions(t: TitleEntity): List<Version> = (versions(t) + alts(t).filter { it.label == COPY }).distinctBy { it.streamId }

    private fun alts(t: TitleEntity): List<Version> = t.alts?.lines().orEmpty().mapNotNull { line ->
        val p = line.split(';')
        val id = p.getOrNull(0)?.toLongOrNull() ?: return@mapNotNull null
        Version(id, p.getOrNull(1)?.ifBlank { null }, p.getOrNull(2) ?: "other", p.getOrNull(3))
    }

    /**
     * Every file the provider has for [ep]: the one from the series' own listing first, then the same
     * episode in its other listings. One request per listing, so only asked when it is needed.
     */
    suspend fun episodeCopies(ep: EpisodeEntity): List<EpisodeCopy> = withContext(Dispatchers.IO) {
        val t = dao.title(ep.titleKey) ?: return@withContext emptyList()
        val src = prefs.source()
        val listings = (listOf(t.sourceId) + alts(t).filter { it.label != MAIN }.map { it.streamId }).distinct()
        listings.mapNotNull { id ->
            val root = runCatching { client.obj(src, "get_series_info", "series_id" to id.toString()) }.getOrNull() ?: return@mapNotNull null
            copyIn(root, id, ep.season, ep.number)?.also { sample(id, it.file) }
        }
    }

    private fun copyIn(root: JsonObj, listing: Long, season: Int, number: Int): EpisodeCopy? {
        var found: EpisodeCopy? = null
        fun look(seasonHint: Int, list: Any?) {
            (list as? List<*>)?.forEach { raw ->
                val e = raw.asObj() ?: return@forEach
                if (found != null || (e.int("season") ?: seasonHint) != season || e.int("episode_num") != number) return@forEach
                val id = e.str("id") ?: return@forEach
                found = EpisodeCopy(listing, id, e.str("container_extension"), e.obj("info")?.int("bitrate") ?: 0, FileInfo.of(e.obj("info")))
            }
        }
        when (val eps = root.map["episodes"]) {
            is Map<*, *> -> eps.forEach { (k, v) -> look((k as? String)?.toIntOrNull() ?: 1, v) }
            is List<*> -> eps.forEachIndexed { i, v -> look(i + 1, v) }
        }
        return found
    }

    /** An episode says what its series' listing is like; not how heavy, which differs for each episode. */
    private fun sample(listing: Long, f: FileInfo?) {
        if (f?.resolution != null) files.change(FileInfos.series(listing)) { it.told(f.copy(kbps = 0)) }
    }

    private val asking = kotlinx.coroutines.sync.Mutex()

    /** Whether [askFiles] has anything left to ask about film [t]. */
    fun filesMissing(t: TitleEntity): Boolean = allVersions(t).let { all -> all.size > 1 && all.any { !files[FileInfos.film(it.streamId)].asked } }

    /**
     * Has the provider say what each of film [t]'s files is (resolution, codec, HDR, weight): one small request
     * after another, once for every file, since the answers are kept ([files]). [onEach] after every answer; [go]
     * false stops before the next. Stops at the first that fails: a provider that refuses is left alone.
     */
    suspend fun askFiles(t: TitleEntity, go: () -> Boolean = { true }, onEach: suspend () -> Unit = {}) {
        if (!filesMissing(t)) return
        asking.withLock {
            val src = prefs.source()
            for (v in allVersions(t)) {
                val key = FileInfos.film(v.streamId)
                if (files[key].asked) continue
                if (!go()) return
                val said = try {
                    withContext(Dispatchers.IO) { client.obj(src, "get_vod_info", "vod_id" to v.streamId.toString()) }
                } catch (e: kotlinx.coroutines.CancellationException) {
                    throw e
                } catch (_: Exception) {
                    return
                }
                files.change(key) { it.told(FileInfo.of(said?.obj("info"))) }
                onEach()
            }
        }
    }

    /* ---------- detail ---------- */

    /** Title with plot, backdrop, cast and (for series) a fresh episode list. Cached in the database. */
    suspend fun detail(key: String, maxAgeMs: Long = 6 * 3600_000L): TitleEntity? = withContext(Dispatchers.IO) {
        val t = dao.title(key) ?: return@withContext null
        val fresh = System.currentTimeMillis() - t.detailAt < maxAgeMs
        if (t.kind == KIND_MOVIE) {
            if (t.enriched == 0) runCatching { fetchMovie(t) }
        } else if (!fresh) {
            runCatching { fetchSeries(t) }
        }
        dao.title(key)
    }

    suspend fun fetchMovie(t: TitleEntity) {
        val src = prefs.source()
        val info = client.obj(src, "get_vod_info", "vod_id" to t.sourceId.toString())?.obj("info")
        // The film's page asks this anyway: what its own file is comes for free.
        if (allVersions(t).size > 1) files.change(FileInfos.film(t.sourceId)) { it.told(FileInfo.of(info)) }
        if (info == null) { dao.markEnrichFailed(t.key); return }
        saveInfo(t.key, info, info.long("duration_secs") ?: 0L)
    }

    private suspend fun saveInfo(key: String, info: JsonObj, durationSecs: Long) {
        dao.setDetail(
            key = key,
            plot = (info.str("plot") ?: info.str("description"))?.take(1200),
            backdrop = info.firstString("backdrop_path"),
            genres = Genre.mask(info.str("genre")),
            durationSecs = durationSecs,
            actors = (info.str("cast") ?: info.str("actors"))?.take(300),
            director = info.str("director")?.take(120),
            trailer = info.str("youtube_trailer"),
            at = System.currentTimeMillis(),
        )
    }

    private suspend fun fetchSeries(t: TitleEntity) {
        val src = prefs.source()
        val root = client.obj(src, "get_series_info", "series_id" to t.sourceId.toString()) ?: return
        val out = ArrayList<EpisodeEntity>()
        val written = ArrayList<String>()
        var sample: FileInfo? = null
        // The seasons' own air dates, for episodes that have none: [{"season_number": 5, "air_date": "2001-06-20"}].
        val seasonYears = (root.map["seasons"] as? List<*>).orEmpty().mapNotNull { raw ->
            val s = raw.asObj() ?: return@mapNotNull null
            val n = s.int("season_number") ?: return@mapNotNull null
            year(s.str("air_date"))?.let { n to it }
        }.toMap()
        fun add(seasonHint: Int, list: Any?) {
            (list as? List<*>)?.forEach { raw ->
                val e = raw.asObj() ?: return@forEach
                val id = e.str("id") ?: return@forEach
                val number = e.int("episode_num") ?: (out.size + 1)
                val info = e.obj("info")
                if (sample == null) sample = FileInfo.of(info)?.takeIf { it.resolution != null }
                written += e.str("title").orEmpty()
                out += EpisodeEntity(
                    id = id, titleKey = t.key, season = e.int("season") ?: seasonHint, number = number,
                    name = Titles.episode(e.str("title"), number) { Texts.get(R.string.episode_n, it) }, container = e.str("container_extension"),
                    durationSecs = info?.long("duration_secs") ?: 0L,
                    image = info?.str("movie_image") ?: info?.str("cover_big"),
                    plot = info?.str("plot")?.take(500),
                    addedTs = e.long("added") ?: airDate(info?.str("releasedate") ?: info?.str("air_date")),
                    airedYear = year(info?.str("releasedate") ?: info?.str("air_date")) ?: seasonYears[e.int("season") ?: seasonHint] ?: 0,
                )
            }
        }
        when (val eps = root.map["episodes"]) {
            is Map<*, *> -> eps.forEach { (k, v) -> add((k as? String)?.toIntOrNull() ?: 1, v) }
            is List<*> -> eps.forEachIndexed { i, v -> add(i + 1, v) }
        }
        if (allVersions(t).size > 1) sample(t.sourceId, sample)
        val real = realName?.let { ask -> runCatching { ask(t, written) }.getOrNull() }
        val complete = completeEpisodes?.let { fill -> runCatching { fill(out) }.getOrNull() } ?: out
        val had = dao.episodes(t.key).map { it.season to it.number }.toSet()
        val added = complete.filter { (it.season to it.number) !in had }
        // Also when its page was left meanwhile: kept but not told, the home screen would never know.
        withContext(kotlinx.coroutines.NonCancellable) {
            db.withTransaction {
                if (complete.isNotEmpty()) { dao.deleteEpisodes(t.key); dao.insertEpisodes(complete); refreshWhatsNew() }
                val info = root.obj("info")
                if (info != null) saveInfo(t.key, info, 0L) else dao.touchDetail(t.key, System.currentTimeMillis())
                // That page is about the series whose name it was listed by.
                if (real != null) dao.realName(t.key, real.name, Titles.fold(real.name), real.year, FOR_CHILDREN)
            }
            if (real != null && real.name != t.name) onRenamed?.invoke(t.key)
            if (added.isNotEmpty()) newEpisodes?.invoke(t.key, added)
        }
    }

    /** "2026-11-28" as Unix seconds (noon UTC); 0 when there is none. */
    /** The year of a date like "2001-06-20"; null when there is none or it is nonsense. */
    private fun year(s: String?): Int? = s?.take(4)?.toIntOrNull()?.takeIf { it in 1900..2100 }

    private fun airDate(s: String?): Long = runCatching { java.time.LocalDate.parse(s!!.take(10)).atTime(12, 0).toEpochSecond(java.time.ZoneOffset.UTC) }.getOrDefault(0L)

    /** Stream to preview a title with: the film itself, or the first episode of a series. */
    suspend fun previewUrl(key: String): String? = withContext(Dispatchers.IO) {
        val t = dao.title(key) ?: return@withContext null
        val src = prefs.source()
        if (t.kind == KIND_MOVIE) return@withContext src.movie(t.sourceId, t.container)
        var eps = dao.episodes(key)
        if (eps.isEmpty()) { runCatching { fetchSeries(t) }; eps = dao.episodes(key) }
        eps.firstOrNull()?.let { src.episode(it.id, it.container) }
    }

    /** Stream of what a profile was watching: the film version it chose, or the episode it is on. */
    suspend fun resumeUrl(p: nl.boschtv.tv.data.db.ProgressEntity): String? = withContext(Dispatchers.IO) {
        val src = prefs.source()
        // The history knows an episode by season and number; which video that is comes from the current catalog.
        if (p.isEpisode) {
            var eps = dao.episodes(p.titleKey)
            // No episode list yet (fresh catalog, another provider): fetch it, as the preview of a new series does.
            if (eps.isEmpty()) { dao.title(p.titleKey)?.let { t -> runCatching { fetchSeries(t) } }; eps = dao.episodes(p.titleKey) }
            val e = eps.firstOrNull { it.season == p.season && it.number == p.number } ?: return@withContext null
            return@withContext src.episode(e.id, e.container)
        }
        val t = dao.title(p.titleKey) ?: return@withContext null
        // The chosen version only while this provider still has it; otherwise the title's own.
        val chosen = p.streamId?.takeIf { id -> allVersions(t).any { it.streamId == id } }
        if (chosen != null) src.movie(chosen, p.container ?: t.container) else src.movie(t.sourceId, t.container)
    }

    suspend fun episodes(key: String): List<EpisodeEntity> = withContext(Dispatchers.IO) { dao.episodes(key) }

    /** Episodes with something found for them since their list was read (a photo). */
    suspend fun saveEpisodes(eps: List<EpisodeEntity>) = withContext(Dispatchers.IO) { dao.insertEpisodes(eps) }

    /** Works out again which series have a new season or new episodes in ([WhatsNew]). */
    suspend fun refreshWhatsNew() = withContext(Dispatchers.IO) {
        runCatching { WhatsNew.update(dao.episodesOfSeriesAddedTo(System.currentTimeMillis() / 1000 - 15 * 86_400L).groupBy { it.titleKey }) }
    }
    suspend fun episode(id: String): EpisodeEntity? = withContext(Dispatchers.IO) { dao.episode(id) }
}

/**
 * Fills in genre/plot/backdrop/cast for films in the background (the film list itself carries none), once
 * per film: those still missing a description or picture first. Waits while something plays. A tile that
 * is selected before its turn gets it right then ([Prefetch]).
 */
class Enricher(private val db: AppDatabase, private val catalog: Catalog) {
    @Volatile private var running = false

    /**
     * One request at a time with a pause in between, a small batch per app start, and it backs off the
     * moment the provider stops answering. A failed request is simply tried again another time.
     */
    suspend fun run(maxItems: Int) = withContext(Dispatchers.IO) {
        if (running) return@withContext
        running = true
        try {
            db.catalog().retryFailedEnrichment()
            var done = 0
            var failures = 0
            while (done < maxItems && failures < 3) {
                val batch = db.catalog().toEnrich(10)
                if (batch.isEmpty()) break
                for (target in batch) {
                    Watching.awaitIdle()
                    val t = db.catalog().title(target.key) ?: continue
                    if (runCatching { catalog.fetchMovie(t) }.isSuccess) failures = 0 else failures++
                    done++
                    if (failures >= 3) break
                    kotlinx.coroutines.delay(1500)
                }
            }
        } finally {
            running = false
        }
    }
}
