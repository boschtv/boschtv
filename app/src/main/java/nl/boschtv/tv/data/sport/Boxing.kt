package nl.boschtv.tv.data.sport

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient

/**
 * The fights of a boxing night, from the Wikipedia page of its main event ([BoxingParser]): no free service has them.
 * Only asked for when somebody opens the night, which the guide gave us. Most small ones have no page.
 */
class Boxing(http: OkHttpClient) {
    private val wikipedia = Wikipedia(http)
    private val lock = Mutex()
    private val known = mutableMapOf<String, Known>()

    private class Known(val night: BoxingNight?, val until: Long)

    /** Null without a page, and for a night that is not called after its two fighters. */
    suspend fun night(t: Tournament, now: Long = System.currentTimeMillis()): BoxingNight? = lock.withLock {
        val called = t.words.firstOrNull().orEmpty()
        val names = called.split(' ')
        if (!t.id.startsWith("fight.") || names.size != 2 || called.any { it.isDigit() }) return null
        val old = known[t.id]
        if (old != null && now < old.until) return old.night
        val answer = withContext(Dispatchers.IO) {
            runCatching {
                wikipedia.query("generator=search&gsrlimit=4&gsrnamespace=0&prop=revisions&rvprop=content|timestamp&rvslots=main", "gsrsearch",
                    names.joinToString(" ") { "intitle:\"$it\"" } + " boxing")
            }.getOrNull()
        }
        val on = t.session(now)?.state(now) == EventState.LIVE
        val night = answer?.let { BoxingParser.night(it, t) } ?: old?.night
        known[t.id] = Known(night, now + (if (answer == null) 1 else if (on) 4 else 30) * MINUTE)
        night
    }

    private companion object { const val MINUTE = 60_000L }
}
