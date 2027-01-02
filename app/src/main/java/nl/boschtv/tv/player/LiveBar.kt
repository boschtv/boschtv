package nl.boschtv.tv.player

import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * The time bar of live TV, as parts of its width (0 to 1): the picture on screen at [at], and the live
 * moment ([live]; null when what plays is over on TV). Behind live it runs on to the live moment when the
 * programme on screen ended before that, and [end] is where that programme stops.
 */
data class LiveBar(val at: Float, val live: Float?, val end: Float?, val left: Long) {
    companion object {
        private const val HALF_HOUR = 30 * 60_000L

        /** [start] and [stop] of the programme on screen, null when the guide has none. [replay]: it was opened as a programme. */
        fun of(start: Long?, stop: Long?, at: Long, now: Long, replay: Boolean): LiveBar {
            val from = start ?: (at - at % HALF_HOUR)
            val to = stop ?: (from + HALF_HOUR)
            val over = replay && to <= now
            val last = if (over) to else maxOf(to, now)
            val span = (last - from).coerceAtLeast(1).toFloat()
            fun part(t: Long) = ((t - from) / span).coerceIn(0f, 1f)
            return LiveBar(part(at), if (over) null else part(now), if (last > to && stop != null) part(to) else null,
                ((if (over) to else now) - at).coerceAtLeast(0))
        }

        private val HMS = DateTimeFormatter.ofPattern("HH:mm:ss", Locale.ROOT)

        /** The time of the picture on screen, with seconds: behind live they show that it runs. */
        fun hms(ms: Long): String = HMS.format(Instant.ofEpochMilli(ms).atZone(ZoneId.systemDefault()))
    }
}
