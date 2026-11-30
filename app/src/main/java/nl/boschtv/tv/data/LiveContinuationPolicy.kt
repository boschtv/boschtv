package nl.boschtv.tv.data

/** Live Continue Watching reflects a deliberate watch, not brief zapping or an old broadcast. */
object LiveContinuationPolicy {
    /** Accumulated time actually playing in the current watch, excluding buffering and pauses. */
    const val MIN_WATCHED_MS = 120_000L
    /** Measured from the most recent qualifying watch; merely revisiting the channel does not renew it. */
    const val MAX_AGE_MS = 24 * 3600_000L

    fun qualifies(watchedMs: Long): Boolean = watchedMs >= MIN_WATCHED_MS

    fun eligible(watchedMs: Long, watchedAt: Long, now: Long): Boolean =
        qualifies(watchedMs) && watchedAt >= 0 && watchedAt <= now && now - watchedAt < MAX_AGE_MS
}
