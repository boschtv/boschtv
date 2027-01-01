package nl.boschtv.tv.core

/**
 * Adds up how long something really plays, for the stats: [tick] is called about once a second or more often, and
 * [keep] gets what came together every five minutes, and when it stops. The smart TV app has the same thing in
 * core/PlayTime.ts.
 */
class PlayTime(private val now: () -> Long, private val keep: (key: String, ms: Long) -> Unit) {
    private var key: String? = null
    private var last: Long? = null
    private var ms = 0L

    fun tick(key: String?, playing: Boolean) {
        if (key != this.key) { stop(); this.key = key }
        val at = now()
        // After a longer gap the device was asleep, or the player was away.
        last?.let { if (playing && at - it <= GAP_MS) ms += at - it }
        last = if (playing) at else null
        if (ms >= EVERY_MS || !playing && ms >= 60_000) write()
    }

    /** Left, or something else comes on. */
    fun stop() {
        write()
        last = null
    }

    private fun write() {
        val k = key
        if (k != null && ms > 0) keep(k, ms)
        ms = 0
    }

    private companion object {
        const val GAP_MS = 5_000L
        const val EVERY_MS = 5 * 60_000L
    }
}
