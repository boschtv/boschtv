package nl.boschtv.tv.data.sport

import com.squareup.moshi.JsonReader
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import nl.boschtv.tv.core.JsonObj
import nl.boschtv.tv.core.RaceTeam
import nl.boschtv.tv.core.asObj
import okhttp3.OkHttpClient
import okhttp3.Request
import java.time.Instant
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

/**
 * What a driver did in a race. [grid]: the place they started from. [time]: the winner's own, for the others the
 * gap to it ("+1.672"); null for someone who is [lapsDown] or [out]. [lap]: their fastest ("1:27.335").
 */
data class RaceFinish(val name: String, val grid: Int?, val time: String?, val lapsDown: Int, val lap: String?, val out: Boolean)

/** The outcome of the race that began at [start]. */
data class RaceResult(val start: Long, val finishes: List<RaceFinish>)

/** A driver's season: who they drive for and how many races they won. */
data class DriverSeason(val name: String, val team: RaceTeam?, val wins: Int)

/**
 * What ESPN doesn't tell of Formula 1, from f1api.dev (free, no key): times, gaps, starting places, fastest laps
 * and wins. Filled in after a race, never during one. One person's project, so nothing may wait for it or need
 * it: a short timeout, and no answer is an empty one.
 */
class F1Api(http: OkHttpClient) {
    private class Entry(val at: Long, val value: Any?)

    private val http = http.newBuilder().callTimeout(5, TimeUnit.SECONDS).build()
    private val cache = ConcurrentHashMap<String, Entry>()

    /** The last race with a result. */
    suspend fun lastRace(): RaceResult? = cached("$API/current/last/race", F1ApiParser::race)

    suspend fun season(): List<DriverSeason> = cached("$API/current/drivers-championship", F1ApiParser::season).orEmpty()

    /** An answer is kept for a quarter of an hour, no answer for two minutes; until a new one comes the last one stands. */
    @Suppress("UNCHECKED_CAST")
    private suspend fun <T : Any> cached(url: String, parse: (JsonObj) -> T?): T? = withContext(Dispatchers.IO) {
        val hit = cache[url]
        val now = System.currentTimeMillis()
        if (hit != null && now < hit.at) return@withContext hit.value as T?
        val fresh = runCatching {
            http.newCall(Request.Builder().url(url).header("accept", "application/json").build()).execute().use { resp ->
                if (!resp.isSuccessful) null else JsonReader.of(resp.body.source()).readJsonValue().asObj()?.let(parse)
            }
        }.getOrNull()
        cache[url] = Entry(now + if (fresh != null) KEEP else RETRY, fresh ?: hit?.value)
        fresh ?: hit?.value as T?
    }

    private companion object {
        const val API = "https://f1api.dev/api"
        const val KEEP = 15 * 60_000L
        const val RETRY = 2 * 60_000L
    }
}

/** f1api.dev's JSON as our own model. */
object F1ApiParser {
    private val laps = Regex("""^\+(\d+) laps?$""")

    fun race(root: JsonObj): RaceResult? {
        val race = root.obj("races") ?: return null
        val start = runCatching { Instant.parse("${race.str("date")}T${race.str("time")}").toEpochMilli() }.getOrNull() ?: return null
        val finishes = race.list("results").mapNotNull { it.asObj() }.mapNotNull { r ->
            val name = r.obj("driver")?.str("surname") ?: return@mapNotNull null
            val said = r.str("time")?.trim().orEmpty()
            val down = laps.find(said)?.groupValues?.get(1)?.toInt() ?: 0
            val timed = said.contains(':') || said.contains('.')
            RaceFinish(name, r.int("gridPosition")?.takeIf { it > 0 }, said.takeIf { timed }, down, r.str("fastLap"), said.startsWith("DNF"))
        }
        return RaceResult(start, finishes).takeIf { finishes.isNotEmpty() }
    }

    fun season(root: JsonObj): List<DriverSeason>? = root.list("drivers_championship").mapNotNull { it.asObj() }.mapNotNull { d ->
        val id = d.str("teamId").orEmpty()
        val team = if (id == "rb") RaceTeam.RACING_BULLS else RaceTeam.of(id.replace('_', ' '))
        d.obj("driver")?.str("surname")?.let { DriverSeason(it, team, d.int("wins") ?: 0) }
    }.takeIf { it.isNotEmpty() }
}
