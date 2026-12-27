package nl.boschtv.tv.data.sport

import nl.boschtv.tv.core.GuideGenre
import nl.boschtv.tv.data.db.Airing
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import kotlin.math.abs

/**
 * Fight nights are the one kind of sport with an official poster: TMDB lists them as films. How a guide's
 * title ("UFC 325", "Boksen: Fury - Joshua", "WWE Survivor Series") finds the right one. Pure rules, the
 * same in both apps. Strict on purpose: another night's poster is worse than none.
 */
object FightNight {
    private const val DAY = 86_400_000L
    private val numbered = Regex("(^| )((ufc fight night|ufc|glory|pfl|bellator|ksw|cage warriors) [0-9]{1,4})( |$)")
    private val versus = Regex(" +(vs\\.?|v\\.?|tegen|gegen|contre|contra|-|–) +", RegexOption.IGNORE_CASE)
    /** A programme around the night, not the night. */
    private val around = Regex("(^| )(countdown|kickoff|pre show|post show|weigh in|press conference)( |$)")

    /** What to ask TMDB, and the year when the title alone names a night of every year. */
    data class Ask(val query: String, val year: Int?)

    fun isOne(a: Airing): Boolean = GuideGenre.any(a.genres, GuideGenre.SPORT) && !GuideGenre.any(a.genres, GuideGenre.FILM) &&
        SportTile.kindOf(a.categories.orEmpty().split('|'), a.title, a.subtitle) == SportKind.FIGHTING

    fun ask(title: String, start: Long): Ask? {
        number(title)?.let { return Ask(it, null) }
        fighters(title)?.let { (one, other) -> return Ask("$one $other", null) }
        val name = Names.fold(title)
        return if (name.contains(' ')) Ask(name, Instant.ofEpochMilli(start).atZone(ZoneOffset.UTC).year) else null
    }

    /** The place in [found] (official title, "2026-01-31") of the night the guide means, the nearest in time first; -1 when none is. */
    fun pick(title: String, start: Long, found: List<Pair<String, String?>>): Int =
        found.indices.filter { fits(title, found[it].first, daysFrom(found[it].second, start)) }
            .minByOrNull { abs(daysFrom(found[it].second, start) ?: 100_000L) } ?: -1

    private fun fits(title: String, official: String, days: Long?): Boolean {
        val name = Names.fold(official)
        if (around.containsMatchIn(name)) return false
        number(title)?.let { return "$name ".startsWith("$it ") }
        val words = name.split(' ')
        fighters(title)?.let { (one, other) -> return "vs" in words && one in words && other in words }
        // Only a name: the night has to be of this week as well.
        return days != null && abs(days) <= 7 && words.containsAll(Names.fold(title).split(' '))
    }

    private fun number(title: String): String? = numbered.find(Names.fold(title))?.groupValues?.get(2)

    /** The last names on both sides of "vs": "Boksen: Tyson Fury - Anthony Joshua 2 (herhaling)" is fury, joshua. */
    private fun fighters(title: String): Pair<String, String>? {
        val at = versus.find(title) ?: return null
        val one = last(title.substring(0, at.range.first).substringAfterLast(':')) ?: return null
        val other = last(title.substring(at.range.last + 1).split(':', '(', ',', '|', '/')[0]) ?: return null
        return one to other
    }

    private fun last(name: String): String? = Names.fold(name).split(' ').lastOrNull { it.length > 2 && it != "iii" && !it[0].isDigit() }

    private fun daysFrom(released: String?, start: Long): Long? =
        released?.let { runCatching { LocalDate.parse(it).toEpochDay() }.getOrNull() }?.let { it - start / DAY }
}
