package nl.boschtv.tv.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import nl.boschtv.tv.R
import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.Leagues
import nl.boschtv.tv.data.sport.RaceBoard

/** What the panel of the season opens on: a card of the stats page each. */
internal enum class RacePart { DRIVERS, TEAMS, WEEKEND }

/** The season of Formula 1: all drivers, all teams and the race weekend, each on its own tab. Opens on [part]. */
@Composable
internal fun SeasonPanel(first: RaceBoard, part: RacePart, onDone: () -> Unit) {
    val c = rememberContainer()
    var board by remember { mutableStateOf(first) }
    LaunchedEffect(Unit) { while (true) { delay(30_000); c.sport.race().takeIf { it.weekend.isNotEmpty() }?.let { board = it } } }
    fun colour(name: String) = board.team(name)?.let { Color(it.colour) } ?: Ink.Muted
    val drivers = board.standings?.drivers.orEmpty()
    val teams = board.standings?.constructors.orEmpty()
    val tabs = listOfNotNull(
        (RacePart.DRIVERS to stringResource(R.string.sport_stats_drivers)).takeIf { drivers.isNotEmpty() },
        (RacePart.TEAMS to stringResource(R.string.sport_stats_teams)).takeIf { teams.isNotEmpty() },
        RacePart.WEEKEND to stringResource(if (board.race?.state == EventState.DONE) R.string.sport_stats_last_race else R.string.sport_stats_next_race),
    )
    var wanted by remember { mutableStateOf(part) }
    val tab = if (tabs.any { it.first == wanted }) wanted else tabs.first().first
    var onTabs by remember { mutableStateOf(true) }
    val chip = remember { FocusRequester() }
    LaunchedEffect(Unit) { delay(80); runCatching { chip.requestFocus() } }
    val lists = remember { RacePart.entries.associateWith { LazyListState() } }
    val list = lists.getValue(tab)
    var interval by remember { mutableStateOf(false) }
    val switches = tab == RacePart.WEEKEND && timed(board)
    PanelOver(onDone) {
        Column(Modifier.floatingPanel(460.dp, solid = true).fillMaxHeight()
            .onPreviewKeyEvent { k -> switches && isOk(k).also { if (it && k.type == KeyEventType.KeyDown && k.nativeKeyEvent.repeatCount == 0) interval = !interval } }
            .readsOn(list) { onTabs }) {
            LeagueHead(Leagues.f1, Leagues.f1.name, if (board.over) stringResource(R.string.sport_stats_final) else board.race?.let { "${dateOf(it.start).year}" }.orEmpty())
            PanelTabs(tabs, tab, chip, { onTabs = it }) { wanted = it }
            LazyColumn(Modifier.fillMaxWidth().weight(1f), state = list, verticalArrangement = Arrangement.spacedBy(5.dp),
                // The lines of a table bring their own room at the sides.
                contentPadding = PaddingValues(start = if (tab == RacePart.WEEKEND) 24.dp else 10.dp, end = if (tab == RacePart.WEEKEND) 24.dp else 10.dp, top = 10.dp, bottom = 16.dp)) {
                when (tab) {
                    RacePart.DRIVERS -> driverLines(board, drivers, ::colour)
                    RacePart.TEAMS -> teamLines(teams)
                    RacePart.WEEKEND -> raceLines(board, ::colour, interval) { interval = it }
                }
                item { RaceSource(board) }
            }
        }
    }
}
