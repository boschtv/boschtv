package nl.boschtv.tv.player

import nl.boschtv.tv.data.LiveContinuationPolicy

/** Elapsed playback for one visit to a station; callers supply a monotonic clock. */
internal class LiveWatchSession {
    private var playingSince: Long? = null
    private var watchedMs = 0L
    private var savedMs = 0L

    fun setPlaying(playing: Boolean, nowMs: Long) {
        accrue(nowMs)
        playingSince = nowMs.takeIf { playing }
    }

    /** Returns a qualified duration only when new playback needs saving. Idle time never refreshes it. */
    fun checkpoint(nowMs: Long, force: Boolean = false): Long? {
        accrue(nowMs)
        if (!LiveContinuationPolicy.qualifies(watchedMs) || watchedMs <= savedMs) return null
        if (!force && savedMs != 0L && watchedMs - savedMs < 60_000L) return null
        savedMs = watchedMs
        return watchedMs
    }

    private fun accrue(nowMs: Long) {
        playingSince?.let { since ->
            watchedMs += (nowMs - since).coerceAtLeast(0L)
            playingSince = nowMs
        }
    }
}
