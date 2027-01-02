package nl.boschtv.tv.data

import androidx.room.withTransaction
import com.squareup.moshi.JsonReader
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.withContext
import nl.boschtv.tv.core.Genre
import nl.boschtv.tv.core.JsonObj
import nl.boschtv.tv.core.Service
import nl.boschtv.tv.core.Titles
import nl.boschtv.tv.core.asObj
import nl.boschtv.tv.data.db.AppDatabase
import nl.boschtv.tv.data.db.CollectionEntity
import nl.boschtv.tv.data.db.KIND_MOVIE
import nl.boschtv.tv.data.db.EpisodeEntity
import nl.boschtv.tv.data.db.TitleEntity
import nl.boschtv.tv.data.db.TrendEntity
import nl.boschtv.tv.data.sport.FightNight
import nl.boschtv.tv.data.xtream.USER_AGENT
import okhttp3.OkHttpClient
import okhttp3.Request
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.temporal.ChronoUnit

/**
 * What is hot right now, from TMDB. The provider only knows what exists and when it was added; this adds
 * "what everyone is watching this week" and "what is new and popular on each streaming service in NL".
 * Titles are matched by TMDB id, which the catalog already carries.
 */
class Trends(private val db: AppDatabase, private val http: OkHttpClient, private val prefs: Prefs, private val token: String) {

    val enabled get() = token.isNotBlank()

    /**
     * Each streaming service's official logo (a TMDB image path), from TMDB's watch-provider list
     * (data by JustWatch). Fetched, not bundled: the app and the repository contain no brand artwork.
     * Empty without a TMDB token; the app then shows the service's name on its brand colour.
     */
    private val _logos = MutableStateFlow<Map<Service, String>>(emptyMap())
    val logos: StateFlow<Map<Service, String>> = _logos

    /** Last fetched logos, so they show immediately on start. */
    suspend fun loadLogos() {
        _logos.value = prefs.serviceLogos().orEmpty().split(';').mapNotNull { e ->
            val (k, v) = e.split('=', limit = 2).takeIf { it.size == 2 } ?: return@mapNotNull null
            Service.entries.firstOrNull { it.name == k }?.let { it to v }
        }.toMap()
        if (_logos.value.isEmpty()) runCatching { refreshLogos(prefs.content().home.region) }
    }

    private val notTheService = Regex("""amazon channel|apple tv channel|roku|with ads|\bkids\b""", RegexOption.IGNORE_CASE)

    /** TMDB's name where it differs from ours. */
    private val tmdbNames = mapOf(Service.PRIME to "Amazon Prime Video", Service.APPLE to "Apple TV", Service.BBC to "BBC iPlayer")

    /** "Disney+" and "Disney Plus" alike: lower case, letters and digits only, "+" as "plus". */
    private fun norm(name: String) = nl.boschtv.tv.core.Titles.fold(name.replace("+", " plus ")).replace(" ", "")

    private suspend fun refreshLogos(region: String) = withContext(Dispatchers.IO) {
        if (!enabled) return@withContext
        // Per service the closest name wins: exact ("Discovery+"), then starting with it ("Peacock
        // Premium"), then any mention ("Investigation Discovery"). Ties go to the viewer's country.
        data class Pick(val score: Int, val order: Int, val logo: String)
        val best = HashMap<Service, Pick>()
        var order = 0
        for (r in listOf(region, "NL", "BE", "GB", "DE", "US").distinct()) for (type in listOf("tv", "movie")) {
            results("watch/providers/$type?watch_region=$r")
                .sortedBy { it.obj("display_priorities")?.long(r) ?: it.long("display_priority") ?: 999L }
                .forEach { o ->
                    val name = o.str("provider_name") ?: return@forEach
                    val logo = o.str("logo_path") ?: return@forEach
                    if (notTheService.containsMatchIn(name)) return@forEach
                    val n = norm(name)
                    order++
                    for (svc in Service.of(Service.mask(name))) {
                        val target = norm(tmdbNames[svc] ?: svc.label)
                        val score = when { n == target -> 0; n.startsWith(target) -> 1; else -> 2 }
                        val pick = Pick(score, order, logo)
                        val old = best[svc]
                        if (old == null || score < old.score) best[svc] = pick
                    }
                }
            delay(120)
        }
        if (best.isEmpty()) return@withContext
        val found = best.mapValues { it.value.logo }
        _logos.value = found
        prefs.saveServiceLogos(found.entries.joinToString(";") { "${it.key.name}=${it.value}" })
    }

    /** TMDB's ids for the services (the same in every country; availability is filtered by region). */
    private val providers = mapOf(
        Service.NETFLIX to 8, Service.PRIME to 119, Service.DISNEY to 337, Service.VIDEOLAND to 72, Service.HBO to 1899,
        Service.APPLE to 350, Service.SKYSHOWTIME to 1773, Service.VIAPLAY to 76, Service.NPO to 360, Service.NLZIET to 472,
        Service.PATHE to 71, Service.CANAL to 381, Service.CRUNCHYROLL to 283,
    )

    suspend fun keys(listId: String): List<String> = withContext(Dispatchers.IO) { db.trends().keys(listId) }

    /** Refreshes at most twice a day. Returns true when new lists were stored. */
    suspend fun refresh(force: Boolean = false): Boolean = withContext(Dispatchers.IO) {
        if (!enabled) return@withContext false
        if (!force && System.currentTimeMillis() - prefs.lastTrends() < 12 * 3600_000L) return@withContext false
        val home = prefs.content().home
        val lang = home.locale
        val region = home.region
        runCatching { refreshLogos(region) }
        val ok = runCatching {
            // This week, films and series in one ranking.
            val trend = ArrayList<String>()
            for (page in 1..8) {
                results("trending/all/week?language=$lang&page=$page").forEach { o -> key(o, o.str("media_type"))?.let(trend::add) }
                delay(120)
            }
            store("trend", trend)
            savePosters()

            // Per service: released in the last year and a half, available on that service in the viewer's country, most popular first.
            val since = LocalDate.now().minusMonths(18)
            for ((service, id) in providers) {
                val tv = results("discover/tv?watch_region=$region&with_watch_providers=$id&sort_by=popularity.desc&first_air_date.gte=$since&language=$lang")
                    .mapNotNull { key(it, "tv") }
                delay(120)
                val movies = results("discover/movie?watch_region=$region&with_watch_providers=$id&sort_by=popularity.desc&primary_release_date.gte=$since&language=$lang")
                    .mapNotNull { key(it, "movie") }
                delay(120)
                // Interleave so the row mixes series and films.
                val mixed = ArrayList<String>()
                for (i in 0 until maxOf(tv.size, movies.size)) { tv.getOrNull(i)?.let(mixed::add); movies.getOrNull(i)?.let(mixed::add) }
                store("svc:${service.name}", mixed)
            }
            savePosters()
            prefs.markTrends()
        }.isSuccess
        ok
    }

    private val tmdbKey = Regex("""^([ms]):t(\d+)""")

    /**
     * TMDB's "people who liked this also liked" list for one title, as catalog keys in TMDB's order.
     * Fetched the first time a title's page is opened and kept, so reopening is instant.
     */
    suspend fun recommendations(titleKey: String): List<String> = withContext(Dispatchers.IO) {
        val listId = "rec:$titleKey"
        val cached = db.trends().keys(listId)
        if (cached.isNotEmpty() || !enabled) return@withContext cached
        val m = tmdbKey.find(titleKey) ?: return@withContext emptyList()
        val type = if (m.groupValues[1] == "m") "movie" else "tv"
        val keys = runCatching {
            (1..2).flatMap { page -> results("$type/${m.groupValues[2]}/recommendations?language=${prefs.content().home.locale}&page=$page") }.mapNotNull { key(it, type) }
        }.getOrDefault(emptyList())
        store(listId, keys)
        savePosters()
        keys
    }

    /** A film series: TMDB's name for it in the viewer's language, and its films in order of release. */
    class FilmSeries(val id: Long, val name: String, val keys: List<String>)

    private fun CollectionEntity.series() = if (id == 0L) null else FilmSeries(id, name, parts.split(',').filter { it.isNotEmpty() })

    /** The film series these films are part of, as far as TMDB was asked before: nothing is asked now. */
    suspend fun knownCollections(keys: List<String>): Map<String, FilmSeries?> = withContext(Dispatchers.IO) {
        keys.chunked(500).flatMap { db.trends().collections(it) }.associate { it.titleKey to it.series() }
    }

    /**
     * The film series [titleKey] is part of; null for a film that stands alone, a series, or without TMDB.
     * Asked once per film series and kept for a month (a new part may come out), in the viewer's language.
     */
    suspend fun collection(titleKey: String): FilmSeries? = withContext(Dispatchers.IO) {
        val m = tmdbKey.find(titleKey)?.takeIf { it.groupValues[1] == "m" } ?: return@withContext null
        val locale = prefs.content().home.locale
        val now = System.currentTimeMillis()
        val stored = db.trends().collections(listOf(titleKey)).firstOrNull()
        if (stored != null && (now - stored.at < TMDB_FRESH_MS || !enabled)) return@withContext stored.series()
        if (!enabled) return@withContext null
        val found = runCatching {
            val id = item("movie/${m.groupValues[2]}?language=$locale")?.obj("belongs_to_collection")?.long("id")
                ?: return@runCatching listOf(CollectionEntity(titleKey, 0, "", "", now))
            val c = item("collection/$id?language=$locale")
            val parts = c?.list("parts").orEmpty().mapNotNull { it.asObj() }
                // Films without a date are not out yet: they go last.
                .sortedBy { it.str("release_date")?.takeIf { d -> d.isNotBlank() } ?: "9999" }
                .mapNotNull { key(it, "movie") }
            val row = CollectionEntity(titleKey, id, c?.str("name").orEmpty(), parts.joinToString(","), now)
            // Every film of the series gets the answer, so its other parts need not ask again.
            (parts + titleKey).distinct().map { row.copy(titleKey = it) }
        }.getOrNull() ?: return@withContext stored?.series()
        db.trends().saveCollections(found)
        savePosters()
        found.first().series()
    }

    /** How a film series looks: its name and description in the viewer's language, its own poster and picture, and all its films. */
    class SeriesLook(val id: Long, val name: String, val keys: List<String>, val poster: String?, val backdrop: String?, val plot: String?)

    /** What is known of these film series; those TMDB was not asked about yet are not in it. Nothing is asked. */
    suspend fun knownLooks(ids: List<Long>): Map<Long, SeriesLook> = withContext(Dispatchers.IO) {
        db.trends().collections(ids.map { SeriesList.KEY + it }).associate { it.id to look(it) }
    }

    private suspend fun look(e: CollectionEntity): SeriesLook {
        val art = db.trends().keys("look:${e.id}").associate { it.substringBefore('=') to it.substringAfter('=') }
        return SeriesLook(e.id, e.name, e.parts.split(',').filter { it.isNotEmpty() }, art["poster"], art["backdrop"], art["plot"])
    }

    /** The dates of the episodes of [key], as found last time. */
    suspend fun airDates(key: String): List<AirDate> = withContext(Dispatchers.IO) { db.trends().keys("air:$key").mapNotNull(EpisodeDates::parse) }

    /** Whether TMDB was ever asked for the dates of [key]. */
    suspend fun knowsAirDates(key: String): Boolean = !enabled || withContext(Dispatchers.IO) { db.trends().keys("air:$key").isNotEmpty() }

    /**
     * Asks TMDB when the episodes of series [key] around today come out: twice a day, and every few days for a series
     * without a date around now (it ended, or the next season is not announced). TVmaze corrects them ([EpisodeDates.better]).
     * Returns true when the dates changed.
     */
    suspend fun fetchAirDates(key: String): Boolean = withContext(Dispatchers.IO) {
        val id = tmdbKey.find(key)?.takeIf { it.groupValues[1] == "s" }?.groupValues?.get(2)
        if (!enabled || id == null) return@withContext false
        val now = System.currentTimeMillis()
        val stored = db.trends().keys("air:$key")
        val asked = stored.firstOrNull { it.startsWith("checked=") }?.substringAfter('=')?.toLongOrNull() ?: 0L
        val today = LocalDate.now()
        val was = stored.mapNotNull(EpisodeDates::parse)
        if (now - asked < (if (was.any { it.day >= today }) 12 * 3600_000L else if (was.isNotEmpty()) 24 * 3600_000L else 3 * 86_400_000L)) return@withContext false
        val lang = prefs.content().home.locale
        val tv = runCatching { item("tv/$id?language=$lang&append_to_response=external_ids") }.getOrNull() ?: return@withContext false
        fun near(o: JsonObj?) = o?.str("air_date")?.let { d -> runCatching { LocalDate.parse(d) }.getOrNull() }?.let { EpisodeDates.near(it, today) } == true
        val seasons = listOfNotNull(tv.obj("last_episode_to_air"), tv.obj("next_episode_to_air")).filter { near(it) }.mapNotNull { it.int("season_number") }.distinct()
        val listed = seasons.flatMap { n ->
            val s = runCatching { item("tv/$id/season/$n?language=$lang") }.getOrNull() ?: return@withContext false
            s.list("episodes").mapNotNull { it.asObj() }.filter { near(it) }.mapNotNull { e ->
                AirDate(n, e.int("episode_number") ?: return@mapNotNull null, LocalDate.parse(e.str("air_date")), e.str("name").orEmpty(),
                    e.str("still_path")?.takeIf { it.isNotBlank() }?.let { "https://image.tmdb.org/t/p/w500$it" }.orEmpty())
            }
        }
        val maze = if (listed.isEmpty()) null else runCatching { mazeDates(tv.obj("external_ids")?.str("imdb_id").orEmpty()) }.getOrNull()
        val zone = ZoneId.systemDefault()
        val found = listed.map { a ->
            fun same(season: Int, number: Int) = season == a.season && number == a.number
            // TVmaze gave no answer: what it said last time still counts.
            if (maze == null) was.firstOrNull { same(it.season, it.number) && ChronoUnit.DAYS.between(a.day, it.day) in -1L..1L }?.let { a.copy(day = it.day) } ?: a
            else a.copy(day = EpisodeDates.better(a.day, maze.dates.firstOrNull { same(it.season, it.number) }, maze.apple, zone))
        }
        // "checked", no longer "asked": the dates from before TVmaze was asked are looked up again at once.
        store("air:$key", listOf("checked=$now") + found.map(EpisodeDates::line))
        found.toSet() != was.toSet()
    }

    /** What TVmaze has on a series: whether it is one of Apple TV, and when its episodes come out. */
    private class Maze(val apple: Boolean, val dates: List<MazeDate>)

    /** Asks TVmaze (free, no key) about the series with this IMDb id; nothing in it when TVmaze does not know the series. Throws without an answer. */
    private suspend fun mazeDates(imdb: String): Maze {
        val none = Maze(false, emptyList())
        if (imdb.isBlank()) return none
        delay(MAZE_PAUSE_MS)
        val show = maze("lookup/shows?imdb=$imdb").asObj() ?: return none
        delay(MAZE_PAUSE_MS)
        val episodes = maze("shows/${show.long("id") ?: return none}/episodes") as? List<*> ?: return none
        return Maze(show.obj("webChannel")?.str("name").orEmpty().startsWith("Apple TV"), episodes.mapNotNull { x ->
            val e = x.asObj() ?: return@mapNotNull null
            runCatching {
                // Without a time of its own, TVmaze's moment is noon: that says nothing.
                val at = if (e.str("airtime").isNullOrBlank()) null else e.str("airstamp")?.let { OffsetDateTime.parse(it).toInstant() }
                MazeDate(e.int("season")!!, e.int("number")!!, LocalDate.parse(e.str("airdate")), at)
            }.getOrNull()
        })
    }

    /** One answer of TVmaze, which never gets TMDB's token; null for what it does not have. */
    private fun maze(path: String): Any? {
        val req = Request.Builder().url("https://api.tvmaze.com/$path").header("User-Agent", USER_AGENT).build()
        http.newCall(req).execute().use { resp ->
            if (resp.code == 404) return null
            if (!resp.isSuccessful) error("TVmaze ${resp.code}")
            return JsonReader.of(resp.body!!.source()).readJsonValue()
        }
    }

    /** Asks TMDB for the look of a film series, once a month: a new film may have come out. Returns true when something was stored. */
    suspend fun fetchLook(id: Long): Boolean = withContext(Dispatchers.IO) {
        if (!enabled) return@withContext false
        val now = System.currentTimeMillis()
        val stored = db.trends().collections(listOf(SeriesList.KEY + id)).firstOrNull()
        if (stored != null && now - stored.at < TMDB_FRESH_MS) return@withContext false
        val c = runCatching { item("collection/$id?language=${prefs.content().home.locale}") }.getOrNull() ?: return@withContext false
        val parts = c.list("parts").mapNotNull { it.asObj() }
            .sortedBy { it.str("release_date")?.takeIf { d -> d.isNotBlank() } ?: "9999" }
            .mapNotNull { key(it, "movie") }
        if (parts.isEmpty()) return@withContext false
        store("look:$id", listOfNotNull(
            c.str("poster_path")?.takeIf { it.isNotBlank() }?.let { "poster=" + posterUrl(it) },
            c.str("backdrop_path")?.takeIf { it.isNotBlank() }?.let { "backdrop=https://image.tmdb.org/t/p/w1280$it" },
            c.str("overview")?.takeIf { it.isNotBlank() }?.let { "plot=$it" },
        ))
        db.trends().saveCollections(listOf(CollectionEntity(SeriesList.KEY + id, id, c.str("name").orEmpty(), parts.joinToString(","), now)))
        savePosters()
        true
    }

    /** [recommendations] as far as they were fetched before: nothing is asked of TMDB. */
    suspend fun knownRecommendations(titleKey: String): List<String> = withContext(Dispatchers.IO) { db.trends().keys("rec:$titleKey") }

    private fun key(o: JsonObj, type: String?): String? {
        val id = o.long("id") ?: return null
        val key = when (type) { "movie" -> "m:t$id"; "tv" -> "s:t$id"; else -> null } ?: return null
        // Every TMDB list already carries the poster: the titles on the busiest rows get theirs for free.
        o.str("poster_path")?.takeIf { it.isNotBlank() }?.let { listed[key] = posterUrl(it) }
        return key
    }

    /** Posters seen in TMDB lists since the last [savePosters]. */
    private val listed = java.util.concurrent.ConcurrentHashMap<String, String>()

    private fun posterUrl(path: String) = "https://image.tmdb.org/t/p/w342$path"

    private suspend fun savePosters() {
        val found = HashMap(listed); listed.clear()
        if (found.isEmpty()) return
        db.withTransaction { found.forEach { (k, url) -> db.catalog().setTmdbPoster(k, url) } }
    }

    /**
     * Looks titles up at TMDB, at most [max] per call; the rest follow on later calls. One request per title
     * gives everything at once: the official poster (providers often paint a language ribbon such as
     * "NEDERLANDS" or "MULTI" across theirs), the genres, the big picture and the description, asked in the
     * viewer's language. Waits while something plays. [onBatch] runs after each batch, so screens can show
     * what came in. Returns how many titles were looked up.
     */
    suspend fun lookUp(max: Int, onBatch: suspend () -> Unit = {}): Int = withContext(Dispatchers.IO) {
        if (!enabled) return@withContext 0
        // Once: the series refused before now were not kept by TMDB's name ([namesAt]).
        if (db.trends().keys(NAMES_ASKED).isEmpty()) {
            db.catalog().askRefusedSeriesAgain()
            store(NAMES_ASKED, listOf("1"))
        }
        var done = 0
        var left = max
        while (left > 0) {
            val keys = db.catalog().withoutTmdb(minOf(left, 300))
            if (keys.isEmpty()) break
            left -= keys.size
            var limited = false
            for (part in keys.chunked(6)) {
                Watching.awaitIdle()
                val got = part.map { key -> async { fetch(key) } }.awaitAll()
                // Too many requests or no network: stop here, without marking anything.
                if (got.any { it == null }) { limited = true }
                done += store(got.filterNotNull())
                if (limited) break
                delay(150)
            }
            onBatch()
            if (limited) break
        }
        done
    }

    private val NAMES_ASKED = "asked:names"
    private val TMDB_FRESH_MS = 30L * 24 * 3600_000
    /** One TMDB had nothing for, or whose answer was for another name than the provider's: both can be put right any day. */
    private val TMDB_NOTHING_MS = 3600_000L
    /** Before each question to TVmaze, which allows 20 in ten seconds. */
    private val MAZE_PAUSE_MS = 1000L

    /** Looks one title up when it was not yet, in another language, or over a month ago. True when something new was stored. */
    suspend fun lookUpOne(key: String): Boolean = withContext(Dispatchers.IO) {
        if (!enabled) return@withContext false
        val t = db.catalog().title(key) ?: return@withContext false
        // Asked before, in this language, and (for a film) with its running time: nothing new to get.
        // Asked again after a month: TMDB's best voted picture (and description, poster) can change.
        val nothing = t.tmdbAt > 0 && (t.kind == KIND_MOVIE || tmdbKey.find(key) != null) && t.tBackdrop == null && t.lPlot == null && (t.tRuntime ?: 0) == 0 && t.tCard.isNullOrEmpty()
        val fresh = maxOf(prefs.tmdbRulesAt(), System.currentTimeMillis() - if (nothing) TMDB_NOTHING_MS else TMDB_FRESH_MS)
        if (t.tmdbAt >= fresh && t.lPlotLocale == prefs.content().home.locale && (t.kind != KIND_MOVIE || t.tRuntime != null) && t.tCard != null) return@withContext false
        val found = fetch(key) ?: return@withContext false
        val answered = found.backdrop != null || found.plot != null || found.runtime > 0
        // It went by another film's name until now: what the provider's page said then is about that one. Also
        // without a catalog update, which takes a provider that answers. Found by its name, the page is its own.
        if (nothing && answered && !found.byName) db.catalog().forgetDetail(listOf(key))
        store(listOf(found)) > 0 && (answered || !nothing)
    }

    /**
     * The title logo to show instead of the name: a wide one (a word mark, not an emblem), in the viewer's
     * language first, then English, then one without language; within that TMDB's order by votes. "" = none.
     */
    private fun titleLogo(logos: List<JsonObj>, lang: String, englishOk: Boolean): String {
        val wide = logos.filter { (it.double("aspect_ratio") ?: 0.0) >= 1.6 && it.str("file_path")?.endsWith(".png") == true }
        val order = if (englishOk) listOf(lang, "en", null) else listOf(lang, null)
        // Sharp at the size it is shown (64 dp, 128 pixels high on a TV): a logo much lower than that turns
        // blurry when scaled up, so within a language a high enough one goes before TMDB's own order.
        fun sharp(o: JsonObj) = (o.long("height") ?: 0L) >= 120
        val pick = order.distinct().firstNotNullOfOrNull { l ->
            val inLang = wide.filter { it.str("iso_639_1") == l }
            inLang.firstOrNull(::sharp) ?: inLang.maxByOrNull { it.long("height") ?: 0L }
        }
        return pick?.str("file_path")?.let { "https://image.tmdb.org/t/p/w500$it" }.orEmpty()
    }

    /**
     * Key art for a wide tile: a backdrop with the title written in it, as the streaming services make them,
     * in the viewer's language first, then English (only when the title has the same name there); within
     * that TMDB's order by votes. Wide enough for a 16:9 tile and sharp at its size. "" = none.
     */
    private fun keyArt(backdrops: List<JsonObj>, lang: String, englishOk: Boolean): String {
        val good = backdrops.filter { (it.double("aspect_ratio") ?: 0.0) in 1.7..1.8 && (it.long("width") ?: 0L) >= 1280 }
        val order = if (englishOk) listOf(lang, "en") else listOf(lang)
        val pick = order.distinct().firstNotNullOfOrNull { l -> good.firstOrNull { it.str("iso_639_1") == l } }
        return pick?.str("file_path")?.let { "https://image.tmdb.org/t/p/w780$it" }.orEmpty()
    }

    /**
     * Whether the title goes by the same name in the viewer's language as in the original: most films and
     * series keep their English name in the Netherlands, but a children's film is "Vaiana", not "Moana",
     * and an English logo would then name another title than the one shown.
     */
    private fun sameName(o: JsonObj, lang: String): Boolean {
        if (lang == "en") return true
        val local = o.str("title") ?: o.str("name") ?: return true
        val original = o.str("original_title") ?: o.str("original_name") ?: return true
        return (o.str("original_language") ?: "en") != "en" || Titles.fold(local) == Titles.fold(original)
    }

    /**
     * [english]: TMDB's English description, only when there is none in [locale] and none from the provider.
     * [byName]: found by the film's name, not by the provider's number.
     */
    private class Found(val key: String, val poster: String, val backdrop: String?, val genres: Long, val plot: String?, val locale: String, val english: String? = null, val runtime: Int = 0, val logo: String = "", val keyArt: String = "", val alt: String = "", val byName: Boolean = false)

    /** TMDB's answer for one title; an empty one when TMDB has no such title; null when TMDB could not be asked. */
    private suspend fun fetch(key: String): Found? {
        val locale = prefs.content().home.locale
        val m = tmdbKey.find(key) ?: return fetchByName(key, locale)
        val type = if (m.groupValues[1] == "m") "movie" else "tv"
        val r = runCatching { details(type, m.groupValues[2], locale) }
        if (r.isFailure) return if (r.exceptionOrNull()?.message == "TMDB 404") fetchByName(key, locale) else null
        val o = r.getOrNull() ?: return Found(key, "", null, 0, null, locale)
        // The provider's TMDB id names another title: nothing of that one, the provider's own name and poster stay.
        val name = listedName(db.catalog().title(key))
        if (name != null) {
            val names = listOf(o.str("title") ?: o.str("name"), o.str("original_title") ?: o.str("original_name"))
            if (!Titles.sameTitle(name, names)) {
                val en = if (locale.startsWith("en")) null
                    else runCatching { item("$type/${m.groupValues[2]}?language=en-US") }.getOrNull()?.let { it.str("title") ?: it.str("name") }
                if (!Titles.sameTitle(name, names + en)) {
                    if (type == "tv") keepNames(key, (names + en).filterNotNull().filter { it.isNotBlank() }, o.str("first_air_date")?.take(4)?.toIntOrNull())
                    return fetchByName(key, locale)
                }
            }
        }
        return foundIn(o, key, type, m.groupValues[2], locale)
    }

    /**
     * What TMDB calls a series the provider has another name for: it can be found by both, and the titles of its
     * episodes may tell that TMDB's is the right one ([realName]), so those are read again.
     */
    private suspend fun keepNames(key: String, names: List<String>, year: Int?) {
        if (names.isEmpty()) return
        val new = db.trends().keys("names:$key").isEmpty()
        store("names:$key", listOf((listOf(year?.toString().orEmpty()) + names.distinct()).joinToString("\n")))
        store("named:$key", names.map(Titles::fold).filter { it.isNotEmpty() })
        if (new) db.catalog().expireDetail(listOf(key))
    }

    /** TMDB's names for the series among [keys] it knows by another one than the provider. */
    suspend fun namesAt(keys: List<String>): Map<String, List<String>> = withContext(Dispatchers.IO) {
        keys.associateWith { key -> db.trends().keys("names:$key").firstOrNull()?.split('\n')?.drop(1).orEmpty() }
    }

    /**
     * What [t] is really called when the provider lists it under another series' name: [episodes], the titles of its
     * episodes as the provider wrote them, name the series its TMDB number is of. Null when its name is fine or
     * nothing tells. Kept for the catalog updates to come, for as long as it is the same entry of the provider.
     */
    suspend fun realName(t: TitleEntity, episodes: List<String>): SeriesName.Real? = withContext(Dispatchers.IO) {
        if (!enabled || t.kind == KIND_MOVIE || tmdbKey.find(t.key) == null) return@withContext null
        realNames(db.trends().startingWith("real:${t.key}"))[t.key]?.let { if (it.sourceId == t.sourceId) return@withContext it.real }
        val listed = listedName(t).orEmpty()
        val said = SeriesName.inEpisodes(episodes) ?: return@withContext null
        if (FilmByName.same(said, listed)) return@withContext null
        lookUpOne(t.key)
        val known = db.trends().keys("names:${t.key}").firstOrNull()?.split('\n') ?: return@withContext null
        val names = known.drop(1)
        // The list was put right since.
        if (names.isEmpty() || Titles.sameTitle(listed, names) || !SeriesName.fits(said, names)) return@withContext null
        val real = SeriesName.Real(names.first() + t.name.removePrefix(listed), known.first().toIntOrNull())
        store("real:${t.key}", listOf("${t.sourceId}\n${real.year ?: ""}\n${real.name}"))
        real
    }

    private fun listedName(t: TitleEntity?): String? = t?.name?.removeSuffix(" (NL gesproken)")

    /** With the images in the same request, in TMDB's own order by votes: backdrops without text, and the title logos in the viewer's language or English. */
    private fun details(type: String, id: String, locale: String): JsonObj? =
        item("$type/$id?language=$locale&append_to_response=images&include_image_language=null,${locale.substringBefore('-')},en")

    /** TMDB's answer for a film without a number of its own, by the rules of [FilmByName]; empty when none goes by its name. */
    private suspend fun fetchByName(key: String, locale: String): Found? {
        val none = Found(key, "", null, 0, null, locale)
        val t = db.catalog().title(key)?.takeIf { it.kind == KIND_MOVIE } ?: return none
        val name = listedName(t)?.takeIf { it.isNotBlank() } ?: return none
        val r = runCatching {
            val id = filmNamed(name, t.year, locale)?.toString() ?: return none
            details("movie", id, locale)?.let { foundIn(it, key, "movie", id, locale, byName = true) }
        }
        return if (r.isSuccess || r.exceptionOrNull()?.message == "TMDB 404") r.getOrNull() ?: none else null
    }

    private fun filmNamed(name: String, year: Int?, locale: String): Long? {
        val q = java.net.URLEncoder.encode(name, "UTF-8")
        fun search(more: String) = results("search/movie?query=$q&language=$locale$more").mapNotNull { o ->
            FilmByName.Candidate(o.long("id") ?: return@mapNotNull null, listOfNotNull(o.str("title"), o.str("original_title")), o.str("release_date")?.take(4)?.toIntOrNull())
        }
        if (year != null) FilmByName.pick(name, year, search("&year=$year"))?.let { return it.id }
        val all = search("")
        FilmByName.pick(name, year, all)?.let { return it.id }
        return FilmByName.releasesOf(name, all).firstOrNull { c ->
            item("movie/${c.id}/alternative_titles")?.list("titles").orEmpty().any { a -> a.asObj()?.str("title")?.let { FilmByName.same(name, it) } == true }
        }?.id
    }

    /** What the app keeps of [o], TMDB's answer for [type] number [id]. */
    private suspend fun foundIn(o: JsonObj, key: String, type: String, id: String, locale: String, byName: Boolean = false): Found {
        val lang = locale.substringBefore('-')
        // No description in the viewer's language and none from the provider: TMDB's English one.
        val plot = o.str("overview")?.takeIf { it.isNotBlank() }
        var english: String? = null
        if (plot == null && !locale.startsWith("en")) {
            val t = db.catalog().title(key)
            if (t != null && (t.dPlot ?: t.pPlot).isNullOrBlank()) {
                english = runCatching { item("$type/$id?language=en-US")?.str("overview") }.getOrNull()?.takeIf { it.isNotBlank() }
            }
        }
        // Backdrops without text only (TMDB marks those with no language). TMDB's own main backdrop counts only
        // when it is not one of the ones with text in it; with none at all, the provider's picture is used.
        val backdrops = o.obj("images")?.list("backdrops")?.mapNotNull { it.asObj() }.orEmpty()
        val textless = backdrops.filter { it.str("iso_639_1") == null }.mapNotNull { it.str("file_path")?.takeIf { p -> p.isNotBlank() } }
        val main = textless.firstOrNull() ?: o.str("backdrop_path")?.takeIf { p ->
            p.isNotBlank() && backdrops.none { it.str("file_path") == p && it.str("iso_639_1") != null }
        }
        return Found(
            key = key,
            poster = o.str("poster_path")?.takeIf { it.isNotBlank() }?.let(::posterUrl).orEmpty(),
            backdrop = main?.let { "https://image.tmdb.org/t/p/w1280$it" },
            alt = textless.firstOrNull { it != main }?.let { "https://image.tmdb.org/t/p/w780$it" }.orEmpty(),
            logo = titleLogo(o.obj("images")?.list("logos").orEmpty().mapNotNull { it.asObj() }, lang, englishOk = sameName(o, lang)),
            keyArt = keyArt(o.obj("images")?.list("backdrops").orEmpty().mapNotNull { it.asObj() }, lang, englishOk = sameName(o, lang)),
            genres = tmdbGenres(o.list("genres").mapNotNull { it.asObj()?.long("id") }),
            plot = plot?.take(1200),
            locale = locale,
            english = english?.take(1200),
            runtime = o.int("runtime")?.takeIf { it > 0 } ?: 0,
            byName = byName,
        )
    }

    private suspend fun store(found: List<Found>): Int {
        if (found.isEmpty()) return 0
        val at = System.currentTimeMillis()
        db.withTransaction { found.forEach { f -> db.catalog().setTmdb(f.key, f.poster, f.backdrop, f.genres, f.plot, f.locale, f.english, f.runtime, f.logo, f.keyArt, f.alt, at) } }
        return found.size
    }

    private suspend fun store(listId: String, keys: List<String>) {
        val rows = keys.distinct().mapIndexed { i, k -> TrendEntity(listId, i, k) }
        if (rows.isEmpty()) return
        db.withTransaction { db.trends().clear(listId); db.trends().insert(rows) }
    }

    /** Someone in a title's cast: TMDB's number for them, their name, who they play, and their photo. */
    data class Person(val id: Long, val name: String, val role: String?, val photo: String)

    /** Whether TMDB can say who is in [key]: TMDB is on and knows the title. Nothing is asked. */
    fun knowsCast(key: String) = enabled && tmdbKey.find(key) != null

    private val casts = java.util.concurrent.ConcurrentHashMap<String, List<Person>>()

    /**
     * The main cast of a title, in TMDB's order (most prominent first), those with a photo only. Asked for
     * when a title's page is opened and kept while the app runs. Empty without TMDB or for a title TMDB
     * does not know.
     */
    suspend fun cast(key: String): List<Person> = withContext(Dispatchers.IO) {
        casts[key]?.let { return@withContext it }
        if (!enabled) return@withContext emptyList()
        val m = tmdbKey.find(key) ?: return@withContext emptyList()
        // A series: everyone over all its seasons, with the part they played most.
        val path = if (m.groupValues[1] == "m") "movie/${m.groupValues[2]}/credits" else "tv/${m.groupValues[2]}/aggregate_credits"
        val people = runCatching { item("$path?language=${prefs.content().home.locale}") }.getOrNull()
            ?.list("cast").orEmpty().mapNotNull { it.asObj() }.mapNotNull { o ->
                val id = o.long("id") ?: return@mapNotNull null
                val name = o.str("name")?.takeIf { it.isNotBlank() } ?: return@mapNotNull null
                val photo = o.str("profile_path")?.takeIf { it.isNotBlank() } ?: return@mapNotNull null
                val role = o.str("character")?.takeIf { it.isNotBlank() }
                    ?: o.list("roles").firstNotNullOfOrNull { r -> r.asObj()?.str("character")?.takeIf { it.isNotBlank() } }
                Person(id, name, role, "https://image.tmdb.org/t/p/w185$photo")
            }?.take(14) ?: return@withContext emptyList()
        casts[key] = people
        people
    }

    private val originals = java.util.concurrent.ConcurrentHashMap<String, String>()

    /**
     * The language a film or series was made in ("en"), or null when TMDB is off, can't be reached or does not
     * know the title. A title without a TMDB number is looked up by its name and year. Asked by the player, for
     * a title with several sounds or copies, and kept while the app runs.
     */
    suspend fun originalLanguage(key: String, name: String, year: Int?): String? = withContext(Dispatchers.IO) {
        originals[key]?.let { return@withContext it.ifEmpty { null } }
        if (!enabled) return@withContext null
        val film = key.startsWith("m:")
        val type = if (film) "movie" else "tv"
        val m = tmdbKey.find(key)
        val r = runCatching {
            if (m != null) item("$type/${m.groupValues[2]}")
            else {
                val q = java.net.URLEncoder.encode(name, "UTF-8")
                results("search/$type?query=$q" + (year?.let { "&${if (film) "year" else "first_air_date_year"}=$it" } ?: ""))
                    .firstOrNull { o -> Titles.sameTitle(name, listOf(o.str("title") ?: o.str("name"), o.str("original_title") ?: o.str("original_name"))) }
            }
        }
        if (r.isFailure && r.exceptionOrNull()?.message != "TMDB 404") return@withContext null // asked again next time
        // "xx": without words; "cn": TMDB's own code for Cantonese.
        val lang = when (val l = r.getOrNull()?.str("original_language").orEmpty()) { "xx" -> ""; "cn" -> "zh"; else -> l }
        originals[key] = lang
        lang.ifEmpty { null }
    }

    /** Everything TMDB lists someone as acting in, as catalog keys, best known first: the catalog decides what of it exists here. */
    suspend fun personTitles(person: Long): List<String> = withContext(Dispatchers.IO) {
        if (!enabled) return@withContext emptyList()
        item("person/$person/combined_credits?language=${prefs.content().home.locale}")
            ?.list("cast").orEmpty().mapNotNull { it.asObj() }
            .sortedByDescending { it.double("popularity") ?: 0.0 }
            .mapNotNull { key(it, it.str("media_type")) }.distinct()
    }

    /**
     * The YouTube id of the title's trailer: the provider's own when it gave one, else TMDB's official
     * trailer in the viewer's language, else in English. Null when neither has one.
     */
    suspend fun trailer(key: String): String? = withContext(Dispatchers.IO) {
        db.catalog().title(key)?.trailer?.let(::youtubeId)?.let { return@withContext it }
        if (!enabled) return@withContext null
        val m = tmdbKey.find(key) ?: return@withContext null
        val type = if (m.groupValues[1] == "m") "movie" else "tv"
        val home = prefs.content().home.locale
        for (lang in listOf(home, "en-US").distinct()) {
            val videos = runCatching { results("$type/${m.groupValues[2]}/videos?language=$lang") }.getOrDefault(emptyList())
                .filter { it.str("site") == "YouTube" && it.str("type") in setOf("Trailer", "Teaser") && !it.str("key").isNullOrBlank() }
            val best = videos.sortedWith(compareBy({ it.str("type") != "Trailer" }, { !it.bool("official") })).firstOrNull()
            if (best != null) return@withContext best.str("key")
        }
        null
    }

    /**
     * Providers often leave out an episode's description, or list it as "Episodio 3" without a picture.
     * For those, TMDB's name, picture and description of that episode are used; what the provider did give
     * stays. One request per season that needs it, and one more in English when TMDB has no name or
     * description in the viewer's language (common for episodes that just came out).
     */
    suspend fun completeEpisodes(eps: List<EpisodeEntity>): List<EpisodeEntity> = withContext(Dispatchers.IO) {
        fun lacking(e: EpisodeEntity) = e.image.isNullOrBlank() || Titles.isPlaceholderEpisodeName(e.name) || e.plot.isNullOrBlank()
        if (!enabled || eps.none(::lacking)) return@withContext eps
        val id = tmdbKey.find(eps.first().titleKey)?.takeIf { it.groupValues[1] == "s" }?.groupValues?.get(2) ?: return@withContext eps
        val home = prefs.content().home.locale
        fun season(n: Int, lang: String) = runCatching { item("tv/$id/season/$n?language=$lang") }.getOrNull()
            ?.list("episodes").orEmpty().mapNotNull { it.asObj() }.mapNotNull { o -> o.long("episode_number")?.toInt()?.let { it to o } }.toMap()
        val seasons = eps.filter(::lacking).map { it.season }.distinct().take(40).map { n ->
            async {
                val own = season(n, home)
                // TMDB answers "Aflevering 3" itself when it has no name in that language, and an empty
                // description when it has none: then English, for the episodes that still lack it.
                val needs = eps.filter { it.season == n && lacking(it) }
                val noText = needs.any { e ->
                    val o = own[e.number]
                    o == null || Titles.isPlaceholderEpisodeName(o.str("name").orEmpty()) || (e.plot.isNullOrBlank() && o.str("overview").isNullOrBlank())
                }
                val english = if (home != "en-US" && noText) season(n, "en-US") else emptyMap()
                n to (own to english)
            }
        }.awaitAll().toMap()
        eps.map { e ->
            if (!lacking(e)) return@map e
            val (own, english) = seasons[e.season] ?: return@map e
            val o = own[e.number] ?: english[e.number] ?: return@map e
            val name = listOf(o.str("name"), english[e.number]?.str("name")).firstOrNull { !it.isNullOrBlank() && !Titles.isPlaceholderEpisodeName(it) }
            e.copy(
                name = if (Titles.isPlaceholderEpisodeName(e.name) && name != null) name.take(120) else e.name,
                image = e.image?.ifBlank { null } ?: o.str("still_path")?.ifBlank { null }?.let { "https://image.tmdb.org/t/p/w300$it" },
                plot = e.plot?.ifBlank { null } ?: (o.str("overview")?.ifBlank { null } ?: english[e.number]?.str("overview")?.ifBlank { null })?.take(500),
            )
        }
    }

    /** A film on TV, found on TMDB by its title (and year when the guide gives one): its poster, backdrop and rating. */
    suspend fun filmOnTv(title: String, year: Int?): LiveArt.Art? = withContext(Dispatchers.IO) {
        if (token.isBlank()) return@withContext null
        val locale = prefs.content().home.locale
        val q = java.net.URLEncoder.encode(title, "UTF-8")
        val found = runCatching { results("search/movie?query=$q&language=$locale" + (year?.let { "&year=$it" } ?: "")) }.getOrNull()
            ?: return@withContext null
        artOf(found.firstOrNull { Titles.sameTitle(title, listOf(it.str("title"), it.str("original_title"))) })
    }

    /** A fight night on TV, found on TMDB by the rules of [FightNight]: its official poster and picture. */
    suspend fun fightOnTv(title: String, start: Long): LiveArt.Art? = withContext(Dispatchers.IO) {
        if (token.isBlank()) return@withContext null
        val ask = FightNight.ask(title, start) ?: return@withContext LiveArt.NONE
        val q = java.net.URLEncoder.encode(ask.query, "UTF-8")
        // The original titles: the rules read "vs" and the names, which a translation may change.
        val found = runCatching { results("search/movie?query=$q&language=en-US" + (ask.year?.let { "&year=$it" } ?: "")) }.getOrNull()
            ?: return@withContext null
        artOf(found.getOrNull(FightNight.pick(title, start, found.map { it.str("title").orEmpty() to it.str("release_date") })))
    }

    private fun artOf(o: JsonObj?): LiveArt.Art = if (o == null) LiveArt.NONE else
        LiveArt.Art(
            poster = o.str("poster_path")?.takeIf { it.isNotBlank() }?.let(::posterUrl),
            backdrop = o.str("backdrop_path")?.takeIf { it.isNotBlank() }?.let { "https://image.tmdb.org/t/p/w1280$it" },
            rating = o.double("vote_average") ?: 0.0,
            plot = o.str("overview")?.takeIf { it.isNotBlank() },
            libraryKey = null,
        )

    private fun item(path: String): JsonObj? {
        val req = Request.Builder().url("https://api.themoviedb.org/3/$path")
            .header("Authorization", "Bearer $token").header("accept", "application/json").build()
        http.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) error("TMDB ${resp.code}")
            return JsonReader.of(resp.body!!.source()).readJsonValue().asObj()
        }
    }

    private fun results(path: String): List<JsonObj> {
        val req = Request.Builder().url("https://api.themoviedb.org/3/$path")
            .header("Authorization", "Bearer $token").header("accept", "application/json").build()
        http.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) error("TMDB ${resp.code}")
            val root = JsonReader.of(resp.body!!.source()).readJsonValue().asObj() ?: return emptyList()
            return root.list("results").mapNotNull { it.asObj() }
        }
    }
}

/**
 * Our genres for TMDB's genre ids, which are the same in every language. Films and series have partly
 * different ids. TMDB's "Kids", "News", "Talk" and "TV Movie" are left out: kids' titles are decided by
 * the provider's own categories, as before.
 */
internal fun tmdbGenres(ids: List<Long>): Long {
    var m = 0L
    for (id in ids) m = m or when (id) {
        28L -> Genre.ACTION.bit
        12L -> Genre.ADVENTURE.bit
        10759L -> Genre.ACTION.bit or Genre.ADVENTURE.bit
        16L -> Genre.ANIMATION.bit
        35L -> Genre.COMEDY.bit
        80L -> Genre.CRIME.bit
        99L -> Genre.DOCUMENTARY.bit
        18L, 10766L -> Genre.DRAMA.bit
        10751L -> Genre.FAMILY.bit
        14L -> Genre.FANTASY.bit
        10765L -> Genre.SCIFI.bit or Genre.FANTASY.bit
        36L -> Genre.HISTORY.bit
        27L -> Genre.HORROR.bit
        10402L -> Genre.MUSIC.bit
        9648L -> Genre.MYSTERY.bit
        10749L -> Genre.ROMANCE.bit
        878L -> Genre.SCIFI.bit
        53L -> Genre.THRILLER.bit
        10752L, 10768L -> Genre.WAR.bit
        37L -> Genre.WESTERN.bit
        10764L -> Genre.REALITY.bit
        else -> 0L
    }
    return m
}

/** A YouTube video id from what providers put in their trailer field: the bare id or any YouTube link. */
fun youtubeId(raw: String): String? {
    val v = raw.trim()
    if (Regex("""^[A-Za-z0-9_-]{11}$""").matches(v)) return v
    return Regex("""(?:v=|youtu\.be/|embed/|shorts/)([A-Za-z0-9_-]{11})""").find(v)?.groupValues?.get(1)
}

/** A series' real name, and the provider's entry (its number there) it was found for. */
internal class ListedReal(val sourceId: Long, val real: SeriesName.Real)

/** The lists [Trends.realName] keeps, by title key. */
internal fun realNames(rows: List<TrendEntity>): Map<String, ListedReal> = rows.mapNotNull { r ->
    val (id, year, name) = r.titleKey.split('\n').takeIf { it.size == 3 } ?: return@mapNotNull null
    r.listId.removePrefix("real:") to ListedReal(id.toLongOrNull() ?: return@mapNotNull null, SeriesName.Real(name, year.toIntOrNull()))
}.toMap()
