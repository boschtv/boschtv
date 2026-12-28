package nl.boschtv.tv.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.foundation.lazy.LazyListState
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
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import nl.boschtv.tv.R
import nl.boschtv.tv.data.sport.LineUp
import nl.boschtv.tv.data.sport.MatchStats
import nl.boschtv.tv.data.sport.Player
import nl.boschtv.tv.data.sport.SportEvent
import nl.boschtv.tv.player.LiveRed

/** One step back inside a panel, before Back closes it: a page of the panel sets [step] while it is open. */
class PanelBack {
    var step: (() -> Unit)? = null
    /** Whether there was a page to go back from. */
    fun back(): Boolean = step?.let { step = null; it(); true } ?: false
}

/** Down past the last line that can be chosen (Up past the first) scrolls the list, so all of it can be read. */
@Composable
fun Modifier.scrollsPast(list: LazyListState): Modifier {
    val focus = LocalFocusManager.current
    val scope = rememberCoroutineScope()
    return onPreviewKeyEvent { k ->
        if (k.type != KeyEventType.KeyDown) return@onPreviewKeyEvent false
        val dir = when (k.key) { Key.DirectionDown -> 1; Key.DirectionUp -> -1; else -> return@onPreviewKeyEvent false }
        if (!focus.moveFocus(if (dir > 0) FocusDirection.Down else FocusDirection.Up)) scope.launch { list.animateScrollBy(dir * 320f) }
        true
    }
}

/**
 * The line-ups, one side at a time on its own pitch: large enough to read from the couch, and the match stays in
 * view beside it. Left and Right change sides. Below the pitch who came on for whom, and who is still on the bench.
 */
@Composable
fun LineUpPanel(e: SportEvent, stats: MatchStats) {
    var home by remember { mutableStateOf(stats.homeLineUp != null) }
    // A ball or a card beside a name gives something away too.
    val shown = scoreShown(e)
    val list = rememberLazyListState()
    val first = remember { FocusRequester() }
    LaunchedEffect(Unit) { delay(80); runCatching { first.requestFocus() } }
    val side = (if (home) stats.homeLineUp else stats.awayLineUp) ?: return
    LazyColumn(Modifier.floatingPanel(460.dp).scrollsPast(list), state = list, contentPadding = PaddingValues(horizontal = 24.dp, vertical = 22.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp)) {
        item(key = "sides") {
            Row(Modifier.fillMaxWidth().padding(bottom = 6.dp), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                // Going over a club shows it: no OK needed.
                for ((isHome, team) in listOf(true to e.home, false to e.away)) if ((if (isHome) stats.homeLineUp else stats.awayLineUp) != null)
                    Pill(team?.shortName ?: team?.name.orEmpty(), { home = isHome },
                        (if (isHome == home) Modifier.focusRequester(first) else Modifier).onFocusChanged { if (it.isFocused) home = isHome }, selected = isHome == home)
                Box(Modifier.weight(1f))
                side.formation?.let { Text(it, style = MaterialTheme.typography.titleMedium, color = Ink.Muted, maxLines = 1) }
            }
        }
        item(key = "pitch") { Pitch(side, shown) }
        val on = side.bench.filter { it.on != null }
        if (on.isNotEmpty()) {
            item { PanelSection(stringResource(R.string.lineup_subs)) }
            for (p in on) item { Change(p, shown) }
        }
        val bench = side.bench.filter { it.on == null }
        if (bench.isNotEmpty()) {
            item { PanelSection(stringResource(R.string.lineup_bench)) }
            item { Text(bench.joinToString("  ·  ") { listOfNotNull(it.number, surname(it)).joinToString(" ") }, style = MaterialTheme.typography.bodyMedium, color = Ink.Soft,
                modifier = Modifier.padding(horizontal = 14.dp)) }
        }
        item { Text(stringResource(R.string.stats_source), style = MaterialTheme.typography.labelMedium, color = Ink.Muted, modifier = Modifier.padding(top = 14.dp)) }
    }
}

/** "V. van Dijk" without the V: what is on the shirt, and what fits under it. */
private fun surname(p: Player): String = p.shortName.substringAfter(". ")

/** The side plays up the screen: its goalkeeper at the bottom, its left on the left. */
@Composable
private fun Pitch(side: LineUp, shown: Boolean) {
    val shirt = remember(side.color) { side.color?.let { runCatching { Color(0xFF000000 or it.removePrefix("#").toLong(16)) }.getOrNull() } ?: Color.White }
    Column(Modifier.fillMaxWidth().height(364.dp).clip(RoundedCornerShape(16.dp)).background(Brush.verticalGradient(listOf(Color(0xFF17492F), Color(0xFF0F3423))))
        .drawBehind {
            val line = Color.White.copy(alpha = 0.13f)
            val w = Stroke(1.5.dp.toPx())
            val box = Size(size.width * 0.46f, size.height * 0.15f)
            val goal = Size(size.width * 0.22f, size.height * 0.06f)
            for (b in listOf(box, goal)) drawRect(line, Offset((size.width - b.width) / 2, size.height - b.height), b, style = w)
            // The other half begins at the top edge.
            drawCircle(line, size.width * 0.13f, Offset(size.width / 2, 0f), style = w)
        }.padding(vertical = 8.dp), verticalArrangement = Arrangement.SpaceEvenly) {
        for (row in side.rows.reversed()) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly) { for (p in row) OnPitch(p, shirt, shown) }
    }
}

@Composable
private fun OnPitch(p: Player, shirt: Color, shown: Boolean) {
    Column(Modifier.width(80.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Box(contentAlignment = Alignment.Center) {
            // A ring: a dark shirt would be lost on the grass.
            Box(Modifier.size(32.dp).clip(CircleShape).background(shirt).border(1.5.dp, Color.White.copy(alpha = 0.55f), CircleShape), contentAlignment = Alignment.Center) {
                Text(p.number.orEmpty(), style = MaterialTheme.typography.titleSmall, color = if (shirt.luminance() > 0.4f) Color(0xFF10102A) else Color.White, maxLines = 1)
            }
            if (shown && p.goals > 0) Text(if (p.goals > 1) "⚽${p.goals}" else "⚽", style = MaterialTheme.typography.labelMedium, color = Ink.Text, maxLines = 1, modifier = Modifier.offset(x = 24.dp, y = (-10).dp))
            if (shown && (p.yellow || p.red)) Box(Modifier.offset(x = (-20).dp, y = (-8).dp).size(8.dp, 11.dp).clip(RoundedCornerShape(2.dp)).background(if (p.red) LiveRed else Color(0xFFF2C230)))
        }
        Text(surname(p), style = MaterialTheme.typography.labelMedium, color = Ink.Text, textAlign = TextAlign.Center, maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (p.off != null) Text("↓ ${p.off}", style = MaterialTheme.typography.labelSmall, color = Ink.Soft, maxLines = 1)
    }
}

/** "59'  Slory  for Gürbüz". */
@Composable
private fun Change(p: Player, shown: Boolean) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 14.dp), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(p.on.orEmpty(), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted, modifier = Modifier.width(56.dp), maxLines = 1)
        Text(listOfNotNull(p.number, p.name).joinToString("  ") + (if (shown && p.goals > 0) "  ⚽" else ""), style = MaterialTheme.typography.bodyMedium, color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f, fill = false))
        p.forName?.let { Text(stringResource(R.string.lineup_for, it), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis) }
    }
}
