package nl.boschtv.tv.data.sport

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update

/**
 * No spoilers: with [hide] on (Settings, or the menu of a match) no score, scorer or winner is written anywhere until
 * you ask for that match. [shown]: the matches you asked for, until the app is closed.
 */
object Scores {
    val hide = MutableStateFlow(false)
    val shown = MutableStateFlow<Set<String>>(emptySet())

    /** Before the start there is nothing to give away. */
    fun visible(e: SportEvent, hide: Boolean = this.hide.value, shown: Set<String> = this.shown.value): Boolean =
        !hide || e.state == EventState.PRE || e.id in shown

    fun toggle(e: SportEvent) = shown.update { if (e.id in it) it - e.id else it + e.id }

    /** What an alert may still say: that it starts, that it is half-time or over, not what happened in it. */
    fun tells(e: SportEvent, c: MatchAlerts.Change): Boolean = visible(e) ||
        c !is MatchAlerts.Change.Scored && c !is MatchAlerts.Change.SentOff && c !is MatchAlerts.Change.Finished
}
