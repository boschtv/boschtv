package nl.boschtv.tv.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.animateScrollBy
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Surface
import androidx.tv.material3.Text
import coil.compose.AsyncImage
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import nl.boschtv.tv.R
import nl.boschtv.tv.data.sport.Bout
import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.LiveSport
import nl.boschtv.tv.data.sport.Session
import nl.boschtv.tv.data.sport.Side
import nl.boschtv.tv.data.sport.SportKind
import nl.boschtv.tv.data.sport.Stage
import nl.boschtv.tv.data.sport.Tournament
import nl.boschtv.tv.player.LiveBadge
import nl.boschtv.tv.player.dayTime
import nl.boschtv.tv.player.hm

/**
 * A tournament: the channels it is on (from its tile; the player leaves them out), what is played
 * now and next, and the results, averages and rounds. What is over stays hidden until you ask for it: you may
 * still want to watch it. Darts and fight nights have their own panel.
 */
@Composable
fun TournamentPanel(m: LiveSport.Match, channels: Boolean, players: Set<String>? = null, /** Over a page, not over video. */ solid: Boolean = false, onPick: (LiveSport.Version) -> Unit = {}) {
    val c = rememberContainer()
    var match by remember { mutableStateOf(m) }
    LaunchedEffect(m.event.id) { while (true) { delay(60_000); match = c.sport.fresh(match) } }
    val e = match.event
    val t = e.tournament ?: return
    val now = System.currentTimeMillis()
    val session = t.sessions.firstOrNull { it.start == e.start } ?: t.session(now)
    if (t.kind == SportKind.DARTS) return DartsPanel(match, t, session, channels, players, solid, onPick)
    if (t.kind == SportKind.FIGHTING) return FightPanel(match, t, session, channels, solid, onPick)
    var shown by remember { mutableStateOf(false) }
    val first = remember { FocusRequester() }
    LaunchedEffect(Unit) { delay(80); runCatching { first.requestFocus() } }
    val list = rememberLazyListState()
    val scope = rememberCoroutineScope()
    var onSwitch by remember { mutableStateOf(false) }
    val versions = if (channels) match.versions else emptyList()
    LazyColumn(
        // The switch is the last line to select. From there Down reads on, and Up comes back before it moves.
        Modifier.floatingPanel(460.dp, solid).onPreviewKeyEvent { k ->
            val dir = when (k.key) { Key.DirectionDown -> 1; Key.DirectionUp -> -1; else -> return@onPreviewKeyEvent false }
            if (!onSwitch || (dir < 0 && !list.canScrollBackward)) return@onPreviewKeyEvent false
            if (k.type == KeyEventType.KeyDown) scope.launch { list.animateScrollBy(dir * 320f) }
            true
        },
        state = list,
        contentPadding = PaddingValues(horizontal = 24.dp, vertical = 22.dp), verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        item {
            Column(Modifier.padding(bottom = 8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (e.state == EventState.LIVE) LiveBadge()
                    Text(listOfNotNull(session?.bouts?.lastOrNull()?.let { stageName(it) }, dayTime(e.start)).joinToString(" · ").uppercase(),
                        style = MaterialTheme.typography.labelLarge, color = Ink.AccentSoft, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                Text(t.name, style = MaterialTheme.typography.headlineMedium, color = Ink.Text, maxLines = 2, overflow = TextOverflow.Ellipsis)
                t.place?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = Ink.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis) }
            }
        }
        versions.forEachIndexed { i, v ->
            item(key = "v/${v.channel.family}") {
                ChoiceRow(v.name, false, { onPick(v) }, if (i == 0) Modifier.focusRequester(first) else Modifier, icon = Sym.PlayArrow.vector(), opens = true,
                    detail = listOfNotNull(languageName(v.language)?.trim('(', ')'), "${hm(v.start)} – ${hm(v.stop)}").joinToString(" · "))
            }
        }
        if (t.known) item(key = "results") {
            ChoiceRow(stringResource(R.string.results_show), false, { shown = !shown },
                (if (versions.isEmpty()) Modifier.focusRequester(first) else Modifier).onFocusChanged { onSwitch = it.hasFocus },
                icon = Sym.Trophy.vector(), toggle = shown, detail = if (shown) null else stringResource(R.string.results_hidden))
        }
        val bouts = session?.bouts.orEmpty().sortedBy { b -> if (b.state == EventState.LIVE) 0 else if (b.state == EventState.PRE) 1 else 2 }
        if (bouts.isNotEmpty()) {
            item { PanelSection(stringResource(R.string.tournament_session)) }
            bouts(bouts.take(MOST), shown, false, session, t)
        }
        val ahead = t.sessions.filter { it.start > (session?.start ?: now) }.flatMap { it.bouts }.filter { it.sides.size == 2 }
        if (ahead.isNotEmpty()) {
            item { PanelSection(stringResource(R.string.tournament_ahead)) }
            for (b in ahead.take(8)) item { BoutLine(b, t) }
        }
        if (shown) {
            val averages = t.averages.take(10)
            if (averages.isNotEmpty()) {
                item { PanelSection(stringResource(R.string.tournament_averages)) }
                val best = averages.first().average
                for ((i, p) in averages.withIndex()) item { AverageLine(i + 1, p.name, p.average, best) }
            }
            // The latest round first: who is still in it.
            for ((stage, all) in t.rounds.asReversed()) {
                val done = all.filter { b -> b.state == EventState.DONE && session?.bouts?.none { it.id == b.id } != false && b.sides.size == 2 }
                if (done.isEmpty()) continue
                item { PanelSection(stageName(stage.first, stage.second)) }
                bouts(done.take(MOST), true, false, null)
            }
        }
        val source = t.credit ?: "ESPN"
        if (t.known) item { Text(stringResource(R.string.tournament_source, source), style = MaterialTheme.typography.labelMedium, color = Ink.Muted, modifier = Modifier.padding(start = 14.dp, top = 14.dp)) }
    }
}

/** A day of a Grand Slam has some sixty matches: the ones after these say little. */
private const val MOST = 32

/** [onOpen]: a match can be selected. [session]: what is played now; without it these are the matches of a round that is over, and the heading above them has said so. */
fun LazyListScope.bouts(all: List<Bout>, shown: Boolean, card: Boolean, session: Session?, t: Tournament? = null, onOpen: ((Bout) -> Unit)? = null) {
    val mixed = all.distinctBy { it.stage to it.round }.size > 1
    for ((i, b) in all.withIndex()) item {
        val main = card && i == 0
        // Only what the headings above do not say yet: a session of one round needs no "Round 3" on every match.
        val about = listOfNotNull(if (main) stringResource(R.string.main_event) else null, b.group ?: stageName(b).takeIf { session != null && mixed && b.stage != Stage.CARD }, b.court)
        val time = when {
            session == null || b.state == EventState.LIVE -> null
            b.state == EventState.DONE -> b.card?.ending?.how?.takeIf { shown }?.let(::endingText) ?: stringResource(R.string.race_done)
            t?.kind == SportKind.DARTS -> startText(t, b)
            else -> hm(b.start).takeIf { b.start != session.start }
        }
        val text = about.joinToString(" · ")
        if (onOpen == null || b.sides.size < 2) BoutCard(b, shown, main, text, time) else {
            var focused by remember { mutableStateOf(false) }
            Surface({ onOpen(b) }, Modifier.fillMaxWidth().onFocusChanged { focused = it.isFocused }, shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(10.dp)), scale = ClickableSurfaceDefaults.scale(focusedScale = 1f),
                colors = ClickableSurfaceDefaults.colors(containerColor = Color.Transparent, focusedContainerColor = Ink.Text, pressedContainerColor = Ink.Text)) { BoutCard(b, shown, main, text, time, focused) }
        }
    }
}

/** One match: both players under each other with their sets, and the legs or games of each set. [shown]: with the result. */
@Composable
private fun BoutCard(b: Bout, shown: Boolean, big: Boolean, about: String, time: String?, focused: Boolean = false) {
    val result = shown && b.state != EventState.PRE
    val muted = if (focused) Ink.Bg.copy(alpha = 0.55f) else Ink.Muted
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Color.White.copy(alpha = if (big) 0.09f else 0.05f)).padding(horizontal = 14.dp, vertical = if (big) 14.dp else 9.dp),
        verticalArrangement = Arrangement.spacedBy(5.dp)) {
        if (b.state == EventState.LIVE || about.isNotEmpty() || time != null) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (b.state == EventState.LIVE) LiveBadge()
            Text(about, style = MaterialTheme.typography.labelMedium, color = muted, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            if (time != null) Text(time, style = MaterialTheme.typography.labelMedium, color = muted, maxLines = 1)
        }
        SideLine(b.one, b.two, result, big, focused)
        SideLine(b.two, b.one, result, big, focused)
    }
}

@Composable
private fun SideLine(s: Side?, other: Side?, result: Boolean, big: Boolean, focused: Boolean) {
    val lost = result && other?.winner == true
    // On the light line of what is selected the words are dark.
    val strong = if (focused) Ink.Bg else Ink.Text
    val soft = if (focused) Ink.Bg.copy(alpha = 0.8f) else Ink.Soft
    val muted = if (focused) Ink.Bg.copy(alpha = 0.55f) else Ink.Muted
    Row(Modifier.height(if (big) 30.dp else 22.dp), verticalAlignment = Alignment.CenterVertically) {
        if (s?.flag != null) AsyncImage(s.flag, s.country, contentScale = ContentScale.Crop, modifier = Modifier.padding(end = 10.dp).size(if (big) 30.dp else 21.dp, if (big) 20.dp else 14.dp).clip(RoundedCornerShape(3.dp)))
        Text(s?.name ?: "–", style = (if (big) MaterialTheme.typography.titleLarge else MaterialTheme.typography.bodyMedium).let { if (result && s?.winner == true) it.copy(fontWeight = FontWeight.Bold) else it },
            color = if (lost || s == null) muted else strong, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        s?.record?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = muted, maxLines = 1) }
        if (result && s != null) {
            s.average?.let { Text(oneDecimal(it), style = MaterialTheme.typography.bodySmall, color = muted, maxLines = 1, modifier = Modifier.padding(end = 10.dp)) }
            s.parts.forEachIndexed { i, n ->
                val won = n > (other?.parts?.getOrNull(i) ?: 0)
                val color = if (won) soft else muted
                // A set that ended in a tiebreak has its points up beside the games; both players have them, so the sets stay in line.
                val tiebreak = s.tiebreaks.getOrNull(i)
                Box(Modifier.width(if (tiebreak == null) 18.dp else 30.dp)) {
                    Text("$n", style = MaterialTheme.typography.bodyMedium, color = color, textAlign = TextAlign.Center, maxLines = 1, modifier = Modifier.width(18.dp))
                    if (tiebreak != null) Text("$tiebreak", style = small(10), color = color, maxLines = 1, softWrap = false, modifier = Modifier.padding(start = 14.dp).offset(y = (-2).dp))
                }
            }
            s.score?.let { Text("$it", style = MaterialTheme.typography.titleMedium, color = if (lost) muted else strong, textAlign = TextAlign.End, maxLines = 1, modifier = Modifier.width(26.dp)) }
        }
    }
}

/** When [b] starts: a time, or for a match that waits for another one on the same stage that it comes after it. [full]: with the names of that one. */
@Composable
fun startText(t: Tournament, b: Bout, full: Boolean = false): String {
    val before = t.before(b) ?: return dayTime(b.start)
    val one = before.one
    val two = before.two
    return when {
        before.state == EventState.DONE -> stringResource(R.string.bout_next)
        full && one != null && two != null -> stringResource(R.string.bout_after, "${one.last} – ${two.last}")
        else -> stringResource(R.string.bout_after_that)
    }
}

/** A match of a later session: when, and who. */
@Composable
fun BoutLine(b: Bout, t: Tournament) {
    Row(Modifier.fillMaxWidth().height(24.dp).padding(horizontal = 14.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(b.sides.joinToString(" – ") { it.last }, style = MaterialTheme.typography.bodyMedium, color = Ink.Soft, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        Text(startText(t, b), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted, maxLines = 1)
    }
}

/** A player's average over the tournament, with a bar against the best one's; all are close, so the bar starts at 70. */
@Composable
fun AverageLine(place: Int, name: String, average: Double, best: Double) {
    Row(Modifier.fillMaxWidth().height(24.dp).padding(horizontal = 14.dp), verticalAlignment = Alignment.CenterVertically) {
        Text("$place", style = MaterialTheme.typography.bodyMedium, color = Ink.Muted, textAlign = TextAlign.End, maxLines = 1, modifier = Modifier.width(20.dp))
        Text(name, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.Medium), color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(start = 12.dp))
        Box(Modifier.width(110.dp).height(4.dp).clip(CircleShape).background(Color.White.copy(alpha = 0.06f))) {
            Box(Modifier.fillMaxWidth(((average - 70) / (best - 70).coerceAtLeast(1.0)).toFloat().coerceIn(0.04f, 1f)).height(4.dp).clip(CircleShape).background(Ink.AccentSoft))
        }
        Text(oneDecimal(average), style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = Ink.Text, textAlign = TextAlign.End, maxLines = 1, modifier = Modifier.width(54.dp))
    }
}

fun stageName(b: Bout): String = stageName(b.stage, b.round)

/** "Round 2", "Quarter-finals": how far the tournament is. */
fun stageName(stage: Stage, round: Int): String = when (stage) {
    Stage.QUALIFYING -> Texts.get(R.string.stage_qualifying)
    Stage.ROUND -> Texts.get(R.string.stage_round, round)
    Stage.QUARTER_FINAL -> Texts.get(R.string.stage_quarter)
    Stage.SEMI_FINAL -> Texts.get(R.string.stage_semi)
    Stage.FINAL -> Texts.get(R.string.stage_final)
    Stage.CARD -> Texts.get(R.string.fight_card)
}
