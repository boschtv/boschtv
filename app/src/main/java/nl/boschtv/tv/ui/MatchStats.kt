package nl.boschtv.tv.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import coil.compose.AsyncImage
import kotlinx.coroutines.delay
import nl.boschtv.tv.R
import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.Goal
import nl.boschtv.tv.data.sport.LiveSport
import nl.boschtv.tv.data.sport.MatchStats
import nl.boschtv.tv.data.sport.Moment
import nl.boschtv.tv.data.sport.MomentKind
import nl.boschtv.tv.data.sport.Scores
import nl.boschtv.tv.data.sport.SideStats
import nl.boschtv.tv.player.LiveBadge
import nl.boschtv.tv.player.LiveRed
import nl.boschtv.tv.player.dayLabel

/** One line of the numbers: the label in the middle, each side's value, and a bar split by their share. */
internal data class StatLine(val label: String, val home: String, val away: String, val homeShare: Float)

/** The lines worth showing: those ESPN has a number for on at least one side. */
internal fun statLines(h: SideStats, a: SideStats, labels: (Int) -> String): List<StatLine> {
    fun share(x: Double?, y: Double?): Float {
        val hx = x ?: 0.0; val ay = y ?: 0.0
        return if (hx + ay <= 0.0) 0.5f else (hx / (hx + ay)).toFloat()
    }
    fun count(label: Int, x: Int?, y: Int?) =
        if (x == null && y == null) null else StatLine(labels(label), "${x ?: 0}", "${y ?: 0}", share(x?.toDouble(), y?.toDouble()))
    return listOfNotNull(
        // In the first minute ESPN says 0 and 0: no number yet, not "0% - 100%".
        if ((h.possession ?: 0.0) + (a.possession ?: 0.0) <= 0.0) null
        // Rounded so the two add up to 100 (63.5 / 36.5 is 64% / 36%, not 64% / 37%).
        else Math.round(h.possession ?: (100 - (a.possession ?: 50.0))).toInt().coerceIn(0, 100).let { hp ->
            StatLine(labels(R.string.stat_possession), "$hp%", "${100 - hp}%", share(h.possession, a.possession))
        },
        count(R.string.stat_shots, h.shots, a.shots),
        count(R.string.stat_on_target, h.onTarget, a.onTarget),
        count(R.string.stat_corners, h.corners, a.corners),
        count(R.string.stat_fouls, h.fouls, a.fouls),
        count(R.string.stat_yellow, h.yellowCards, a.yellowCards),
    )
}

/** "⚽ 23' Pavlidis", "🟨 41' Tchouaméni": a goal or a card in the list to watch again. */
internal fun momentText(m: Moment): String = when (m.kind) {
    MomentKind.GOAL -> "⚽ " + goalText(Goal(m.minute, m.player, m.home, m.penalty, m.ownGoal))
    MomentKind.YELLOW -> "🟨 " + listOf(m.minute, m.player).filter { it.isNotBlank() }.joinToString(" ")
    MomentKind.RED -> "🟥 " + listOf(m.minute, m.player).filter { it.isNotBlank() }.joinToString(" ")
}

/** "23' Pavlidis (pen.)": a goal as the panel and the Live TV page write it. */
internal fun goalText(g: Goal): String = buildString {
    append(g.minute.ifBlank { "" }); if (isNotEmpty()) append(' ')
    append(g.scorer.ifBlank { "?" })
    if (g.penalty) append(" (P)")
    if (g.ownGoal) append(" (OG)")
}

/**
 * The match on the channel you are watching: score, clock, who scored, red cards, and the numbers
 * (possession, shots, corners ...). Kept up to date while it is open: ESPN's summary is cached for a minute.
 */
@Composable
fun MatchPanel(match: LiveSport.Match, back: PanelBack, replay: ((Moment) -> Unit)? = null) {
    val c = rememberContainer()
    var lineUps by remember(match.event.id) { mutableStateOf(false) }
    var m by remember(match.event.id) { mutableStateOf(match) }
    var stats by remember(match.event.id) { mutableStateOf<MatchStats?>(null) }
    var loaded by remember(match.event.id) { mutableStateOf(false) }
    LaunchedEffect(match.event.id) {
        while (true) {
            m = c.sport.fresh(m)
            c.sport.stats(m)?.let { stats = it }
            loaded = true
            if (m.event.state == EventState.DONE) break
            delay(30_000)
        }
    }
    stats?.takeIf { lineUps }?.let { LineUpPanel(m.event, it); return }
    val first = remember { FocusRequester() }
    val firstMoment = remember { FocusRequester() }
    val toResults = remember { FocusRequester() }
    val hiding by Scores.hide.collectAsState()
    val toLineUps = remember { FocusRequester() }
    val shown = scoreShown(m.event)
    val hasLineUps = stats?.let { it.homeLineUp ?: it.awayLineUp } != null
    // Newest first: the goal just scored is the one to see again.
    val moments = stats?.moments.orEmpty().reversed()
    val canReplay = shown && replay != null && moments.any { it.at != null }
    LaunchedEffect(hasLineUps, canReplay && !hiding) { delay(80); runCatching { (if (hasLineUps) toLineUps else if (hiding && m.event.state != EventState.PRE) toResults else if (canReplay) firstMoment else first).requestFocus() } }
    val e = m.event
    val list = androidx.compose.foundation.lazy.rememberLazyListState()
    LazyColumn(
        Modifier.floatingPanel(460.dp).focusRequester(first).focusable()
            .scrollsPast(list),
        state = list,
        contentPadding = PaddingValues(horizontal = 24.dp, vertical = 22.dp), verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (e.state == EventState.LIVE) LiveBadge()
                Text(listOfNotNull(e.leagueName, m.versions.firstOrNull()?.name).joinToString(" · ").uppercase(), style = MaterialTheme.typography.labelLarge,
                    color = Ink.AccentSoft, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        item {
            Row(Modifier.fillMaxWidth().padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                TeamSide(e.home?.logo, e.home?.shortName ?: e.home?.name.orEmpty(), Modifier.weight(1f))
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(scoreLine(m), style = MaterialTheme.typography.displayMedium, color = Ink.Text, maxLines = 1)
                    Text(when (e.state) { EventState.LIVE -> e.clock; EventState.DONE -> stringResource(R.string.match_done); EventState.PRE -> dayLabel(e.start).trim().ifEmpty { stringResource(R.string.today) } }, // the time stands above it
                        style = MaterialTheme.typography.titleMedium, color = if (e.state == EventState.LIVE) LiveRed else Ink.Muted)
                }
                TeamSide(e.away?.logo, e.away?.shortName ?: e.away?.name.orEmpty(), Modifier.weight(1f))
            }
        }
        val s = stats
        if (shown && s != null && (s.goals.isNotEmpty() || s.redCards.isNotEmpty())) item {
            Row(Modifier.fillMaxWidth().padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                Events(s, home = true, Modifier.weight(1f))
                Events(s, home = false, Modifier.weight(1f))
            }
        }
        if (hasLineUps) item(key = "lineups") {
            ChoiceRow(stringResource(R.string.lineups), false, { lineUps = true; back.step = { lineUps = false } }, Modifier.focusRequester(toLineUps), icon = Sym.Group.vector(), opens = true,
                detail = listOfNotNull(s?.homeLineUp?.formation, s?.awayLineUp?.formation).joinToString(" – ").takeIf { it.isNotEmpty() })
        }
        if (hiding && e.state != EventState.PRE) item(key = "results") {
            ChoiceRow(stringResource(R.string.scores_show), false, { Scores.toggle(e) }, if (hasLineUps) Modifier else Modifier.focusRequester(toResults), icon = Sym.Trophy.vector(), toggle = shown,
                detail = if (shown) null else stringResource(R.string.results_hidden))
        }
        if (canReplay) {
            item { PanelSection(stringResource(R.string.match_moments)) }
            moments.forEachIndexed { i, mo ->
                item {
                    val team = if (mo.home) e.home else e.away
                    ChoiceRow(momentText(mo), false, { if (mo.at != null) replay?.invoke(mo) },
                        if (i == 0) Modifier.focusRequester(firstMoment) else Modifier,
                        detail = team?.shortName ?: team?.name, icon = Sym.Replay.vector(), opens = mo.at != null)
                }
            }
        }
        if (shown) {
        item { Text(stringResource(R.string.match_stats), style = MaterialTheme.typography.titleMedium, color = Ink.Text, modifier = Modifier.padding(top = 10.dp)) }
        val lines = s?.let { statLines(it.home, it.away) { id -> Texts.get(id) } }.orEmpty()
        if (lines.isEmpty()) item {
            Text(if (loaded) stringResource(R.string.no_stats_yet) else "…", style = MaterialTheme.typography.bodyLarge, color = Ink.Muted)
        } else lines.forEach { l -> item { StatRow(l) } }
        }
        item { Text(stringResource(R.string.stats_source), style = MaterialTheme.typography.labelMedium, color = Ink.Muted, modifier = Modifier.padding(top = 14.dp)) }
    }
}

@Composable
private fun TeamSide(logo: String?, name: String, modifier: Modifier) {
    Column(modifier, horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (logo != null) AsyncImage(logo, null, contentScale = ContentScale.Fit, modifier = Modifier.size(48.dp)) else Spacer(Modifier.size(48.dp))
        Text(name, style = MaterialTheme.typography.titleMedium, color = Ink.Text, maxLines = 2, textAlign = TextAlign.Center, overflow = TextOverflow.Ellipsis)
    }
}

/** One side's goals and red cards, in the order they happened. */
@Composable
private fun Events(s: MatchStats, home: Boolean, modifier: Modifier) {
    Column(modifier, horizontalAlignment = if (home) Alignment.End else Alignment.Start, verticalArrangement = Arrangement.spacedBy(4.dp)) {
        s.goals.filter { it.home == home }.forEach { g ->
            Text("⚽ " + goalText(g), style = MaterialTheme.typography.bodyMedium, color = Ink.Soft, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        s.redCards.filter { it.home == home }.forEach { r ->
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Box(Modifier.size(10.dp, 14.dp).clip(RoundedCornerShape(2.dp)).background(LiveRed))
                Text(listOf(r.minute, r.player).filter { it.isNotBlank() }.joinToString(" "), style = MaterialTheme.typography.bodyMedium, color = Ink.Soft, maxLines = 1)
            }
        }
    }
}

@Composable
private fun StatRow(l: StatLine) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(3.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(l.home, style = MaterialTheme.typography.titleSmall, color = Ink.Text, modifier = Modifier.width(80.dp))
            Text(l.label, style = MaterialTheme.typography.bodySmall, color = Ink.Soft, textAlign = TextAlign.Center, modifier = Modifier.weight(1f))
            Text(l.away, style = MaterialTheme.typography.titleSmall, color = Ink.Text, textAlign = TextAlign.End, modifier = Modifier.width(80.dp))
        }
        Row(Modifier.fillMaxWidth().height(4.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            val h = l.homeShare.coerceIn(0.02f, 0.98f)
            Box(Modifier.weight(h).fillMaxHeight().clip(CircleShape).background(Ink.Accent))
            Box(Modifier.weight(1f - h).fillMaxHeight().clip(CircleShape).background(Color(0xFF6B7194)))
        }
    }
}
