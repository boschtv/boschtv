package nl.boschtv.tv.player

import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.Choreographer
import android.view.KeyEvent

/** When the screen takes longer than this to show what Back did, Back counts again: the viewer may want out. */
private const val WAITED_MOST_MS = 3000L

/**
 * One press of Back is one step back. Held a little long it repeats, and on a busy TV nothing seems to happen,
 * so people press again: those presses then all came at once, and closed the stats, the player and the page
 * behind them. A press counts only once the screen has shown what the one before it did.
 * Times are of a clock that only runs forward.
 */
class BackGuard {
    private var last = -1L
    private var actedAt = 0L
    private var waiting = false
    private var shownAt = 0L

    /** Whether the press that began at [pressed] must do nothing; the same for its repeats and its release. */
    fun skips(pressed: Long, repeat: Int): Boolean {
        if (repeat > 0) return true
        if (pressed == last) return false
        return if (waiting) pressed - actedAt < WAITED_MOST_MS else pressed < shownAt
    }

    /** The press that began at [pressed] does its step now. */
    fun acts(pressed: Long, now: Long) { last = pressed; actedAt = now; waiting = true }

    /** What it did is on the screen. */
    fun shown(now: Long) { waiting = false; shownAt = now }

    companion object {
        private val all = BackGuard()
        private var frame = 0

        /** First in every screen's dispatchKeyEvent: true for a Back that must do nothing. One for the whole app, as a press can go on into the next screen. */
        fun skips(e: KeyEvent): Boolean {
            if (e.keyCode != KeyEvent.KEYCODE_BACK) return false
            if (all.skips(e.downTime, e.repeatCount)) return true
            all.acts(e.downTime, SystemClock.uptimeMillis())
            val mine = ++frame
            // After the next frame, not in it: the frame is where the work is.
            Choreographer.getInstance().postFrameCallback {
                Handler(Looper.getMainLooper()).post { if (mine == frame) all.shown(SystemClock.uptimeMillis()) }
            }
            return false
        }
    }
}
