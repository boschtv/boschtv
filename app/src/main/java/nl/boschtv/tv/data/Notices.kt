package nl.boschtv.tv.data

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/**
 * The notifications of the last days, all in one list: match alerts (goals, kick-off, the end) and
 * reminders. Kept on the box, newest first; [unseen] counts those that came in since the list was opened.
 */
class Notices(private val prefs: Prefs, private val scope: CoroutineScope) {
    /** [family]: the channel it is about, to go to from the list; [event] and [moment]: a goal or card, to see again. */
    data class Notice(val at: Long, val title: String, val line: String, val family: String?, val event: String? = null, val moment: String? = null)

    private val _list = MutableStateFlow<List<Notice>>(emptyList())
    val list: StateFlow<List<Notice>> = _list
    private val _unseen = MutableStateFlow(0)
    val unseen: StateFlow<Int> = _unseen
    private var seen = 0L
    private val lock = Mutex()

    fun start() = scope.launch {
        lock.withLock {
            seen = prefs.noticesSeen()
            _list.value = parse(prefs.notices(), System.currentTimeMillis())
            _unseen.value = _list.value.count { it.at > seen }
        }
    }

    fun add(title: String, line: String, family: String?, event: String? = null, moment: String? = null) = scope.launch {
        lock.withLock {
            val now = System.currentTimeMillis()
            _list.value = (listOf(Notice(now, title, line, family, event, moment)) + _list.value).let { keep(it, now) }
            _unseen.value = _list.value.count { it.at > seen }
            save()
        }
    }

    /** The list was opened: nothing new any more. */
    fun markSeen() = scope.launch {
        lock.withLock {
            seen = System.currentTimeMillis()
            _unseen.value = 0
            save()
        }
    }

    fun clear() = scope.launch { lock.withLock { _list.value = emptyList(); _unseen.value = 0; save() } }

    private suspend fun save() = prefs.saveNotices(format(_list.value), seen)

    companion object {
        private const val KEEP = 40
        private const val DAYS = 7

        fun keep(list: List<Notice>, now: Long) = list.filter { now - it.at < DAYS * 86_400_000L }.take(KEEP)

        private fun clean(s: String) = s.replace('\t', ' ').replace('\n', ' ')

        fun format(list: List<Notice>) = list.joinToString("\n") {
            "${it.at}\t${clean(it.title)}\t${clean(it.line)}\t${it.family.orEmpty()}\t${it.event.orEmpty()}\t${clean(it.moment.orEmpty())}"
        }

        fun parse(saved: String, now: Long): List<Notice> = saved.lines().mapNotNull { line ->
            val p = line.split('\t')
            if (p.size < 4) return@mapNotNull null
            val at = p[0].toLongOrNull() ?: return@mapNotNull null
            Notice(at, p[1], p[2], p[3].ifBlank { null }, p.getOrNull(4)?.ifBlank { null }, p.getOrNull(5)?.ifBlank { null })
        }.let { keep(it, now) }
    }
}
