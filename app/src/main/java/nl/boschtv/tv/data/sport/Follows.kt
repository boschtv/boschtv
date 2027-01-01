package nl.boschtv.tv.data.sport

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import nl.boschtv.tv.data.Prefs
import nl.boschtv.tv.data.Profiles

/** A club, a driver or a whole competition someone follows ([profile]). [alerts]: also told about the matches; off until switched on. */
data class Follow(val profile: Long, val key: String, val name: String, val logo: String? = null, val alerts: Boolean = false)

/**
 * The sports, competitions, clubs and drivers a profile follows: their matches come first on the Live TV page, and with alerts on every
 * match of theirs tells you about its goals without switching it on match by match.
 */
class Follows(private val prefs: Prefs, private val profiles: Profiles, private val scope: CoroutineScope) {
    private val all = MutableStateFlow<List<Follow>>(emptyList())
    private val lock = Mutex()

    /** What the one watching now follows, in the order it was chosen. */
    val mine: StateFlow<List<Follow>> = combine(all, profiles.active) { list, p -> list.filter { it.profile == p?.id } }
        .stateIn(scope, SharingStarted.Eagerly, emptyList())

    fun start() = scope.launch { lock.withLock { all.value = parse(prefs.sportFollows()) } }

    /** Follows it, or no longer. */
    suspend fun toggle(key: String, name: String, logo: String?) = change { list, p ->
        if (list.any { it.profile == p && it.key == key }) list.filterNot { it.profile == p && it.key == key } else list + Follow(p, key, name, logo)
    }

    suspend fun alerts(key: String, on: Boolean) = change { list, p -> list.map { if (it.profile == p && it.key == key) it.copy(alerts = on) else it } }

    private suspend fun change(f: (List<Follow>, Long) -> List<Follow>) {
        val p = profiles.id()
        lock.withLock {
            all.value = f(all.value, p)
            prefs.saveSportFollows(lines(all.value))
        }
    }

    companion object {
        /** ESPN numbers the clubs per sport: 6 is another team in football than in basketball. */
        fun key(kind: SportKind, team: Team): String = "${kind.name}:${team.id}"
        fun driverKey(name: String): String = "DRIVER:${Names.fold(name)}"

        private fun kindOf(e: SportEvent): SportKind = Leagues.other.firstOrNull { it.code == e.league }?.kind ?: SportKind.FOOTBALL

        /** The two clubs of a match, by [key]; empty for anything else. */
        fun clubs(e: SportEvent): List<Pair<String, Team>> = if (!e.teams) emptyList() else listOfNotNull(e.home, e.away).filter { it.id.isNotBlank() }.map { key(kindOf(e), it) to it }

        /** Whether one of [follows] plays or drives in [e], or is its competition. A driver drives in every session. */
        fun concerns(e: SportEvent, follows: List<Follow>): Boolean = plays(e, follows) || follows.any { it.key == LEAGUE + e.league }

        /** The same for the clubs and drivers alone. */
        private fun plays(e: SportEvent, follows: List<Follow>): Boolean =
            if (e.f1 != null) follows.any { it.key.startsWith("DRIVER:") } else clubs(e).any { (k, _) -> follows.any { it.key == k } }

        /** Which of [follows] [e] is for: its clubs and drivers, and only without those its competition. */
        fun closest(e: SportEvent, follows: List<Follow>): List<Follow> = follows.filter { concerns(e, listOf(it)) }.let { l -> l.filterNot(::isLeague).ifEmpty { l } }

        private const val SPORT = "SPORT:"
        fun sportKey(kind: SportKind): String = SPORT + kind.name

        private const val LEAGUE = "LEAGUE:"
        fun leagueKey(l: League): String = LEAGUE + l.code

        /** Whether [f] is a whole competition: every match of it. */
        fun isLeague(f: Follow): Boolean = f.key.startsWith(LEAGUE)

        /** The competition [f] is, null for anything else. */
        fun leagueOf(f: Follow): League? = Leagues.toFollow.firstOrNull { leagueKey(it) == f.key }

        /** The sport of a club, driver or competition you follow. */
        fun sportOf(f: Follow): SportKind? = when {
            f.key.startsWith("DRIVER:") -> SportKind.MOTORSPORT
            isLeague(f) -> leagueOf(f)?.kind
            else -> SportKind.entries.firstOrNull { f.key.startsWith("${it.name}:") }
        }

        /** Whether [f] is a whole sport, not a competition, club or driver. */
        fun isSport(f: Follow): Boolean = f.key.startsWith(SPORT)

        /** The sports chosen; empty when none are, and then all count the same. */
        fun sports(follows: List<Follow>): Set<SportKind> = SportKind.entries.filterTo(HashSet()) { k -> follows.any { it.key == sportKey(k) } }

        /**
         * Followed clubs and drivers first, then followed competitions, until they are over; the rest keeps its order.
         * With sports chosen those come next, then the other sports, and what is over last.
         */
        fun <T> first(list: List<T>, follows: List<Follow>, event: (T) -> SportEvent): List<T> {
            if (follows.isEmpty()) return list
            val chosen = sports(follows)
            return list.sortedBy {
                val e = event(it)
                when {
                    e.state != EventState.DONE && plays(e, follows) -> 0
                    e.state != EventState.DONE && concerns(e, follows) -> 1
                    chosen.isEmpty() -> 2
                    e.state == EventState.DONE -> 4
                    SportTile.kindOf(e) in chosen -> 2
                    else -> 3
                }
            }
        }

        private fun line(f: Follow) = listOf("${f.profile}", f.key, if (f.alerts) "1" else "0", f.logo.orEmpty(), f.name).joinToString("\t") { it.replace('\t', ' ').replace('\n', ' ') }
        fun lines(list: List<Follow>): String = list.joinToString("\n", transform = ::line)

        fun parse(saved: String): List<Follow> = saved.lines().mapNotNull { l ->
            val p = l.split('\t', limit = 5)
            if (p.size < 5 || p[1].isBlank()) null else Follow(p[0].toLongOrNull() ?: return@mapNotNull null, p[1], p[4], p[3].ifBlank { null }, p[2] == "1")
        }
    }
}
