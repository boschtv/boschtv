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
    private val ufc = Regex("(^| )ufc( |$)")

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

    /** Whether a programme called [title] is the UFC night [t]: its number, its main event, or only "UFC" at that time. */
    fun shows(t: Tournament, title: String): Boolean {
        val name = Names.fold(title)
        if (t.id.startsWith("fight.")) return key(title) == t.words.first()
        if (!ufc.containsMatchIn(name)) return mainEvent(t)?.let { (one, other) -> " vs " in name && " $one " in " $name " && " $other " in " $name " } == true
        val no = number(title)?.takeIf { it.startsWith("ufc ") && !it.startsWith("ufc fight night") }
        return no == null || no == t.words.first()
    }

    /** The last names of the two the night is named after, folded. */
    private fun mainEvent(t: Tournament): Pair<String, String>? = fighters(t.name)

    /**
     * The fight nights of the guide itself, for what no scoreboard has (boxing, kickboxing, wrestling): one night per
     * pair of names or number, with every channel that has it. Two channels at the same time, or a pay-per-view
     * channel, tell a real night from an old fight shown again. One of them has to say it is a fight: a pay-per-view
     * channel often gives only the two names. [taken]: the UFC nights, which have a tile already.
     */
    fun nights(guide: List<GuideItem>, taken: List<Tournament>, now: Long): List<Tournament> =
        guide.filter { it.stop - it.start >= 60 * 60_000L && it.stop > now - 2 * 3_600_000L }
            // The two names or the number first: few programmes have them, and which sport it is takes longer to find out.
            .mapNotNull { item -> key(item.title)?.let { it to item } }
            .filter { (_, it) -> !around.containsMatchIn(Names.fold(it.title)) && (kindOf(it) ?: SportKind.FIGHTING) == SportKind.FIGHTING && taken.none { t -> shows(t, it.title) } }
            .groupBy({ it.first }, { it.second })
            .filterValues { items -> items.any { kindOf(it) == SportKind.FIGHTING } }
            .mapNotNull { (key, items) ->
                val first = items.sortedBy { it.start }.firstOrNull { a -> a.eventChannel || items.any { it.channelKey != a.channelKey && abs(it.start - a.start) <= 90 * 60_000L } } ?: return@mapNotNull null
                // As the guide writes it, when it has the night: channel names are all capitals.
                val named = items.filter { !it.eventChannel && abs(it.start - first.start) <= 90 * 60_000L }.minByOrNull { it.start } ?: first
                val title = named.title.substringAfter(": ", named.title).trim()
                val end = items.filter { it.start < first.stop }.maxOf { it.stop }
                Tournament("fight.$key", title, SportKind.FIGHTING, null, listOf(key), listOf(Session(first.start, end, emptyList())))
            }

    /** An event channel says what it shows in its whole name: "BOXING PPV 1 | FURY VS JOSHUA". */
    private fun kindOf(item: GuideItem): SportKind? =
        SportTile.kindOf(listOfNotNull(item.category), if (item.eventChannel) item.channelName else item.title, item.subtitle)

    /** The same night whoever writes it: "ufc 335", or the two last names in the order of the alphabet. */
    fun key(title: String): String? = number(title) ?: fighters(title)?.let { (a, b) -> if (a < b) "$a $b" else "$b $a" }

    private fun fits(title: String, official: String, days: Long?): Boolean {
        val name = Names.fold(official)
        if (around.containsMatchIn(name)) return false
        number(title)?.let { return "$name ".startsWith("$it ") }
        val words = name.split(' ')
        fighters(title)?.let { (one, other) -> return "vs" in words && one in words && other in words }
        // Only a name: the night has to be of this week as well.
        return days != null && abs(days) <= 7 && words.containsAll(Names.fold(title).split(' '))
    }

    private fun number(title: String): String? = if (title.none { it in '0'..'9' }) null else numbered.find(Names.fold(title))?.groupValues?.get(2)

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
