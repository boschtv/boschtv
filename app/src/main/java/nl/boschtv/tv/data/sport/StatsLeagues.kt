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

/**
 * Which competitions a profile sees on the Stats page. Only what was switched by hand is kept: the rest goes by what the
 * profile follows ([starts]), also when that changes later.
 */
class StatsLeagues(private val prefs: Prefs, private val profiles: Profiles, private val scope: CoroutineScope) {
    /** [code] switched on or off by [profile]. */
    data class Switch(val profile: Long, val code: String, val on: Boolean)

    private val all = MutableStateFlow<List<Switch>>(emptyList())
    private val lock = Mutex()

    /** What the one watching now switched itself, by the code of the league. */
    val mine: StateFlow<Map<String, Boolean>> = combine(all, profiles.active) { list, p -> list.filter { it.profile == p?.id }.associate { it.code to it.on } }
        .stateIn(scope, SharingStarted.Eagerly, emptyMap())

    fun start() = scope.launch { lock.withLock { all.value = parse(prefs.statsLeagues()) } }

    suspend fun set(code: String, on: Boolean) {
        val p = profiles.id()
        lock.withLock {
            all.value = all.value.filterNot { it.profile == p && it.code == code } + Switch(p, code, on)
            prefs.saveStatsLeagues(lines(all.value))
        }
    }

    companion object {
        /** The sports that have leagues to choose from, in the order of the page. */
        val SPORTS = listOf(SportKind.FOOTBALL, SportKind.BASKETBALL, SportKind.AMERICAN_FOOTBALL, SportKind.ICE_HOCKEY, SportKind.RUGBY)

        fun of(kind: SportKind): List<League> = Leagues.toFollow.filter { it.kind == kind }

        /**
         * The leagues of [kind] that are on before anything is switched: those followed, and those a followed club plays in
         * ([clubs]: the codes). Nothing followed: the big ones, for football that of the viewer's own country ([home]) first.
         */
        fun starts(kind: SportKind, follows: List<Follow>, clubs: Set<String>, home: String): Set<String> {
            val followed = follows.mapNotNull { Follows.leagueOf(it)?.code }.toSet() + clubs
            return of(kind).map { it.code }.filter { it in followed }.ifEmpty { big(kind, home) }.toSet()
        }

        private fun big(kind: SportKind, home: String): List<String> = when (kind) {
            SportKind.FOOTBALL -> listOf(OWN[home] ?: "eng.1", "uefa.champions")
            SportKind.RUGBY -> listOf("rugby.sixnations", "rugby.prem")
            else -> of(kind).take(1).map { it.code }
        }

        /** The football league of a language's own country. */
        private val OWN = mapOf("nl" to "ned.1", "de" to "ger.1", "es" to "esp.1", "it" to "ita.1", "fr" to "fra.1")

        fun lines(list: List<Switch>): String = list.joinToString("\n") { "${it.profile}\t${it.code}\t${if (it.on) "1" else "0"}" }

        fun parse(saved: String): List<Switch> = saved.lines().mapNotNull { l ->
            val p = l.split('\t')
            if (p.size < 3 || p[1].isBlank()) null else Switch(p[0].toLongOrNull() ?: return@mapNotNull null, p[1], p[2] == "1")
        }
    }
}
