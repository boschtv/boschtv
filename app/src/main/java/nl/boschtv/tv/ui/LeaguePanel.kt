package nl.boschtv.tv.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.Surface
import androidx.tv.material3.Text
import coil.compose.AsyncImage
import kotlinx.coroutines.delay
import nl.boschtv.tv.R
import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.Follows
import nl.boschtv.tv.data.sport.Game
import nl.boschtv.tv.data.sport.League
import nl.boschtv.tv.data.sport.LiveSport
import nl.boschtv.tv.data.sport.Scores
import nl.boschtv.tv.data.sport.SportEvent
import nl.boschtv.tv.data.sport.SportKind
import nl.boschtv.tv.data.sport.TableRow
import nl.boschtv.tv.data.sport.Team
import nl.boschtv.tv.player.LiveRed
import nl.boschtv.tv.player.hm

private enum class LeagueTab { TABLE, RESULTS, COMING }

/** A column of figures: what stands above it, how wide it is, and the figure of a club. */
private class TableFigure(val head: Int, val width: Dp, val strong: Boolean = false, val of: (TableRow) -> String)

/** What counts in a table differs by sport. */
private fun figures(k: SportKind): List<TableFigure> = when (k) {
    SportKind.FOOTBALL -> listOf(TableFigure(R.string.sport_stats_played, 62.dp) { "${it.played}" },
        TableFigure(R.string.sport_stats_goals, 52.dp) { r -> r.goalDifference.let { if (it > 0) "+$it" else "$it".replace('-', '−') } },
        TableFigure(R.string.sport_stats_points, 52.dp, true) { "${it.points}" })
    SportKind.BASKETBALL -> listOf(TableFigure(R.string.sport_stats_played, 62.dp) { "${it.played}" },
        TableFigure(R.string.sport_stats_won, 52.dp, true) { "${it.won}" }, TableFigure(R.string.sport_stats_lost, 52.dp) { "${it.lost}" })
    SportKind.AMERICAN_FOOTBALL -> listOf(TableFigure(R.string.sport_stats_won, 56.dp, true) { "${it.won}" },
        TableFigure(R.string.sport_stats_lost, 56.dp) { "${it.lost}" }, TableFigure(R.string.sport_stats_tied, 52.dp) { "${it.drawn}" })
    else -> listOf(TableFigure(R.string.sport_stats_played, 62.dp) { "${it.played}" }, TableFigure(R.string.sport_stats_won, 52.dp) { "${it.won}" },
        TableFigure(R.string.sport_stats_points, 52.dp, true) { "${it.points}" })
}

/** All of one league: its table, what it played and what it plays next. [group]: only that half of it. */
@Composable
internal fun LeaguePanel(league: League, facts: LeagueFacts?, group: Int?, mine: Set<String>, onDone: () -> Unit) {
    val c = rememberContainer()
    val matches by produceState<List<SportEvent>?>(null, league.code) {
        while (true) {
            value = c.sport.matches(league)
            if (value.orEmpty().none { it.state == EventState.LIVE }) break
            delay(60_000)
        }
    }
    val tables = facts?.tables.orEmpty().let { t -> if (group != null) t.slice(listOf(group).filter { it in t.indices }) else t }
    val tabs = listOfNotNull(
        (LeagueTab.TABLE to stringResource(R.string.sport_stats_table)).takeIf { tables.isNotEmpty() },
        LeagueTab.RESULTS to stringResource(R.string.sport_stats_results),
        LeagueTab.COMING to stringResource(R.string.sport_stats_coming),
    )
    var wanted by remember { mutableStateOf<LeagueTab?>(null) }
    val tab = wanted ?: if (tables.isNotEmpty()) LeagueTab.TABLE else LeagueTab.COMING
    var onTabs by remember { mutableStateOf(true) }
    val chip = remember { FocusRequester() }
    var match by remember { mutableStateOf<SportEvent?>(null) }
    var left by remember { mutableStateOf<String?>(null) }
    val line = remember { FocusRequester() }
    LaunchedEffect(match) {
        if (match != null) return@LaunchedEffect
        delay(80)
        runCatching { (if (left != null) line else chip).requestFocus() }
    }
    val lists = remember { LeagueTab.entries.associateWith { LazyListState() } }
    val list = lists.getValue(tab)
    val hiding by Scores.hide.collectAsState()
    // A match with numbers opens its own panel; elsewhere OK is only there to see a result that is hidden.
    val opens = league.kind == SportKind.FOOTBALL || Game.has(league.kind)
    val picks = tab != LeagueTab.TABLE && (opens || (tab == LeagueTab.RESULTS && hiding))
    PanelOver({ if (match == null) onDone() else match = null }) {
        val open = match
        if (open != null) MatchPanel(LiveSport.Match(open, emptyList()), solid = true)
        else Column(Modifier.floatingPanel(460.dp, solid = true).fillMaxHeight().readsOn(list) { onTabs && !picks }) {
            LeagueHeader(league, facts, group)
            PanelTabs(tabs, tab, chip, { onTabs = it }) { if (wanted != it) { wanted = it; left = null } }
            LazyColumn(Modifier.fillMaxWidth().weight(1f), state = list, contentPadding = PaddingValues(bottom = 14.dp)) {
                when (tab) {
                    LeagueTab.TABLE -> {
                        for ((i, t) in tables.withIndex()) {
                            item(key = "head$i") { TableHead(if (tables.size > 1) t.name else null, figures(league.kind)) }
                            items(t.rows, key = { "$i/${it.teamId ?: it.team}" }) { TableRowLine(it, figures(league.kind), "${league.kind.name}:${it.teamId}" in mine) }
                        }
                        val next = facts?.round.orEmpty().filter { it.state == EventState.PRE }.sortedBy { it.start }
                        if (next.isNotEmpty()) {
                            item(key = "next") { MatchSection(stringResource(R.string.sport_stats_next_round)) }
                            items(next, key = { it.id }) { NextLine(it) }
                        }
                    }
                    else -> {
                        val done = tab == LeagueTab.RESULTS
                        val shown = matches?.filter { (it.state == EventState.PRE) != done && it.home != null && it.away != null }?.let { m -> if (done) m.sortedByDescending { it.start } else m.sortedBy { it.start } }
                        if (shown != null && shown.isEmpty()) item { Text(stringResource(R.string.sport_stats_nothing), style = small(13), color = Ink.Muted, modifier = Modifier.padding(MatchSide)) }
                        for ((day, events) in shown.orEmpty().groupBy { dateOf(it.start) }) {
                            item(key = "$day") { MatchSection(dayName(events.first().start)) }
                            items(events, key = { it.id }) { e ->
                                ScoreLine(e, picks, listOfNotNull(e.home, e.away).any { Follows.key(league.kind, it) in mine }, if (e.id == left) Modifier.focusRequester(line) else Modifier) {
                                    if (opens) { left = e.id; match = e } else Scores.toggle(e)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun LeagueHeader(l: League, facts: LeagueFacts?, group: Int?) {
    val t = facts?.tables?.getOrNull(group ?: 0)
    val round = t?.rows?.maxOfOrNull { it.played }?.takeIf { it > 0 && l.kind == SportKind.FOOTBALL }
    val line = listOfNotNull(t?.seasonName, round?.let { stringResource(R.string.sport_stats_round, it) })
    LeagueHead(l, if (group != null && t != null) l.name + " " + t.short else l.name, line.joinToString(" · "))
}

/** The logo of a league in front of its colour, with [name] and a [line] under it. */
@Composable
internal fun LeagueHead(l: League, name: String, line: String) = PanelHead(colourOf(l), l.logo(true), name, line) { LeagueLogo(l, size = 40.dp) }

/** The head of a panel about a league or a club: [sign] in front of its [colour], the [logo] large and faint behind it. */
@Composable
internal fun PanelHead(colour: Color, logo: String?, name: String, line: String, sign: @Composable () -> Unit) {
    Box(Modifier.fillMaxWidth().height(88.dp).background(Brush.linearGradient(listOf(colour, Color(0xFF12123A))))) {
        logo?.let { AsyncImage(it, null, contentScale = ContentScale.Fit, modifier = Modifier.align(Alignment.CenterEnd).offset(x = 18.dp).size(132.dp).alpha(0.10f)) }
        Row(Modifier.align(Alignment.CenterStart).padding(horizontal = MatchSide), verticalAlignment = Alignment.CenterVertically) {
            sign()
            Column(Modifier.padding(start = 12.dp)) {
                Text(name, style = small(20, FontWeight.SemiBold), color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (line.isNotEmpty()) Text(line, style = small(12), color = Ink.Soft, maxLines = 1)
            }
        }
    }
}

@Composable
private fun TableHead(name: String?, figures: List<TableFigure>) {
    Row(Modifier.fillMaxWidth().height(28.dp).padding(horizontal = MatchSide), verticalAlignment = Alignment.CenterVertically) {
        Text(name.orEmpty(), style = small(12, FontWeight.SemiBold), color = Ink.Soft, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        for (f in figures) Text(stringResource(f.head), style = small(10), color = Ink.Muted, textAlign = TextAlign.End, maxLines = 1, modifier = Modifier.width(f.width))
    }
}

@Composable
private fun TableRowLine(r: TableRow, figures: List<TableFigure>, mine: Boolean) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 10.dp).height(33.dp).clip(RoundedCornerShape(8.dp)).background(if (mine) Color.White.copy(alpha = 0.08f) else Color.Transparent)
        .padding(horizontal = MatchSide - 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Text("${r.rank}", style = small(12), color = Ink.Muted, maxLines = 1, modifier = Modifier.width(24.dp))
        AsyncImage(r.logo, null, contentScale = ContentScale.Fit, modifier = Modifier.size(20.dp))
        Text(r.team, style = small(13, if (mine) FontWeight.SemiBold else FontWeight.Normal), color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(start = 10.dp))
        for (f in figures) Text(f.of(r), style = small(13, if (f.strong) FontWeight.SemiBold else FontWeight.Normal), color = if (f.strong) Ink.Text else Ink.Soft, textAlign = TextAlign.End, maxLines = 1, modifier = Modifier.width(f.width))
    }
}

/** "Fri 8 Jan 20:00   FC Twente – Fortuna Sittard". */
@Composable
private fun NextLine(e: SportEvent) {
    Row(Modifier.fillMaxWidth().height(26.dp).padding(horizontal = MatchSide), verticalAlignment = Alignment.CenterVertically) {
        Text("${dayName(e.start)} ${hm(e.start)}", style = small(12), color = Ink.Muted, maxLines = 1, modifier = Modifier.width(118.dp))
        Text("${e.home?.name.orEmpty()} – ${e.away?.name.orEmpty()}", style = small(12), color = Ink.Soft, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** A match with its score, or the time it starts, in the middle. */
@Composable
internal fun ScoreLine(e: SportEvent, picks: Boolean, mine: Boolean, modifier: Modifier, onClick: () -> Unit) {
    val middle = when {
        e.state == EventState.PRE -> hm(e.start)
        scoreShown(e) -> "${e.home?.score ?: 0} – ${e.away?.score ?: 0}"
        e.state == EventState.LIVE -> stringResource(R.string.live_badge)
        else -> "•  –  •"
    }
    val content: @Composable () -> Unit = {
        Row(Modifier.fillMaxWidth().height(34.dp).padding(horizontal = MatchSide - 10.dp), verticalAlignment = Alignment.CenterVertically) {
            TeamName(e.home, true, mine, Modifier.weight(1f))
            Column(Modifier.width(66.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Text(middle, style = small(13, FontWeight.SemiBold), textAlign = TextAlign.Center, maxLines = 1)
                // Still being played: how far it is.
                if (e.state == EventState.LIVE && scoreShown(e)) Text(e.clock, style = small(10, FontWeight.SemiBold).copy(lineHeight = 12.sp), color = LiveRed, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            TeamName(e.away, false, mine, Modifier.weight(1f))
        }
    }
    val box = Modifier.fillMaxWidth().padding(horizontal = 10.dp)
    if (!picks) return Box(box) { androidx.compose.runtime.CompositionLocalProvider(androidx.tv.material3.LocalContentColor provides Ink.Text, content = content) }
    Surface(onClick, modifier.then(box), shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(10.dp)), scale = ClickableSurfaceDefaults.scale(focusedScale = 1f),
        colors = ClickableSurfaceDefaults.colors(containerColor = Color.Transparent, contentColor = Ink.Text, focusedContainerColor = Ink.Text, focusedContentColor = Ink.Bg, pressedContainerColor = Ink.Text, pressedContentColor = Ink.Bg)) { content() }
}

@Composable
private fun TeamName(t: Team?, left: Boolean, mine: Boolean, modifier: Modifier) {
    Row(modifier, verticalAlignment = Alignment.CenterVertically) {
        val crest: @Composable () -> Unit = { AsyncImage(t?.logo, null, contentScale = ContentScale.Fit, modifier = Modifier.size(20.dp)) }
        if (!left) { crest(); Spacer(Modifier.width(8.dp)) }
        Text(t?.shortName.orEmpty(), style = small(13, if (mine) FontWeight.SemiBold else FontWeight.Normal), textAlign = if (left) TextAlign.End else TextAlign.Start, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        if (left) { Spacer(Modifier.width(8.dp)); crest() }
    }
}
