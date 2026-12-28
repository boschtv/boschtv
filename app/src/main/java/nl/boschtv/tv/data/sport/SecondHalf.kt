package nl.boschtv.tv.data.sport

import nl.boschtv.tv.data.LiveChannel

/**
 * A football match you were watching and left at half time: you are told by itself when it goes on. The one alert
 * that needs no switching on, so it is a narrow one: only after watching for a while, only for that match, only
 * once, and never a goal.
 */
class SecondHalf {
    private class Left(val channel: LiveChannel, val at: Long)

    private var event: SportEvent? = null
    private var channel: LiveChannel? = null
    private var last = 0L
    /** How long each match has been watched, also with a look at another channel in between. */
    private val watched = HashMap<String, Long>()
    private val left = HashMap<String, Left>()

    /** Whether there is a match to look at. */
    val waiting: Boolean @Synchronized get() = left.isNotEmpty()

    /** The player shows [e] on [ch]: called about once a minute. */
    @Synchronized
    fun watching(e: SportEvent, ch: LiveChannel, now: Long) {
        if (event?.id == e.id) watched[e.id] = (watched[e.id] ?: 0L) + (now - last).coerceIn(0L, GAP) else left(now)
        event = e; channel = ch; last = now
        left.remove(e.id)
    }

    /** The player went to something else, or closed. Whether there is now a match to wait for. */
    @Synchronized
    fun left(now: Long): Boolean {
        val e = event ?: return false
        val ch = channel
        val long = (watched[e.id] ?: 0L) + (now - last).coerceIn(0L, GAP)
        watched[e.id] = long
        event = null; channel = null
        if (ch == null || long < LONG_ENOUGH || !nearBreak(e)) return false
        left[e.id] = Left(ch, now)
        return true
    }

    /** The matches of [today] that go on after the break they were left in, each once, with the channel they were watched on. */
    @Synchronized
    fun started(today: List<SportEvent>, now: Long): List<Pair<SportEvent, LiveChannel>> {
        left.values.removeAll { now - it.at > PATIENCE }
        val out = ArrayList<Pair<SportEvent, LiveChannel>>()
        for (e in today) {
            val l = left[e.id] ?: continue
            if (e.state == EventState.LIVE && e.secondHalf && !e.atBreak) out += e to l.channel
            if (e.state == EventState.DONE || e.secondHalf && !e.atBreak) left.remove(e.id)
        }
        return out
    }

    companion object {
        /** Ten minutes on the match is watching it, not passing by. */
        private const val LONG_ENOUGH = 10 * 60_000L
        /** A break is a quarter of an hour; longer than this and something else is going on. */
        private const val PATIENCE = 45 * 60_000L
        /** The most that counts between two looks: the TV can have slept. */
        private const val GAP = 2 * 60_000L

        /** Half time, or so close to it that the scoreboard, a minute or two behind, does not say so yet. */
        fun nearBreak(e: SportEvent): Boolean = e.sport == Sport.SOCCER && e.state == EventState.LIVE &&
            (e.clock.equals("HT", ignoreCase = true) || !e.secondHalf && (Regex("""\d+""").find(e.clock)?.value?.toIntOrNull() ?: 0) >= 43)
    }
}
