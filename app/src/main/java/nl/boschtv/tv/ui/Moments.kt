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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.itemsIndexed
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
import nl.boschtv.tv.data.sport.MomentList
import nl.boschtv.tv.data.sport.Scores
import nl.boschtv.tv.data.sport.SportEvent
import nl.boschtv.tv.data.sport.SportKind

/**
 * Goals and cards of today's matches on the viewer's channels with catch-up. The match on this channel is open, with
 * everything that was missed of it as one choice on top; the others are one line each, and OK opens one. Nothing is
 * fetched until something is picked: then it plays now, or is kept for the break ([breakLabel]: "At half time").
 * [queued]: the keys of the moments kept for the break.
 */
@Composable
fun MomentsPanel(
    moments: List<LiveSport.MatchMoment>,
    current: String?,
    queued: Set<String>,
    breakLabel: String,
    onWatch: (List<LiveSport.MatchMoment>) -> Unit,
    onLater: (LiveSport.MatchMoment) -> Unit,
) {
    val first = remember { FocusRequester() }
    val firstRow = remember { FocusRequester() }
    /** The moment with its choices out, and the other match that is open: one of each at a time. */
    var open by remember { mutableStateOf<String?>(null) }
    var openMatch by remember { mutableStateOf<String?>(null) }
    /** The moment whose row takes the focus back once its choice is made. */
    var refocus by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(moments.isNotEmpty()) { delay(80); runCatching { (if (moments.isNotEmpty()) firstRow else first).requestFocus() } }
    val hide by Scores.hide.collectAsState()
    val asked by Scores.shown.collectAsState()
    val laid = remember(moments, current) { MomentList.laid(moments, current) }

    /** What there is to see of one match: all that was missed, then every moment, the latest on top. */
    fun LazyListScope.ofMatch(g: List<LiveSport.MatchMoment>, indent: Dp, isFirst: Boolean) {
        val e = g.first().match.event
        val side = Modifier.padding(start = indent)
        val top = if (isFirst) side.focusRequester(firstRow) else side
        val missed = MomentList.missed(g)
        // Hidden until asked for: what happened in it is the spoiler.
        if (!Scores.visible(e, hide, asked)) {
            item(key = "r" + e.id) { ChoiceRow(stringResource(R.string.scores_show), false, { refocus = if (missed.isEmpty()) g.last().key else "a" + e.id; Scores.toggle(e) }, top, icon = Sym.Trophy.vector(), detail = stringResource(R.string.results_hidden)) }
            return
        }
        if (missed.isNotEmpty()) item(key = "a" + e.id) {
            val row = remember { FocusRequester() }
            if (refocus == "a" + e.id) LaunchedEffect(Unit) { delay(40); runCatching { row.requestFocus() }; refocus = null }
            ChoiceRow(stringResource(R.string.moments_missed), false, { onWatch(missed) }, top.focusRequester(row), icon = Sym.PlayArrow.vector(), value = missed.size.toString())
        }
        itemsIndexed(g.reversed(), key = { _, it -> it.key }) { i, mm ->
            val team = if (mm.moment.home) e.home else e.away
            val row = remember { FocusRequester() }
            if (refocus == mm.key) LaunchedEffect(Unit) { delay(40); runCatching { row.requestFocus() }; refocus = null }
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                ChoiceRow(momentText(mm.moment), false, { open = if (open == mm.key) null else mm.key },
                    (if (i == 0 && missed.isEmpty()) top else side).focusRequester(row),
                    detail = team?.shortName ?: team?.name, leading = { Crest(team?.logo) },
                    value = if (mm.key in queued) stringResource(R.string.saved_for_break) else null)
                if (open == mm.key) {
                    val now = remember { FocusRequester() }
                    LaunchedEffect(Unit) { delay(40); runCatching { now.requestFocus() } }
                    ChoiceRow(stringResource(R.string.watch_now), false, { open = null; onWatch(listOf(mm)) }, Modifier.padding(start = indent + 24.dp).focusRequester(now), icon = Sym.PlayArrow.vector())
                    ChoiceRow(if (mm.key in queued) stringResource(R.string.not_at_break) else breakLabel, false, { open = null; refocus = mm.key; onLater(mm) },
                        Modifier.padding(start = indent + 24.dp), icon = Sym.History.vector())
                }
            }
        }
    }

    LazyColumn(
        Modifier.floatingPanel(440.dp).focusRequester(first).focusable(),
        contentPadding = PaddingValues(horizontal = 22.dp, vertical = 22.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        item { Text(stringResource(R.string.moments), style = MaterialTheme.typography.headlineSmall, color = Ink.Text) }
        item { Text(stringResource(R.string.moments_detail), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted, modifier = Modifier.padding(bottom = 8.dp)) }
        if (moments.isEmpty()) item { Text(stringResource(R.string.no_moments), style = MaterialTheme.typography.bodyLarge, color = Ink.Soft) }
        if (laid.here.isNotEmpty()) {
            val m = laid.here.first().match
            val e = m.event
            item(key = "h" + e.id) {
                Row(Modifier.padding(top = 14.dp, bottom = 2.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Crest(e.home?.logo)
                    Text(matchLine(e, Scores.visible(e, hide, asked)), style = MaterialTheme.typography.titleMedium, color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                    Crest(e.away?.logo)
                }
            }
            item(key = "s" + e.id) {
                Text(listOf(laid.here.first().channel.name, e.clock).filter { it.isNotBlank() }.joinToString(" · "),
                    style = MaterialTheme.typography.labelMedium, color = Ink.Muted, modifier = Modifier.padding(bottom = 4.dp))
            }
            ofMatch(laid.here, 0.dp, isFirst = true)
            if (laid.others.isNotEmpty()) item(key = "others") { PanelSection(stringResource(R.string.moments_others)) }
        }
        laid.others.forEachIndexed { i, g ->
            val e = g.first().match.event
            val seen = Scores.visible(e, hide, asked)
            item(key = "m" + e.id) {
                ChoiceRow(matchLine(e, seen), false, { openMatch = if (openMatch == e.id) null else e.id; open = null },
                    if (i == 0 && laid.here.isEmpty()) Modifier.focusRequester(firstRow) else Modifier,
                    detail = listOf(g.first().channel.name, e.clock).filter { it.isNotBlank() }.joinToString(" · "), leading = { Crest(e.home?.logo) },
                    value = if (seen) g.size.toString() else null)
            }
            if (openMatch == e.id) ofMatch(g, 24.dp, isFirst = false)
        }
    }
}

/** "AZ  2 – 1  Ajax"; with the score hidden "AZ  –  Ajax". */
private fun matchLine(e: SportEvent, scores: Boolean): String =
    if (scores) "${e.home?.shortName.orEmpty()}  ${e.home?.score ?: 0} – ${e.away?.score ?: 0}  ${e.away?.shortName.orEmpty()}"
    else "${e.home?.shortName.orEmpty()}  –  ${e.away?.shortName.orEmpty()}"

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
