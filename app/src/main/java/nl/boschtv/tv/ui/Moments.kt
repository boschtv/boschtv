package nl.boschtv.tv.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Icon
import androidx.tv.material3.LocalContentColor
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import coil.compose.AsyncImage
import kotlinx.coroutines.delay
import nl.boschtv.tv.R
import nl.boschtv.tv.data.sport.League
import nl.boschtv.tv.data.sport.LiveSport
import nl.boschtv.tv.data.sport.Scores
import nl.boschtv.tv.data.sport.SportKind

/**
 * Goals and cards of today's matches on the viewer's channels with catch-up, per match. Nothing is fetched
 * until a moment is picked: then it plays now, or is kept for the break ([breakLabel]: "At half time").
 * [queued]: the keys of the moments kept for the break.
 */
@Composable
fun MomentsPanel(
    moments: List<LiveSport.MatchMoment>,
    current: String?,
    queued: Set<String>,
    breakLabel: String,
    onWatch: (LiveSport.MatchMoment) -> Unit,
    onLater: (LiveSport.MatchMoment) -> Unit,
) {
    val first = remember { FocusRequester() }
    val firstRow = remember { FocusRequester() }
    var open by remember { mutableStateOf<String?>(null) }
    /** The moment whose row takes the focus back once its choice is made. */
    var refocus by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(moments.isNotEmpty()) { delay(80); runCatching { (if (moments.isNotEmpty()) firstRow else first).requestFocus() } }
    val hide by Scores.hide.collectAsState()
    val asked by Scores.shown.collectAsState()
    // The match on this channel first, then the others, newest first; in each the latest moment on top.
    val groups = moments.groupBy { it.match.event.id }.values
        .sortedByDescending { it.first().channel.family == current }
        .map { it.reversed() }
    LazyColumn(
        Modifier.floatingPanel(440.dp).focusRequester(first).focusable(),
        contentPadding = PaddingValues(horizontal = 22.dp, vertical = 22.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        item { Text(stringResource(R.string.moments), style = MaterialTheme.typography.headlineSmall, color = Ink.Text) }
        item { Text(stringResource(R.string.moments_detail), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted, modifier = Modifier.padding(bottom = 8.dp)) }
        if (moments.isEmpty()) item { Text(stringResource(R.string.no_moments), style = MaterialTheme.typography.bodyLarge, color = Ink.Soft) }
        var firstDone = false
        for (g in groups) {
            val m = g.first().match
            val e = m.event
            item(key = "h" + e.id) {
                Row(Modifier.padding(top = 14.dp, bottom = 2.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Crest(e.home?.logo)
                    Text(if (scoreShown(e)) "${e.home?.shortName.orEmpty()}  ${e.home?.score ?: 0} – ${e.away?.score ?: 0}  ${e.away?.shortName.orEmpty()}" else "${e.home?.shortName.orEmpty()}  –  ${e.away?.shortName.orEmpty()}",
                        style = MaterialTheme.typography.titleMedium, color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                    Crest(e.away?.logo)
                }
            }
            item(key = "s" + e.id) {
                Text(listOf(g.first().channel.name, e.clock).filter { it.isNotBlank() }.joinToString(" · "),
                    style = MaterialTheme.typography.labelMedium, color = Ink.Muted, modifier = Modifier.padding(bottom = 4.dp))
            }
            // Hidden until asked for: what happened in it is the spoiler.
            if (!Scores.visible(e, hide, asked)) {
                val isFirst = !firstDone.also { firstDone = true }
                item(key = "r" + e.id) { ChoiceRow(stringResource(R.string.scores_show), false, { refocus = g.first().key; Scores.toggle(e) }, if (isFirst) Modifier.focusRequester(firstRow) else Modifier, icon = Sym.Trophy.vector(), detail = stringResource(R.string.results_hidden)) }
                continue
            }
            items(g, key = { it.key }) { mm ->
                val team = if (mm.moment.home) e.home else e.away
                val isFirst = !firstDone.also { firstDone = true }
                val row = remember { FocusRequester() }
                if (refocus == mm.key) LaunchedEffect(Unit) { delay(40); runCatching { row.requestFocus() }; refocus = null }
                androidx.compose.foundation.layout.Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                ChoiceRow(momentText(mm.moment), false, { open = if (open == mm.key) null else mm.key },
                    (if (isFirst) Modifier.focusRequester(firstRow) else Modifier).focusRequester(row),
                    detail = team?.shortName ?: team?.name, leading = { Crest(team?.logo) },
                    value = if (mm.key in queued) stringResource(R.string.saved_for_break) else null)
                if (open == mm.key) {
                    val now = remember { FocusRequester() }
                    LaunchedEffect(Unit) { delay(40); runCatching { now.requestFocus() } }
                    ChoiceRow(stringResource(R.string.watch_now), false, { open = null; onWatch(mm) }, Modifier.padding(start = 24.dp).focusRequester(now), icon = Sym.PlayArrow.vector())
                    ChoiceRow(if (mm.key in queued) stringResource(R.string.not_at_break) else breakLabel, false, { open = null; refocus = mm.key; onLater(mm) },
                        Modifier.padding(start = 24.dp), icon = Sym.History.vector())
                }
                }
            }
        }
    }
}

/**
 * A competition's own logo, or the sign of its sport ([kind]) without one. On a line that is selected, which is light,
 * the logo made for a light background. Both are loaded, so going over a line does not wait for a picture.
 */
@Composable
internal fun LeagueLogo(league: League?, kind: SportKind = league?.kind ?: SportKind.OTHER, size: Dp = 20.dp) {
    val dark = league?.logo(dark = true)
    val light = league?.logo(dark = false)
    var failed by remember(league) { mutableStateOf(false) }
    if (dark == null || light == null || failed) return Icon(signOf(kind).vector(), null, Modifier.size(size * 0.8f))
    val onLight = LocalContentColor.current == Ink.Bg
    Box(Modifier.size(size)) {
        AsyncImage(dark, null, contentScale = ContentScale.Fit, onError = { failed = true }, modifier = Modifier.size(size).alpha(if (onLight && light != dark) 0f else 1f))
        if (light != dark) AsyncImage(light, null, contentScale = ContentScale.Fit, modifier = Modifier.size(size).alpha(if (onLight) 1f else 0f))
    }
}

@Composable
internal fun Crest(logo: String?) {
    if (logo != null) AsyncImage(logo, null, contentScale = ContentScale.Fit, modifier = Modifier.size(26.dp)) else Spacer(Modifier.size(26.dp))
}
