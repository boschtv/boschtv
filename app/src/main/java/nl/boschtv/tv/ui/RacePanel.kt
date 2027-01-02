package nl.boschtv.tv.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.animateScrollBy
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEvent
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Icon
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import nl.boschtv.tv.R
import nl.boschtv.tv.core.CameraOn
import nl.boschtv.tv.core.RaceTeam
import nl.boschtv.tv.data.LiveChannel
import nl.boschtv.tv.data.sport.Circuits
import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.Follows
import nl.boschtv.tv.data.sport.RaceBoard
import nl.boschtv.tv.data.sport.RaceFinish
import nl.boschtv.tv.data.sport.SportEvent
import nl.boschtv.tv.data.sport.Standing
import nl.boschtv.tv.player.LiveBadge
import nl.boschtv.tv.player.dayTime

/**
 * The race on the channel you are watching: the circuit, the podium and the order behind it, the sessions of the
 * weekend and both championships. Kept up to date while it is open. [drivers]: their cameras, which say who
 * drives for which team; without them it is the season's list that does.
 */
@Composable
fun RacePanel(first: RaceBoard, drivers: List<CameraOn<LiveChannel>>, solid: Boolean = false) {
    val c = rememberContainer()
    var board by remember { mutableStateOf(first) }
    LaunchedEffect(Unit) { while (true) { delay(30_000); c.sport.race().takeIf { it.weekend.isNotEmpty() }?.let { board = it } } }
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { delay(80); runCatching { focus.requestFocus() } }
    val list = rememberLazyListState()
    val scope = rememberCoroutineScope()
    val teams = remember(drivers, board) { drivers.mapNotNull { d -> board.spot(d.camera.driver)?.let { it.name to d.camera.team } }.toMap() }
    fun colour(name: String) = (teams[board.spot(name)?.name] ?: board.team(name))?.let { Color(it.colour) } ?: Ink.Muted
    // Once a race is over: every gap to the winner, or to the car ahead.
    var interval by remember { mutableStateOf(false) }
    val timed = timed(board)
    LazyColumn(
        Modifier.floatingPanel(460.dp, solid).focusRequester(focus).focusable()
            // Nothing to select here: Up and Down scroll, so all of it can be read, and OK switches the gaps.
            .onPreviewKeyEvent { k ->
                if (timed && isOk(k)) {
                    if (k.type == KeyEventType.KeyDown && k.nativeKeyEvent.repeatCount == 0) interval = !interval
                    return@onPreviewKeyEvent true
                }
                val dir = when (k.key) { Key.DirectionDown -> 1; Key.DirectionUp -> -1; else -> return@onPreviewKeyEvent false }
                if (k.type == KeyEventType.KeyDown) scope.launch { list.animateScrollBy(dir * 320f) }
                true
            },
        state = list,
        contentPadding = PaddingValues(horizontal = 24.dp, vertical = 22.dp), verticalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        raceLines(board, ::colour, interval) { interval = it }
        board.standings?.drivers?.takeIf { it.isNotEmpty() }?.let { all ->
            item { PanelSection(stringResource(R.string.championship_drivers)) }
            driverLines(board, all.take(10), ::colour)
        }
        board.standings?.constructors?.takeIf { it.isNotEmpty() }?.let { all ->
            item { PanelSection(stringResource(R.string.championship_teams)) }
            teamLines(all)
        }
        item { RaceSource(board) }
    }
}

internal fun isOk(k: KeyEvent) = k.key == Key.DirectionCenter || k.key == Key.Enter || k.key == Key.NumPadEnter

/** Whether the gaps of a race are known: from the winner, and from the car ahead. */
internal fun timed(board: RaceBoard) = board.shown?.f1?.order?.getOrNull(1)?.let { board.interval(it.name) } != null

/** The session: the podium, what stood out, the order behind it and the weekend around it. */
internal fun LazyListScope.raceLines(board: RaceBoard, colour: (String) -> Color, interval: Boolean, onInterval: (Boolean) -> Unit) {
    val e = board.shown
    val order = e?.f1?.order.orEmpty()
    val timed = timed(board)
    // The results give the surname alone; the photo is found by the full name.
    fun full(name: String) = board.spot(name)?.name ?: name
    @Composable
    fun said(name: String) = (if (interval) board.interval(name) else null) ?: behind(board.finish(name))
    if (e != null) item { RaceHeader(e) }
    // Second, first, third: as they stand on the steps.
    if (order.size >= 3) item {
        Row(Modifier.fillMaxWidth().padding(top = 14.dp), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.Bottom) {
            for (i in listOf(1, 0, 2)) PodiumStep(i + 1, order[i].name, colour(order[i].name), said(order[i].name), when (i) { 0 -> 58.dp; 1 -> 44.dp; else -> 34.dp }, Modifier.weight(1f))
        }
    }
    val fastest = board.fastest
    val climber = board.climber
    if (fastest != null || climber != null) item {
        Row(Modifier.fillMaxWidth().padding(top = 12.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            if (fastest != null) Highlight(stringResource(R.string.race_fastest), full(fastest.name), fastest.lap.orEmpty(), colour(fastest.name), Modifier.weight(1f))
            if (climber != null) Highlight(stringResource(R.string.race_climber), full(climber.first.name), "+${climber.second}", colour(climber.first.name), Modifier.weight(1f))
        }
    }
    val rest = order.drop(if (order.size >= 3) 3 else 0)
    if (rest.isNotEmpty()) {
        item {
            Row(verticalAlignment = Alignment.Bottom) {
                PanelSection(stringResource(if (e?.state == EventState.LIVE) R.string.race_order else R.string.race_result), Modifier.weight(1f))
                if (timed) GapSwitch(interval, onInterval)
            }
        }
        // Down the left column, then down the right one.
        val half = (rest.size + 1) / 2
        for (row in 0 until half) item {
            Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                for (d in listOf(rest[row], rest.getOrNull(row + half))) if (d == null) Spacer(Modifier.weight(1f)) else
                    TableLine(d.position, colour(d.name), d.name.substringAfterLast(' '), null, Modifier.weight(1f), said = said(d.name), driver = d.name)
            }
        }
    }
    if (board.weekend.size > 1) {
        item { PanelSection(stringResource(R.string.race_weekend)) }
        for (s in board.weekend.sortedBy { it.start }) item {
            Row(Modifier.fillMaxWidth().height(24.dp).padding(horizontal = 14.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(s.f1?.name ?: s.title, style = MaterialTheme.typography.bodyMedium, color = if (s.id == e?.id) Ink.Text else Ink.Soft, modifier = Modifier.weight(1f), maxLines = 1)
                val winner = s.f1?.order?.firstOrNull()?.takeIf { s.state == EventState.DONE }
                Text(winner?.shortName ?: if (s.state == EventState.LIVE) stringResource(R.string.live_badge) else dayTime(s.start),
                    style = MaterialTheme.typography.bodyMedium, color = if (winner != null) Ink.Text else Ink.Muted, maxLines = 1)
            }
        }
    }
}

/** The championship of the [drivers]. */
internal fun LazyListScope.driverLines(board: RaceBoard, drivers: List<Standing>, colour: (String) -> Color) {
    for (d in drivers) item {
        TableLine(d.rank, colour(d.name), d.name, d.points, Modifier.fillMaxWidth(), drivers.first().points,
            board.wins(d.name).takeIf { it > 0 }?.let { pluralStringResource(R.plurals.n_wins, it, it) }, driver = d.name)
    }
}

/** The championship of the [teams]. */
internal fun LazyListScope.teamLines(teams: List<Standing>) {
    for (t in teams) item { TableLine(t.rank, RaceTeam.of(t.name)?.let { Color(it.colour) } ?: Ink.Muted, t.name, t.points, Modifier.fillMaxWidth(), teams.first().points) }
}

@Composable
internal fun RaceSource(board: RaceBoard) {
    Text(stringResource(R.string.stats_source) + if (board.fastest != null) " · f1api.dev" else "", style = MaterialTheme.typography.labelMedium, color = Ink.Muted, modifier = Modifier.padding(start = 14.dp, top = 14.dp))
}

/** The session and the Grand Prix, with the circuit drawn beside it. */
@Composable
fun RaceHeader(e: SportEvent) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (e.state == EventState.LIVE) LiveBadge()
                Text(sessionLine(e).uppercase(), style = MaterialTheme.typography.labelLarge, color = Ink.AccentSoft, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Text(e.f1?.grandPrix ?: e.title, style = MaterialTheme.typography.headlineMedium, color = Ink.Text, maxLines = 2, overflow = TextOverflow.Ellipsis)
            e.f1?.circuit?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = Ink.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis) }
        }
        e.f1?.let { f -> Circuits.of(f.circuit, f.grandPrix) }?.let { CircuitLine(it, Modifier.padding(start = 12.dp).size(130.dp, 84.dp), width = 2.5.dp) }
    }
}

/** How far behind the winner someone finished ("+1.672", "+1 lap", "DNF"), and the winner's own time; null when that isn't known. */
@Composable
private fun behind(f: RaceFinish?): String? = when {
    f == null -> null
    f.out -> "DNF"
    f.lapsDown > 0 -> pluralStringResource(R.plurals.n_laps_down, f.lapsDown, f.lapsDown)
    else -> f.time
}

/** What the times say: how far from the leader, or from the car ahead ([interval]). OK changes it, wherever the panel is. */
@Composable
private fun GapSwitch(interval: Boolean, onPick: (Boolean) -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text("OK", style = MaterialTheme.typography.labelMedium, color = Ink.Muted, modifier = Modifier.padding(end = 8.dp))
        Row(Modifier.clip(CircleShape).background(Color.White.copy(alpha = 0.05f)).padding(2.dp)) {
            for (it in listOf(false, true)) Text(stringResource(if (it) R.string.race_interval else R.string.race_to_leader), style = MaterialTheme.typography.labelMedium,
                color = if (it == interval) Ink.Text else Ink.Muted, maxLines = 1,
                modifier = Modifier.clip(CircleShape).background(if (it == interval) Ink.Line else Color.Transparent)
                    .pointerInput(it) { detectTapGestures { _ -> onPick(it) } }.padding(horizontal = 10.dp, vertical = 3.dp))
        }
    }
}

/** Something that stood out in the race: [what], and who did it. */
@Composable
private fun Highlight(what: String, who: String, said: String, team: Color, modifier: Modifier) {
    Column(modifier.clip(RoundedCornerShape(10.dp)).background(Color.White.copy(alpha = 0.05f)).padding(horizontal = 14.dp, vertical = 9.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
        Text(what, style = MaterialTheme.typography.labelMedium, color = Ink.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Row(verticalAlignment = Alignment.CenterVertically) {
            DriverDot(who, team, Modifier.padding(end = 8.dp))
            Text(who.substringAfterLast(' '), style = MaterialTheme.typography.titleSmall, color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            Text(said, style = MaterialTheme.typography.bodyMedium, color = Ink.Soft, maxLines = 1)
        }
    }
}

/** One of the first three: the driver standing on the step, in the colour of the team, with their time or gap ([said]). */
@Composable
private fun PodiumStep(place: Int, name: String, team: Color, said: String?, height: Dp, modifier: Modifier) {
    Column(modifier, horizontalAlignment = Alignment.CenterHorizontally) {
        DriverPhoto(RaceBoard.photo(name, 3), Modifier.size(104.dp, 92.dp))
        Column(
            Modifier.fillMaxWidth().height(height).clip(RoundedCornerShape(topStart = 8.dp, topEnd = 8.dp))
                .background(Brush.verticalGradient(listOf(team.copy(alpha = 0.5f), team.copy(alpha = 0.08f)))),
            horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center,
        ) {
            Text("$place", style = MaterialTheme.typography.titleMedium.copy(fontSize = if (place == 1) 20.sp else 15.sp, lineHeight = if (place == 1) 24.sp else 18.sp, fontWeight = FontWeight.ExtraBold), color = Ink.Text)
        }
        Text(name.substringAfterLast(' '), style = MaterialTheme.typography.titleSmall, color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 4.dp))
        if (said != null) Text(said, style = MaterialTheme.typography.bodySmall, color = Ink.Muted, maxLines = 1)
    }
}

/** A line of a table: the place, the [driver]'s face, the name, what is [said] of them, and the points with a bar against the leader's ([top]). */
@Composable
private fun TableLine(place: Int, team: Color, name: String, points: Int?, modifier: Modifier, top: Int = 0, said: String? = null, driver: String? = null) {
    Row(modifier.height(24.dp).padding(start = 14.dp, end = if (points != null) 14.dp else 0.dp), verticalAlignment = Alignment.CenterVertically) {
        Text("$place", style = MaterialTheme.typography.bodyMedium, color = Ink.Muted, textAlign = TextAlign.End, maxLines = 1, modifier = Modifier.width(20.dp))
        if (driver != null) DriverDot(driver, team, Modifier.padding(start = 10.dp, end = 8.dp)) else Spacer(Modifier.width(12.dp))
        val follows by rememberContainer().follows.mine.collectAsState()
        Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(name, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.Medium), color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
            if (driver != null && follows.any { it.key == Follows.driverKey(driver) }) Icon(Sym.Star.vector(true), null, Modifier.size(13.dp), tint = Ink.Soft)
        }
        if (said != null) Text(said, style = MaterialTheme.typography.bodySmall, color = Ink.Muted, maxLines = 1, modifier = Modifier.padding(start = 6.dp, end = if (points != null) 12.dp else 0.dp))
        if (points != null) {
            Box(Modifier.width(110.dp).height(4.dp).clip(CircleShape).background(Color.White.copy(alpha = 0.06f))) {
                Box(Modifier.fillMaxWidth(if (top > 0) (points.toFloat() / top).coerceIn(0f, 1f) else 0f).height(4.dp).clip(CircleShape).background(team))
            }
            Text("$points", style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = Ink.Text, textAlign = TextAlign.End, maxLines = 1, modifier = Modifier.width(44.dp))
        }
    }
}
