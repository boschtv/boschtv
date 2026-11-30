package nl.boschtv.tv.data

import androidx.sqlite.db.SimpleSQLiteQuery
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.sync.withPermit
import nl.boschtv.tv.core.Titles
import nl.boschtv.tv.data.db.AppDatabase
import nl.boschtv.tv.data.db.ROW_COLUMNS
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import org.json.JSONArray
import java.util.concurrent.TimeUnit

/** Programme artwork, never a channel logo or a guessed illustration of a sporting event. */
data class LiveProgrammeArtwork(val backdrop: String?, val poster: String?) {
    val image: String get() = requireNotNull(backdrop ?: poster)
}

private val episodeSuffix = Regex("""(?i)\s*(?:[-:|]\s*)?[\[(]?\s*(?:s\d{1,2}\s*e\d{1,3}|(?:season|seizoen)\s*\d+(?:\s*[,/-]?\s*(?:episode|aflevering|afl\.?)\s*\d+)?|(?:episode|aflevering|afl\.)\s*\d+).*$""")
private val noProgrammeArt = Regex("""\b(?:f1|formula 1|formule 1|grand prix|eredivisie|premier league|champions league|europa league|conference league|voetbal|football|soccer|motogp|nba|nfl|tennis|sport|sports|journaal|nieuws|news|weather|weerbericht|teleshopping)\b""")

/** Only explicit episode numbering is stripped; a colon may be part of a series' actual name. */
fun liveProgrammeArtTitle(raw: String): String? {
    val stripped = episodeSuffix.replace(raw, "").trim(' ', '-', ':', '|', '(', '[')
    val clean = Titles.clean(stripped).name
    val folded = Titles.fold(clean)
    if (folded.length < 3 || noProgrammeArt.containsMatchIn(folded)) return null
    return when (folded) {
        "csi new york", "csi ny" -> "CSI: NY"
        else -> clean
    }
}

private fun artKey(title: String) = liveProgrammeArtTitle(title)?.let(Titles::fold)

internal data class ProgrammeArtIdentity(val id: Long, val title: String, val year: Int?)
internal fun exactProgrammeArtIdentity(query: String, year: Int?, candidates: List<ProgrammeArtIdentity>): Long? {
    val wanted = artKey(query) ?: return null
    return candidates.filter { artKey(it.title) == wanted && (year == null || it.year == year) }
        .distinctBy { it.id }.singleOrNull()?.id
}

/** Reuses local catalog art first. TMDB is only used for an exact, unambiguous film/series match. */
class LiveProgrammeArt(
    private val db: AppDatabase,
    http: OkHttpClient,
    private val prefs: Prefs,
    private val token: String,
    private val scope: CoroutineScope,
) {
    private val http = http.newBuilder().connectTimeout(5, TimeUnit.SECONDS).readTimeout(8, TimeUnit.SECONDS).callTimeout(12, TimeUnit.SECONDS).build()
    private val gate = Semaphore(3)
    private val mutex = Mutex()
    private data class Cached(val art: LiveProgrammeArtwork?, val until: Long)
    private val cache = LinkedHashMap<String, Cached>()
    private val pending = HashMap<String, Deferred<LiveProgrammeArtwork?>>()
    private val mazeRate = Mutex()
    private var nextMazeAt = 0L

    suspend fun lookup(title: String): LiveProgrammeArtwork? {
        val query = liveProgrammeArtTitle(title) ?: return null
        val year = Titles.clean(title).year
        val key = "${artKey(query)}:${year ?: 0}"
        val task = mutex.withLock {
            cache[key]?.takeIf { it.until > System.currentTimeMillis() }?.let { return it.art }
            pending.getOrPut(key) {
                scope.async(Dispatchers.IO, start = CoroutineStart.LAZY) {
                    val art = try { gate.withPermit { resolve(query, year) } }
                    catch (cancelled: CancellationException) { throw cancelled }
                    catch (_: Exception) { null }
                    mutex.withLock {
                        cache[key] = Cached(art, System.currentTimeMillis() + if (art == null) 10 * 60_000L else 24 * 3600_000L)
                        while (cache.size > 512) cache.remove(cache.keys.first())
                        pending.remove(key)
                    }
                    art
                }
            }.also { it.start() }
        }
        return task.await()
    }

    private suspend fun resolve(query: String, year: Int?): LiveProgrammeArtwork? {
        val key = artKey(query) ?: return null
        val names = if (key == "csi ny") listOf("csi ny", "csi new york") else listOf(key)
        val placeholders = names.joinToString(",") { "?" }
        val local = db.catalog().rows(SimpleSQLiteQuery("SELECT $ROW_COLUMNS FROM titles WHERE search IN ($placeholders) LIMIT 30", names.toTypedArray()))
            .filter { artKey(it.name) == key && (year == null || it.year == year) }
        // Catalog variants normally already share an ID. A remake with the same name remains ambiguous.
        if (local.size == 1) local.single().let { row -> artwork(row.backdrop, row.poster)?.let { return it } }
        optionalLookup { tmdb(query, year) }?.let { return it }
        return optionalLookup { tvmaze(query, year) }
    }

    private suspend fun optionalLookup(block: suspend () -> LiveProgrammeArtwork?): LiveProgrammeArtwork? = try { block() }
    catch (cancelled: CancellationException) { throw cancelled }
    catch (_: Exception) { null }

    private suspend fun tmdb(query: String, year: Int?): LiveProgrammeArtwork? {
        if (token.isBlank()) return null
        val key = artKey(query) ?: return null
        val url = "https://api.themoviedb.org/3/search/multi".toHttpUrl().newBuilder()
            .addQueryParameter("query", query)
            .addQueryParameter("language", prefs.content().home.locale)
            .addQueryParameter("include_adult", "false")
            .build()
        val request = Request.Builder().url(url).header("Authorization", "Bearer $token").header("accept", "application/json").build()
        val matches = http.newCall(request).execute().use { response ->
            if (!response.isSuccessful) return null
            val results = JSONObject(response.body?.string() ?: return null).optJSONArray("results") ?: return null
            (0 until results.length()).mapNotNull { index ->
                val item = results.optJSONObject(index) ?: return@mapNotNull null
                if (item.optString("media_type") !in setOf("tv", "movie")) return@mapNotNull null
                if (listOf("name", "original_name", "title", "original_title").none { artKey(item.optString(it)) == key }) return@mapNotNull null
                val date = item.optString("first_air_date").ifBlank { item.optString("release_date") }
                if (year != null && date.take(4).toIntOrNull() != year) return@mapNotNull null
                item
            }
        }
        val match = matches.singleOrNull() ?: return null
        return artwork(tmdbImage(match.optString("backdrop_path"), "w780"), tmdbImage(match.optString("poster_path"), "w500"))
    }

    private suspend fun tvmaze(query: String, year: Int?): LiveProgrammeArtwork? {
        val url = "https://api.tvmaze.com/search/shows".toHttpUrl().newBuilder().addQueryParameter("q", query).build().toString()
        val results = JSONArray(mazeGet(url) ?: return null)
        val shows = (0 until results.length()).mapNotNull { results.optJSONObject(it)?.optJSONObject("show") }
        val identities = shows.map { ProgrammeArtIdentity(it.optLong("id"), it.optString("name"), it.optString("premiered").take(4).toIntOrNull()) }
        val id = exactProgrammeArtIdentity(query, year, identities)?.takeIf { it > 0 } ?: return null
        val show = shows.first { it.optLong("id") == id }
        val poster = show.optJSONObject("image")?.optString("original")
        // A failed optional image-gallery request must not discard the search response's real poster.
        val backdrop = try {
            val images = mazeGet("https://api.tvmaze.com/shows/$id/images")?.let(::JSONArray)
            (0 until (images?.length() ?: 0)).mapNotNull { images?.optJSONObject(it) }
                .filter { it.optString("type") == "background" }
                .sortedByDescending { it.optBoolean("main") }
                .firstNotNullOfOrNull { image -> image.optJSONObject("resolutions")?.optJSONObject("original")?.optString("url")?.takeIf { it.startsWith("https://") } }
        } catch (cancelled: CancellationException) { throw cancelled } catch (_: Exception) { null }
        return artwork(backdrop, poster)
    }

    /** At most two TVmaze calls per uncached visible programme, spaced below its public rate limit. */
    private suspend fun mazeGet(url: String): String? {
        mazeRate.withLock {
            delay((nextMazeAt - System.currentTimeMillis()).coerceAtLeast(0))
            nextMazeAt = System.currentTimeMillis() + 600
        }
        val request = Request.Builder().url(url).header("User-Agent", "BoschTV programme artwork").build()
        return http.newCall(request).execute().use { response ->
            if (response.code == 429) mazeRate.withLock { nextMazeAt = maxOf(nextMazeAt, System.currentTimeMillis() + 10_000) }
            if (response.isSuccessful) response.body?.string() else null
        }
    }

    private fun tmdbImage(path: String, size: String): String? = path.takeIf { it.startsWith('/') && it.length > 1 }?.let { "https://image.tmdb.org/t/p/$size$it" }
    private fun artwork(backdrop: String?, poster: String?): LiveProgrammeArtwork? {
        val wide = backdrop?.takeIf { it.startsWith("https://") || it.startsWith("http://") }
        val tall = poster?.takeIf { it.startsWith("https://") || it.startsWith("http://") }
        return if (wide == null && tall == null) null else LiveProgrammeArtwork(wide, tall)
    }
}
