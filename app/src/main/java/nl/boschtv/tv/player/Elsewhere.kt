package nl.boschtv.tv.player

import android.view.KeyEvent
import androidx.media3.common.C
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.datasource.HttpDataSource
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.exoplayer.source.LoadEventInfo
import androidx.media3.exoplayer.source.MediaLoadData
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import nl.boschtv.tv.data.household.Given
import nl.boschtv.tv.data.household.Seat
import nl.boschtv.tv.data.household.SharedStream
import nl.boschtv.tv.data.household.Using
import java.io.IOException

/** The question in front of the stopped picture, or what became of it. */
data class ElsewhereWindow(
    val kind: Kind,
    val name: String,
    /** Yes was pressed: the other device is being asked. */
    val busy: Boolean = false,
) {
    /** ASK: [name] is watching; here instead? GONE: [name] watches on. */
    enum class Kind { ASK, GONE }
}

interface ElsewherePlayer {
    /** Only a silent picture (the Live TV page, a preview on Home): never a question about it, and it gives way to one who watches. */
    fun quiet(): Boolean

    /** Closes the stream. What was on and where, or null when nothing was. */
    fun stop(): Given?

    /** Opens it again. [given]: where the other device was; [back]: this one had given its stream away. */
    fun go(given: Given?, back: Boolean)

    /** The window changed. Called before the stream stops, so that the screen knows why it does. */
    fun shown(window: ElsewhereWindow?)
}

/**
 * One stream, several devices. As long as the provider gives every device its stream nothing happens here. When
 * this one does not get it, or loses it, while another device of the household watches, the viewer is asked
 * whether to watch here instead; the other one then stops, and this one goes on where that was.
 *
 * The smart TV app has the same thing in player/Elsewhere.ts. Everything happens on the main thread.
 */
class Elsewhere(
    private val room: SharedStream,
    private val scope: CoroutineScope,
    private val player: ElsewherePlayer,
    /**
     * Loading this long while another device watches: the provider may be giving no second stream. Or it is only
     * slow, so loading goes on behind the question, and the question goes when the picture comes.
     */
    private val loadingMs: Long = 12_000,
    /** The same once the provider has refused before. */
    private val loadingKnownMs: Long = 4_000,
) {
    var window: ElsewhereWindow? = null
        private set(value) {
            if (field == value) return
            field = value
            player.shown(value)
        }

    /** The silent picture made way for another device. */
    var yielded = false
        private set

    private var seat: Seat? = null
    private var state = Player.STATE_IDLE
    private var timer: Job? = null
    private var stalls = emptyList<Long>()
    private var failures = 0
    private var checking: Deferred<Boolean>? = null
    private var left = true

    init {
        enter()
    }

    /** The player is on screen (again). The question it was left with is still there: nothing starts by itself. */
    fun enter() {
        if (!left) return
        left = false
        seat = room.enter(::give)
    }

    /** Every change of the player's state comes by here. */
    fun playback(state: Int) {
        this.state = state
        if (state == Player.STATE_READY) {
            yielded = false
            window = null // it was only slow (or "play" was said to the TV)
            seen()
        } else if (state != Player.STATE_BUFFERING) seat?.uses(Using.NOTHING)
        if (state != Player.STATE_BUFFERING) {
            calm()
            failures = 0
        } else if (timer == null && room.possible && window == null) {
            timer = scope.launch {
                delay(if (refused) loadingKnownMs else loadingMs)
                timer = null
                if (this@Elsewhere.state == Player.STATE_BUFFERING) refusal(slow = true)
            }
        }
    }

    /** From the small picture to the full screen, or back. */
    fun seen() {
        if (state == Player.STATE_READY) seat?.uses(if (player.quiet()) Using.QUIETLY else Using.WATCHING)
    }

    /** The provider did not give the stream, and the player tries again by itself: that goes on behind the question. */
    fun loadFailed() {
        if (++failures >= FAILURES && state == Player.STATE_BUFFERING) scope.launch { refusal(slow = true) }
    }

    /** The picture stopped to load in the middle of playing (not after a jump). */
    fun stalled() {
        val now = System.currentTimeMillis()
        stalls = stalls.filter { now - it < STALLS_MS } + now
        if (stalls.size >= STALLS && room.taken) {
            stalls = emptyList()
            scope.launch { refusal() }
        }
    }

    /**
     * The stream does not come. True when that is because another device has it: the picture is stopped and the
     * question is up. False: nothing to do with others (or they made way), so try again as always.
     * [slow]: nothing was refused, it only takes long.
     */
    suspend fun refusal(slow: Boolean = false): Boolean {
        if (left) return false
        if (window != null || yielded) {
            if (!slow) refused = true
            return true
        }
        if (!room.possible) return false
        val now = checking?.takeIf { it.isActive } ?: scope.async {
            try {
                check(slow)
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                false
            }
        }.also { checking = it }
        return now.await()
    }

    private suspend fun check(slow: Boolean): Boolean {
        val others = room.inTheWay()
        val watching = others.filter { !it.quiet }
        if (others.isEmpty() || left || state == Player.STATE_READY) return false
        if (player.quiet()) {
            if (watching.isEmpty() || (slow && !refused)) return false
            yieldIt()
            return true
        }
        if (watching.isEmpty()) {
            room.take(others)
            return false
        }
        window = ElsewhereWindow(ElsewhereWindow.Kind.ASK, watching.first().name)
        if (!slow) {
            refused = true
            halt()
        }
        return true
    }

    /** Before the silent picture opens a stream: not while somebody watches and the provider allows only one. */
    fun makesWay(): Boolean {
        if (yielded) return true
        if (!full(room) || !player.quiet()) return false
        yieldIt()
        return true
    }

    /** The silent picture gave way before; now somebody wants to watch it. */
    fun wanted(): Boolean {
        if (!yielded) return false
        yielded = false
        player.go(null, false)
        return true
    }

    /** Yes. */
    suspend fun here() {
        val w = window ?: return
        if (w.busy) return
        if (state == Player.STATE_BUFFERING) halt()
        window = w.copy(busy = true)
        val given = try {
            room.inTheWay().takeIf { it.isNotEmpty() }?.let { room.take(it) }
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            null // Then it is tried without them.
        }
        if (window == null) return
        if (left) {
            window = w
            return
        }
        window = null
        stalls = emptyList()
        player.go(given, w.kind == ElsewhereWindow.Kind.GONE)
    }

    /** Something else was chosen meanwhile. */
    fun dismiss() {
        window = null
        yielded = false
    }

    /** Not here: the question goes, and the picture stays away until somebody wants to watch it. */
    fun notHere() {
        if (window == null) return
        window = null
        yielded = true
    }

    /** The player left the screen: the stream is free. */
    fun leave() {
        if (left) return
        left = true
        calm()
        seat?.leave()
        seat = null
    }

    private fun give(by: String): Given? {
        if (left) return null
        refused = true
        if (player.quiet()) {
            yieldIt()
            return null
        }
        window = ElsewhereWindow(ElsewhereWindow.Kind.GONE, by)
        return halt()
    }

    private fun yieldIt() {
        yielded = true
        halt()
    }

    private fun halt(): Given? {
        calm()
        val at = player.stop()
        seat?.uses(Using.NOTHING)
        return at
    }

    private fun calm() {
        timer?.cancel()
        timer = null
    }

    companion object {
        /**
         * Refused this often in a row (a second or so) while another device watches: asked without waiting for the
         * last try. Not at once: after a jump a provider can still count the connection that was just closed.
         */
        private const val FAILURES = 3

        /** Two devices that take the stream from each other: neither fails for long, both keep stopping. */
        private const val STALLS = 3
        private const val STALLS_MS = 45_000L

        /** The provider turned out to give no second stream. */
        private var refused = false

        /** Somebody watches, and the provider turned out to give no second stream: no silent picture now. */
        fun full(room: SharedStream) = refused && room.taken

        /** For tests. */
        fun forget() {
            refused = false
        }
    }
}

/** The remote's play and pause: the TV hands them to the player by itself, which would then open the stream again. */
fun startsPlayer(key: Int) = key == KeyEvent.KEYCODE_MEDIA_PLAY || key == KeyEvent.KEYCODE_MEDIA_PAUSE ||
    key == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE || key == KeyEvent.KEYCODE_MEDIA_STOP || key == KeyEvent.KEYCODE_HEADSETHOOK

/** The HTTP status behind an error, if that is what it was. */
private fun answered(e: Throwable): Int? =
    generateSequence(e) { it.cause }.take(8).filterIsInstance<HttpDataSource.InvalidResponseCodeException>().firstOrNull()?.responseCode

/** The same for one failed load of a film or channel, which the player tries again by itself. */
fun maybeRefused(e: IOException): Boolean = answered(e)?.let { it != 404 && it != 416 } ?: (e is HttpDataSource.HttpDataSourceException)

/** The provider has the channel but does not give it on this line. Other statuses are of a line in use (458, 509) or a server in trouble. */
fun refuses(e: Throwable): Boolean = answered(e).let { it == 401 || it == 403 || it == 407 }

/** Tells of every load of the picture that the provider did not give (Playback.player tries it 12 times more). */
class LoadFailures(private val refused: () -> Unit) : AnalyticsListener {
    override fun onLoadError(at: AnalyticsListener.EventTime, load: LoadEventInfo, data: MediaLoadData, error: IOException, canceled: Boolean) {
        if (!canceled && data.trackType != C.TRACK_TYPE_TEXT && maybeRefused(error)) refused()
    }
}

/** Whether a provider that gives no second stream could be behind this. Never a film it does not have. */
fun maybeRefused(e: PlaybackException): Boolean {
    answered(e)?.let { return it != 404 && it != 416 }
    return when (e.errorCode) {
        PlaybackException.ERROR_CODE_UNSPECIFIED,
        PlaybackException.ERROR_CODE_TIMEOUT,
        PlaybackException.ERROR_CODE_IO_UNSPECIFIED,
        PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED,
        PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT,
        PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS,
        PlaybackException.ERROR_CODE_IO_INVALID_HTTP_CONTENT_TYPE,
        // Some answer with a page or with nothing at all instead of a refusal.
        PlaybackException.ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED,
        PlaybackException.ERROR_CODE_PARSING_CONTAINER_MALFORMED -> true
        else -> false
    }
}
