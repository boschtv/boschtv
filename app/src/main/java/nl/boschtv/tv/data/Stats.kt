package nl.boschtv.tv.data

import nl.boschtv.tv.core.Genre
import nl.boschtv.tv.data.db.WatchedEntity
import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId

/**
 * What the stats page shows of a profile, from what it watched ([of]). Times are in minutes. What is no longer in
 * the catalog counts in the totals, and has no name to be listed with. The smart TV app has the same in data/Stats.ts.
 */
data class Stats(
    val minutes: Long, val live: Long, val films: Int, val episodes: Int,
    /** Monday first. */
    val weekdays: List<Long>,
    /** Every month from the first one with something in it, the last [MONTHS] of them. */
    val months: List<Pair<YearMonth, Long>>,
    val titles: List<Pair<Card, Long>>, val channels: List<Pair<String, Long>>, val genres: List<Pair<Genre, Long>>,
    val longest: Pair<LocalDate, Long>?, /** Days in a row with something watched, at most. */ val streak: Int,
    /** The most episodes of one series in one go. */
    val binge: Pair<Card, Int>?,
) {
    val empty get() = minutes == 0L && films == 0 && episodes == 0

    companion object {
        /** Counted from here on. */
        val FIRST: LocalDate = LocalDate.of(2027, 1, 1)
        const val MONTHS = 12

        fun of(watched: List<WatchedEntity>, cards: Map<String, Card>, zone: ZoneId): Stats {
            fun isLive(w: WatchedEntity) = w.titleKey.startsWith(WatchedEntity.LIVE)
            // A sitting past midnight belongs to the evening it began.
            val days = sortedMapOf<LocalDate, Long>()
            for (w in watched) if (w.minutes > 0) days.merge(Instant.ofEpochSecond(w.start * 60).atZone(zone).toLocalDate(), w.minutes, Long::plus)
            val weekdays = LongArray(7)
            val perMonth = mutableMapOf<YearMonth, Long>()
            var streak = 0; var run = 0; var before: LocalDate? = null
            for ((day, minutes) in days) {
                weekdays[day.dayOfWeek.value - 1] += minutes
                perMonth.merge(YearMonth.from(day), minutes, Long::plus)
                run = if (before?.plusDays(1) == day) run + 1 else 1
                streak = maxOf(streak, run); before = day
            }
            val (live, titles) = watched.partition(::isLive)
            val perTitle = titles.groupBy { it.titleKey }.mapValues { (_, l) -> l.sumOf { it.minutes } }
            val perGenre = mutableMapOf<Genre, Long>()
            for ((key, minutes) in perTitle) for (g in Genre.of(cards[key]?.genres ?: 0L)) perGenre.merge(g, minutes, Long::plus)
            return Stats(
                minutes = watched.sumOf { it.minutes }, live = live.sumOf { it.minutes },
                films = titles.filter { it.titleKey.startsWith("m:") }.sumOf { it.done }, episodes = titles.filter { it.titleKey.startsWith("s:") }.sumOf { it.done },
                weekdays = weekdays.toList(),
                months = if (days.isEmpty()) emptyList() else generateSequence(YearMonth.from(days.firstKey())) { it.plusMonths(1) }
                    .takeWhile { it <= YearMonth.from(days.lastKey()) }.map { it to (perMonth[it] ?: 0L) }.toList().takeLast(MONTHS),
                titles = most(perTitle, 5) { cards[it] },
                channels = most(live.groupBy { it.titleKey }.mapValues { (_, l) -> l.sumOf { it.minutes } }, 3) { it.removePrefix(WatchedEntity.LIVE) },
                genres = most(perGenre, 5) { it },
                longest = days.maxByOrNull { it.value }?.toPair(), streak = streak,
                binge = titles.filter { it.titleKey.startsWith("s:") && it.done > 1 && it.titleKey in cards }.maxByOrNull { it.done }?.let { cards.getValue(it.titleKey) to it.done },
            )
        }

        private fun <K, T : Any> most(minutes: Map<K, Long>, n: Int, what: (K) -> T?): List<Pair<T, Long>> =
            minutes.entries.filter { it.value > 0 }.sortedByDescending { it.value }.asSequence().mapNotNull { (k, v) -> what(k)?.let { it to v } }.take(n).toList()
    }
}
