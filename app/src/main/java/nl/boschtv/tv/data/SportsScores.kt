package nl.boschtv.tv.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import nl.boschtv.tv.core.Titles
import nl.boschtv.tv.data.db.ProgrammeEntity
import java.util.concurrent.ConcurrentHashMap
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.concurrent.TimeUnit

/** Optional ESPN enrichment. Failure never removes a provider's guide or playable channel. */
data class SportScore(val id: String, val title: String, val starts: Long, val state: String, val detail: String, val teams: List<List<String>>, val fetchedAt: Long, val session: String? = null, val logos: List<String> = emptyList(), val sport: String? = null) {
    // One normalization per feed response, not once per EPG programme/quality copy.
    internal val matchTeams: List<List<String>> by lazy {
        teams.map { aliases -> aliases.map { " ${Titles.fold(it)} " }.distinct() }
    }
}
class SportsScores {
    private val http = OkHttpClient.Builder().connectTimeout(5, TimeUnit.SECONDS).readTimeout(5, TimeUnit.SECONDS).build()
    private val cached = mutableMapOf<String, Pair<Long, List<SportScore>>>()
    private val paths = listOf("soccer/ned.1", "soccer/uefa.champions", "soccer/eng.1", "soccer/uefa.europa", "racing/f1", "basketball/nba", "football/nfl")
    suspend fun load(): List<SportScore> = withContext(Dispatchers.IO) {
        val now = System.currentTimeMillis()
        val today = LocalDate.now(ZoneOffset.UTC)
        val dates = today.format(DateTimeFormatter.BASIC_ISO_DATE) + "-" + today.plusDays(1).format(DateTimeFormatter.BASIC_ISO_DATE)
        paths.flatMap { path ->
            val old = cached[path]
            val ttl = if (old?.second?.any { it.state == "in" } == true) 30_000 else 300_000
            if (old != null && now - old.first < ttl) old.second else {
                val fresh = runCatching {
                    http.newCall(Request.Builder().url("https://site.api.espn.com/apis/site/v2/sports/$path/scoreboard?dates=$dates").build()).execute().use { r ->
                        check(r.isSuccessful)
                        val payload = JSONObject(r.body!!.string())
                        val events = payload.optJSONArray("events")
                        val leagueLogo = payload.optJSONArray("leagues")?.optJSONObject(0)?.let(::espnLogo)
                        (0 until (events?.length() ?: 0)).flatMap { i ->
                            val e = events!!.getJSONObject(i)
                            if (path == "racing/f1") return@flatMap parseF1Sessions(e, now, leagueLogo)
                            val start = runCatching { Instant.parse(e.getString("date")).toEpochMilli() }.getOrNull() ?: return@flatMap emptyList()
                            val status = e.optJSONObject("status") ?: return@flatMap emptyList()
                            val state = status.optJSONObject("type")?.optString("state").orEmpty()
                            val competitors = e.optJSONArray("competitions")?.optJSONObject(0)?.optJSONArray("competitors")
                            val entries = (0 until (competitors?.length() ?: 0)).map { competitors!!.getJSONObject(it) }
                            val teams = entries.mapNotNull { entry -> entry.optJSONObject("team")?.let { team ->
                                listOf("displayName", "shortDisplayName", "name").map { team.optString(it) }.filter { it.length >= 3 }
                            } }
                            val score = if (teams.size == 2 && state != "pre") entries.joinToString(" – ") { "${it.optJSONObject("team")?.optString("abbreviation").orEmpty()} ${it.optString("score")}" } else ""
                            val clock = status.optString("displayClock")
                            val detail = listOf(score, if (state == "in") clock else status.optJSONObject("type")?.optString("shortDetail").orEmpty()).filter(String::isNotBlank).joinToString(" · ")
                            val logos = entries.mapNotNull { it.optJSONObject("team")?.let(::espnLogo) }
                                .ifEmpty { listOfNotNull(espnLogo(e) ?: leagueLogo) }
                            listOf(SportScore(e.getString("id"), e.optString("name"), start, state, detail, teams, now, logos = logos, sport = path.substringBefore('/')))
                        }
                    }
                }.getOrNull()
                if (fresh != null) { cached[path] = now to fresh; fresh }
                else { cached[path] = now to old?.second.orEmpty(); old?.second.orEmpty() }
            }
        }
    }
}

/** Index one feed snapshot by broadcast time and memoize identical listings across quality copies. */
internal class SportsScoreMatcher(scores: List<SportScore>) {
    private val ordered = scores.sortedBy { it.starts }
    private data class Key(val title: String, val description: String?, val start: Long, val stop: Long, val categories: String?)
    private data class Result(val score: SportScore?)
    private val results = ConcurrentHashMap<Key, Result>()
    private val folded = ConcurrentHashMap<String, String>()

    private fun fold(text: String): String {
        if (folded.size > 4096) folded.clear()
        return folded.getOrPut(text) { Titles.fold(text) }
    }

    private fun lowerBound(time: Long): Int {
        var low = 0; var high = ordered.size
        while (low < high) {
            val middle = (low + high) ushr 1
            if (ordered[middle].starts < time) low = middle + 1 else high = middle
        }
        return low
    }

    fun match(programme: ProgrammeEntity): SportScore? {
        if (ordered.isEmpty()) return null
        val key = Key(programme.title, programme.description, programme.start, programme.stop, programme.categories)
        results[key]?.let { return it.score }
        val from = lowerBound(programme.start - 30 * 60_000L)
        val to = lowerBound(programme.stop)
        val answer = if (from >= to) null else find(programme, ordered.subList(from, to))
        if (results.size > 4096) results.clear()
        results[key] = Result(answer)
        return answer
    }

    private fun find(programme: ProgrammeEntity, candidates: List<SportScore>): SportScore? {
        val title = fold(programme.title)
        val description = fold(programme.description.orEmpty())
        if (isSportsEventExcluded(programme)) return null
        val titleMatches = candidates.filter { matchesScoreFolded(it, title, programme.start, programme.stop) }
        if (titleMatches.isNotEmpty()) return titleMatches.singleOrNull()
        if (description.isBlank()) return null
        val text = "$title $description".trim()
        return candidates.filter { matchesScoreFolded(it, text, programme.start, programme.stop) }.singleOrNull()
    }
}

private object ScoreMatcherCache {
    private var snapshot: List<SportScore>? = null
    private var matcher = SportsScoreMatcher(emptyList())
    @Synchronized fun get(scores: List<SportScore>): SportsScoreMatcher {
        if (snapshot !== scores) {
            snapshot = scores
            matcher = SportsScoreMatcher(scores)
        }
        return matcher
    }
}
internal fun sportsScoreMatcher(scores: List<SportScore>): SportsScoreMatcher = ScoreMatcherCache.get(scores)

/** Both team names and the broadcast time must agree. A lone 'Ajax' is not enough. */
fun matchesScore(score: SportScore, title: String, start: Long, stop: Long): Boolean {
    if (score.starts < start - 30 * 60_000L || score.starts >= stop) return false
    return matchesScoreFolded(score, Titles.fold(title), start, stop)
}

private fun matchesScoreFolded(score: SportScore, folded: String, start: Long, stop: Long): Boolean {
    if (isSportsRecapFolded(folded) || isSportsStudioFolded(folded)) return false
    if (score.starts < start - 30 * 60_000L || score.starts >= stop) return false
    if (score.session != null) {
        val type = f1SessionFolded(folded) ?: return false
        return type == score.session && kotlin.math.abs(score.starts - start) <= 90 * 60_000L
    }
    if (score.matchTeams.size != 2) return false
    val text = " $folded "
    return score.matchTeams.all { aliases -> aliases.any { alias -> alias in text } }
}

private val f1Words = Regex("\\b(f1|formula ?1|formule ?1|formula one)\\b")
private val otherRacingWords = Regex("\\b(?:motogp|moto ?[23e]|superbike|wsbk|formula ?[234e]|formule ?[234e]|indycar|nascar)\\b")
private val practice1 = Regex("\\b(fp1|vt1)\\b|(?:practice|training) ?1")
private val practice2 = Regex("\\b(fp2|vt2)\\b|(?:practice|training) ?2")
private val practice3 = Regex("\\b(fp3|vt3)\\b|(?:practice|training) ?3")
private val raceWords = Regex("\\b(race|wedstrijd)\\b")

/** Session type plus a narrow start window prevents qualifying scores appearing on a race replay. */
fun f1Session(title: String): String? = f1SessionFolded(Titles.fold(title))
private fun f1SessionFolded(s: String): String? {
    if (isSportsRecapFolded(s) || isSportsStudioFolded(s) || otherRacingWords.containsMatchIn(s) || !f1Words.containsMatchIn(s)) return null
    return when {
        "sprint" in s && ("qual" in s || "kwal" in s || "shootout" in s) -> "SQ"
        "sprint" in s -> "Sprint"
        "qual" in s || "kwal" in s -> "Qual"
        practice1.containsMatchIn(s) -> "FP1"
        practice2.containsMatchIn(s) -> "FP2"
        practice3.containsMatchIn(s) -> "FP3"
        raceWords.containsMatchIn(s) -> "Race"
        else -> null
    }
}

/** Only use URLs supplied by ESPN; logos are marks, not programme stills. */
private fun espnLogo(value: JSONObject): String? {
    fun valid(url: String?) = url?.takeIf { it.startsWith("https://") || it.startsWith("http://") }
    valid(value.optString("logo"))?.let { return it }
    val logos = value.optJSONArray("logos") ?: return null
    return (0 until logos.length()).firstNotNullOfOrNull { valid(logos.optJSONObject(it)?.optString("href")) }
}

private fun parseF1Sessions(event: JSONObject, now: Long, leagueLogo: String?): List<SportScore> {
    val sessions = event.optJSONArray("competitions") ?: return emptyList()
    return (0 until sessions.length()).mapNotNull { index ->
        val session = sessions.getJSONObject(index)
        val start = runCatching { Instant.parse(session.getString("date")).toEpochMilli() }.getOrNull() ?: return@mapNotNull null
        val type = session.optJSONObject("type")?.optString("abbreviation") ?: return@mapNotNull null
        val status = session.optJSONObject("status") ?: return@mapNotNull null
        val state = status.optJSONObject("type")?.optString("state").orEmpty()
        // A competitor's 'order' is not a guaranteed live position. Do not manufacture a race leader.
        val detail = listOf(type, status.optJSONObject("type")?.optString("shortDetail").orEmpty()).filter(String::isNotBlank).joinToString(" · ")
        SportScore(session.getString("id"), event.optString("name"), start, state, detail, emptyList(), now, type,
            listOfNotNull(espnLogo(event) ?: leagueLogo), sport = "racing")
    }
}
