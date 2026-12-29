package nl.boschtv.tv.data.sport

import com.squareup.moshi.JsonReader
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import nl.boschtv.tv.core.asObj
import okhttp3.OkHttpClient
import okhttp3.Request
import java.time.Instant
import java.time.ZoneOffset
import java.util.concurrent.TimeUnit

/**
 * The World Darts Championship, from its Wikipedia page ([DartsParser]). Filled in by people a few minutes to half an
 * hour after a match. Only asked for in the weeks it is played, and nothing waits for it: no answer is no tournament.
 */
class Darts(http: OkHttpClient) {
    private val http = http.newBuilder().callTimeout(10, TimeUnit.SECONDS).build()
    private val lock = Mutex()
    private var text: Pair<Int, String>? = null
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
            if (fresh != null) text = year to fresh
            val on = text?.let { DartsParser.worlds(year, it.second, now) }?.session(now)?.let { it.state(now) == EventState.LIVE || it.start - now in 0..30 * MINUTE } == true
            again = now + when {
                fresh == null && text?.first != year -> MINUTE   // nothing to show yet: soon again
                fresh == null || on -> 4 * MINUTE
                else -> 30 * MINUTE
            }
        }
        // Read again each time: what is on goes by the clock as well.
        text?.takeIf { it.first == year }?.let { DartsParser.worlds(year, it.second, now) }
    }

    private fun get(year: Int): String? {
        val url = "https://en.wikipedia.org/w/api.php?format=json&formatversion=2&action=parse&prop=wikitext&redirects=1&page=${year}_PDC_World_Darts_Championship"
        return http.newCall(Request.Builder().url(url).header("accept", "application/json").header("user-agent", "BoschTV (Android TV app)").build()).execute().use { resp ->
            if (!resp.isSuccessful) null else JsonReader.of(resp.body.source()).readJsonValue().asObj()?.obj("parse")?.str("wikitext")
        }
    }

    private companion object { const val MINUTE = 60_000L }
}
