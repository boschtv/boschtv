package nl.boschtv.tv.data.sport

import com.squareup.moshi.JsonReader
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import nl.boschtv.tv.core.JsonObj
import nl.boschtv.tv.core.asObj
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import java.time.Instant
import java.time.ZoneOffset
import java.util.concurrent.TimeUnit

/**
 * The World Darts Championship, from its Wikipedia page ([DartsParser]). Filled in by people a few minutes to half an
 * hour after a match, the sets of one being played now and then. Only asked for in the weeks it is played, and nothing waits for it: no answer is no tournament.
 */
class Darts(http: OkHttpClient) {
    private val http = http.newBuilder().callTimeout(10, TimeUnit.SECONDS).build()
    private val lock = Mutex()
    private var text: Page? = null
    private var again = 0L

    suspend fun worlds(now: Long = System.currentTimeMillis()): Tournament? = lock.withLock {
        val day = Instant.ofEpochMilli(now).atZone(ZoneOffset.UTC)
        val year = when {
            day.monthValue == 12 -> day.year + 1
            day.monthValue == 1 && day.dayOfMonth <= 5 -> day.year
            else -> return null
        }
        if (now >= again) {
            val fresh = withContext(Dispatchers.IO) { runCatching { get(year) }.getOrNull() }
            if (fresh != null) text = fresh
            val on = text?.let { DartsParser.worlds(year, it.text, now) }?.session(now)?.let { it.state(now) == EventState.LIVE || it.start - now in 0..30 * MINUTE } == true
            again = now + when {
                fresh == null && text?.year != year -> MINUTE   // nothing to show yet: soon again
                fresh == null || on -> 4 * MINUTE
                else -> 30 * MINUTE
            }
        }
        // Read again each time: what is on goes by the clock as well.
        text?.takeIf { it.year == year }?.let { DartsParser.worlds(year, it.text, now, it.changed) }
    }

    /** Photos that are free to use, of the darts players among [names] that have one. Empty without an answer. */
    suspend fun faces(names: Collection<String>): Map<String, Face> = facesLock.withLock {
        val ask = names.filter { it !in looked }.distinct()
        // Two titles a player, of the fifty that fit in one question.
        for (some in ask.chunked(25)) withContext(Dispatchers.IO) {
            runCatching {
                val found = DartsParser.photos(some, query("prop=pageimages|description&piprop=thumbnail|name&pithumbsize=330&pilicense=free&pilimit=50&redirects=1", some.flatMap { listOf(it, "$it (darts player)") }))
                val credits = if (found.isEmpty()) emptyMap() else
                    DartsParser.credits(query("prop=imageinfo&iiprop=extmetadata&iiextmetadatafilter=Artist|LicenseShortName", found.values.map { "File:" + it.second }))
                // A photo may only be shown with who made it.
                for ((name, photo) in found) credits[photo.second.replace('_', ' ')]?.let { (by, licence) -> faces[name] = Face(photo.first, by, licence) }
                looked += some
            }
        }
        faces.filterKeys { it in names }
    }

    private val facesLock = Mutex()
    private val faces = mutableMapOf<String, Face>()
    private val looked = mutableSetOf<String>()

    private class Page(val year: Int, val text: String, val changed: Long?)

    private fun get(year: Int): Page? {
        val revision = query("prop=revisions&rvprop=content|timestamp&rvslots=main&redirects=1", listOf("${year}_PDC_World_Darts_Championship"))
            ?.obj("query")?.list("pages")?.firstOrNull().asObj()?.list("revisions")?.firstOrNull().asObj() ?: return null
        val text = revision.obj("slots")?.obj("main")?.str("content") ?: return null
        return Page(year, text, revision.str("timestamp")?.let { runCatching { Instant.parse(it).toEpochMilli() }.getOrNull() })
    }

    private fun query(what: String, titles: List<String>): JsonObj? {
        val url = "https://en.wikipedia.org/w/api.php?format=json&formatversion=2&action=query&$what".toHttpUrl().newBuilder().addQueryParameter("titles", titles.joinToString("|")).build()
        return http.newCall(Request.Builder().url(url).header("accept", "application/json").header("user-agent", "BoschTV (Android TV app)").build()).execute().use { resp ->
            if (!resp.isSuccessful) null else JsonReader.of(resp.body.source()).readJsonValue().asObj()
        }
    }

    private companion object { const val MINUTE = 60_000L }
}
