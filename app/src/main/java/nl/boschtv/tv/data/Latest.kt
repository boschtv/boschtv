package nl.boschtv.tv.data

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.async
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/**
 * An answer that is looked up again once it is older than [keep], once for everyone who asks meanwhile. The lookup
 * runs in [scope], not with the one who asked: a page that is left, or that waits no longer, does not end it halfway,
 * which would leave the next one to ask with nothing. When it fails the last answer stays, and it is tried again
 * after [retry]. Never throws.
 */
class Latest<T : Any>(private val scope: CoroutineScope, private val keep: Long, private val retry: Long, private val none: T,
                      private val failed: (Throwable) -> Unit = {}, private val load: suspend (Long) -> T) {
    private class Answer<T>(val value: T, val until: Long, val ok: Boolean)

    private val lock = Mutex()
    private var looking: Deferred<T>? = null
    @Volatile private var last: Answer<T>? = null

    /** The last answer, however old, without waiting. */
    val known: T get() = last?.value ?: none
    /** Whether the last lookup gave an answer: if not, it is worth asking again soon. */
    val settled: Boolean get() = last?.ok == true

    suspend fun get(now: Long): T {
        last?.takeIf { now < it.until }?.let { return it.value }
        return lock.withLock {
            last?.takeIf { now < it.until }?.let { return it.value }
            looking?.takeIf { it.isActive } ?: scope.async { look(now) }.also { looking = it }
        }.await()
    }

    private suspend fun look(now: Long): T {
        val found = runCatching { load(now) }.onFailure(failed)
        val value = found.getOrElse { known }
        last = Answer(value, now + if (found.isSuccess) keep else retry, found.isSuccess)
        return value
    }
}
