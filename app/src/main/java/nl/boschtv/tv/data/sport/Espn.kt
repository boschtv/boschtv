package nl.boschtv.tv.data.sport

import com.squareup.moshi.JsonReader
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import nl.boschtv.tv.core.JsonObj
import nl.boschtv.tv.core.asObj
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.IOException
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.concurrent.ConcurrentHashMap

/**
 * Scores, tables and F1 results from ESPN's free JSON API (unofficial, no key). Answers are kept in
 * memory for a minute while something is live and longer otherwise. A failed request gives the last
 * answer we had, or nothing. Only [events] says so when not one league could be reached: no answer is not "no matches".
 */
class Espn(http: OkHttpClient) {
    /** A request that hangs does not hold up the others behind it. */
    private val http = http.newBuilder().callTimeout(15, java.util.concurrent.TimeUnit.SECONDS).build()

    private class Entry(val at: Long, val ttl: Long, val value: Any)

    private val cache = ConcurrentHashMap<String, Entry>()

    /** One request per league: a few at a time is plenty and keeps ESPN friendly. */
    private val gate = Semaphore(8)

    /**
     * Matches of the leagues in [Leagues.soccer] on [date], plus the sessions of the current Grand Prix weekend.
     * Today also those in [Leagues.other]: other days are only asked for repeats, which are football.
     * Throws when there is no answer at all, not even an older one.
     */
    suspend fun events(date: LocalDate = LocalDate.now()): List<SportEvent> = withContext(Dispatchers.IO) {
        val day = date.format(DateTimeFormatter.BASIC_ISO_DATE)
        coroutineScope {
            val soccer = Leagues.soccer.map { lg ->
                async { cached("$SITE/soccer/${lg.code}/scoreboard?dates=$day", ::eventsTtl) { EspnParser.soccer(it, lg) } }
            }
            // F1 by date only answers on the days of the weekend itself; without a date it gives the current
            // or next Grand Prix, which is what today wants.
            val f1Url = if (date == LocalDate.now()) "$SITE/racing/f1/scoreboard" else "$SITE/racing/f1/scoreboard?dates=$day"
            val f1 = async { cached(f1Url, ::eventsTtl) { EspnParser.f1(it) } }
            // American sports are listed under the day it is there: a night game that starts at 01:30 here is yesterday's.
            val american = java.time.Instant.ofEpochMilli(System.currentTimeMillis() - 10 * HOUR).atOffset(java.time.ZoneOffset.UTC).format(DateTimeFormatter.ofPattern("yyyyMMdd"))
            val other = if (date != LocalDate.now()) emptyList() else Leagues.other.map { lg ->
                val on = if (lg.kind == SportKind.RUGBY) day else american
                async { cached("$SITE/${lg.path}/scoreboard?dates=$on", ::eventsTtl) { EspnParser.other(it, lg) } }
            }
            val answers = (soccer + f1 + other).awaitAll().filterNotNull()
            if (answers.isEmpty()) throw IOException("no scoreboard could be reached")
            answers.flatten()
        }
    }

    /** The tennis tournaments being played and the next UFC night. A big tournament is a big answer, so not every minute. */
    suspend fun tournaments(now: Long = System.currentTimeMillis()): List<Tournament> = withContext(Dispatchers.IO) {
        fun ttl(all: List<Tournament>): Long = if (all.any { t -> t.session(now)?.let { it.start - now < 15 * MINUTE && it.state(now) != EventState.DONE } == true }) 4 * MINUTE else 30 * MINUTE
        coroutineScope {
            val tennis = listOf("atp", "wta").map { tour -> async { cached("$SITE/tennis/$tour/scoreboard", ::ttl) { EspnParser.tennis(it) } } }
            val ufc = async { cached("$SITE/mma/ufc/scoreboard", ::ttl) { EspnParser.ufc(it) } }
            // A tournament for men and women is in both lists, each time whole.
            (tennis + ufc).awaitAll().flatMap { it.orEmpty() }.distinctBy { it.id }
        }
    }

    /** Stats, goals and red cards of a soccer match; null for F1 or when ESPN has nothing. */
    suspend fun summary(event: SportEvent): MatchStats? = withContext(Dispatchers.IO) {
        if (event.sport != Sport.SOCCER) return@withContext null
        val ttl = summaryTtl(event, System.currentTimeMillis())
        cached("$SITE/soccer/${event.league}/summary?event=${event.id}", { ttl }) { EspnParser.summary(it) }
    }

    /** The numbers of a basketball, American football, ice hockey or rugby game; null for another sport or when ESPN has none. */
    suspend fun game(event: SportEvent): GameStats? = withContext(Dispatchers.IO) {
        val league = Leagues.of(event.league)?.takeIf { Game.has(it.kind) } ?: return@withContext null
        val ttl = summaryTtl(event, System.currentTimeMillis())
        cached("$SITE/${path(league)}/summary?event=${event.id}", { ttl }) { Game.read(it, league.kind) }
    }

    /** One fight of the UFC night [t]; null for another night or when ESPN has nothing about it. */
    suspend fun fight(t: Tournament, b: Bout): Fight? = withContext(Dispatchers.IO) {
        val ids = b.card?.fighters?.takeIf { t.id.startsWith("ufc.") } ?: return@withContext null
        val at = "$FIGHTS/leagues/ufc/events/${t.id.removePrefix("ufc.")}/competitions/${b.id}"
        val ttl = if (b.state == EventState.LIVE) LIVE else 30 * MINUTE
        val begun = b.state != EventState.PRE
        coroutineScope {
            fun who(id: String) = async { cached("$FIGHTS/athletes/$id", { 24 * HOUR }) { UfcParser.fighter(it) } }
            fun did(id: String) = async { if (begun) cached("$at/competitors/$id/statistics", { ttl }) { UfcParser.numbers(it) } else null }
            val one = who(ids.first)
            val two = who(ids.second)
            val a = did(ids.first)
            val z = did(ids.second)
            val end = if (begun) cached("$at/status", { ttl }) { UfcParser.end(it) } else null
            val numbers = a.await()?.let { x -> z.await()?.let { x to it } }
            Fight(one.await(), two.await(), end, numbers).takeIf { it != Fight() }
        }
    }

    /** The clubs of [league], by name, to follow one; empty when ESPN can't be reached. */
    suspend fun teams(league: League): List<Team> = withContext(Dispatchers.IO) {
        cached("$SITE/${path(league)}/teams?limit=200", { 24 * HOUR }) { EspnParser.teams(it).ifEmpty { null } }.orEmpty()
    }

    /**
     * The tables of [league]; empty for a cup without one or when ESPN can't be reached. A table of years ago, which ESPN
     * still gives for leagues it no longer keeps up, is none.
     */
    suspend fun tables(league: League): List<TableGroup> = withContext(Dispatchers.IO) {
        // By half of the country: without it American football comes in eight small tables.
        val level = if (league.kind in HALVES) "?level=2" else ""
        cached("$CORE/${path(league)}/standings$level", { 15 * MINUTE }) { EspnParser.tables(it) }.orEmpty()
            .filter { (it.season ?: 0) >= LocalDate.now().year - 1 }
    }

    /** The round [league] is playing now, or else the next one. */
    suspend fun round(league: League): List<SportEvent> = withContext(Dispatchers.IO) {
        cached("$SITE/${path(league)}/scoreboard", ::eventsTtl) { matches(it, league) }.orEmpty()
    }

    /** What [league] played lately and plays soon: the months around [today], or the days for one that plays every day. */
    suspend fun matches(league: League, today: LocalDate = LocalDate.now()): List<SportEvent> = withContext(Dispatchers.IO) {
        val asked = if (league.daily) (-3L..3L).map { today.plusDays(it).format(DateTimeFormatter.BASIC_ISO_DATE) }
        else (-1L..1L).map { today.plusMonths(it).format(DateTimeFormatter.ofPattern("yyyyMM")) }
        coroutineScope {
            asked.map { d -> async { cached("$SITE/${path(league)}/scoreboard?dates=$d&limit=200", ::eventsTtl) { matches(it, league) } } }
                .awaitAll().flatMap { it.orEmpty() }.distinctBy { it.id }.sortedBy { it.start }
        }
    }

    /** The season of [club], played and to come, in every competition; empty when ESPN has none (rugby). */
    suspend fun season(club: Club): List<SportEvent> = withContext(Dispatchers.IO) {
        val football = club.kind == SportKind.FOOTBALL
        // What is to come is in one list for all competitions. What was played is not complete there: each competition has its own.
        val lists = (if (football) listOf("soccer/all/teams/${club.id}/schedule?fixture=true" to null, "soccer/all/teams/${club.id}/schedule" to null) else emptyList()) +
            club.leagues.map { "${path(it)}/teams/${club.id}/schedule" to it }
        coroutineScope {
            lists.map { (url, l) -> async { cached("$SITE/$url", ::eventsTtl) { if (football || l == null) EspnParser.soccer(it) else EspnParser.other(it, l) } } }
                .awaitAll().flatMap { it.orEmpty() }.distinctBy { it.id }.sortedBy { it.start }
        }
    }

    /** The players of [club] in [league]; empty when ESPN has none. */
    suspend fun squad(league: League, club: Club): List<Member> = withContext(Dispatchers.IO) {
        cached("$SITE/${path(league)}/teams/${club.id}/roster", { 6 * HOUR }) { EspnParser.squad(it).ifEmpty { null } }.orEmpty()
    }

    private fun matches(root: JsonObj, league: League): List<SportEvent> =
        if (league.kind == SportKind.FOOTBALL) EspnParser.soccer(root, league) else EspnParser.other(root, league)

    private fun path(league: League): String = league.path.ifEmpty { "soccer/${league.code}" }

    suspend fun f1Standings(): F1Standings? = withContext(Dispatchers.IO) {
        cached("$CORE/racing/f1/standings", { 6 * HOUR }) { EspnParser.f1Standings(it).takeIf { s -> s.drivers.isNotEmpty() } }
    }

    /** Short while a match is on or about to start, so the score keeps up; long when nothing will change. */
    private fun eventsTtl(events: List<SportEvent>): Long {
        val now = System.currentTimeMillis()
        return when {
            events.any { it.state == EventState.LIVE || it.state == EventState.PRE && it.start - now < 15 * MINUTE } -> LIVE
            events.any { it.state == EventState.PRE && it.start - now < 3 * HOUR } -> 5 * MINUTE
            else -> 30 * MINUTE
        }
    }

    @Suppress("UNCHECKED_CAST")
    private suspend fun <T : Any> cached(url: String, ttl: (T) -> Long, parse: (JsonObj) -> T?): T? {
        val hit = cache[url]
        val now = System.currentTimeMillis()
        if (hit != null && now - hit.at < hit.ttl) return hit.value as T
        val fresh = gate.withPermit { get(url) }?.let { runCatching { parse(it) }.getOrNull() }
            ?: return hit?.value as T?
        cache[url] = Entry(now, ttl(fresh), fresh)
        return fresh
    }

    private fun get(url: String): JsonObj? = runCatching {
        http.newCall(Request.Builder().url(url).header("accept", "application/json").build()).execute().use { resp ->
            if (!resp.isSuccessful) null else JsonReader.of(resp.body.source()).readJsonValue().asObj()
        }
    }.getOrNull()

    internal companion object {
        /** A minute while it is played, and from an hour and a half before: the line-ups come in then. Half an hour otherwise, but not past that. */
        fun summaryTtl(e: SportEvent, now: Long): Long = when (e.state) {
            EventState.LIVE -> LIVE
            EventState.PRE -> (e.start - 90 * MINUTE - now).coerceIn(LIVE, 30 * MINUTE)
            else -> 30 * MINUTE
        }

        const val SITE = "https://site.api.espn.com/apis/site/v2/sports"
        // Tables live under /apis/v2: the same path under /apis/site/v2 answers 404.
        const val CORE = "https://site.api.espn.com/apis/v2/sports"
        /** What is known about one fight: how it ended, the numbers and the fighters themselves. */
        const val FIGHTS = "https://sports.core.api.espn.com/v2/sports/mma"
        const val MINUTE = 60_000L
        const val HOUR = 60 * MINUTE
        const val LIVE = MINUTE
        val HALVES = setOf(SportKind.BASKETBALL, SportKind.AMERICAN_FOOTBALL, SportKind.ICE_HOCKEY)
    }
}
