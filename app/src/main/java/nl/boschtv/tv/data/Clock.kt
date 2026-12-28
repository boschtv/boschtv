package nl.boschtv.tv.data

import kotlin.math.abs

/**
 * The time things are done at, as every device of a household counts it. A TV with a wrong clock would otherwise
 * win (or lose) every time two devices compare who was last. The sync server tells what time it is
 * (data/household); without syncing this is simply the device's own clock.
 */
object Clock {
    private const val SMALL = 2 * 60_000L

    private class Wrong(val offset: Long, val device: Long, val running: Long)

    @Volatile private var wrong: Wrong? = null

    /** How long the device has been on: goes on evenly when the clock is set. App.kt gives Android's own. */
    @Volatile var running: () -> Long = { System.nanoTime() / 1_000_000 }

    /** The device's clock; only tests give another. */
    @Volatile var device: () -> Long = System::currentTimeMillis

    fun now(): Long = device() + offset

    /** What is added to the device's clock; 0 when that is right. */
    val offset: Long
        get() {
            val w = wrong ?: return 0
            // Many TVs start in 1970 and get the time from the internet a little later: then theirs is the right one.
            val jumped = device() - w.device - (running() - w.running)
            return if (abs(jumped - w.offset) < SMALL) 0 else w.offset
        }

    /** For a change of something that was last changed at [before]: never earlier than that, whatever the clock says. */
    fun after(before: Long?): Long = maxOf(now(), (before ?: 0) + 1)

    /** The server says it is [serverNow]. A small difference is left alone: it is as likely the network's. */
    fun heard(serverNow: Long) {
        val device = device()
        val offset = serverNow - device
        wrong = if (abs(offset) < SMALL) null else Wrong(offset, device, running())
    }

    /** Back to the device's own clock. */
    fun reset() {
        wrong = null
    }
}
