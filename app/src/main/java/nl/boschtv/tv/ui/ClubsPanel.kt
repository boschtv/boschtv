package nl.boschtv.tv.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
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
import kotlinx.coroutines.launch
import nl.boschtv.tv.R
import nl.boschtv.tv.data.sport.Follow
import nl.boschtv.tv.data.sport.Follows
import nl.boschtv.tv.data.sport.League
import nl.boschtv.tv.data.sport.Leagues

/** Where the panel is: what you follow, one of those, or a competition to choose from. */
private sealed interface ClubsPage {
    data object Mine : ClubsPage
    data class One(val key: String) : ClubsPage
    data class Of(val league: League) : ClubsPage
}

/** One to choose: a club, or a driver. */
private data class Choice(val key: String, val name: String, val logo: String?)

/**
 * Your clubs and drivers. What you follow stands on top, each with its own switch for alerts (off until you put it
 * on); below it the competitions, to pick a club from.
 */
@Composable
fun ClubsPanel(onDone: () -> Unit) {
    val c = rememberContainer()
    val mine by c.follows.mine.collectAsState()
    var page by remember { mutableStateOf<ClubsPage>(ClubsPage.Mine) }
    /** The line that opened the page you come back from. */
    var from by remember { mutableStateOf<String?>(null) }
    PanelOver({ if (page == ClubsPage.Mine) onDone() else page = ClubsPage.Mine }) {
        when (val p = page) {
            ClubsPage.Mine -> Mine(mine, from) { key, to -> from = key; page = to }
            is ClubsPage.One -> mine.firstOrNull { it.key == p.key }?.let { One(it) { page = ClubsPage.Mine } } ?: LaunchedEffect(Unit) { page = ClubsPage.Mine }
            is ClubsPage.Of -> Pick(p.league, mine)
        }
    }
}

@Composable
private fun Mine(mine: List<Follow>, from: String?, onPage: (String, ClubsPage) -> Unit) {
    val first = remember { FocusRequester() }
    val keys = mine.map { it.key } + Leagues.toFollow.map { it.code }
    val start = from?.takeIf { it in keys } ?: keys.first()
    val list = androidx.compose.foundation.lazy.rememberLazyListState()
    LaunchedEffect(Unit) {
        // The line may be further down than what is on screen: there first, else there is nothing to focus.
        val at = keys.indexOf(start) + 2
        if (at > 8) list.scrollToItem(at - 3)
        delay(80); runCatching { first.requestFocus() }
    }
    LazyColumn(Modifier.floatingPanel(440.dp), state = list, contentPadding = PaddingValues(horizontal = 22.dp, vertical = 22.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
        item { Text(stringResource(R.string.clubs), style = MaterialTheme.typography.headlineMedium, color = Ink.Text) }
        item { Text(stringResource(R.string.clubs_detail), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted, modifier = Modifier.padding(bottom = 8.dp)) }
        for (f in mine) item(key = f.key) {
            ChoiceRow(f.name, false, { onPage(f.key, ClubsPage.One(f.key)) }, if (f.key == start) Modifier.focusRequester(first) else Modifier, leading = { Face(f.key, f.name, f.logo) }, opens = true,
                value = if (f.alerts) stringResource(R.string.clubs_alerts_on) else null)
        }
        item { PanelSection(stringResource(R.string.clubs_choose)) }
        for (l in Leagues.toFollow) item(key = l.code) {
            ChoiceRow(l.name, false, { onPage(l.code, ClubsPage.Of(l)) }, if (l.code == start) Modifier.focusRequester(first) else Modifier, icon = signOf(l.kind).vector(), opens = true)
        }
    }
}

@Composable
private fun One(f: Follow, onGone: () -> Unit) {
    val c = rememberContainer()
    val scope = rememberCoroutineScope()
    val first = remember { FocusRequester() }
    LaunchedEffect(Unit) { delay(80); runCatching { first.requestFocus() } }
    LazyColumn(Modifier.floatingPanel(440.dp), contentPadding = PaddingValues(horizontal = 22.dp, vertical = 22.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
        item { Text(f.name, style = MaterialTheme.typography.headlineMedium, color = Ink.Text, maxLines = 1, modifier = Modifier.padding(bottom = 10.dp)) }
        item {
            ChoiceRow(stringResource(R.string.clubs_alerts), false, { scope.launch { c.follows.alerts(f.key, !f.alerts) } }, Modifier.focusRequester(first), icon = Sym.Notifications.vector(), toggle = f.alerts,
                detail = stringResource(R.string.clubs_alerts_detail))
        }
        item { ChoiceRow(stringResource(R.string.unfollow), false, { onGone(); scope.launch { c.follows.toggle(f.key, f.name, f.logo) } }, icon = Sym.Star.vector()) }
    }
}

@Composable
private fun Pick(league: League, mine: List<Follow>) {
    val c = rememberContainer()
    val scope = rememberCoroutineScope()
    val first = remember { FocusRequester() }
    val choices by produceState<List<Choice>?>(null, league) {
        value = if (league == Leagues.f1) c.sport.race().standings?.drivers.orEmpty().map { Choice(Follows.driverKey(it.name), it.name, nl.boschtv.tv.data.sport.RaceBoard.photo(it.name)) }
            else c.sport.teams(league).map { Choice(Follows.key(league.kind, it), it.name, it.logo) }
    }
    LaunchedEffect(choices) { delay(80); runCatching { first.requestFocus() } }
    LazyColumn(Modifier.floatingPanel(440.dp), contentPadding = PaddingValues(horizontal = 22.dp, vertical = 22.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
        item { Text(league.name, style = MaterialTheme.typography.headlineMedium, color = Ink.Text, maxLines = 1, modifier = Modifier.padding(bottom = 10.dp)) }
        val list = choices
        // Something for the remote to stand on while the list comes, or when it does not.
        if (list.isNullOrEmpty()) item { ChoiceRow(stringResource(if (list == null) R.string.loading else R.string.clubs_none), false, {}, Modifier.focusRequester(first)) }
        list?.forEachIndexed { i, t ->
            item(key = t.key) {
                ChoiceRow(t.name, mine.any { it.key == t.key }, { scope.launch { c.follows.toggle(t.key, t.name, t.logo) } }, if (i == 0) Modifier.focusRequester(first) else Modifier, leading = { Face(t.key, t.name, t.logo) })
            }
        }
    }
}

/** A club's crest, or a driver's face. */
@Composable
private fun Face(key: String, name: String, logo: String?) {
    if (key.startsWith("DRIVER:")) DriverDot(name, Ink.Muted) else Crest(logo)
}
