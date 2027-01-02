package nl.boschtv.tv.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import nl.boschtv.tv.R
import nl.boschtv.tv.data.sport.Follow
import nl.boschtv.tv.data.sport.Follows
import nl.boschtv.tv.data.sport.League
import nl.boschtv.tv.data.sport.Leagues
import nl.boschtv.tv.data.sport.SportKind
import nl.boschtv.tv.data.sport.StatsLeagues

/** Where the panel is: what you follow, the sports to show, one you follow, a sport's competitions, or a competition to choose from. */
private sealed interface ClubsPage {
    data object Mine : ClubsPage
    data object Sports : ClubsPage
    data class One(val key: String) : ClubsPage
    data class In(val kind: SportKind) : ClubsPage
    data class Of(val league: League) : ClubsPage
}

/** One to choose: a club, or a driver. */
private data class Choice(val key: String, val name: String, val logo: String?)

/**
 * Your sports, clubs and drivers. The sports you want to see first are one line on top; then who you follow, each
 * with its own switch for alerts (off until you put it on); below it the sports with clubs to follow. A sport opens
 * its competitions (the only one it has at once), to follow whole or to pick a club from.
 */
@Composable
fun ClubsPanel(onDone: () -> Unit) {
    val c = rememberContainer()
    val mine by c.follows.mine.collectAsState()
    var page by remember { mutableStateOf<ClubsPage>(ClubsPage.Mine) }
    /** The line that opened the page you come back from. */
    var from by remember { mutableStateOf<String?>(null) }
    var league by remember { mutableStateOf<String?>(null) }
    val back = {
        val p = page
        if (p == ClubsPage.Mine) onDone() else page = if (p is ClubsPage.Of && StatsLeagues.of(p.league.kind).size > 1) ClubsPage.In(p.league.kind) else ClubsPage.Mine
    }
    PanelOver(back) {
        when (val p = page) {
            ClubsPage.Sports -> Sports(mine)
            ClubsPage.Mine -> Mine(mine, from) { key, to -> from = key; league = null; page = to }
            is ClubsPage.In -> Competitions(p.kind, league) { league = it.code; page = ClubsPage.Of(it) }
            is ClubsPage.One -> mine.firstOrNull { it.key == p.key }?.let { One(it) { page = ClubsPage.Mine } } ?: LaunchedEffect(Unit) { page = ClubsPage.Mine }
            is ClubsPage.Of -> Pick(p.league, mine) { page = ClubsPage.One(Follows.leagueKey(p.league)) }
        }
    }
}

@Composable
private fun Mine(follows: List<Follow>, from: String?, onPage: (String, ClubsPage) -> Unit) {
    val mine = follows.filterNot(Follows::isSport)
    val sports = SPORTS.filter { it in Follows.sports(follows) }.map { stringResource(nameOf(it)) }
    val first = remember { FocusRequester() }
    val keys = listOf(SPORTS_LINE) + mine.map { it.key } + FOLLOWED_IN.map { it.name }
    val start = from?.takeIf { it in keys } ?: keys.first()
    val list = rememberLazyListState()
    LaunchedEffect(Unit) {
        // The line may be further down than what is on screen: there first, else there is nothing to focus.
        val at = keys.indexOf(start) + 2
        if (at > 8) list.scrollToItem(at - 3)
        delay(80); runCatching { first.requestFocus() }
    }
    LazyColumn(Modifier.floatingPanel(440.dp, solid = true), state = list, contentPadding = PaddingValues(horizontal = 22.dp, vertical = 22.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
        item { Text(stringResource(R.string.clubs), style = MaterialTheme.typography.headlineMedium, color = Ink.Text) }
        item { Text(stringResource(R.string.clubs_detail), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted, modifier = Modifier.padding(bottom = 8.dp)) }
        item(key = SPORTS_LINE) {
            ChoiceRow(stringResource(R.string.clubs_sports), false, { onPage(SPORTS_LINE, ClubsPage.Sports) }, if (start == SPORTS_LINE) Modifier.focusRequester(first) else Modifier, icon = Sym.SportFootball.vector(), opens = true,
                value = when (sports.size) { 0 -> stringResource(R.string.clubs_sports_all); 1, 2 -> sports.joinToString(", "); else -> "${sports.size}" })
        }
        for (f in mine) item(key = f.key) {
            ChoiceRow(f.name, false, { onPage(f.key, ClubsPage.One(f.key)) }, if (f.key == start) Modifier.focusRequester(first) else Modifier, leading = { Face(f) }, opens = true,
                value = if (f.alerts) stringResource(R.string.clubs_alerts_on) else null)
        }
        item { PanelSection(stringResource(R.string.clubs_choose)) }
        for (k in FOLLOWED_IN) item(key = k.name) {
            val only = StatsLeagues.of(k).singleOrNull()
            ChoiceRow(stringResource(nameOf(k)), false, { onPage(k.name, only?.let { ClubsPage.Of(it) } ?: ClubsPage.In(k)) }, if (k.name == start) Modifier.focusRequester(first) else Modifier, icon = signOf(k).vector(), opens = true, value = only?.name)
        }
    }
}

/** The competitions of one sport; [from] is the one you come back from. */
@Composable
private fun Competitions(kind: SportKind, from: String?, onPick: (League) -> Unit) {
    val first = remember { FocusRequester() }
    val leagues = StatsLeagues.of(kind)
    val start = (leagues.firstOrNull { it.code == from } ?: leagues.first()).code
    val list = rememberLazyListState()
    LaunchedEffect(Unit) {
        val at = leagues.indexOfFirst { it.code == start } + 1
        if (at > 8) list.scrollToItem(at - 3)
        delay(80); runCatching { first.requestFocus() }
    }
    LazyColumn(Modifier.floatingPanel(440.dp, solid = true), state = list, contentPadding = PaddingValues(horizontal = 22.dp, vertical = 22.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
        item { Text(stringResource(nameOf(kind)), style = MaterialTheme.typography.headlineMedium, color = Ink.Text, maxLines = 1, modifier = Modifier.padding(bottom = 10.dp)) }
        for (l in leagues) item(key = l.code) {
            ChoiceRow(l.name, false, { onPick(l) }, if (l.code == start) Modifier.focusRequester(first) else Modifier, leading = { LeagueLogo(l) }, opens = true)
        }
    }
}

/** The sports to put first; none chosen is all of them alike. */
@Composable
private fun Sports(follows: List<Follow>) {
    val c = rememberContainer()
    val scope = rememberCoroutineScope()
    val first = remember { FocusRequester() }
    val chosen = Follows.sports(follows)
    LaunchedEffect(Unit) { delay(80); runCatching { first.requestFocus() } }
    LazyColumn(Modifier.floatingPanel(440.dp, solid = true), contentPadding = PaddingValues(horizontal = 22.dp, vertical = 22.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
        item { Text(stringResource(R.string.clubs_sports), style = MaterialTheme.typography.headlineMedium, color = Ink.Text) }
        item { Text(stringResource(R.string.clubs_sports_detail), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted, modifier = Modifier.padding(bottom = 8.dp)) }
        SPORTS.forEachIndexed { i, k ->
            item(key = k.name) {
                ChoiceRow(stringResource(nameOf(k)), k in chosen, { scope.launch { c.follows.toggle(Follows.sportKey(k), k.name, null) } }, if (i == 0) Modifier.focusRequester(first) else Modifier, icon = signOf(k).vector())
            }
        }
    }
}

private const val SPORTS_LINE = "sports"

/** The sports to choose from, the most watched first. */
internal val SPORTS = SportKind.entries - SportKind.OTHER

/** The sports with competitions to follow. */
private val FOLLOWED_IN = SPORTS.filter { StatsLeagues.of(it).isNotEmpty() }

internal fun nameOf(k: SportKind): Int = when (k) {
    SportKind.FOOTBALL -> R.string.sport_football
    SportKind.MOTORSPORT -> R.string.sport_motorsport
    SportKind.TENNIS -> R.string.sport_tennis
    SportKind.DARTS -> R.string.sport_darts
    SportKind.SNOOKER -> R.string.sport_snooker
    SportKind.CYCLING -> R.string.sport_cycling
    SportKind.GOLF -> R.string.sport_golf
    SportKind.BASKETBALL -> R.string.sport_basketball
    SportKind.ICE_HOCKEY -> R.string.sport_ice_hockey
    SportKind.HOCKEY -> R.string.sport_hockey
    SportKind.RUGBY -> R.string.sport_rugby
    SportKind.AMERICAN_FOOTBALL -> R.string.sport_american_football
    SportKind.FIGHTING -> R.string.sport_fighting
    SportKind.WINTER -> R.string.sport_winter
    SportKind.ATHLETICS -> R.string.sport_athletics
    SportKind.OTHER -> R.string.sport_other
}

@Composable
private fun One(f: Follow, onGone: () -> Unit) {
    val c = rememberContainer()
    val scope = rememberCoroutineScope()
    val first = remember { FocusRequester() }
    val key = nl.boschtv.tv.data.sport.MatchAlerts.followKey(f)
    val choice = c.alerts.choices.collectAsState().value[key] ?: nl.boschtv.tv.data.sport.AlertChoice()
    LaunchedEffect(Unit) { delay(80); runCatching { first.requestFocus() } }
    LazyColumn(Modifier.floatingPanel(440.dp, solid = true), contentPadding = PaddingValues(horizontal = 22.dp, vertical = 22.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
        item { Text(f.name, style = MaterialTheme.typography.headlineMedium, color = Ink.Text, maxLines = 1, modifier = Modifier.padding(bottom = 10.dp)) }
        item {
            ChoiceRow(stringResource(if (Follows.isLeague(f)) R.string.clubs_whole_alerts else R.string.clubs_alerts), false, { scope.launch { if (!f.alerts) c.alerts.begin(f); c.follows.alerts(f.key, !f.alerts) } }, Modifier.focusRequester(first), icon = Sym.Notifications.vector(), toggle = f.alerts,
                detail = stringResource(R.string.clubs_alerts_detail).takeUnless { f.alerts })
        }
        if (f.alerts) alertChoiceLines(choice, Follows.sportOf(f)) { scope.launch { c.alerts.choose(key, it) } }
        item { ChoiceRow(stringResource(R.string.unfollow), false, { onGone(); scope.launch { c.follows.toggle(f.key, f.name, f.logo) } }, icon = Sym.Star.vector()) }
    }
}

/** A competition: all of it on top ([onWhole] once it is followed), then its clubs. */
@Composable
private fun Pick(league: League, mine: List<Follow>, onWhole: () -> Unit) {
    val c = rememberContainer()
    val scope = rememberCoroutineScope()
    val first = remember { FocusRequester() }
    val choices by produceState<List<Choice>?>(null, league) {
        value = if (league == Leagues.f1) c.sport.race().standings?.drivers.orEmpty().map { Choice(Follows.driverKey(it.name), it.name, nl.boschtv.tv.data.sport.RaceBoard.photo(it.name)) }
            else c.sport.teams(league).map { Choice(Follows.key(league.kind, it), it.name, it.logo) }
    }
    LaunchedEffect(Unit) { delay(80); runCatching { first.requestFocus() } }
    LazyColumn(Modifier.floatingPanel(440.dp, solid = true), contentPadding = PaddingValues(horizontal = 22.dp, vertical = 22.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
        item { Text(league.name, style = MaterialTheme.typography.headlineMedium, color = Ink.Text, maxLines = 1, modifier = Modifier.padding(bottom = 10.dp)) }
        item(key = "whole") {
            val key = Follows.leagueKey(league)
            val followed = mine.any { it.key == key }
            ChoiceRow(stringResource(R.string.clubs_whole), false, {
                scope.launch {
                    if (!followed) c.follows.toggle(key, league.name, null)
                    c.follows.mine.first { l -> l.any { it.key == key } }
                    onWhole()
                }
            }, Modifier.focusRequester(first), leading = { LeagueLogo(league) }, opens = true)
        }
        val list = choices
        if (list.isNullOrEmpty()) item { Text(stringResource(if (list == null) R.string.loading else R.string.clubs_none), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted, modifier = Modifier.padding(top = 8.dp)) }
        list?.forEach { t ->
            item(key = t.key) {
                ChoiceRow(t.name, mine.any { it.key == t.key }, { scope.launch { c.follows.toggle(t.key, t.name, t.logo) } }, leading = { Face(t.key, t.name, t.logo) })
            }
        }
    }
}

/** What you follow: a club's crest, a driver's face, or a competition's logo. */
@Composable
private fun Face(f: Follow) {
    if (Follows.isLeague(f)) LeagueLogo(Follows.leagueOf(f)) else Face(f.key, f.name, f.logo)
}

@Composable
private fun Face(key: String, name: String, logo: String?) {
    if (key.startsWith("DRIVER:")) DriverDot(name, Ink.Muted) else Crest(logo)
}
