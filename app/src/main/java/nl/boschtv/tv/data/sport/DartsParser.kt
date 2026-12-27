package nl.boschtv.tv.data.sport

import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * The World Darts Championship from the text of its Wikipedia page: nobody else gives sets, legs and averages for
 * free. The Schedule section has a block per day, a table per session and a line per match. People write that page by
 * hand, so a line that is not as expected is skipped, never guessed at.
 */
object DartsParser {
    private const val MIN = 60_000L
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

    /** Sets needed to win in each round: tells a match that is over from one the page is being filled in for. */
    private fun toWin(stage: Stage, round: Int) = when (stage) {
        Stage.QUARTER_FINAL -> 5
        Stage.SEMI_FINAL -> 6
        Stage.FINAL -> 7
        else -> if (round <= 2) 3 else 4
    }

    fun worlds(year: Int, text: String, now: Long): Tournament? {
        val from = Regex("""\n==\s*Schedule\s*==""").find(text)?.range?.last ?: return null
        val to = Regex("""\n==[^=]""").find(text, from)?.range?.first ?: text.length
        val schedule = text.substring(from, to)
        val days = day.findAll(schedule).toList()
        val sessions = days.flatMapIndexed { i, d ->
            val on = runCatching { LocalDate.parse(d.groupValues[1], date) }.getOrNull() ?: return@flatMapIndexed emptyList()
            val block = schedule.substring(d.range.last, days.getOrNull(i + 1)?.range?.first ?: schedule.length)
            val tables = caption.findAll(block).toList()
            tables.mapIndexedNotNull { n, c ->
                val time = runCatching { LocalTime.of(c.groupValues[1].toInt(), c.groupValues[2].toInt()) }.getOrNull() ?: return@mapIndexedNotNull null
                session(on.atTime(time).atZone(london).toInstant().toEpochMilli(), block.substring(c.range.last, tables.getOrNull(n + 1)?.range?.first ?: block.length), now)
            }
        }.sortedBy { it.start }
        if (sessions.isEmpty()) return null
        return Tournament("pdc.worlds.$year", "World Darts Championship", SportKind.DARTS, "Alexandra Palace, London",
            listOf("world darts championship", "wk darts", "wereldkampioenschap darts", "darts wm", "wm darts", "championnat du monde", "campeonato del mundo", "dunya sampiyonasi"),
            sessions, credit = "Wikipedia, CC BY-SA 4.0")
    }

    private fun session(start: Long, table: String, now: Long): Session? {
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
            val sets = cells.getOrNull(1)?.let(::pair)
            val legs = cells.drop(3).mapNotNull(::pair)
            val over = sets != null && maxOf(sets.first, sets.second) >= toWin(stage, round)
            val started = sets != null && (over || sets.first + sets.second > 0 || legs.isNotEmpty())
            Bout(no.trimStart('0').ifEmpty { no }, stage, round, start,
                if (over) EventState.DONE else if (started) EventState.LIVE else EventState.PRE,
                side(cells.getOrNull(0), sets?.first.takeIf { started }, legs.map { it.first }, over && sets!!.first > sets.second),
                side(cells.getOrNull(2), sets?.second.takeIf { started }, legs.map { it.second }, over && sets!!.second > sets.first))
        }
        if (bouts.isEmpty()) return null
        // A match takes some three quarters of an hour in the first rounds and up to two at the end.
        val minutes = bouts.sumOf { b -> when (b.stage) { Stage.FINAL -> 150; Stage.SEMI_FINAL -> 110; Stage.QUARTER_FINAL -> 90; else -> if (b.round <= 2) 55 else 75 }.toInt() }
        return Session(start, start + minutes * MIN, bouts)
    }

    private fun pair(cell: String): Pair<Int, Int>? = score.find(cell)?.let { it.groupValues[1].toInt() to it.groupValues[2].toInt() }

    private fun side(cell: String?, sets: Int?, legs: List<Int>, winner: Boolean): Side? {
        val m = player.find(cell ?: return null) ?: return null
        val name = m.groupValues[1].substringBefore('(').trim().ifEmpty { return null }
        return Side(name, shortName(name), average = average.find(m.groupValues[2])?.groupValues?.get(1)?.toDoubleOrNull(),
            score = sets, parts = legs, winner = winner || won.containsMatchIn(m.groupValues[2]))
    }

    /** "Michael van Gerwen" is "M. van Gerwen". */
    private fun shortName(name: String): String = name.split(' ').let { w -> if (w.size < 2) name else w[0].take(1) + ". " + w.drop(1).joinToString(" ") }
}
