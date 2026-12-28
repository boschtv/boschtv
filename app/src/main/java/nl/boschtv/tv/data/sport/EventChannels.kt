package nl.boschtv.tv.data.sport

import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.ZoneOffset
import kotlin.math.abs

/**
 * Pay-per-view and event channels have no guide: what is on is in the channel's own name, "PPV EVENT 2 | FURY VS
 * JOSHUA UK SAT 20 DEC 8:00PM ET SAT 20 DEC 3:00PM". Read as a programme, so a match finds these channels like any
 * other. A name without a date says nothing: most of these channels are empty, or still carry last month's event.
 */
object EventChannels {
    private const val HOUR = 3_600_000L
    private val months = listOf("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec")
    private const val MONTH = "(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*"
    private const val TIME = """(\d{1,2}):(\d{2}) ?(am|pm)?"""

    /** "UK SAT 20 DEC 8:00PM", "@ Dec 13 13:30 PM ET", "2026-12-19 10:55:00". */
    private val dayFirst = Regex("""\b(uk|et|cet)? ?(?:mon|tue|wed|thu|fri|sat|sun)[a-z]* (\d{1,2}) $MONTH $TIME""", RegexOption.IGNORE_CASE)
    private val monthFirst = Regex("""@? ?\b$MONTH (\d{1,2}),? $TIME(?: ?(uk|et|est|edt|cet)\b)?""", RegexOption.IGNORE_CASE)
    private val iso = Regex("""\(?(?:start:)?(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})""", RegexOption.IGNORE_CASE)

    private class Found(val at: LocalDateTime, val zone: ZoneId?, val from: Int)

    /** The programme [name] says is on this channel around [now], or null. */
    fun read(channelKey: String, name: String, country: String?, now: Long): GuideItem? {
        if (':' !in name || name.none { it.isDigit() }) return null
        val f = runCatching { iso(name) ?: dayFirst(name, now) ?: monthFirst(name, now) }.getOrNull() ?: return null
        val at = f.at.toInstant(f.zone?.rules?.getOffset(f.at) ?: ZoneOffset.UTC).toEpochMilli()
        if (abs(at - now) > 30 * HOUR) return null
        // What stands before the event is the channel's own name and number.
        val title = name.substring(0, f.from).trim(' ', '@', '(', '|', '-', ':').substringAfterLast('|').replace(channelNumber, "").trim(' ', ':', '-')
            .ifEmpty { return null }
        // Without a time zone only the day is sure.
        val slack = if (f.zone == null) 8 * HOUR else 0L
        return GuideItem(channelKey, name, country, at - slack, at + 4 * HOUR + slack, title, null, null, null, eventChannel = true)
    }

    /** The channel itself, without the event in its name: "PPV EVENT 2". The event is the title it is shown under. */
    fun channelName(name: String): String {
        if (':' !in name || name.none { it.isDigit() }) return name
        val from = listOf(iso, dayFirst, monthFirst).firstNotNullOfOrNull { it.find(name) }?.range?.first ?: return name
        val before = name.substring(0, from)
        val own = if ('|' in before) before.substringBeforeLast('|') else channelNumber.find(before)?.value.orEmpty()
        return own.trim(' ', '|', ':', '-').ifEmpty { name }
    }

    private val numberedEvent = Regex("""\bevents? ?\d+\b""", RegexOption.IGNORE_CASE)

    /** One of a row of channels for events ("SKY SPORTS+ EVENT 3"): guides give all of them the same programme, also when only one has it. */
    fun isNumbered(channel: String): Boolean = numberedEvent.containsMatchIn(channel)

    private val channelNumber = Regex("""^[A-Za-z+ ]{2,24} ?\d{1,3} ?: ?""")

    private fun iso(name: String): Found? = iso.find(name)?.let { m ->
        val (y, mo, d, h, min) = m.destructured
        Found(LocalDateTime.of(y.toInt(), mo.toInt(), d.toInt(), h.toInt(), min.toInt()), null, m.range.first)
    }

    private fun dayFirst(name: String, now: Long): Found? = dayFirst.find(name)?.let { m ->
        val g = m.groupValues
        Found(date(g[3], g[2], g[4], g[5], g[6], now), zone(g[1]), m.range.first)
    }

    private fun monthFirst(name: String, now: Long): Found? = monthFirst.find(name)?.let { m ->
        val g = m.groupValues
        Found(date(g[1], g[2], g[3], g[4], g[5], now), zone(g[6]), m.range.first)
    }

    /** No year in these names: the one that puts it nearest to [now]. */
    private fun date(month: String, day: String, hour: String, minute: String, half: String, now: Long): LocalDateTime {
        val today = Instant.ofEpochMilli(now).atZone(ZoneOffset.UTC).toLocalDateTime()
        val h = hour.toInt().let { if (half.equals("pm", true) && it < 12) it + 12 else if (half.equals("am", true) && it == 12) 0 else it }
        return (today.year - 1..today.year + 1).mapNotNull { y -> runCatching { LocalDateTime.of(y, months.indexOf(month.lowercase()) + 1, day.toInt(), h, minute.toInt()) }.getOrNull() }
            .minBy { abs(java.time.Duration.between(today, it).toMinutes()) }
    }

    private fun zone(name: String): ZoneId? = when (name.lowercase()) {
        "uk" -> ZoneId.of("Europe/London")
        "et", "est", "edt" -> ZoneId.of("America/New_York")
        "cet" -> ZoneId.of("Europe/Amsterdam")
        else -> null
    }
}
