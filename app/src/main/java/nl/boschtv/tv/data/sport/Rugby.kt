package nl.boschtv.tv.data.sport

import nl.boschtv.tv.core.JsonObj
import nl.boschtv.tv.core.asObj

/** A rugby match as ESPN's summary has it: the scores one by one, both fifteens, and for the large tournaments the numbers. */
internal object Rugby {
    /** Where the fifteen stand, by the number on their back: the full back behind, the front row at the top. */
    private val ROWS = listOf(listOf(15), listOf(11, 12, 13, 14), listOf(10, 9, 8), listOf(6, 4, 5, 7), listOf(1, 2, 3))

    /** What happened in the match, in ESPN's words. */
    private class Happened(val type: String, val minute: String, val period: Int, val home: Boolean, val player: String, val homeScore: Int, val awayScore: Int)

    private val SCORES = mapOf(
        "try" to Scored.TRY,
        "penalty try" to Scored.PENALTY_TRY,
        "conversion" to Scored.CONVERSION,
        "penalty goal" to Scored.PENALTY,
        "drop goal" to Scored.DROP_GOAL,
        "drop goal converted" to Scored.DROP_GOAL,
    )

    fun read(root: JsonObj): GameStats? {
        val header = root.obj("header")
        val competition = header?.list("competitions")?.firstOrNull()?.asObj()
        val sides = competition?.list("competitors").objs()
        fun idOf(where: String) = sides.find { it.str("homeAway") == where }?.str("id")
        val homeId = idOf("home")
        val awayId = idOf("away")
        val all = happened(competition, homeId)
        val list = scores(all)
        val points = halves(competition, list)
        val event = header?.str("id")
        fun side(home: Boolean): GameSide {
            val id = if (home) homeId else awayId
            val team = root.obj("boxscore")?.list("teams").objs().find { it.obj("team")?.str("id") == id }
            val numbers = mutableMapOf<String, String>()
            team?.list("statistics")?.firstOrNull()?.asObj()?.list("stats").objs().forEach { s -> numbers[s.str("name") ?: return@forEach] = s.str("displayValue") ?: return@forEach }
            // Only the large tournaments have those; what was scored can be counted for every match.
            if ("tries" !in numbers && all.isNotEmpty()) {
                fun count(vararg types: String) = "${all.count { it.home == home && it.type in types }}"
                numbers["tries"] = count("try", "penalty try")
                numbers["conversionGoals"] = count("conversion")
                numbers["penaltyGoals"] = count("penalty goal")
                numbers["yellowCards"] = count("yellow card")
                numbers["redCards"] = count("red card")
            }
            return GameSide(numbers, if (home) points.first else points.second, null, emptyList(), form(root, id, event), lineUp(root, home, all))
        }
        val home = side(true)
        val away = side(false)
        val empty = list.isEmpty() && home.lineUp == null && away.lineUp == null && home.form.isEmpty() && away.form.isEmpty() && home.numbers.isEmpty()
        return if (empty) null else GameStats(SportKind.RUGBY, home, away, emptyList(), emptyList(), list)
    }

    private fun happened(competition: JsonObj?, homeId: String?): List<Happened> = competition?.list("details").objs().mapNotNull { d ->
        Happened(
            type = d.obj("type")?.str("text")?.lowercase() ?: return@mapNotNull null,
            minute = d.obj("clock")?.str("displayValue").orEmpty(),
            period = d.obj("period")?.int("number") ?: 1,
            home = d.obj("team")?.str("id") == homeId,
            player = d.list("participants").firstOrNull()?.asObj()?.obj("athlete")?.str("displayName").orEmpty(),
            homeScore = d.int("homeScore") ?: 0,
            awayScore = d.int("awayScore") ?: 0,
        )
    }

    /** A try and the conversion after it are one line: that is how they are told. */
    private fun scores(all: List<Happened>): List<GameScore> = buildList {
        for (h in all) {
            val what = SCORES[h.type] ?: continue
            val last = lastOrNull()
            if (what == Scored.CONVERSION && last?.what == Scored.TRY && last.home == h.home)
                this[lastIndex] = last.copy(what = Scored.CONVERTED_TRY, homeScore = h.homeScore, awayScore = h.awayScore)
            else add(GameScore(h.period, h.minute, h.home, h.player, h.homeScore, h.awayScore, what))
        }
    }

    /**
     * The points of each half. ESPN's own are what it stood at after them, and for most leagues nought after the first:
     * the scores themselves tell better.
     */
    private fun halves(competition: JsonObj?, list: List<GameScore>): Pair<List<Int>, List<Int>> {
        if (list.isEmpty()) return emptyList<Int>() to emptyList()
        val sides = competition?.list("competitors").objs()
        fun final(where: String) = sides.find { it.str("homeAway") == where }?.int("score") ?: 0
        val half = list.lastOrNull { it.period == 1 }
        val h = half?.homeScore ?: 0
        val a = half?.awayScore ?: 0
        val status = competition?.obj("status")
        val second = list.any { it.period > 1 } || (status?.int("period") ?: 1) > 1 || status?.obj("type")?.str("state") == "post"
        return if (second) listOf(h, (final("home") - h).coerceAtLeast(0)) to listOf(a, (final("away") - a).coerceAtLeast(0)) else listOf(h) to listOf(a)
    }

    private fun lineUp(root: JsonObj, home: Boolean, all: List<Happened>): LineUp? {
        val found = root.list("rosters").objs().find { it.str("homeAway") == if (home) "home" else "away" }
        val mine = all.filter { it.home == home }
        val swaps = mine.filter { it.type == "player substituted" || it.type == "substitute on" }
        /** Who went off for the one of swap [i]: ESPN puts the two right after each other, in either order. */
        fun partner(i: Int): String? = swaps.getOrNull(if (i % 2 == 0) i + 1 else i - 1)?.takeIf { it.minute == swaps[i].minute && it.type != swaps[i].type }?.player
        fun player(p: JsonObj): Player? {
            val a = p.obj("athlete") ?: return null
            val name = a.str("displayName") ?: return null
            // Someone who bled comes back on: only how it ended counts.
            val last = swaps.lastOrNull { it.player == name }
            val on = swaps.indexOfFirst { it.player == name && it.type == "substitute on" }
            return Player(
                name = name,
                shortName = a.str("shortName") ?: name,
                number = p.str("jersey"),
                off = last?.takeIf { it.type == "player substituted" }?.minute,
                on = swaps.getOrNull(on)?.minute,
                forName = if (on < 0) null else partner(on),
                goals = mine.count { it.type == "try" && it.player == name },
                yellow = mine.any { it.type == "yellow card" && it.player == name },
                red = mine.any { it.type == "red card" && it.player == name },
            )
        }
        val players = found?.list("roster").objs().mapNotNull { player(it) }
        val (fifteen, bench) = players.partition { (it.number?.toIntOrNull() ?: 0) in 1..15 }
        val by = fifteen.associateBy { it.number?.toIntOrNull() }
        if (by.size != 15) return null
        val team = found?.obj("team")
        return LineUp(null, ROWS.map { row -> row.map { by.getValue(it) } }, bench, team?.str("color")?.ifEmpty { null }, team?.str("alternateColor")?.ifEmpty { null }, home, team?.str("id").orEmpty())
    }

    /** The matches before this one: ESPN's last five has this one too once it is over, and that would tell how it went. */
    private fun form(root: JsonObj, id: String?, event: String?): List<Form> =
        root.list("lastFiveGames").objs().find { it.obj("team")?.str("id") == id }?.list("events").objs()
            .filter { it.str("id") != event }.sortedBy { it.str("gameDate").orEmpty() }
            .mapNotNull { when (it.str("gameResult")) { "W" -> Form.WON; "D", "T" -> Form.DRAWN; "L" -> Form.LOST; else -> null } }.takeLast(5)

    private fun List<Any?>?.objs(): List<JsonObj> = orEmpty().mapNotNull { it.asObj() }
}
