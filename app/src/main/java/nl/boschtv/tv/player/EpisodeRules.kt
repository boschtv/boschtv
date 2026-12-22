package nl.boschtv.tv.player

/** Quiet for this long after the last press: the next press is a new one, not one of the same burst. */
private const val BURST_MS = 700L
/** How long the new episode has been playing before "Next episode" can be pressed again. */
private const val SETTLED_MS = 1000L
/** An episode that takes longer than this to start gets the keys back: the viewer may want out of it. */
private const val HELD_MOST_MS = 10_000L

/**
 * One press of "Next episode" is one episode. Loading the next one takes a few seconds in which nothing seems
 * to happen, so people press again; those presses were for the episode that is already on its way, and would
 * skip (and tick off) the one after it. They count for nothing until the new episode is really playing.
 * Times are of a clock that only runs forward.
 */
class NextGuard {
    private var startedAt = -1L
    private var playingAt = -1L
    private var lastPress = 0L
    /** An arrow or Back was pressed since: the viewer is doing something else, OK is theirs again. */
    private var moved = false

    /** The next episode was asked for, or started by itself. */
    fun begin(now: Long) { startedAt = now; lastPress = now; playingAt = -1; moved = false }

    /** The new episode plays; called again and again while it does. */
    fun playing(now: Long) { if (startedAt >= 0 && playingAt < 0) playingAt = now }

    fun move() { moved = true }

    /** Whether a press on "Next episode" at [now] still belongs to the one before it, and must do nothing. */
    fun holdsNext(now: Long): Boolean {
        if (startedAt < 0) return false
        val settled = playingAt >= 0 && now - playingAt >= SETTLED_MS && now - lastPress >= BURST_MS
        if (settled || now - startedAt >= HELD_MOST_MS) { startedAt = -1; return false }
        lastPress = now
        return true
    }

    /** The same for OK anywhere in the player, unless the viewer moved on to another button. */
    fun holdsOk(now: Long): Boolean = !moved && holdsNext(now)
}

/**
 * Left while the credits roll: the episode was seen to its end, however long they are. Known credits that
 * begin before 85 percent are not trusted for this; scenes may follow.
 */
fun seenToCredits(positionMs: Long, durationMs: Long, creditsAt: Long?): Boolean =
    creditsAt != null && durationMs > 0 && positionMs >= maxOf(creditsAt, durationMs / 100 * 85)
