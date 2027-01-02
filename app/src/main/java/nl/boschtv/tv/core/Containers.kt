package nl.boschtv.tv.core

/**
 * Which container a live channel is opened in first. The line's own ([preferred], MPEG-TS where the account has
 * it) is the channel as broadcast, so every channel starts on it. The other one is a way out for the channel that
 * does not come: only when the preferred one gives nothing on several channels does the next start on the other,
 * and never for longer than [TRUST_MS].
 */
class Containers {
    var preferred = "ts"
        private set
    /** The preferred container has given a picture here: this line and this device can play it. */
    var plays = false
        private set
    private val missed = HashSet<String>()
    private var since = 0L

    fun begin(preferred: String) {
        if (preferred != this.preferred) plays = false
        this.preferred = preferred
        missed.clear()
    }

    fun first(now: Long): String =
        if (missed.size >= (if (plays) 2 else 1) && now - since < TRUST_MS) other(preferred) else preferred

    /** A picture came in [container] on the channel [family]. */
    fun played(container: String, family: String, now: Long) {
        if (container == preferred) { plays = true; missed.clear(); return }
        if (now - since >= TRUST_MS) missed.clear()
        if (missed.isEmpty()) since = now
        missed += family
    }

    companion object {
        const val TRUST_MS = 600_000L
        fun other(container: String) = if (container == "m3u8") "ts" else "m3u8"
    }
}
