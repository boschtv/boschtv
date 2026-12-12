package nl.boschtv.tv.data

import android.content.SharedPreferences
import com.squareup.moshi.JsonReader
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import nl.boschtv.tv.core.JsonObj
import nl.boschtv.tv.core.SubCandidate
import nl.boschtv.tv.core.SubtitleCues
import nl.boschtv.tv.core.asObj
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap

/** What to find subtitles for. [contentKey]: the film's title key, or the series key with season and episode. */
data class SubtitleWanted(
    val contentKey: String,
    val tmdbId: String?,
    val episode: Boolean,
    val name: String,
    val year: Int?,
    val season: Int = 0,
    val number: Int = 0,
    /** The viewer's language, as the TV names it ("nl"). */
    val language: String,
)

/** Subtitles kept on the TV: the lines, and the frame rate they were made for. */
class SavedSubtitles(val cues: SubtitleCues, val fps: Double?, val release: String)

sealed interface DownloadResult {
    class Done(val saved: SavedSubtitles) : DownloadResult
    /** Today's downloads are used up (5 a day without an account). */
    data object NoneLeft : DownloadResult
    data object Failed : DownloadResult
}

/**
 * Subtitles from OpenSubtitles, for a film or episode whose own file has none in the viewer's language.
 * Searching is free; each download counts against a daily limit that belongs to the household (per IP
 * address without an account), not to the app's key. So every download is kept on the TV and never
 * fetched twice, and once the limit is reached nothing is asked until it resets.
 * Without an API key in the build ([apiKey] empty) it is switched off.
 */
class OnlineSubtitles(
    private val http: OkHttpClient,
    private val dir: File,
    private val prefs: SharedPreferences,
    private val apiKey: String,
    private val userAgent: String,
) {
    val enabled get() = apiKey.isNotBlank()
    private val found = ConcurrentHashMap<String, List<SubCandidate>>()

    /** Downloads left are none until this moment (ms since 1970); 0 = there may be some. */
    val noneLeftUntil get() = prefs.getLong(NONE_LEFT_UNTIL, 0)
    fun downloadsLeft(now: Long = System.currentTimeMillis()) = now >= noneLeftUntil

    /** The viewer's timing correction for these subtitles, in ms (positive: the lines come later). */
    fun offset(contentKey: String): Long = prefs.getLong("$OFFSET$contentKey", 0)
    fun setOffset(contentKey: String, ms: Long) {
        prefs.edit().apply { if (ms == 0L) remove("$OFFSET$contentKey") else putLong("$OFFSET$contentKey", ms) }.apply()
    }

    /** Subtitles downloaded before for this film or episode in this language; costs nothing. */
    suspend fun saved(contentKey: String, language: String): SavedSubtitles? = withContext(Dispatchers.IO) {
        val f = file(contentKey, language)
        if (!f.exists()) return@withContext null
        runCatching {
            val meta = java.util.Properties().apply { File(f.path + ".meta").takeIf { it.exists() }?.inputStream()?.use { load(it) } }
            f.setLastModified(System.currentTimeMillis())   // recently used: kept longest
            SavedSubtitles(SubtitleCues.parseSrt(f.readText()), meta.getProperty("fps")?.toDoubleOrNull(), meta.getProperty("release").orEmpty())
        }.getOrNull()?.takeIf { it.cues.cues.isNotEmpty() }
    }

    /** What OpenSubtitles has for [w] in the viewer's language. Free; an empty list when nothing or no answer. */
    suspend fun search(w: SubtitleWanted): List<SubCandidate> = withContext(Dispatchers.IO) {
        if (!enabled) return@withContext emptyList()
        val key = "${w.contentKey}|${w.language}"
        found[key]?.let { return@withContext it }
        val list = runCatching {
            val req = request(searchUrl(w)).get().build()
            http.newCall(req).execute().use { r ->
                if (!r.isSuccessful) return@use null
                JsonReader.of(r.body!!.source()).readJsonValue().asObj()?.let(::candidates)
            }
        }.getOrNull() ?: return@withContext emptyList()
        // Episode searches by name can return other episodes: only this one.
        list.also { found[key] = it }
    }

    /** Downloads [c] for [w] and keeps it on the TV. */
    suspend fun download(w: SubtitleWanted, c: SubCandidate): DownloadResult = withContext(Dispatchers.IO) {
        if (!enabled) return@withContext DownloadResult.Failed
        if (!downloadsLeft()) return@withContext DownloadResult.NoneLeft
        val answer = runCatching {
            val body = """{"file_id":${c.fileId}}""".toRequestBody("application/json".toMediaType())
            http.newCall(request(BASE.toHttpUrl().newBuilder().addPathSegment("download").build()).post(body).build()).execute().use { r ->
                val json = runCatching { JsonReader.of(r.body!!.source()).readJsonValue().asObj() }.getOrNull()
                r.code to json
            }
        }.getOrNull() ?: return@withContext DownloadResult.Failed
        val (code, json) = answer
        if (code == 406 || code == 429 && json?.str("message")?.contains("download", ignoreCase = true) == true) {
            noneLeft(json); return@withContext DownloadResult.NoneLeft
        }
        val link = json?.str("link")
        if (code !in 200..299 || link == null) return@withContext DownloadResult.Failed
        if (json.int("remaining") == 0) noneLeft(json)
        val text = runCatching {
            http.newCall(Request.Builder().url(link).header("User-Agent", userAgent).build()).execute().use { r -> if (r.isSuccessful) r.body!!.string() else null }
        }.getOrNull() ?: return@withContext DownloadResult.Failed
        val cues = SubtitleCues.parseSrt(text)
        if (cues.cues.isEmpty()) return@withContext DownloadResult.Failed
        runCatching {
            dir.mkdirs()
            val f = file(w.contentKey, w.language)
            f.writeText(text)
            File(f.path + ".meta").writeText("fps=${c.fps ?: ""}\nrelease=${c.release.replace('\n', ' ')}\nfile=${c.fileId}\n")
            tidy()
        }
        DownloadResult.Done(SavedSubtitles(cues, c.fps, c.release))
    }

    private fun noneLeft(json: JsonObj?) {
        val until = json?.str("reset_time_utc")?.let { runCatching { java.time.Instant.parse(it).toEpochMilli() }.getOrNull() }
            ?: (System.currentTimeMillis() + 6 * 3600_000L)   // unknown: try again in a few hours, not all day
        prefs.edit().putLong(NONE_LEFT_UNTIL, until).apply()
    }

    private fun request(url: HttpUrl) = Request.Builder().url(url)
        .header("Api-Key", apiKey).header("User-Agent", userAgent).header("Accept", "application/json")

    private fun file(contentKey: String, language: String): File {
        val hash = MessageDigest.getInstance("SHA-1").digest("$contentKey|$language".toByteArray()).joinToString("") { "%02x".format(it) }
        return File(dir, "$hash.srt")
    }

    /** At most [KEEP] subtitle files: the ones not watched for longest go first. */
    private fun tidy() {
        val all = dir.listFiles { f -> f.name.endsWith(".srt") }?.sortedByDescending { it.lastModified() } ?: return
        all.drop(KEEP).forEach { it.delete(); File(it.path + ".meta").delete() }
    }

    companion object {
        const val BASE = "https://api.opensubtitles.com/api/v1"
        private const val NONE_LEFT_UNTIL = "none_left_until"
        private const val OFFSET = "offset:"
        private const val KEEP = 300

        /**
         * The search address. OpenSubtitles wants its parameters in alphabetical order and in lower case
         * (otherwise it answers with a redirect). By TMDB id when the catalog has one, else by name.
         */
        fun searchUrl(w: SubtitleWanted): HttpUrl {
            val p = sortedMapOf("languages" to language(w.language))
            if (w.episode) {
                if (w.tmdbId != null) p["parent_tmdb_id"] = w.tmdbId else p["query"] = w.name.lowercase()
                p["season_number"] = w.season.toString()
                p["episode_number"] = w.number.toString()
            } else {
                if (w.tmdbId != null) p["tmdb_id"] = w.tmdbId else {
                    p["query"] = w.name.lowercase()
                    w.year?.let { p["year"] = it.toString() }
                }
            }
            return BASE.toHttpUrl().newBuilder().addPathSegment("subtitles").apply { p.forEach { (k, v) -> addQueryParameter(k, v) } }.build()
        }

        /** The TV's language code as OpenSubtitles writes it (it splits Portuguese and Chinese). */
        fun language(code: String): String = when (val c = code.lowercase().substringBefore('-').substringBefore('_')) {
            "pt" -> "pt-pt"
            "zh" -> "zh-cn"
            "nb", "nn" -> "no"
            else -> c
        }

        fun candidates(json: JsonObj): List<SubCandidate> = json.list("data").mapNotNull { it.asObj()?.obj("attributes") }.mapNotNull { a ->
            val file = a.list("files").firstNotNullOfOrNull { it.asObj()?.long("file_id") } ?: return@mapNotNull null
            SubCandidate(
                fileId = file,
                language = a.str("language").orEmpty(),
                release = a.str("release").orEmpty(),
                fps = a.double("fps")?.takeIf { it > 0 },
                downloads = a.int("download_count") ?: 0,
                trusted = a.bool("from_trusted"),
                hearingImpaired = a.bool("hearing_impaired"),
                machine = a.bool("machine_translated") || a.bool("ai_translated"),
                foreignOnly = a.bool("foreign_parts_only"),
            )
        }
    }
}
