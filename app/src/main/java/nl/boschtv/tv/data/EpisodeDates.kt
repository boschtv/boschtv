package nl.boschtv.tv.data

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import nl.boschtv.tv.R
import nl.boschtv.tv.data.db.EpisodeEntity
import nl.boschtv.tv.ui.Texts
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.TextStyle
import java.time.temporal.ChronoUnit
import java.util.Locale

/** An episode of a series as TMDB has it, with the day it comes out ([EpisodeDates.better]). */
data class AirDate(val season: Int, val number: Int, val day: LocalDate, val name: String, val still: String)

/** When TVmaze says an episode comes out: the day where it is made, and the moment itself for a channel (a streaming service gives none). */
data class MazeDate(val season: Int, val number: Int, val day: LocalDate, val at: Instant?)

/** An episode on the calendar. [here]: this line has it; [seen]: watched to the end, or one after it was. */
data class DatedEpisode(val series: Card, val airs: AirDate, val here: Boolean, val seen: Boolean)

/** The episodes of one series that come out on one day: a tile on the calendar. */
data class DayTile(val series: Card, val first: DatedEpisode, val last: DatedEpisode)

/** An episode you cannot watch yet: the epoch day it comes out (or came out, and this line has it not), which one it is, and its name. */
data class Soon(val day: Long, val code: String, val name: String)

/**
 * When the episodes of your series come out. Pure rules, the same in both apps; [Trends.fetchAirDates] asks for the
 * dates and [EpisodeCalendar] knows which series are yours and what of them this line has.
 */
object EpisodeDates {
    /** How far back the calendar goes, and how far ahead. */
    const val BACK = 7L
    const val AHEAD = 42L
    /** In the row on the home screen: an episode of up to this many days ago you did not see yet. */
    private const val RECENT = 3L

    /** Whether there is nothing to watch of [t] yet: not out, or out and not on this line. */
    fun waits(t: DayTile): Boolean = !t.last.seen && !t.first.here

    /** How an episode is kept in a list of [Trends]; the name last, as it can hold anything. */
    fun line(a: AirDate) = "${a.day}|${a.season}|${a.number}|${a.still}|${a.name}"

    fun parse(line: String): AirDate? = runCatching {
        val p = line.split('|', limit = 5)
        AirDate(p[1].toInt(), p[2].toInt(), LocalDate.parse(p[0]), p[4], p[3])
    }.getOrNull()

    /**
     * The day an episode comes out here. TMDB only has a day, filled in by volunteers: the one in America, and for many
     * series of Apple TV a day too early. So TVmaze ([maze]) is asked too:
     *  - it knows the moment: the day that is in [zone];
     *  - a series of Apple TV ([apple]) it has a day later: that day;
     *  - anything else, and dates further apart (another way of counting the episodes): TMDB's.
     */
    fun better(tmdb: LocalDate, maze: MazeDate?, apple: Boolean, zone: ZoneId): LocalDate {
        val apart = ChronoUnit.DAYS.between(tmdb, (maze ?: return tmdb).day)
        return when {
            apart !in -1L..1L -> tmdb
            maze.at != null -> maze.at.atZone(zone).toLocalDate()
            apple && apart == 1L -> maze.day
            else -> tmdb
        }
    }

    fun near(day: LocalDate, today: LocalDate): Boolean = ChronoUnit.DAYS.between(today, day) in -BACK..AHEAD

    /**
     * The calendar: per day, oldest first, one tile per series (a daily soap can have two on a day, and some
     * services put a whole season up at once). Specials (season 0) are left out: few lines have them.
     */
    fun days(all: List<DatedEpisode>, today: LocalDate): List<Pair<LocalDate, List<DayTile>>> =
        all.filter { it.airs.season > 0 && near(it.airs.day, today) }.groupBy { it.airs.day }.toSortedMap().map { (day, eps) ->
            day to eps.groupBy { it.series.key }.values.map { of ->
                val sorted = of.sortedWith(compareBy({ it.airs.season }, { it.airs.number }))
                DayTile(sorted.first().series, sorted.first(), sorted.last())
            }.sortedBy { it.series.title }
        }

    /**
     * For the row on the home screen, one tile per series: its first episode of the last days you did not see, else
     * its next one. The soonest first.
     */
    fun next(all: List<DatedEpisode>, today: LocalDate): List<Pair<LocalDate, DayTile>> =
        days(all.filter { !it.seen && it.airs.day >= today.minusDays(RECENT) }, today)
            .flatMap { (day, tiles) -> tiles.map { day to it } }.distinctBy { it.second.series.key }

    /** How many tiles the calendar has from [today] up to and including six days on. */
    fun thisWeek(all: List<DatedEpisode>, today: LocalDate): Int =
        days(all, today).filter { (day, _) -> day >= today && day <= today.plusDays(6) }.sumOf { it.second.size }
}

/** "Today", "Tomorrow", "Yesterday", "Thursday"; further away the date: "14 January". */
fun dayWord(day: LocalDate, today: LocalDate): String = when (ChronoUnit.DAYS.between(today, day)) {
    0L -> Texts.get(R.string.today).trim()
    1L -> Texts.get(R.string.tomorrow).trim()
    -1L -> Texts.get(R.string.yesterday).trim()
    in -6L..6L -> day.dayOfWeek.getDisplayName(TextStyle.FULL, nl.boschtv.tv.ui.AppLanguage.locale).replaceFirstChar(Char::uppercase)
    else -> "${day.dayOfMonth} ${day.month.getDisplayName(TextStyle.FULL, nl.boschtv.tv.ui.AppLanguage.locale)}"
}

/** "S2 E9", or "S2 E1–8" when they come out together. */
fun episodeCode(t: DayTile): String {
    val (a, b) = t.first.airs to t.last.airs
    val first = Texts.get(R.string.episode_code, a.season, a.number)
    return if (a == b) first else if (a.season == b.season) "$first–${b.number}" else first + " – " + Texts.get(R.string.episode_code, b.season, b.number)
}

/** The word on the picture of an episode you cannot watch yet: "Tomorrow", "In 3 days"; out already: "Not here yet". */
fun soonWord(s: Soon, today: LocalDate): String = when (val days = s.day - today.toEpochDay()) {
    in Long.MIN_VALUE..0L -> Texts.get(R.string.episode_not_here)
    1L -> Texts.get(R.string.tomorrow).trim()
    else -> Texts.plural(R.plurals.in_n_days, days.toInt())
}

/** "Thursday 14 January". */
fun fullDay(day: LocalDate): String =
    "${day.dayOfWeek.getDisplayName(TextStyle.FULL, nl.boschtv.tv.ui.AppLanguage.locale).replaceFirstChar(Char::uppercase)} ${day.dayOfMonth} ${day.month.getDisplayName(TextStyle.FULL, nl.boschtv.tv.ui.AppLanguage.locale)}"

/** An episode's own name; "" for several together, and for a name that only counts ("Episode 10"). */
fun episodeName(t: DayTile): String = t.first.airs.let { a -> if (a != t.last.airs || a.name.endsWith(" ${a.number}")) "" else a.name.trim() }

/**
 * The tile of an episode: the series' name with the episode's own picture, where there is one. Under it the day (when
 * [dated]: not on the calendar itself, where it stands beside it), which episode, and whether you can watch it already.
 * One you cannot watch yet has [Card.soon], which puts that on the picture; what is said there is not said again below.
 */
fun episodeCard(t: DayTile, today: LocalDate, dated: Boolean = false): Card {
    val on = t.first.airs.day
    val soon = if (EpisodeDates.waits(t)) Soon(on.toEpochDay(), episodeCode(t), episodeName(t)) else null
    val state = if (soon == null && !t.last.seen) Texts.get(R.string.episode_ready) else null
    // "Tomorrow" is on the picture already.
    val day = if (!dated) null else if (soon != null && on == today.plusDays(1)) fullDay(on).substringBefore(' ') else dayWord(on, today)
    val art = t.first.airs.still.ifBlank { null } ?: t.series.wideImage
    // Without the progress of the series: a bar here would be of another episode.
    return t.series.copy(label = listOfNotNull(day, episodeCode(t), state).joinToString(" · "), wideImage = art, progress = if (t.last.seen) 1f else null, soon = soon)
}

/** The episode calendar of the active profile: its series, when their episodes come out, and which of them this line has. */
class EpisodeCalendar(
    private val library: Library, private val catalog: Catalog, private val trends: Trends, private val profiles: Profiles, private val scope: CoroutineScope,
) {
    private val asking = Mutex()
    /** The day [list] was last asked for: what it says of today is of that day. */
    @Volatile private var listedOn: LocalDate? = null

    /** From what is stored: nothing is waited for. A series never asked about is asked for afterwards; the screens then rebuild. */
    suspend fun list(): List<DatedEpisode> = withContext(Dispatchers.IO) {
        listedOn = LocalDate.now()
        val keys = library.calendarSeries()
        if (keys.any { !trends.knowsAirDates(it) }) scope.launch { runCatching { refresh() } }
        val dates = keys.associateWith { trends.airDates(it) }.filterValues { it.isNotEmpty() }
        val series = catalog.byKeys(dates.keys.toList())
        dates.flatMap { (key, list) ->
            val card = series[key] ?: return@flatMap emptyList()
            val has = catalog.episodes(key).map { episodeAt(it.season, it.number) }.toSet()
            val seen = library.seenUpTo(key)
            list.map { a -> episodeAt(a.season, a.number).let { at -> DatedEpisode(card, a, at in has, at <= seen) } }
        }
    }

    /** Asks for the dates that are due, for every profile; and for a series with a new episode out, whether this line has it by now. */
    suspend fun refresh() = asking.withLock {
        var news = false
        for (key in profiles.ids().flatMap { library.calendarSeries(it) }.distinct()) {
            Watching.awaitIdle()
            news = trends.fetchAirDates(key) || news
            askMissing(key)
        }
        if (news) library.changed()
    }

    /**
     * The app came to the screen, perhaps after days in the background: asks only for the series of this profile that
     * wait for an episode that is out. On another day than the rows were made, "Today" and "Tomorrow" are made again.
     */
    fun look() = scope.launch {
        delay(LOOK_AFTER_MS)   // the screen itself first
        runCatching {
            if (listedOn != null && listedOn != LocalDate.now()) library.changed()
            asking.withLock {
                for (key in library.calendarSeries()) { Watching.awaitIdle(); askMissing(key) }
            }
        }
    }

    /** Series [key] has the episodes [added] since now ([Catalog.newEpisodes]): the screens rebuild when the calendar has one of them. */
    suspend fun arrived(key: String, added: List<EpisodeEntity>) {
        if (trends.airDates(key).any { a -> added.any { it.season == a.season && it.number == a.number } }) library.changed()
    }

    /** Reads the list of series [key] again, at most once an hour, when an episode of it is out that this line did not have. */
    private suspend fun askMissing(key: String) {
        val today = LocalDate.now()
        val out = trends.airDates(key).filter { it.day <= today }
        if (out.isEmpty()) return
        val has = catalog.episodes(key).map { episodeAt(it.season, it.number) }.toSet()
        if (out.any { episodeAt(it.season, it.number) !in has }) catalog.detail(key, maxAgeMs = 3600_000L)
    }

    private companion object {
        /** How long after the app came to the screen [look] begins. */
        const val LOOK_AFTER_MS = 3000L
    }
}
