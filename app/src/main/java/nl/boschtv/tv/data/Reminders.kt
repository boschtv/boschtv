package nl.boschtv.tv.data

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import nl.boschtv.tv.data.db.ReminderEntity

/**
 * "Remind me": looked after for the whole app, not by one screen, so a reminder comes up on time whatever is
 * on (a film, a series, live TV, any page) instead of waiting until the main screens are back. [due] is the
 * one to show now: a small card in the corner, OK watches, Back puts it away; after a minute it goes by itself.
 */
class Reminders(private val library: LiveLibrary, private val live: LiveChannels, private val scope: CoroutineScope, private val notices: Notices) {
    data class Due(val reminder: ReminderEntity, val channel: LiveChannel)

    private val _due = MutableStateFlow<Due?>(null)
    val due: StateFlow<Due?> = _due
    private var hide: Job? = null

    fun start() = scope.launch {
        while (true) {
            if (_due.value == null) runCatching { check() }
            delay(20_000)
        }
    }

    private suspend fun check() {
        val r = library.dueReminders(60_000L).firstOrNull() ?: return
        val ch = live.snapshot().byFamily[r.family]
        if (ch == null) { library.dismissReminder(r); return }
        val d = Due(r, ch)
        _due.value = d
        notices.add(r.title, listOf(ch.name, nl.boschtv.tv.player.hm(r.start)).joinToString(" · "), ch.family)
        hide?.cancel()
        hide = scope.launch { delay(SHOWN_MS); if (_due.value === d) done() }
    }

    /** Watched or put away: it does not come back. */
    fun done() {
        val d = _due.value ?: return
        _due.value = null
        hide?.cancel()
        scope.launch { runCatching { library.dismissReminder(d.reminder) } }
    }

    companion object { const val SHOWN_MS = 60_000L }
}
