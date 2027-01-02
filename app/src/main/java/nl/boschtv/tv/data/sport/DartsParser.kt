package nl.boschtv.tv.data.sport

import nl.boschtv.tv.core.JsonObj
import nl.boschtv.tv.core.asObj
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * The World Darts Championship from the text of its Wikipedia page: nobody else gives sets, legs and averages for
 * free. The Schedule section has a block per day, a table per session and a line per match; the bracket in the Draw
 * section often has a result hours before it. People write that page by hand, so a line that is not as expected is
 * skipped, never guessed at.
 */
object DartsParser {
    private const val MIN = 60_000L

    /** Legs that win a set. In the last set of a match it can take more. */
    private const val LEGS = 3

    private val london = ZoneId.of("Europe/London")
    private val date = DateTimeFormatter.ofPattern("d MMMM yyyy", Locale.ENGLISH)

    private val day = Regex("""\|title=\s*(?:[A-Za-z]+day,? )?(\d{1,2} [A-Za-z]+ \d{4})\s*\}\}""")
    private val caption = Regex("""\|\+[^\n]*session[^\n]*?\((\d{1,2}):(\d{2})""")
    private val number = Regex("""^\|\s*'''(\d+)'''""")
    private val roundCell = Regex("""^(\d|QF|SF|F)$""")
    private val player = Regex("""\{\{PDCFlag\|([^|}]+)([^}]*)\}\}""")
    private val average = Regex("""avg=([\d.]+)""")
    private val won = Regex("""\|\s*b\s*=\s*1""")
    private val score = Regex("""\{\{dart score\|(\d+)\|(\d+)""")
    private val drawCell = Regex("""\n\|\s*RD(\d)-(team|score|seed)(\d+)\s*=([^\n]*)""")
    private val drawSets = Regex("""^\W*(\d+)""")
    private val lastEight = Regex("""\{\{\s*(?:#invoke:bracket\|)?8TeamBracket""")
    private val highest = Regex("""\n?\|\s*high_checkout\s*=([^\n]*)""")
    private val perfect = Regex("""\n?\|\s*nine_dart\s*=([^\n]*)""")
    private val tag = Regex("""<[^>]*>""")
    private val link = Regex("""\[\[(?:[^]|]*\|)?([^]|]+)]](?:\s*\([×x](\d+)\))?""")

    /** What the bracket says of a player in one match. */
    private class Drawn(val sets: Int?, val average: Double?)

    /** The Draw section: each match by who meet in it, the seeds by name, and the part with the last eight. */
    private class Draw(val matches: Map<Set<String>, Map<String, Drawn>>, val seeds: Map<String, Int>, val finals: Map<Triple<Int, String, Int>, String>)

    /** Sets needed to win in each round: tells a match that is over from one the page is being filled in for. */
    fun toWin(stage: Stage, round: Int) = when (stage) {
        Stage.QUARTER_FINAL -> 5
        Stage.SEMI_FINAL -> 6
        Stage.FINAL -> 7
        else -> if (round <= 2) 3 else 4
    }

    /** [updated] is when the page was last changed. */
    fun worlds(year: Int, text: String, now: Long, updated: Long? = null): Tournament? {
        val from = Regex("""\n==\s*Schedule\s*==""").find(text)?.range?.last ?: return null
        val to = Regex("""\n==[^=]""").find(text, from)?.range?.first ?: text.length
        val schedule = text.substring(from, to)
        val drawn = draw(text)
        val days = day.findAll(schedule).toList()
        val sessions = days.flatMapIndexed { i, d ->
            val on = runCatching { LocalDate.parse(d.groupValues[1], date) }.getOrNull() ?: return@flatMapIndexed emptyList()
            val block = schedule.substring(d.range.last, days.getOrNull(i + 1)?.range?.first ?: schedule.length)
            val tables = caption.findAll(block).toList()
            tables.mapIndexedNotNull { n, c ->
                val time = runCatching { LocalTime.of(c.groupValues[1].toInt(), c.groupValues[2].toInt()) }.getOrNull() ?: return@mapIndexedNotNull null
                session(on.atTime(time).atZone(london).toInstant().toEpochMilli(), block.substring(c.range.last, tables.getOrNull(n + 1)?.range?.first ?: block.length), drawn)
            }
        }.sortedBy { it.start }.let { all -> all.mapIndexed { i, s -> if (now < (all.getOrNull(i + 1)?.start ?: Long.MAX_VALUE)) playing(s, now) else s } }
        if (sessions.isEmpty()) return null
        return Tournament("pdc.worlds.$year", "World Darts Championship", SportKind.DARTS, "Alexandra Palace, London",
            listOf("world darts championship", "wk darts", "wereldkampioenschap darts", "darts wm", "wm darts", "championnat du monde", "campeonato del mundo", "dunya sampiyonasi"),
            sessions, credit = "Wikipedia, CC BY-SA 4.0", updated = updated, bracket = bracket(drawn, sessions),
            highest = highest.find(text)?.groupValues?.get(1)?.takeIf { "'''170'''" in it }?.let { cell -> link.findAll(cell).associate { nameOf(it.groupValues[1]) to (it.groupValues[2].toIntOrNull() ?: 1) } }.orEmpty(),
            perfect = perfect.find(text)?.groupValues?.get(1)?.let { cell -> link.findAll(cell).map { nameOf(it.groupValues[1]) }.toSet() }.orEmpty())
    }

    /**
     * The last eight in the order of the draw, empty as long as no quarter-finalist is known. A match is the schedule's
     * where that has the same two in it. Who won goes on to the next round here, also when the page has not done so yet.
     */
    private fun bracket(draw: Draw, sessions: List<Session>): List<Bout> {
        val planned = sessions.flatMap { it.bouts }
        val all = mutableListOf<Bout>()
        for ((round, stage) in listOf(1 to Stage.QUARTER_FINAL, 2 to Stage.SEMI_FINAL, 3 to Stage.FINAL)) {
            val before = all.filter { it.stage != Stage.FINAL }.takeLast(if (round == 3) 2 else 4)
            val same = planned.filter { it.stage == stage }
            for (i in 0 until (8 shr round)) {
                fun cell(what: String, n: Int) = draw.finals[Triple(round, what, n)]
                fun name(n: Int) = cell("team", n)?.let(::nameIn) ?: before.getOrNull(n - 1)?.takeIf { round > 1 }?.sides?.firstOrNull { it.winner }?.name
                val one = name(2 * i + 1)
                val two = name(2 * i + 2)
                val known = if (one != null && two != null) same.firstOrNull { b -> b.sides.map { it.name }.toSet() == setOf(one, two) } else null
                if (known != null) { all += known; continue }
                val drawn = if (one != null && two != null) draw.matches[setOf(one, two)] else null
                val a = drawn?.get(one)?.sets
                val b = drawn?.get(two)?.sets
                val over = a != null && b != null && maxOf(a, b) >= toWin(stage, 0)
                val begun = a != null && b != null && a + b > 0
                fun side(name: String?, sets: Int?, other: Int?) = name?.let { Side(it, shortName(it), average = drawn?.get(it)?.average, score = sets.takeIf { begun }, winner = over && sets!! > other!!, seed = draw.seeds[it]) }
                all += Bout("draw.$round.${i + 1}", stage, 0, same.minOfOrNull { it.start } ?: 0, if (over) EventState.DONE else if (begun) EventState.LIVE else EventState.PRE, side(one, a, b), side(two, b, a))
            }
        }
        return if (all.take(4).all { it.sides.isEmpty() }) emptyList() else all
    }

    /** The bracket's matches by the two who meet in it (never twice in one tournament), each with what it says of both. */
    private fun draw(text: String): Draw {
        val from = Regex("""\n==\s*Draw\s*==""").find(text)?.range?.last ?: return Draw(emptyMap(), emptyMap(), emptyMap())
        val to = Regex("""\n==[^=]""").find(text, from)?.range?.first ?: text.length
        val all = mutableMapOf<Set<String>, Map<String, Drawn>>()
        val seeds = mutableMapOf<String, Int>()
        var finals = emptyMap<Triple<Int, String, Int>, String>()
        // Each part of the bracket numbers its rounds and players from 1.
        for (part in text.substring(from, to).split("\n===")) {
            val cells = drawCell.findAll(part).associate { m -> Triple(m.groupValues[1].toInt(), m.groupValues[2], m.groupValues[3].toInt()) to m.groupValues[4] }
            if (lastEight.containsMatchIn(part)) finals = cells
            for ((at, cell) in cells) if (at.second == "team") nameIn(cell)?.let { name -> cells[Triple(at.first, "seed", at.third)]?.trim()?.toIntOrNull()?.let { seeds[name] = it } }
            for ((at, one) in cells) {
                val (round, what, no) = at
                if (what != "team" || no % 2 == 0) continue
                val two = cells[Triple(round, "team", no + 1)] ?: continue
                val a = nameIn(one) ?: continue
                val b = nameIn(two) ?: continue
                fun of(cell: String, n: Int) = Drawn(cells[Triple(round, "score", n)]?.let { drawSets.find(it) }?.groupValues?.get(1)?.toIntOrNull(), averageIn(cell))
                all[setOf(a, b)] = mapOf(a to of(one, no), b to of(two, no + 1))
            }
        }
        return Draw(all, seeds, finals)
    }

    private fun session(start: Long, table: String, drawn: Draw): Session? {
        var stage = Stage.ROUND
        var round = 1
        val bouts = table.split(Regex("""\n\|-[^\n]*\n""")).mapNotNull { row ->
            val no = number.find(row.trim())?.groupValues?.get(1) ?: return@mapNotNull null
            val cells = row.trim().lineSequence().first().split("||").map { it.trim() }.drop(1).toMutableList()
            // Only the first match of a round has a cell for it, which stands for the ones below as well.
            cells.firstOrNull()?.substringAfterLast('|')?.trim()?.let { roundCell.find(it) }?.let { r ->
                cells.removeAt(0)
                when (r.value) {
                    "QF" -> { stage = Stage.QUARTER_FINAL; round = 0 }
                    "SF" -> { stage = Stage.SEMI_FINAL; round = 0 }
                    "F" -> { stage = Stage.FINAL; round = 0 }
                    else -> { stage = Stage.ROUND; round = r.value.toInt() }
                }
            }
            val one = cells.getOrNull(0)?.let(::nameIn)
            val two = cells.getOrNull(2)?.let(::nameIn)
            val inDraw = if (one != null && two != null) drawn.matches[setOf(one, two)] else null
            val parts = cells.drop(3).mapNotNull(::pair)
            // During a match people fill in the sets one by one, and the score only at its end.
            val written = cells.getOrNull(1)?.let(::pair) ?: parts.takeIf { all -> all.any { it.first + it.second > 0 } }?.filter { maxOf(it.first, it.second) >= LEGS }?.let { p -> p.count { it.first > it.second } to p.count { it.second > it.first } }
            // Whichever of the two is further.
            val ahead = inDraw?.let { d -> d[one]?.sets?.let { a -> d[two]?.sets?.let { b -> a to b } } }
                ?.takeIf { it.first + it.second > (written?.let { w -> w.first + w.second } ?: 0) }
            val sets = ahead ?: written
            val legs = if (ahead != null) emptyList() else parts
            val over = sets != null && maxOf(sets.first, sets.second) >= toWin(stage, round)
            val started = sets != null && (over || sets.first + sets.second > 0 || legs.isNotEmpty())
            Bout(no.trimStart('0').ifEmpty { no }, stage, round, start,
                if (over) EventState.DONE else if (started) EventState.LIVE else EventState.PRE,
                side(cells.getOrNull(0), sets?.first.takeIf { started }, legs.map { it.first }, over && sets!!.first > sets.second, inDraw?.get(one)?.average, drawn.seeds[one]),
                side(cells.getOrNull(2), sets?.second.takeIf { started }, legs.map { it.second }, over && sets!!.second > sets.first, inDraw?.get(two)?.average, drawn.seeds[two]))
        }
        if (bouts.isEmpty()) return null
        return Session(start, start + bouts.sumOf { minutes(it) } * MIN, bouts)
    }

    /** A match takes some three quarters of an hour in the first rounds and up to two at the end. */
    private fun minutes(b: Bout): Int = when (b.stage) {
        Stage.FINAL -> 150
        Stage.SEMI_FINAL -> 110
        Stage.QUARTER_FINAL -> 90
        else -> if (b.round <= 2) 55 else 75
    }

    /**
     * [s] with the match that is being played marked, when the page does not say which: the one after the last that has
     * a result, or a later one when by the clock it must have begun. Without a score: that nobody has written yet.
     */
    private fun playing(s: Session, now: Long): Session {
        if (now < s.start || s.state(now) != EventState.LIVE || s.bouts.any { it.state == EventState.LIVE }) return s
        var end = s.start
        val byClock = s.bouts.count { end += minutes(it) * MIN; end <= now }
        val at = maxOf(s.bouts.indexOfLast { it.state == EventState.DONE } + 1, byClock).coerceAtMost(s.bouts.lastIndex)
        if (s.bouts[at].state != EventState.PRE || s.bouts[at].sides.size < 2) return s
        return s.copy(bouts = s.bouts.mapIndexed { i, b -> if (i == at) b.copy(state = EventState.LIVE) else b })
    }

    private fun pair(cell: String): Pair<Int, Int>? = score.find(cell)?.let { it.groupValues[1].toInt() to it.groupValues[2].toInt() }

    /** Null as long as nobody is known: the cell is then empty, or has a flag only ("flag=ENG"). */
    private fun nameIn(cell: String): String? =
        player.find(cell)?.groupValues?.get(1)?.let(::nameOf)?.takeIf { it.isNotEmpty() && '=' !in it }

    /**
     * The photo of each of [names] in an answer that has both the plain title and the one with the [trade] behind it: its
     * address and its file. Only from a page about one of that trade: others have the same name.
     */
    fun photos(names: List<String>, trade: Trade, root: JsonObj?): Map<String, Pair<String, String>> {
        val query = root?.obj("query") ?: return emptyMap()
        val redirects = query.list("redirects").mapNotNull { it.asObj() }.associate { it.str("from") to it.str("to") }
        val pages = query.list("pages").mapNotNull { it.asObj() }.associateBy { it.str("title") }
        return names.mapNotNull { name ->
            listOf(name, "$name (${trade.title})").firstNotNullOfOrNull { title ->
                val page = pages[redirects[title] ?: title]?.takeIf { it.str("description").orEmpty().contains(trade.about, ignoreCase = true) }
                val url = page?.obj("thumbnail")?.str("source")
                val file = page?.str("pageimage")
                if (url != null && file != null) name to (url to file) else null
            }
        }.toMap()
    }

    /** Who made each photo and under which licence, by the name of its file with spaces. */
    fun credits(root: JsonObj?): Map<String, Pair<String, String>> = root?.obj("query")?.list("pages").orEmpty().mapNotNull { it.asObj() }.mapNotNull { page ->
        val about = page.list("imageinfo").firstOrNull().asObj()?.obj("extmetadata") ?: return@mapNotNull null
        val by = about.obj("Artist")?.str("value")?.replace(tag, "")?.replace("&amp;", "&")?.replace(Regex("""\s+"""), " ")?.trim().orEmpty()
        val licence = about.obj("LicenseShortName")?.str("value").orEmpty()
        if (by.isEmpty() || licence.isEmpty()) null else page.str("title").orEmpty().substringAfter(':') to (by to licence)
    }.toMap()

    /** Without what tells a page from another: "Ross Smith (darts player)". */
    private fun nameOf(title: String): String = title.substringBefore('(').trim()

    private fun averageIn(cell: String): Double? = average.find(cell)?.groupValues?.get(1)?.toDoubleOrNull()

    private fun side(cell: String?, sets: Int?, legs: List<Int>, winner: Boolean, drawn: Double?, seed: Int?): Side? {
        val name = nameIn(cell ?: return null) ?: return null
        return Side(name, shortName(name), average = averageIn(cell) ?: drawn, score = sets, parts = legs, winner = winner || won.containsMatchIn(cell), seed = seed)
    }

    /** "Michael van Gerwen" is "M. van Gerwen". */
    private fun shortName(name: String): String = name.split(' ').let { w -> if (w.size < 2) name else w[0].take(1) + ". " + w.drop(1).joinToString(" ") }
}
