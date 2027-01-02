package nl.boschtv.tv.data.sport

import nl.boschtv.tv.core.JsonObj
import nl.boschtv.tv.core.asObj
import kotlin.math.floor

/** The home side's chance to win, 0 to 1, [at] so many periods from the start. */
data class Chance(val at: Double, val home: Double)

/** A side's best player at something, with the number that makes them so. */
data class BestPlayer(val name: String, val photo: String?, val value: String)

/** What is counted ("points"), and each side's best at it. */
data class BestPair(val what: String, val home: BestPlayer?, val away: BestPlayer?)

data class PlayerRow(val name: String, val number: String?, val photo: String?, val values: List<String>)

/** Players that are counted the same way: "passing", with what the [columns] are. */
data class PlayerTable(val what: String, val columns: List<String>, val rows: List<PlayerRow>)

/** A goal, touchdown or field goal: who made it, and what it made the score. */
data class GameScore(val period: Int, val clock: String, val home: Boolean, val player: String, val homeScore: Int, val awayScore: Int,
                     /** Rugby only: there a side scores in more than one way. */ val what: Scored? = null)

enum class Scored { TRY, CONVERTED_TRY, PENALTY_TRY, CONVERSION, PENALTY, DROP_GOAL }

data class GameSide(
    /** ESPN's own names with what they stand at: "totalRebounds" to "41", "thirdDownEff" to "10-17". */
    val numbers: Map<String, String>,
    /** The points in every period so far. */
    val periods: List<Int>,
    /** Won and lost this season: "20-13". */
    val record: String?,
    val tables: List<PlayerTable>,
    /** Rugby only: the last matches before this one, and who plays. */
    val form: List<Form> = emptyList(),
    val lineUp: LineUp? = null,
)

/** The numbers of a basketball, American football, ice hockey or rugby game. */
data class GameStats(
    val kind: SportKind,
    val home: GameSide,
    val away: GameSide,
    /** Through the game; empty where ESPN reckons none (ice hockey). */
    val chance: List<Chance>,
    val best: List<BestPair>,
    /** In the order they came; empty for basketball, which has too many. */
    val scores: List<GameScore>,
)

/** How ESPN's summary of a [GameStats] game is read. Pure rules, the same in both apps. */
object Game {
    /** [from]: ESPN's names for the players in it. [columns]: ours and ESPN's name for each. */
    private class Table(val what: String, val from: List<String>, vararg val columns: Pair<String, String>)

    /** How many minutes a period takes, and one of overtime. */
    private val LENGTH = mapOf(SportKind.BASKETBALL to (12 to 5), SportKind.AMERICAN_FOOTBALL to (15 to 10))

    /** Who leads at what, by ESPN's name for it; the rest of its list says little on a TV. */
    private val BEST = mapOf(
        SportKind.BASKETBALL to listOf("points", "rebounds", "assists"),
        SportKind.AMERICAN_FOOTBALL to listOf("passingYards", "rushingYards", "receivingYards"),
        SportKind.ICE_HOCKEY to listOf("points"),
    )

    private val TABLES = mapOf(
        SportKind.BASKETBALL to listOf(
            Table("players", listOf(""), "MIN" to "MIN", "PTS" to "PTS", "REB" to "REB", "AST" to "AST", "3P" to "3PT", "+/-" to "+/-"),
        ),
        SportKind.AMERICAN_FOOTBALL to listOf(
            Table("passing", listOf("passing"), "C/A" to "C/ATT", "YDS" to "YDS", "TD" to "TD", "INT" to "INT"),
            Table("rushing", listOf("rushing"), "CAR" to "CAR", "YDS" to "YDS", "AVG" to "AVG", "TD" to "TD"),
            Table("receiving", listOf("receiving"), "REC" to "REC", "YDS" to "YDS", "AVG" to "AVG", "TD" to "TD"),
            Table("defending", listOf("defensive"), "TOT" to "TOT", "SACK" to "SACKS", "TFL" to "TFL", "PD" to "PD"),
        ),
        SportKind.ICE_HOCKEY to listOf(
            Table("skaters", listOf("forwards", "defenses", "skaters"), "G" to "G", "A" to "A", "SOG" to "S", "+/-" to "+/-", "TOI" to "TOI"),
            Table("goalies", listOf("goalies"), "SA" to "SA", "SV" to "SV", "SV%" to "SV%", "TOI" to "TOI"),
        ),
    )

    /** The columns the players are put in order by, the most first; ESPN's own order without one. */
    private val ORDER = mapOf("players" to listOf(1), "defending" to listOf(0), "skaters" to listOf(0, 1))

    /** So many of them at most: a whole American football defence is twenty names. */
    private val MOST = mapOf("receiving" to 6, "rushing" to 4, "defending" to 6)

    /** The sports that have numbers like these. */
    fun has(kind: SportKind): Boolean = kind == SportKind.RUGBY || kind in TABLES

    /** ESPN's summary of a game; null when it has no numbers for it yet. */
    fun read(root: JsonObj, kind: SportKind): GameStats? {
        if (kind == SportKind.RUGBY) return Rugby.read(root)
        val box = root.obj("boxscore")
        val header = root.obj("header")?.list("competitions")?.firstOrNull()?.asObj()?.list("competitors").objs()
        fun side(where: String): GameSide {
            val inHeader = header.find { it.str("homeAway") == where }
            val team = box?.list("teams").objs().find { it.str("homeAway") == where }
            val id = inHeader?.str("id") ?: team?.obj("team")?.str("id")
            val numbers = mutableMapOf<String, String>()
            team?.list("statistics").objs().forEach { s -> numbers.putIfAbsent(s.str("name") ?: return@forEach, s.str("displayValue") ?: return@forEach) }
            return GameSide(
                numbers = numbers,
                periods = inHeader?.list("linescores").objs().map { number(it.str("displayValue")) },
                record = inHeader?.list("record").objs().find { it.str("type") == "total" }?.str("summary"),
                tables = tables(box?.list("players").objs().find { it.obj("team")?.str("id") == id }, kind),
            )
        }
        val home = side("home")
        val away = side("away")
        if (home.numbers.isEmpty() && home.periods.isEmpty() && home.record == null) return null
        val homeId = header.find { it.str("homeAway") == "home" }?.str("id")
        return GameStats(kind, home, away, chances(root, kind), best(root, kind, homeId, home, away), scores(root, kind, homeId))
    }

    private fun List<Any?>?.objs(): List<JsonObj> = orEmpty().mapNotNull { it.asObj() }

    /** "+20" and "31" as a number, and the whole minutes of "19:45". */
    private fun number(s: String?): Int = Regex("^[+-]?\\d+").find(s.orEmpty())?.value?.toIntOrNull() ?: 0

    /** "7:18" on a clock that counts down, as minutes left. */
    private fun left(clock: String): Double {
        val p = clock.split(":")
        return (if (p.size == 2) p[0].toIntOrNull()?.let { m -> p[1].toDoubleOrNull()?.let { m + it / 60 } } else clock.toDoubleOrNull()?.div(60)) ?: 0.0
    }

    private fun chances(root: JsonObj, kind: SportKind): List<Chance> {
        val length = LENGTH[kind] ?: return emptyList()
        val drives = root.obj("drives")
        val plays = root.list("plays").objs() + (drives?.list("previous").objs() + listOfNotNull(drives?.obj("current"))).flatMap { it.list("plays").objs() }
        val at = mutableMapOf<String, Double>()
        for (p in plays) {
            val period = p.obj("period")?.int("number") ?: continue
            val clock = p.obj("clock")?.str("displayValue") ?: continue
            at[p.str("id") ?: continue] = period - 1 + (1 - left(clock) / (if (period > 4) length.second else length.first)).coerceIn(0.0, 1.0)
        }
        // One point for every fortieth of a period: more can't be seen, and five hundred is a lot for a TV to draw.
        val out = mutableListOf<Chance>()
        for (w in root.list("winprobability").objs()) {
            val x = at[w.str("playId") ?: continue] ?: continue
            val home = w.double("homeWinPercentage") ?: continue
            val last = out.lastOrNull()
            if (last != null && x < last.at) continue
            if (last != null && out.size > 1 && floor(x * 40) == floor(last.at * 40)) out.removeAt(out.lastIndex)
            out += Chance(x, home)
        }
        return out
    }

    private fun tables(players: JsonObj?, kind: SportKind): List<PlayerTable> {
        val lists = players?.list("statistics").objs()
        return TABLES[kind].orEmpty().mapNotNull { t ->
            val rows = lists.filter { it.str("name").orEmpty() in t.from }.flatMap { l ->
                val named = l.list("names").ifEmpty { l.list("labels") }.map { it.toString() }
                val places = t.columns.map { named.indexOf(it.second) }
                l.list("athletes").objs().mapNotNull { a ->
                    val who = a.obj("athlete") ?: return@mapNotNull null
                    val name = who.str("shortName") ?: who.str("displayName") ?: return@mapNotNull null
                    // Who didn't play has no numbers.
                    val stats = a.list("stats").ifEmpty { return@mapNotNull null }
                    PlayerRow(name, who.str("jersey"), who.obj("headshot")?.str("href"), places.map { stats.getOrNull(it)?.toString() ?: "–" })
                }
            }
            val by = ORDER[t.what]
            val shown = (if (by == null) rows else rows.sortedByDescending { r -> by.sumOf { number(r.values[it]) } }).take(MOST[t.what] ?: Int.MAX_VALUE)
            if (shown.isEmpty()) null else PlayerTable(t.what, t.columns.map { it.first }, shown)
        }
    }

    private fun best(root: JsonObj, kind: SportKind, homeId: String?, home: GameSide, away: GameSide): List<BestPair> {
        val teams = root.list("leaders").objs()
        fun of(atHome: Boolean, what: String): BestPlayer? {
            val team = teams.find { (it.obj("team")?.str("id") == homeId) == atHome }
            val first = team?.list("leaders").objs().find { it.str("name") == what }?.list("leaders")?.firstOrNull()?.asObj() ?: return null
            val who = first.obj("athlete") ?: return null
            val value = first.obj("mainStat")?.str("value") ?: first.str("displayValue") ?: return null
            return BestPlayer((who.str("lastName") ?: who.str("displayName").orEmpty()).replace(Regex(" (Jr\\.?|Sr\\.?|I{2,3}|IV)$"), ""), who.obj("headshot")?.str("href"), value)
        }
        // ESPN has no leader in saves: the goalkeeper who stopped the most.
        fun keeper(side: GameSide): BestPlayer? = side.tables.find { it.what == "goalies" }?.rows?.maxByOrNull { number(it.values[1]) }
            ?.let { BestPlayer(it.name.replace(Regex("^\\S+\\. "), ""), it.photo, it.values[1]) }
        val pairs = BEST[kind].orEmpty().map { BestPair(it, of(true, it), of(false, it)) }
        return (if (kind == SportKind.ICE_HOCKEY) pairs + BestPair("saves", keeper(home), keeper(away)) else pairs).filter { it.home != null || it.away != null }
    }

    private fun scores(root: JsonObj, kind: SportKind, homeId: String?): List<GameScore> {
        val plays = when (kind) {
            SportKind.BASKETBALL -> return emptyList()
            SportKind.ICE_HOCKEY -> root.list("plays").objs().filter { it.bool("scoringPlay") }
            else -> root.list("scoringPlays").objs()
        }
        return plays.mapNotNull { p ->
            GameScore(
                period = p.obj("period")?.int("number") ?: return@mapNotNull null,
                clock = p.obj("clock")?.str("displayValue").orEmpty(),
                home = p.obj("team")?.str("id") == homeId,
                // "Emeka Egbuka 4 Yd pass from Baker Mayfield (Chase McLaughlin Kick)": what is in brackets is left out.
                player = p.list("participants").objs().find { it.str("type") == "scorer" }?.obj("athlete")?.str("displayName")
                    ?: p.str("text").orEmpty().replace(Regex("\\s*\\([^)]*\\)\\s*$"), ""),
                homeScore = p.int("homeScore") ?: 0,
                awayScore = p.int("awayScore") ?: 0,
            )
        }
    }
}
