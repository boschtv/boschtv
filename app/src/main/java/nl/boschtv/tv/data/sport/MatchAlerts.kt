package nl.boschtv.tv.data.sport

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import nl.boschtv.tv.data.LiveChannel
import nl.boschtv.tv.data.Prefs

/**
 * Alerts for a match (or an F1 session) you switched them on for: the kick-off, every goal and red card,
 * half time and full time with the score; for a race its start and its winner; and when asked for, a reminder a
 * quarter of an hour before the start. Shown wherever you are
 * in the app. Only today's scoreboard is read, once a minute, and only while some alert is on.
 * One comes by itself: the second half of a match you were watching and left at half time ([SecondHalf]).
 */
class MatchAlerts(private val sport: LiveSport, private val prefs: Prefs, private val scope: CoroutineScope, private val follows: StateFlow<List<Follow>>) {

    sealed interface Change {
        /** It starts within a quarter of an hour. */
        data object Soon : Change
        data object KickOff : Change
        data class Scored(val moment: Moment) : Change
        data class SentOff(val moment: Moment) : Change
        data object HalfTime : Change
        /** A match you left at half time goes on (see [SecondHalf]). */
        data object Resumed : Change
        data object FullTime : Change
        /** An F1 session over, with who won it (or was fastest). */
        data class Finished(val winner: Driver?) : Change
    }

    /**
     * What to show: the match as it is now, what happened, and the channel it is on. [sure]: the match is known to be
     * on [channel]; not when the guide names only its league (then [channel] is a guess). [look] and [score]: how you
     * want to see it ([AlertChoice]).
     */
    data class Alert(
        val event: SportEvent, val change: Change, val channel: LiveChannel?, val sure: Boolean = true,
        val look: AlertLook = AlertLook.CARD, val score: Boolean = true,
    )

    private val _on = MutableStateFlow<Map<String, Long>>(emptyMap())
    /**
     * What has alerts on, with until when: a match of today by its scoreboard id ([key] of the event), or a
     * match further ahead by its airing ([key] of a channel and start), found on the scoreboard on its day.
     */
    val on: StateFlow<Map<String, Long>> = _on
    private val _alerts = MutableSharedFlow<Alert>(extraBufferCapacity = 64)
    val alerts: SharedFlow<Alert> = _alerts
    private val _names = MutableStateFlow<Map<String, String>>(emptyMap())
    /** What each alert that is on is called ("Elche - Sevilla · Ziggo Sport 2 · 21:00"), for the list of them. */
    val names: StateFlow<Map<String, String>> = _names
    private val _choices = MutableStateFlow<Map<String, AlertChoice>>(emptyMap())
    /** What you chose for each alert ([key], or [followKey] of a club you follow), and for the last one ([LAST]). */
    val choices: StateFlow<Map<String, AlertChoice>> = _choices
    private val _matchOf = MutableStateFlow<Map<String, String>>(emptyMap())
    /** Today's match each alert is for (scoreboard id): one match switched on twice (its tile, its airing) is one line. */
    val matchOf: StateFlow<Map<String, String>> = _matchOf
    /** The guide's name for an airing ("Heracles - Ajax · ESPN 1 · Sat 20:00"), for an alert of a match not today. */
    var airingName: (suspend (family: String, start: Long) -> String?)? = null

    private val lock = Mutex()
    private val last = HashMap<String, SportEvent>()
    /** The matches whose last quarter of an hour before the start has been seen, so each is told of once. */
    private val soon = HashSet<String>()
    /** When each match that has alerts on starts, as far as known (see [soonest]). */
    private val starts = HashMap<String, Long>()
    /** Whether the scoreboard was read since the app opened: until then a saved alert has no start. */
    private var looked = false
    private var job: Job? = null
    private val second = SecondHalf()

    fun start() = scope.launch {
        lock.withLock {
            _on.value = parse(prefs.matchAlerts(), System.currentTimeMillis())
            _names.value = parseNames(prefs.alertNames()).filterKeys { it in _on.value }
            _choices.value = AlertChoice.parseAll(prefs.alertChoices())
        }
        watch()
        scope.launch { follows.collect { nextLook = 0; watch() } }
        // Alerts switched on before they had names (2.25.5): named from the scoreboard and the guide.
        if (_on.value.keys.any { _names.value[it].isNullOrBlank() }) runCatching { fillNames() }
    }

    /**
     * Names every alert that has none ("Elche - Sevilla · Ziggo Sport 2 · 21:00") and notes which of today's
     * matches each is for. [today] when it was just read; else it is read now.
     */
    suspend fun fillNames(today: List<LiveSport.Match>? = null) {
        val keys = _on.value.keys
        if (keys.isEmpty()) return
        val list = today ?: runCatching { sport.today() }.getOrNull().orEmpty()
        val found = HashMap<String, String>()
        val of = HashMap<String, String>()
        for (m in list) for (k in keysOf(m)) if (k in keys) {
            of[k] = m.event.id
            val ch = m.versions.firstOrNull { k == key(it.channel.family, it.start) } ?: m.versions.firstOrNull()
            found[k] = listOfNotNull(m.event.title, ch?.channel?.name, nl.boschtv.tv.player.hm(m.event.start)).joinToString(" · ")
        }
        for (k in keys) if (k !in found && _names.value[k].isNullOrBlank() && k.startsWith("a:")) {
            val family = k.removePrefix("a:").substringBeforeLast('|')
            val start = k.substringAfterLast('|').toLongOrNull() ?: continue
            runCatching { airingName?.invoke(family, start) }.getOrNull()?.let { found[k] = it }
        }
        _matchOf.value = of
        lock.withLock {
            val missing = found.filterKeys { _names.value[it].isNullOrBlank() && it in _on.value }
            if (missing.isEmpty()) return@withLock
            _names.value = _names.value + missing
            saveNames()
        }
    }

    /**
     * On for [key] when it was off, off when it was on, kept until [until]. Returns whether it is on now. It starts
     * with what you chose the last time, as far as its sport ([kind]) has that.
     */
    suspend fun toggle(key: String, until: Long, event: SportEvent? = null, name: String? = null, kind: SportKind? = event?.let(SportTile::kindOf)): Boolean = lock.withLock {
        val now = System.currentTimeMillis()
        val map = _on.value.toMutableMap()
        val on = if (key in map) { map.remove(key); false } else { map[key] = until; true }
        (name ?: event?.title)?.takeIf { on && it.isNotBlank() }?.let { _names.value = _names.value + (key to it) }
        if (on && key !in _choices.value) _choices.value = _choices.value + (key to lastChoice().fitting(kind))
        if (event != null) {
            if (on) last[event.id] = event else last.remove(event.id)
            starts[key] = event.start
            // Switched on with the start in sight: nothing to be reminded of.
            if (on && startsSoon(event, now)) soon += event.id
        }
        set(map.filterValues { it > now })
        on
    }.also { watch() }

    private fun lastChoice() = _choices.value[LAST] ?: AlertChoice()

    /** What to tell for [key] from now on; the next alert you switch on starts with the same. */
    suspend fun choose(key: String, choice: AlertChoice) = lock.withLock {
        _choices.value = _choices.value + (key to choice) + (LAST to choice)
        saveChoices()
    }

    /** Alerts of a club or driver going on: as you had them for it, else as the last time. */
    suspend fun begin(f: Follow) = lock.withLock {
        val key = followKey(f)
        if (key in _choices.value) return@withLock
        _choices.value = _choices.value + (key to lastChoice().fitting(Follows.sportOf(f)))
        saveChoices()
    }

    /** A match that is over takes its choice with it, and a club keeps its own. Switched off, a choice stays until the app closes, so a mistake is undone with one OK. */
    private suspend fun saveChoices() = prefs.saveAlertChoices(AlertChoice.lines(_choices.value.filterKeys { it in _on.value || it == LAST || it.startsWith("f:") }))

    private suspend fun set(map: Map<String, Long>) {
        _on.value = map
        saveChoices()
        _names.value = _names.value.filterKeys { it in map }
        prefs.saveMatchAlerts(map.entries.joinToString("\n") { "${it.key}@${it.value}" })
        saveNames()
    }

    private suspend fun saveNames() {
        prefs.saveAlertNames(_names.value.entries.joinToString("\n") { "${it.key}\t${it.value.replace('\n', ' ').replace('\t', ' ')}" })
    }

    /** What the player shows now, about once a minute: a match on a channel, or no match ([event] null). */
    fun watching(event: SportEvent?, channel: LiveChannel?) {
        if (event != null && channel != null) second.watching(event, channel, System.currentTimeMillis()) else left()
    }

    /** The player went to another channel or closed: left at half time, you are told when the second half starts. */
    fun left() {
        if (second.left(System.currentTimeMillis())) watch()
    }

    private fun watch() {
        if (job?.isActive == true || _on.value.isEmpty() && told().isEmpty() && !second.waiting) return
        job = scope.launch {
            while (_on.value.isNotEmpty() || told().isNotEmpty() || second.waiting) {
                // Nothing of it starts within the half hour: the scoreboard is not read yet (a match on Sunday
                // asks nothing on Friday).
                if (soonest(_on.value, starts) - System.currentTimeMillis() < 30 * 60_000L || !looked && _on.value.keys.any { it.startsWith("e:") } || second.waiting || told().isNotEmpty() && System.currentTimeMillis() >= nextLook)
                    runCatching { check() }.onFailure { android.util.Log.w("BoschTV", "alerts: ${it.message}") }
                delay(60_000)
            }
        }
    }

    /** The competitions, clubs and drivers with alerts on. */
    private fun told(): List<Follow> = follows.value.filter { it.alerts }

    /** Whether [e] has alerts because of a club or driver you follow. */
    fun followed(e: SportEvent, list: List<Follow> = follows.value): Boolean = Follows.concerns(e, list.filter { it.alerts })

    /** When to read the scoreboard again for the clubs followed: each minute while one plays, else just before the next match, at most half an hour from now. */
    private var nextLook = 0L

    private suspend fun check() {
        val now = System.currentTimeMillis()
        val today = sport.today(now)
        looked = true
        second.started(today.map { it.event }, now).forEach { (e, ch) -> _alerts.tryEmit(Alert(e, Change.Resumed, ch)) }
        val told = told()
        nextLook = today.filter { it.event.state != EventState.DONE && Follows.concerns(it.event, told) }
            .minOfOrNull { it.event.start - 30 * 60_000L }.let { minOf(it ?: Long.MAX_VALUE, now + 30 * 60_000L) }
        lock.withLock {
            val map = _on.value
            val done = HashSet<String>()
            for (m in today) {
                val keys = keysOf(m)
                if (keys.none { it in map } && !Follows.concerns(m.event, told)) continue
                keys.forEach { starts[it] = m.event.start }
                val before = last[m.event.id]
                last[m.event.id] = m.event
                val ch = m.versions.firstOrNull { it.start <= now && it.until > now }?.channel ?: m.best.channel
                // What you chose for the match itself goes before what you chose for its clubs.
                val wanted = keys.filter { it in map }.ifEmpty { Follows.closest(m.event, told).map(::followKey) }.map { _choices.value[it] ?: AlertChoice() }
                val comes = if (startsSoon(m.event, now) && soon.add(m.event.id)) listOf(Change.Soon) else emptyList()
                (comes + changes(before, m.event)).filter { Scores.tells(m.event, it) }.forEach { change ->
                    val how = AlertChoice.together(wanted, change) ?: return@forEach
                    _alerts.tryEmit(Alert(m.event, change, ch.takeIf { !m.unsure }, sure = !m.unsure, look = how.look, score = how.score))
                }
                if (m.event.state == EventState.DONE) done += keys
            }
            // Over, or past the time it was kept for: off.
            val keep = map.filter { (key, until) -> until > now && key !in done }
            if (keep.size != map.size) set(keep)
        }
        fillNames(today)
    }

    companion object {
        private const val HOUR = 3_600_000L

        fun key(e: SportEvent) = "e:${e.id}"
        /** The choice made last, for the next alert to start with. */
        const val LAST = "last"
        fun followKey(f: Follow) = "f:${f.profile}:${f.key}"
        /** A goal or card of a match, to find it again: "GOAL|11'|Edhy Zuliani". */
        fun momentKey(m: Moment) = "${m.kind}|${m.minute}|${m.player}"
        /** The goal or card an alert is about, if any. */
        fun momentOf(c: Change): Moment? = when (c) { is Change.Scored -> c.moment; is Change.SentOff -> c.moment; else -> null }
        fun key(family: String, start: Long) = "a:$family|$start"
        /** A match by its scoreboard id and by each of its airings. */
        fun keysOf(m: LiveSport.Match) = listOf(key(m.event)) + m.versions.map { key(it.channel.family, it.start) }
        /** Until when to keep an alert for [e]: its end (an estimate), with time for extra time and a delay. */
        fun until(e: SportEvent) = maxOf(e.end, e.start + 4 * HOUR) + HOUR

        /** Whether [e] starts within a quarter of an hour. */
        fun startsSoon(e: SportEvent, now: Long) = e.state == EventState.PRE && e.start > now && e.start - now <= 15 * 60_000L

        /** When the first of these starts: as its scoreboard says ([starts]), else an airing's start or a match's estimated one. */
        fun soonest(map: Map<String, Long>, starts: Map<String, Long> = emptyMap()): Long = map.minOfOrNull { (key, until) ->
            starts[key] ?: if (key.startsWith("a:")) key.substringAfterLast('|').toLongOrNull() ?: 0L else until - 6 * HOUR
        } ?: Long.MAX_VALUE

        fun parseNames(saved: String): Map<String, String> = saved.lines().mapNotNull { line ->
            line.split('\t', limit = 2).takeIf { it.size == 2 && it[0].isNotBlank() }?.let { it[0] to it[1] }
        }.toMap()

        fun parse(saved: String, now: Long): Map<String, Long> = saved.lines().mapNotNull { line ->
            val id = line.substringBeforeLast('@').takeIf { it.isNotBlank() && '@' in line } ?: return@mapNotNull null
            val until = line.substringAfterLast('@').toLongOrNull() ?: return@mapNotNull null
            (id to until).takeIf { until > now }
        }.toMap()

        /**
         * What happened between two looks at a match. Nothing the first time ([before] null) but a kick-off
         * that is under way already is not news: only what changes while the alert is on.
         */
        fun changes(before: SportEvent?, now: SportEvent): List<Change> {
            if (before == null) return emptyList()
            val out = ArrayList<Change>()
            if (before.state == EventState.PRE && now.state != EventState.PRE) out += Change.KickOff
            if (now.f1 == null && now.sport != Sport.SOCCER) {
                // A basket every half minute is no news: only that it began and how it ended.
                if (before.state != EventState.DONE && now.state == EventState.DONE) out += Change.FullTime
            } else if (now.f1 == null) {
                fun key(m: Moment) = "${m.kind}|${m.minute}|${m.player}"
                val seen = before.moments.mapTo(HashSet(), ::key)
                now.moments.filter { key(it) !in seen }.forEach { m ->
                    when (m.kind) {
                        MomentKind.GOAL -> out += Change.Scored(m)
                        MomentKind.RED -> out += Change.SentOff(m)
                        MomentKind.YELLOW -> Unit
                    }
                }
                // A goal ESPN counts before it lists the scorer: the score changed with no new moment.
                val goals = out.count { it is Change.Scored }
                val scoreUp = (now.home?.score ?: 0) + (now.away?.score ?: 0) - (before.home?.score ?: 0) - (before.away?.score ?: 0)
                // Whose it is, from which side's score went up.
                val homeUp = (now.home?.score ?: 0) - (before.home?.score ?: 0) - out.count { it is Change.Scored && it.moment.home }
                repeat((scoreUp - goals).coerceAtLeast(0)) { i -> out += Change.Scored(Moment(MomentKind.GOAL, "", "", i < homeUp, null)) }
                if (!before.clock.equals("HT", true) && now.clock.equals("HT", true)) out += Change.HalfTime
                if (before.state != EventState.DONE && now.state == EventState.DONE) out += Change.FullTime
            } else if (before.state != EventState.DONE && now.state == EventState.DONE) out += Change.Finished(now.f1.top.firstOrNull())
            return out
        }
    }
}
