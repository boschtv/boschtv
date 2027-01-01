package nl.boschtv.tv.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.gestures.animateScrollBy
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Surface
import androidx.tv.material3.Text
import kotlinx.coroutines.launch
import java.math.BigDecimal
import java.math.RoundingMode
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor

/* What the panels about a match are made of, whatever the sport: tabs, two-sided bars, a line for each side. */

/** The side margin inside a match panel. */
val MatchSide = 24.dp

/** Small text in a match panel: [size] with the line that goes with it. */
@Composable
fun small(size: Int, weight: FontWeight = FontWeight.Normal): TextStyle =
    MaterialTheme.typography.bodyMedium.copy(fontSize = size.sp, lineHeight = (size + 4).sp, fontWeight = weight)

/** One decimal, with a point everywhere as on the scoreboard, and a five rounded up. */
fun oneDecimal(v: Double): String = BigDecimal.valueOf(v).setScale(1, RoundingMode.HALF_UP).toPlainString()

/**
 * The tabs of a match panel. Going over one shows it: no OK needed. [focus] is asked for on the one that is [selected].
 */
@Composable
fun <T> PanelTabs(tabs: List<Pair<T, String>>, selected: T, focus: FocusRequester, onFocus: (Boolean) -> Unit = {}, onSelect: (T) -> Unit) {
    // Coming from below goes to the tab that is open, not to the one that happens to be above.
    Row(Modifier.fillMaxWidth().onFocusChanged { onFocus(it.hasFocus) }.focusProperties { enter = { focus } }.focusGroup().padding(start = 18.dp, end = 18.dp, top = 10.dp, bottom = 2.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        for ((tab, name) in tabs) {
            val on = tab == selected
            var focused by remember { mutableStateOf(false) }
            Surface(
                onClick = { onSelect(tab) },
                modifier = (if (on) Modifier.focusRequester(focus) else Modifier).height(28.dp).onFocusChanged { focused = it.isFocused; if (it.isFocused) onSelect(tab) },
                shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(14.dp)),
                scale = ClickableSurfaceDefaults.scale(focusedScale = 1f),
                colors = ClickableSurfaceDefaults.colors(
                    containerColor = if (on) Color.White.copy(alpha = 0.14f) else Color.Transparent, focusedContainerColor = Ink.Text, pressedContainerColor = Ink.Text,
                    contentColor = if (on) Ink.Text else Ink.Soft, focusedContentColor = Ink.Bg,
                ),
            ) {
                Box(Modifier.height(28.dp).padding(horizontal = 13.dp), contentAlignment = Alignment.Center) {
                    Text(name, style = small(12, if (on || focused) FontWeight.SemiBold else FontWeight.Normal), maxLines = 1)
                }
            }
        }
    }
}

/**
 * Up and Down in a match panel: to the next thing that can be selected, and where there is none the list itself moves,
 * so all of it can be read. [reading] is true on a line with nothing above it but text: Up then reads back first.
 * [rest] is true where only text is left below: once it moves, Down keeps reading.
 */
@Composable
fun Modifier.readsOn(list: LazyListState, rest: () -> Boolean = { false }, reading: () -> Boolean): Modifier {
    val focus = LocalFocusManager.current
    val scope = rememberCoroutineScope()
    return onPreviewKeyEvent { k ->
        val dir = when (k.key) { Key.DirectionDown -> 1; Key.DirectionUp -> -1; else -> return@onPreviewKeyEvent false }
        if (k.type != KeyEventType.KeyDown) return@onPreviewKeyEvent false
        val back = dir < 0 && list.canScrollBackward && reading()
        val on = dir > 0 && list.canScrollBackward && rest()
        if (back || on || !focus.moveFocus(if (dir > 0) FocusDirection.Down else FocusDirection.Up)) scope.launch { list.animateScrollBy(dir * 320f) }
        true
    }
}

/** A heading in a match panel, with what it is counted in at the other end. */
@Composable
fun MatchSection(text: String, note: String? = null) {
    Row(Modifier.fillMaxWidth().padding(start = MatchSide, end = MatchSide, top = 11.dp, bottom = 5.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(text.uppercase(), style = small(10, FontWeight.SemiBold).copy(letterSpacing = 1.2.sp), color = Ink.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        if (note != null) Text(note, style = small(11), color = Ink.Soft, maxLines = 1)
    }
}

/**
 * One number of both sides, each with a bar from the middle outwards. [left] and [right] are how long those are, 0 to 1;
 * the longer one's number is the brighter.
 */
@Composable
fun DuelLine(label: String, leftText: String, rightText: String, left: Float, right: Float, leftColor: Color, rightColor: Color) {
    Row(Modifier.fillMaxWidth().height(23.dp).padding(horizontal = MatchSide), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(9.dp)) {
        @Composable fun Number(text: String, best: Boolean, align: TextAlign) = Text(text, style = small(13, if (best) FontWeight.SemiBold else FontWeight.Normal),
            color = if (best) Ink.Text else Ink.Soft, textAlign = align, maxLines = 1, modifier = Modifier.width(44.dp))
        @Composable fun Bar(part: Float, color: Color, toLeft: Boolean, modifier: Modifier) = Box(modifier.height(6.dp).clip(RoundedCornerShape(3.dp)).background(Color.White.copy(alpha = 0.07f)),
            contentAlignment = if (toLeft) Alignment.CenterEnd else Alignment.CenterStart) {
            if (part > 0f) Box(Modifier.fillMaxWidth(part.coerceAtMost(1f)).fillMaxHeight().clip(RoundedCornerShape(3.dp)).background(color))
        }
        Number(leftText, left >= right, TextAlign.Start)
        Bar(left, leftColor, true, Modifier.weight(1f))
        Text(label, style = small(12), color = Ink.Soft, textAlign = TextAlign.Center, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.width(104.dp))
        Bar(right, rightColor, false, Modifier.weight(1f))
        Number(rightText, right >= left, TextAlign.End)
    }
}

/** What part of both together [a] is. */
fun share(a: Int, b: Int): Float = if (a + b == 0) 0f else a.toFloat() / (a + b)

/** Something worth knowing about one of the two: the first words stand out. */
@Composable
fun FactLine(lead: String, text: String) {
    Text(androidx.compose.ui.text.buildAnnotatedString {
        pushStyle(androidx.compose.ui.text.SpanStyle(color = Ink.Text, fontWeight = FontWeight.SemiBold)); append(lead); pop()
        append(" "); append(text)
    }, style = small(12), color = Ink.Soft, modifier = Modifier.padding(start = MatchSide, end = MatchSide, top = 9.dp).fillMaxWidth()
        .clip(RoundedCornerShape(10.dp)).background(Color.White.copy(alpha = 0.06f)).padding(horizontal = 12.dp, vertical = 8.dp))
}

/** One side of a [TrendChart]: a value for each of its labels, null where there is none. */
class Trend(val name: String, val color: Color, val values: List<Double?>)

/**
 * How two sides did from one [labels] to the next: a line each, with the last value and the name at its end. The scale
 * fits what there is, but never so closely that a small difference looks large.
 */
@Composable
fun TrendChart(one: Trend, two: Trend, labels: List<String>, height: Dp, modifier: Modifier = Modifier) {
    val all = (one.values + two.values).filterNotNull()
    if (all.isEmpty()) return
    val measure = rememberTextMeasurer()
    val tiny = small(10).copy(color = Ink.Muted)
    val endValue = small(12, FontWeight.SemiBold).copy(color = Ink.Text)
    val endName = small(11).copy(color = Ink.Soft)
    Canvas(modifier.padding(horizontal = MatchSide).fillMaxWidth().height(height)) {
        val room = ((MIN_RANGE - (all.max() - all.min() + 4)) / 2).coerceAtLeast(0.0)
        val lo = floor(all.min() - 2 - room)
        val hi = ceil(all.max() + 2 + room)
        val left = 44.dp.toPx()
        val right = size.width - 114.dp.toPx()
        val top = 10.dp.toPx()
        val bottom = size.height - 20.dp.toPx()
        fun x(i: Int) = if (labels.size < 2) (left + right) / 2 else left + i * (right - left) / (labels.size - 1)
        fun y(v: Double) = top + ((hi - v) / (hi - lo)).toFloat() * (bottom - top)
        var ten = ceil(lo / 10).toInt() * 10
        while (ten <= hi) {
            val at = y(ten.toDouble())
            val text = measure.measure("$ten", tiny)
            drawLine(Color.White.copy(alpha = 0.09f), Offset(30.dp.toPx(), at), Offset(right + 32.dp.toPx(), at), 1.dp.toPx())
            drawText(text, topLeft = Offset(0f, at - text.size.height / 2))
            ten += 10
        }
        val sides = listOf(one, two).map { t -> t to t.values.mapIndexedNotNull { i, v -> v?.let { Triple(i, x(i), y(it)) } } }.filter { it.second.isNotEmpty() }
        // The names at the ends keep clear of each other.
        val ends = sides.map { it.second.last().third }.toMutableList()
        val apart = 16.dp.toPx()
        if (ends.size == 2 && abs(ends[0] - ends[1]) < apart) {
            val middle = (ends[0] + ends[1]) / 2
            val d = if (ends[0] >= ends[1]) apart / 2 else -apart / 2
            ends[0] = middle + d; ends[1] = middle - d
        }
        sides.forEachIndexed { n, (t, points) ->
            val line = Path()
            points.forEachIndexed { i, (_, px, py) -> if (i == 0) line.moveTo(px, py) else line.lineTo(px, py) }
            drawPath(line, t.color, style = Stroke(2.2.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
            for ((_, px, py) in points) {
                drawCircle(Color(0xFF12123A), 5.5.dp.toPx(), Offset(px, py))
                drawCircle(t.color, 3.5.dp.toPx(), Offset(px, py))
            }
            val value = measure.measure(oneDecimal(t.values.last { it != null }!!), endValue)
            val start = points.last().second + 11.dp.toPx()
            drawText(value, topLeft = Offset(start, ends[n] - value.size.height / 2))
            val nameAt = start + value.size.width + 6.dp.toPx()
            val room2 = (size.width - nameAt).toInt().coerceAtLeast(1)
            val name = measure.measure(t.name, endName, overflow = TextOverflow.Ellipsis, maxLines = 1, constraints = androidx.compose.ui.unit.Constraints(maxWidth = room2))
            drawText(name, topLeft = Offset(nameAt, ends[n] - name.size.height / 2))
        }
        labels.forEachIndexed { i, l ->
            val text = measure.measure(l, tiny, maxLines = 1)
            drawText(text, topLeft = Offset((x(i) - text.size.width / 2).coerceAtLeast(0f), size.height - text.size.height))
        }
    }
}

/** The least a [TrendChart] spans from top to bottom. */
private const val MIN_RANGE = 20.0

/** The line at the bottom of a match panel that always stays: how fresh it is and whose work it shows. */
@Composable
fun PanelFoot(text: String) {
    Text(text, style = small(10).copy(lineHeight = 13.sp), color = Ink.Muted, maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.fillMaxWidth().padding(start = MatchSide, end = MatchSide, top = 6.dp, bottom = 13.dp))
}

/** What stands between the two sides in the header of a match panel: what it is, the score and how far it is. */
@Composable
fun BoxScope.VersusMiddle(above: @Composable () -> Unit, score: String, big: Boolean, below: List<String>) {
    androidx.compose.foundation.layout.Column(Modifier.align(Alignment.Center).width(190.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        above()
        Text(score, style = small(if (big) 46 else 38, FontWeight.Bold).copy(lineHeight = 50.sp), color = Ink.Text, maxLines = 1)
        below.forEachIndexed { i, line -> Text(line, style = if (i == 0) small(12, FontWeight.Medium) else small(11), color = if (i == 0) Ink.Text else Ink.Soft, maxLines = 1, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center) }
    }
}
