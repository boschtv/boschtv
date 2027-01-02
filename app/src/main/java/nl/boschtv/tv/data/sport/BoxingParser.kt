package nl.boschtv.tv.data.sport

import nl.boschtv.tv.core.JsonObj
import nl.boschtv.tv.core.asObj
import java.time.Instant
import java.time.LocalDate
import java.time.Period
import java.time.ZoneOffset
import kotlin.math.abs
import kotlin.math.roundToInt

/** The night with its fights from the first to the main event, and what is known about that [main] one. */
data class BoxingNight(val tour: Tournament, val main: Fight)

/** A boxing night from the Wikipedia page of its main event. */
object BoxingParser {
    private const val DAY = 86_400_000L
    private val BELTS = listOf("WBA", "WBC", "IBF", "WBO", "IBO", "The Ring")
    private val months = listOf("january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december")
    private val onPoints = setOf(Ending.UNANIMOUS, Ending.MAJORITY, Ending.SPLIT, Ending.DECISION, Ending.DRAW)

    private class Row(val group: String?, val a: String, val b: String, val won: Boolean, val end: End?, val rounds: Int?)
    private class Result(val winner: Int, val end: End?, val rounds: Int?, val judges: List<Pair<Int, Int>>)

    /** The page among the answers that is about the fight of [night]: both names in its title, and fought within two days of it. */
    fun night(root: JsonObj?, night: Tournament): BoxingNight? {
        val session = night.sessions.firstOrNull() ?: return null
        val names = night.words.firstOrNull().orEmpty().split(' ').takeIf { it.size == 2 } ?: return null
        val pages = root?.obj("query")?.list("pages").orEmpty().mapNotNull { it.asObj() }.sortedBy { it.int("index") ?: 99 }
        return pages.firstNotNullOfOrNull { page ->
            val words = Names.fold(page.str("title").orEmpty()).split(' ')
            if (!names.all { it in words }) return@firstNotNullOfOrNull null
            val revision = page.list("revisions").firstOrNull().asObj()
            val text = clean(revision?.obj("slots")?.obj("main")?.str("content").orEmpty())
            val box = infobox(text) ?: return@firstNotNullOfOrNull null
            if (dates(box["fight date"].orEmpty()).none { abs(it.ms + DAY / 2 - session.start) < 2 * DAY }) return@firstNotNullOfOrNull null
            read(text, box, night, session, revision?.str("timestamp")?.let { runCatching { Instant.parse(it).toEpochMilli() }.getOrNull() })
        }
    }

    private val LocalDate.ms: Long get() = atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()

    private fun read(text: String, box: Map<String, String>, night: Tournament, session: Session, updated: Long?): BoxingNight? {
        val one = plain(box["fighter1"].orEmpty())
        val two = plain(box["fighter2"].orEmpty())
        if (one.isEmpty() || two.isEmpty()) return null
        val both = { r: Row -> same(r.a, one) && same(r.b, two) || same(r.a, two) && same(r.b, one) }
        val rows = tables(text).firstOrNull { it.any(both) }.orEmpty()
        val row = rows.firstOrNull(both)
        val said = result(plain(box["result"].orEmpty()), one, two)
        val end = row?.end ?: said.end
        val winner = if (row != null && row.won) (if (same(row.a, one)) 1 else 2) else said.winner
        val main = bout(night, session, "main", row?.group, one, two, winner,
            OnCard(row?.rounds ?: said.rounds, if (end == null) emptyList() else said.judges, ending = end), record(box["record1"]), record(box["record2"]))
        // The winner is named first in the table: in the order of the alphabet it gives nothing away.
        val others = rows.filter { it !== row }.mapIndexed { i, r ->
            val turned = Names.fold(Side(r.b).last) < Names.fold(Side(r.a).last)
            bout(night, session, "$i", r.group, if (turned) r.b else r.a, if (turned) r.a else r.b, if (!r.won) 0 else if (turned) 2 else 1, OnCard(r.rounds, ending = r.end))
        }
        val place = plain(box["location"].orEmpty()).replace(Regex("""\.(?= )"""), ",").replace(Regex(""", ?U\.?S\.?A?\.?$"""), "")
        val tour = Tournament(night.id, night.name, night.kind, place.ifEmpty { night.place }, night.words,
            listOf(session.copy(bouts = others.reversed() + main)), "Wikipedia, CC BY-SA 4.0", updated)
        val titles = plain(box["titles"].orEmpty())
        return BoxingNight(tour, Fight(fighter(box, 1), fighter(box, 2), end, titles = BELTS.filter { it in titles }))
    }

    /** "Canelo Álvarez" and "Saúl Álvarez" are the same one on a page about one fight: the surname decides. */
    private fun same(a: String, b: String): Boolean = Names.fold(Side(a).last) == Names.fold(Side(b).last)

    private fun bout(t: Tournament, s: Session, id: String, group: String?, one: String, two: String, winner: Int, card: OnCard, record1: String? = null, record2: String? = null) =
        Bout("${t.id}.$id", Stage.CARD, 0, s.start, if (card.ending != null) EventState.DONE else EventState.PRE,
            Side(one, record = record1, winner = winner == 1), Side(two, record = record2, winner = winner == 2), group, card = card)

    private fun fighter(box: Map<String, String>, n: Int): Fighter {
        fun of(key: String) = box["$key$n"].orEmpty()
        return Fighter(
            nickname = plain(of("nickname")).substringBefore('\n').trim('"', '“', '”', '(', ')').trim().ifEmpty { null },
            record = record(box["record$n"]),
            age = age(of("age")),
            height = height(of("height")),
            reach = height(of("reach")),
            weight = weight(of("weight")),
            stance = Stance.of(plain(of("style"))),
        )
    }

    /* One value of the box at the top. */

    /** "12–1 (7 KOs)" and "36–2–1 (25 KO)" as "12-1" and "36-2-1", as ESPN writes them. */
    private fun record(raw: String?): String? =
        Regex("""^(\d+)[–-](\d+)(?:[–-](\d+))?""").find(plain(raw.orEmpty()).replace(Regex("""\s*([–-])\s*"""), "$1"))
            ?.groupValues?.drop(1)?.filter { it.isNotEmpty() }?.joinToString("-")

    /** From the day of birth and the day of the fight, in either order, or only a number. */
    private fun age(raw: String): Int? {
        val at = dates(raw).sorted()
        if (at.size < 2) return Regex("""^(\d\d)\b""").find(plain(raw))?.groupValues?.get(1)?.toInt()
        return Period.between(at.first(), at.last()).years
    }

    private const val PART = """(?:\+\d/\d|[½¼¾])?"""
    private val metres = Regex("""m *= *(\d\.\d+)""")
    private val feet = Regex("""(\d) *(?:ft|feet|′|')""")
    private val feetOf = Regex("""ft *= *(\d)""")
    private val inches = Regex("""(\d+(?:\.\d+)?$PART) *(?:in\b|″|")""")
    private val inchesOf = Regex("""in *= *(\d+(?:\.\d+)?$PART)""")
    private val pounds = Regex("""(\d{2,3}(?:\.\d+)?$PART) *(?:lb|pounds|\|lb)""")
    private val parted = Regex("""(\d+(?:\.\d+)?)(?:\+(\d)/(\d)|([½¼¾]))?""")

    /** "5 ft 7+1/2 in", "{{height|ft=6|in=1}}" or "{{height|m=1.91}}", in cm. */
    private fun height(raw: String): Int? {
        metres.find(raw)?.let { return (it.groupValues[1].toDouble() * 100).roundToInt() }
        val ft = (feet.find(raw) ?: feetOf.find(raw))?.groupValues?.get(1)
        val inch = (inches.find(raw) ?: inchesOf.find(raw))?.groupValues?.get(1)
        if (ft == null && inch == null) return null
        return (((ft?.toInt() ?: 0) * 12 + (inch?.let(::number) ?: 0.0)) * INCH).roundToInt()
    }

    /** In kg, to a tenth. */
    private fun weight(raw: String): Double? = pounds.find(raw)?.let { (number(it.groupValues[1]) * POUND * 10).roundToInt() / 10.0 }

    /** "223+1/2", "223½" and "216.6". */
    private fun number(raw: String): Double {
        val (whole, over, under, sign) = parted.matchEntire(raw)?.destructured ?: return 0.0
        val part = when {
            over.isNotEmpty() -> over.toDouble() / under.toDouble()
            sign == "½" -> 0.5
            sign == "¼" -> 0.25
            sign == "¾" -> 0.75
            else -> 0.0
        }
        return whole.toDouble() + part
    }

    private val day = Regex("""([A-Za-z]{3,9}) +(\d{1,2}),? +(\d{4})|(\d{1,2}) +([A-Za-z]{3,9}),? +(\d{4})|(\d{4}) *\| *(\d{1,2}) *\| *(\d{1,2})""")

    /** Every day named in [raw]: "December 19, 2025", "18 May 2024" and "1988|9|15". */
    private fun dates(raw: String): List<LocalDate> = day.findAll(raw).mapNotNull { m ->
        val g = m.groupValues
        val name = g[1] + g[5]
        val month = if (name.isEmpty()) g[8].toInt() else months.indexOf(name.lowercase()) + 1
        runCatching { LocalDate.of((g[3] + g[6] + g[7]).toInt(), month, (g[2] + g[4] + g[9]).toInt()) }.getOrNull()
    }.toList()

    /** "Usyk wins by 12-round split decision (115–112, 114–113, 113–114)": the judges' totals are the winner's first. */
    private fun result(said: String, one: String, two: String): Result {
        val how = if (said.isEmpty()) null else inWords(said.lowercase())
        val by = Names.fold(said.split(Regex(" (?:wins|won|defeat|def)")).first()).split(' ')
        fun won(name: String) = Names.fold(Side(name).last).substringBefore(' ') in by
        val winner = when {
            how == null || how == Ending.DRAW || how == Ending.NO_CONTEST -> 0
            won(one) -> 1
            won(two) -> 2
            else -> 0
        }
        val judges = Regex("""(\d{2,3}) ?[–-] ?(\d{2,3})""").findAll(said).map { it.groupValues[1].toInt() to it.groupValues[2].toInt() }
            .map { (a, b) -> if (winner == 2) b to a else a to b }.toList()
        val full = Regex("""(\d+)[- ]round""").find(said)?.groupValues?.get(1)?.toInt()
        val round = Regex("""(\d+)(?:st|nd|rd|th)[- ]round|round (\d+)""", RegexOption.IGNORE_CASE).find(said)?.let { (it.groupValues[1] + it.groupValues[2]).toInt() }
        return Result(winner, how?.let { End(it, round ?: full, null) }, full, judges)
    }

    private fun inWords(w: String): Ending? = when {
        "draw" in w -> Ending.DRAW
        "no contest" in w -> Ending.NO_CONTEST
        "disqualif" in w -> Ending.DISQUALIFIED
        "unanimous" in w -> Ending.UNANIMOUS
        "split" in w -> Ending.SPLIT
        "majority" in w -> Ending.MAJORITY
        Regex("""\brtd\b|retire|corner""").containsMatchIn(w) -> Ending.RETIRED
        Regex("""\btko\b|technical knockout""").containsMatchIn(w) -> Ending.TKO
        Regex("""\bko\b|knockout""").containsMatchIn(w) -> Ending.KO
        "decision" in w || "points" in w -> Ending.DECISION
        else -> null
    }

    /** The short names of the table. Nobody won ("vs."): then a decision is a draw. */
    private fun short(w: String, won: Boolean): Ending? {
        val s = w.uppercase().filter { it in 'A'..'Z' }
        return when {
            s == "NC" -> Ending.NO_CONTEST
            !won -> if (s in setOf("D", "DRAW", "UD", "MD", "SD", "PTS", "TD")) Ending.DRAW else null
            else -> when (s) {
                "KO" -> Ending.KO
                "TKO" -> Ending.TKO
                "RTD" -> Ending.RETIRED
                "DQ" -> Ending.DISQUALIFIED
                "UD" -> Ending.UNANIMOUS
                "MD" -> Ending.MAJORITY
                "SD" -> Ending.SPLIT
                "PTS", "TD" -> Ending.DECISION
                else -> null
            }
        }
    }

    /* The page. */

    private val comment = Regex("""<!--[\s\S]*?-->""")
    private val refAlone = Regex("""<ref[^>]*/>""")
    private val ref = Regex("""<ref[^>]*>[\s\S]*?</ref>""")

    private fun clean(text: String): String = text.replace(comment, "").replace(refAlone, "").replace(ref, "").replace("&nbsp;", " ").replace("&ndash;", "–")

    /** [text] cut at every [at] that is not inside a link or a template. */
    private fun cut(text: String, at: String): List<String> {
        val all = mutableListOf<String>()
        var depth = 0
        var from = 0
        var i = 0
        while (i < text.length) {
            when {
                text.startsWith("[[", i) || text.startsWith("{{", i) -> { depth++; i += 2 }
                text.startsWith("]]", i) || text.startsWith("}}", i) -> { depth--; i += 2 }
                depth == 0 && text.startsWith(at, i) -> { all += text.substring(from, i); i += at.length; from = i }
                else -> i++
            }
        }
        all += text.substring(from)
        return all
    }

    private fun infobox(text: String): Map<String, String>? {
        val from = Regex("""\{\{ *infobox *boxing *match""", RegexOption.IGNORE_CASE).find(text)?.range?.first ?: return null
        var depth = 0
        var end = from
        do {
            if (text.startsWith("{{", end)) { depth++; end += 2 } else if (text.startsWith("}}", end)) { depth--; end += 2 } else end++
        } while (depth > 0 && end < text.length)
        // Cut off halfway, as by a page that is being changed: nothing to rely on.
        if (depth > 0) return null
        return cut(text.substring(from + 2, end - 2), "|").filter { it.indexOf('=') > 0 }
            .associate { it.substringBefore('=').trim().lowercase() to it.substringAfter('=').trim() }
    }

    private val lineBreak = Regex("""<br *\/?>""", RegexOption.IGNORE_CASE)
    private val tag = Regex("""<[^>]*>""")
    private val said = Regex("""\{\{ *(?:abbr|nowrap|small) *\|([^|{}]*)(?:\|[^{}]*)?\}\}""", RegexOption.IGNORE_CASE)
    private val template = Regex("""\{\{[^{}]*\}\}""")
    private val link = Regex("""\[\[(?:[^\[\]|]*\|)?([^\[\]]*)\]\]""")
    private val quotes = Regex("""'{2,}""")
    private val spaces = Regex("""\s+""")

    /** The words as a reader sees them, a line break as one. */
    private fun plain(raw: String): String {
        var s = raw.replace(lineBreak, "\n").replace(tag, "").replace(said, "$1")
        while (template.containsMatchIn(s)) s = s.replace(template, "")
        return s.replace(link, "$1").replace(quotes, "").split('\n').map { it.replace(spaces, " ").trim() }.filter { it.isNotEmpty() }.joinToString("\n")
    }

    /** Every table that has fights in it, the main event first as on the page. */
    private fun tables(text: String): List<List<Row>> = text.split("\n{|").drop(1)
        .map { table -> table.substringBefore("\n|}").split(Regex("""\n\|-[^\n]*""")).mapNotNull(::row) }.filter { it.isNotEmpty() }

    private val versus = Regex("""(def|vs|d|v)\.?""", RegexOption.IGNORE_CASE)
    private val champion = Regex(""" *\((?:c|ic|[a-z]{1,3}|[^)]*champion[^)]*)\)""", RegexOption.IGNORE_CASE)
    private val rounds = Regex("""(\d{1,2})(?: *(?:/|\() *(\d{1,2})\)?)?""")
    private val clock = Regex("""\d{1,2}:\d\d""")

    private fun row(lines: String): Row? {
        val cells = "\n$lines".split("\n|").drop(1).flatMap { cut(it, "||") }.map { raw ->
            // 'align="center" |KO': what is before the bar is how it looks.
            val parts = cut(raw, "|")
            plain(if (parts.size > 1 && '=' in parts[0]) parts.drop(1).joinToString("|") else raw)
        }
        val at = cells.indexOfFirst { versus.matches(it) }
        if (at < 1) return null
        fun name(s: String) = s.replace('\n', ' ').replace(champion, "").trim()
        val before = cells.take(at).filter { it.isNotEmpty() }
        val after = cells.drop(at + 1).dropWhile { it.isEmpty() }
        if (before.isEmpty() || after.isEmpty()) return null
        val won = cells[at].startsWith("d", ignoreCase = true)
        val rest = after.drop(1)
        val method = rest.indexOfFirst { short(it, won) != null }
        val how = rest.getOrNull(method)?.let { short(it, won) }
        val later = rest.drop(method + 1)
        val round = later.firstNotNullOfOrNull { rounds.matchEntire(it) }?.groupValues
        val n = round?.get(1)?.toInt()
        return Row(
            group = if (before.size > 1) before.first() else null, a = name(before.last()), b = name(after.first()), won = won && how != null,
            end = how?.let { End(it, n, later.firstOrNull(clock::matches)?.replace(Regex("""^0(?=\d:)"""), "")) },
            rounds = round?.get(2)?.toIntOrNull() ?: if (how == null || how in onPoints) n else null,
        )
    }
}
