package nl.boschtv.tv.data.sport

import nl.boschtv.tv.core.CameraOn
import nl.boschtv.tv.core.RaceTeam
import nl.boschtv.tv.core.Titles
import kotlin.math.abs

/**
 * A driver as the race shows them: [position] in the session, [rank] and [points] in the championship, and a
 * [photo] (cut out, on nothing). What isn't known is null.
 */
data class RaceSpot(val name: String, val position: Int?, val rank: Int?, val points: Int?, val photo: String?)

/**
 * What Formula 1's scoreboard says at [now]: the sessions of the [weekend] and the championship ([standings]).
 * [last] and [season] come from elsewhere and may be missing.
 */
class RaceBoard(val weekend: List<SportEvent>, val standings: F1Standings?, now: Long, last: RaceResult? = null, private val season: List<DriverSeason> = emptyList()) {
    /** The session on now, or the one about to start or just over; null in between. */
    val session: SportEvent? = weekend.filter { it.state == EventState.LIVE }.maxByOrNull { it.start }
        ?: weekend.filter { now > it.start - BEFORE && now < it.end + AFTER }.maxByOrNull { it.start }

    /** The session to show when asked for: [session], else the last one that was driven, else the first to come. */
    val shown: SportEvent? get() = session ?: weekend.filter { it.state == EventState.DONE }.maxByOrNull { it.start } ?: weekend.minByOrNull { it.start }

    /** The race of the weekend. */
    val race: SportEvent? = weekend.firstOrNull { it.f1?.kind == SessionKind.RACE } ?: weekend.lastOrNull()

    /** Weeks from the next race the season is over, or has yet to begin: the standings are the final ones. */
    val over: Boolean = race != null && race.state == EventState.PRE && race.start - now > BREAK

    /** Whether the drivers stand in the order of the session now; otherwise it is that of the championship. */
    val running: Boolean get() = session?.f1?.order.orEmpty().isNotEmpty()

    /** The outcome of the race in [shown]: only once it is over, and only its own, not that of the race before. */
    private val result: RaceResult? = last?.takeIf { r ->
        shown?.let { it.f1?.kind == SessionKind.RACE && it.state == EventState.DONE && abs(it.start - r.start) < SAME } == true
    }

    /** How the race went for [name]; null while there is no outcome. */
    fun finish(name: String): RaceFinish? = result?.finishes?.firstOrNull { surname(it.name) == surname(name) }

    /**
     * How far behind the car that finished just ahead [name] was ("+0.643"), and the winner's own time. Null when
     * that can't be told: of someone laps down only the laps are known.
     */
    fun interval(name: String): String? {
        val all = result?.finishes ?: return null
        val i = all.indexOfFirst { surname(it.name) == surname(name) }
        if (i <= 0) return all.getOrNull(i)?.time
        val own = gap(all[i].time) ?: return null
        val ahead = if (i == 1) 0L else gap(all[i - 1].time) ?: return null
        return (own - ahead).takeIf { it >= 0 }?.let(::plus)
    }

    /** The places [name] won (or lost, below zero) from the start to the finish; null for someone who dropped out. */
    fun gained(name: String): Int? {
        val f = finish(name)?.takeIf { !it.out } ?: return null
        val place = shown?.f1?.order?.firstOrNull { surname(it.name) == surname(name) }?.position ?: return null
        return f.grid?.let { it - place }
    }

    /** Whose lap was the fastest of the race. */
    val fastest: RaceFinish? get() = result?.finishes?.filter { it.lap != null }?.minByOrNull { millis(it.lap!!) }

    /** Who won the most places, and how many; null when nobody won any. */
    val climber: Pair<RaceFinish, Int>? get() = result?.finishes?.mapNotNull { f -> gained(f.name)?.let { f to it } }?.maxByOrNull { it.second }?.takeIf { it.second > 0 }

    fun team(name: String): RaceTeam? = season.firstOrNull { surname(it.name) == surname(name) }?.team

    fun wins(name: String): Int = season.firstOrNull { surname(it.name) == surname(name) }?.wins ?: 0

    private val spots: List<RaceSpot> by lazy {
        val order = session?.f1?.order.orEmpty()
        val drivers = standings?.drivers.orEmpty()
        val names = (order.map { it.name } + drivers.map { it.name }).distinctBy { surname(it) }
        names.map { name ->
            val rank = drivers.firstOrNull { surname(it.name) == surname(name) }
            RaceSpot(name, order.firstOrNull { surname(it.name) == surname(name) }?.position, rank?.rank, rank?.points, photo(name))
        }
    }

    /** The driver a channel or a list calls [name] ("Verstappen", "Max Verstappen", "RUSSEL"). */
    fun spot(name: String): RaceSpot? {
        val s = surname(name)
        return spots.firstOrNull { surname(it.name) == s }
            // Providers misspell: three letters that only one driver's name starts with are enough.
            ?: spots.filter { surname(it.name).take(3) == s.take(3) }.singleOrNull()
    }

    /** The number a driver has on the grid: the place in the session, or in the championship when none is on. */
    fun number(spot: RaceSpot?): Int? = if (running) spot?.position else spot?.rank

    /** The cameras of the drivers as a starting grid: in the order of [number], those it doesn't know last, as they came. */
    fun <T> grid(drivers: List<CameraOn<T>>): List<Pair<CameraOn<T>, RaceSpot?>> =
        drivers.map { it to spot(it.camera.driver) }.sortedBy { number(it.second) ?: Int.MAX_VALUE }

    companion object {
        private const val BEFORE = 45 * 60_000L
        private const val AFTER = 90 * 60_000L

        /** Longer than any pause within a season. */
        private const val BREAK = 40 * 24 * 60 * 60_000L

        /** Two sources can differ about when a race began, never by a day. */
        private const val SAME = 24 * 60 * 60_000L

        /** "1:27.335" in milliseconds. */
        private fun millis(lap: String): Long = lap.split(':', '.').mapNotNull { it.toLongOrNull() }.let { p -> if (p.size == 3) (p[0] * 60 + p[1]) * 1000 + p[2] else Long.MAX_VALUE }

        /** "+1:14.443" in milliseconds; null for what isn't a gap. */
        private fun gap(time: String?): Long? {
            if (time == null || !time.startsWith("+")) return null
            val p = time.drop(1).split(':', '.').map { it.toLongOrNull() ?: return null }
            return when (p.size) { 2 -> p[0] * 1000 + p[1]; 3 -> (p[0] * 60 + p[1]) * 1000 + p[2]; else -> null }
        }

        private fun plus(ms: Long): String {
            val rest = "." + (ms % 1000).toString().padStart(3, '0')
            val s = ms / 1000
            return if (s < 60) "+$s$rest" else "+${s / 60}:" + (s % 60).toString().padStart(2, '0') + rest
        }

        private fun surname(name: String) = Titles.fold(name).substringAfterLast(' ')

        /** Drivers whose picture is filed under another first name than the one they race with. */
        private val filedAs = mapOf("kimi antonelli" to "andrea")

        /**
         * Formula 1's own picture of a driver, from the full name: "Max Verstappen" is
         * "M/MAXVER01_Max_Verstappen/maxver01.png". Someone without one gives an error, never another driver.
         */
        fun photo(name: String, columns: Int = 2): String? {
            val words = Titles.fold(name).split(' ').filter { it.isNotEmpty() }
            if (words.size < 2) return null
            val code = (filedAs[words.joinToString(" ")] ?: words.first()).take(3) + words.last().take(3) + "01"
            val said = words.joinToString("_") { w -> w.replaceFirstChar { it.uppercaseChar() } }
            return "https://media.formula1.com/content/dam/fom-website/drivers/${said.first()}/${code.uppercase()}_$said/$code.png.transform/${columns}col/image.png"
        }
    }
}
