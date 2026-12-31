package nl.boschtv.tv.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import nl.boschtv.tv.core.GuideGenre
import nl.boschtv.tv.core.SearchText
import nl.boschtv.tv.data.db.AppDatabase
import nl.boschtv.tv.data.db.Airing

/**
 * Search over live TV: channels by name or number, and what is on them by title, match, competition, kind
 * ("darts", "voetbal") or channel. Everything you can play: on now, still to come, and what aired on a channel
 * with catch-up. Every word typed must be found ("ajax psv" finds "PSV - Ajax").
 */
class LiveSearch(private val db: AppDatabase, private val live: LiveChannels, private val sport: nl.boschtv.tv.data.sport.LiveSport? = null) {

    data class Hit(val channel: LiveChannel, val airing: Airing)

    data class Hits(val channels: List<LiveChannel>, val onNow: List<Hit>, val later: List<Hit>, val again: List<Hit>) {
        val isEmpty get() = channels.isEmpty() && onNow.isEmpty() && later.isEmpty() && again.isEmpty()
    }

    suspend fun find(text: String, now: Long = System.currentTimeMillis()): Hits = withContext(Dispatchers.IO) {
        val words = words(text)
        if (words.isEmpty() || words.sumOf { it.length } < 2) return@withContext Hits(emptyList(), emptyList(), emptyList(), emptyList())
        val snap = live.snapshot()
        val number = text.trim().toIntOrNull()
        val channels = snap.all.asSequence()
            .filter { ch -> ch.number == number || all(words, fold(ch.name)) }
            .sortedWith(compareBy<LiveChannel>({ it.number != number }, { !fold(it.name).startsWith(words.first()) }, { it.number }))
            .take(30).toList()

        // The longest word asks the database (it narrows most); every word is then checked here, accents folded.
        // In another alphabet it finds more than was asked, hence the higher limit.
        val q = words.maxBy { it.length }
        val glob = SearchText.glob(words)
        val exclude = GuideGenre.ADULT
        suspend fun airings(from: Long, to: Long, latest: Boolean, limit: Int) =
            if (glob != null) db.channels().searchAiringsGlob(glob, from, to, exclude, latest, 4000)
            else db.channels().searchAirings(q, from, to, exclude, latest, limit)
        fun hits(list: List<Airing>) = list.mapNotNull { a ->
            val ch = snap.byFamily[a.family] ?: snap.of(a.channelId) ?: return@mapNotNull null
            if (!all(words, fold(listOfNotNull(a.title, a.subtitle, a.categories?.replace('|', ' '), ch.name).joinToString(" ")))) return@mapNotNull null
            Hit(ch, a)
        }.distinctBy { it.airing.title.lowercase() to it.airing.start }

        // Today's matches by their clubs: a guide that names only the league ("Keuken Kampioen Divisie") still finds them.
        val matches = runCatching { sport?.today(now) }.getOrNull().orEmpty().filter { m ->
            val e = m.event
            m.over.not() && all(words, fold(listOfNotNull(e.title, e.leagueName, e.home?.name, e.away?.name).plus(e.home?.aliases.orEmpty()).plus(e.away?.aliases.orEmpty()).joinToString(" ")))
        }.flatMap { m ->
            m.versions.map { v ->
                Hit(v.channel, Airing(v.channel.main.id, v.name, v.channel.logo, v.channel.family, m.event.start, maxOf(v.stop, m.event.start + 2 * 3_600_000L),
                    m.event.title, null, listOfNotNull(m.event.leagueName, if (v.guess) nl.boschtv.tv.ui.Texts.get(nl.boschtv.tv.R.string.channel_unsure) else null).joinToString(" · "),
                    null, GuideGenre.SPORT, null, null, null))
            }
        }
        val coming = matches + hits(airings(now, now + 8 * DAY, false, 800))
        val onNow = coming.filter { it.airing.start <= now }.sortedBy { it.channel.number }.take(30)
        // Each show once, at its next time (its page lists the others): a studio on every two hours fills no list.
        val later = coming.filter { it.airing.start > now }.distinctBy { it.airing.title.lowercase() + if (it in matches) it.channel.family else "" }.take(40)
        // Aired, and still there: a channel with catch-up, within the days it keeps.
        val again = hits(airings(now - 7 * DAY, now, true, 400))
            .filter { h -> h.airing.stop <= now && h.channel.archive &&
                h.airing.start > now - (h.channel.copies.maxOf { it.archiveDays }.takeIf { it > 0 } ?: 2) * DAY }
            .distinctBy { it.airing.title.lowercase() }.take(30)
        Hits(channels, onNow, later, again)
    }

    companion object {
        private const val DAY = 86_400_000L

        /** How search reads text: see [SearchText]. */
        fun fold(s: String): String = SearchText.fold(s)
        fun words(text: String): List<String> = SearchText.words(text)
        fun all(words: List<String>, haystack: String): Boolean = SearchText.all(words, haystack)
    }
}
