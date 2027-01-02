package nl.boschtv.tv.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Fill
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Text
import coil.compose.AsyncImage
import nl.boschtv.tv.R
import nl.boschtv.tv.data.sport.Football
import nl.boschtv.tv.data.sport.LineUp
import nl.boschtv.tv.data.sport.Player
import nl.boschtv.tv.data.sport.SportEvent
import nl.boschtv.tv.player.LiveRed
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

/**
 * The line-ups, one side at a time on its own half: large enough to read from the couch, and the match stays in view
 * beside it. Below the field who came on for whom, and who is still on the bench.
 */
fun LazyListScope.lineUps(e: SportEvent, homeLineUp: LineUp?, awayLineUp: LineUp?, shown: Boolean, rugby: Boolean = false) {
    item(key = "line-ups") {
        var home by remember { mutableStateOf(homeLineUp != null) }
        val chosen = remember { FocusRequester() }
        val side = (if (home) homeLineUp else awayLineUp) ?: return@item
        androidx.compose.foundation.layout.Column(Modifier.fillMaxWidth()) {
            Row(Modifier.fillMaxWidth().focusProperties { enter = { chosen } }.focusGroup().padding(start = 18.dp, end = MatchSide, top = 8.dp, bottom = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                // Going over a club shows it: no OK needed.
                for ((isHome, team) in listOf(true to e.home, false to e.away)) if ((if (isHome) homeLineUp else awayLineUp) != null)
                    Pill(team?.shortName ?: team?.name.orEmpty(), { home = isHome }, (if (isHome == home) Modifier.focusRequester(chosen) else Modifier).onFocusChanged { if (it.isFocused) home = isHome }, selected = isHome == home, height = 28.dp)
                Box(Modifier.weight(1f))
                side.formation?.let { Text(it, style = small(13, FontWeight.SemiBold), color = Ink.Soft, maxLines = 1) }
            }
            // As tall for the one as for the other, so nothing jumps between them.
            val rows = maxOf(homeLineUp?.rows?.size ?: 0, awayLineUp?.rows?.size ?: 0)
            Field(side, shown, if (rows > 4) 430f else 372f, rugby)
            val on = side.bench.filter { it.on != null }
            if (on.isNotEmpty()) {
                MatchSection(stringResource(R.string.lineup_subs))
                for (p in on) Change(p, shown, if (rugby) RUGBY_BALL else BALL)
            }
            val bench = side.bench.filter { it.on == null }
            if (bench.isNotEmpty()) {
                MatchSection(stringResource(R.string.lineup_bench))
                Text(bench.joinToString("  ·  ") { listOfNotNull(it.number, surname(it)).joinToString(" ") }, style = small(12), color = Ink.Soft, modifier = Modifier.padding(horizontal = MatchSide))
            }
        }
    }
}

/** "V. van Dijk" without the V: what is on the shirt, and what fits under it. */
private fun surname(p: Player): String = p.shortName.substringAfter(". ")

/* The field: half a pitch, 68 by 52.5 metres, seen from high behind its goal. */

private const val WIDE = 440f
/** From the goal line to the bottom of the field, where the goal is. */
private const val BEHIND = 34f
private const val FAR = 22f
/** How much farther the centre line looks than the goal line. */
private const val DEPTH = 0.38f

/** The side plays up the screen: its goalkeeper at the bottom, its left on the left. */
@Composable
private fun Field(side: LineUp, shown: Boolean, tall: Float, rugby: Boolean) {
    val fieldShirt = remember(side) { Football.shirt(side) }
    val keeperShirt = remember(side) { Football.keeper(fieldShirt) }
    val photos = side.photos
    Box(Modifier.padding(horizontal = 10.dp).size(WIDE.dp, tall.dp).clip(RoundedCornerShape(16.dp))) {
        Canvas(Modifier.fillMaxSize()) { if (rugby) rugbyField(tall) else field(tall) }
        val rows = side.rows.reversed() // the strikers first, at the top
        val n = rows.size
        // As large as fits between two rows.
        val high = if (n < 2) 64f else minOf(64f, ((tall - 58f) / (n - 1) - 15f) * (n - 1) / n)
        rows.forEachIndexed { r, row ->
            val near = if (n < 2) 1f else r.toFloat() / (n - 1)
            val foot = if (n < 2) tall - 50f else high + 8f + (tall - 58f - high) * near
            val cell = WIDE * (0.8f + 0.2f * near) * 0.97f / row.size
            row.forEachIndexed { i, p ->
                val x = WIDE / 2 + (i - (row.size - 1) / 2f) * cell
                OnField(p, if (r == n - 1 && !rugby) keeperShirt else fieldShirt, if (rugby) RUGBY_BALL else BALL, photos, shown, x, foot, high, cell)
            }
        }
    }
}

private const val BALL = "⚽"
private const val RUGBY_BALL = "🏉"

/** Half a field of [width] by [half] metres: where each spot of it is drawn, [across] from the left side line and [deep] from the line at the bottom. */
private class Ground(val u: Float, tall: Float, val width: Float, val half: Float) {
    private val goalLine = tall - BEHIND

    fun at(across: Float, deep: Float): Offset {
        val t = deep / half
        val s = 1 / (1 + DEPTH * t)
        return Offset((WIDE / 2 + (across / width - 0.5f) * WIDE * s) * u, (goalLine - (goalLine - FAR) * t * (1 + DEPTH) * s) * u)
    }
}

private fun path(points: List<Offset>, close: Boolean = false) = Path().apply {
    points.forEachIndexed { i, p -> if (i == 0) moveTo(p.x, p.y) else lineTo(p.x, p.y) }
    if (close) close()
}

private val Chalk = Color.White.copy(alpha = 0.42f)

/** The mown grass with the lines around it; what else a sport draws on it comes on top. */
private fun DrawScope.grass(g: Ground) {
    val (w, half) = g.width to g.half
    drawRect(Color(0xFF1B5A35))
    val band = half / 9
    for (i in -1..10) {
        val top = g.at(0f, (i + 1) * band).y.coerceAtLeast(0f)
        val low = if (i == -1) size.height else g.at(0f, i * band).y
        if (i % 2 == 0 && low > top) drawRect(Color(0xFF21683E), Offset(0f, top), Size(size.width, low - top))
    }
    // Darker outside the side lines.
    val dark = Color(0xFF06180F).copy(alpha = 0.5f)
    drawPath(path(listOf(Offset(0f, 0f), Offset(g.at(0f, half).x, 0f), g.at(0f, half), g.at(0f, 0f), Offset(0f, size.height)), close = true), dark)
    drawPath(path(listOf(Offset(size.width, 0f), Offset(g.at(w, half).x, 0f), g.at(w, half), g.at(w, 0f), Offset(size.width, size.height)), close = true), dark)
    drawRect(Brush.verticalGradient(0f to Color.Black.copy(alpha = 0.34f), 0.45f to Color.Black.copy(alpha = 0.08f), 1f to Color.Transparent))
    drawPath(path(listOf(g.at(0f, 0f), g.at(0f, half), g.at(w, half), g.at(w, 0f)), close = true), Chalk, style = Stroke(1.5f * g.u, join = StrokeJoin.Round))
}

/** Half a rugby field: the try line with the posts on it, the lines at 22 and 10 metres and the dashes at 5. */
private fun DrawScope.rugbyField(tall: Float) {
    val u = size.width / WIDE
    val g = Ground(u, tall, 70f, 50f)
    grass(g)
    val dashes = PathEffect.dashPathEffect(floatArrayOf(7 * u, 9 * u))
    for ((deep, dashed) in listOf(5f to true, 22f to false, 40f to true)) drawLine(Chalk, g.at(0f, deep), g.at(70f, deep), 1.5f * u, pathEffect = dashes.takeIf { dashed })
    for (side in listOf(5f, 65f)) drawLine(Color.White.copy(alpha = 0.24f), g.at(side, 0f), g.at(side, 50f), 1.5f * u, pathEffect = dashes)
    val left = g.at(32.2f, 0f)
    val right = g.at(37.8f, 0f)
    val white = Color.White.copy(alpha = 0.9f)
    for (post in listOf(left, right)) drawLine(white, Offset(post.x, post.y + 6 * u), Offset(post.x, post.y - 34 * u), 2 * u, StrokeCap.Round)
    drawLine(white, Offset(left.x, left.y - 11 * u), Offset(right.x, right.y - 11 * u), 2 * u, StrokeCap.Round)
}

private fun DrawScope.field(tall: Float) {
    val u = size.width / WIDE
    val g = Ground(u, tall, 68f, 52.5f)
    grass(g)
    fun at(across: Float, deep: Float) = g.at(across, deep)
    val line = Chalk
    val pen = Stroke(1.5f * u, join = StrokeJoin.Round)
    drawPath(path(listOf(at(13.85f, 0f), at(13.85f, 16.5f), at(54.15f, 16.5f), at(54.15f, 0f))), line, style = pen)
    drawPath(path(listOf(at(24.85f, 0f), at(24.85f, 5.5f), at(43.15f, 5.5f), at(43.15f, 0f))), line, style = pen)
    /** Part of a circle of 9.15 metres around the middle of the field at [deep], between two angles. */
    fun arc(deep: Float, from: Double, to: Double) = path(List(25) { i ->
        val a = from + (to - from) * i / 24
        at(34f + 9.15f * cos(a).toFloat(), deep + 9.15f * sin(a).toFloat())
    })
    drawPath(arc(11f, 0.6435, PI - 0.6435), line, style = pen)
    drawPath(arc(52.5f, PI, 2 * PI), line, style = pen)
    // The goal stands behind its line, towards whoever looks: the posts, the bar at the back and the net between.
    val left = at(30.34f, 0f)
    val right = at(37.66f, 0f)
    val back = left.y + 15 * u
    val out = 4 * u
    val net = Color.White.copy(alpha = 0.26f)
    drawPath(path(listOf(left, right, Offset(right.x + out, back), Offset(left.x - out, back)), close = true), Color.White.copy(alpha = 0.10f))
    for (i in 1..7) { val f = i / 8f; drawLine(net, Offset(left.x + (right.x - left.x) * f, left.y), Offset(left.x - out + (right.x - left.x + 2 * out) * f, back), 0.7f * u) }
    for (i in 1..2) { val f = i / 3f; drawLine(net, Offset(left.x - out * f, left.y + (back - left.y) * f), Offset(right.x + out * f, left.y + (back - left.y) * f), 0.7f * u) }
    drawPath(path(listOf(left, Offset(left.x - out, back), Offset(right.x + out, back), right), close = true), Color.White.copy(alpha = 0.9f), style = Stroke(1.8f * u, join = StrokeJoin.Round))
}

/** A player standing at [x], [foot]: the photo cut out over the name, or the shirt with the number where there is none. */
@Composable
private fun BoxScope.OnField(p: Player, shirt: Football.Shirt, ball: String, photos: Boolean, shown: Boolean, x: Float, foot: Float, high: Float, cell: Float) {
    val photo = p.photo.takeIf { photos }
    val wide = high * 75 / 64
    if (photo != null) AsyncImage(photo, null, contentScale = ContentScale.Crop, alignment = Alignment.BottomCenter,
        modifier = Modifier.offset((x - wide / 2).dp, (foot - high + 3).dp).size(wide.dp, high.dp))
    else Jersey(shirt, p.number.orEmpty(), Modifier.offset((x - high * 0.4375f).dp, (foot - 5 - high * 0.81f).dp).size((high * 0.875f).dp, (high * 0.81f).dp))
    val most = cell - 3
    Box(Modifier.offset((x - cell / 2).dp, foot.dp).size(cell.dp, 18.dp), contentAlignment = Alignment.Center) {
        Row(Modifier.height(18.dp).widthIn(min = minOf(78f, most).dp, max = most.dp).clip(RoundedCornerShape(5.dp)).background(Color(0xFF0A1F18)).padding(horizontal = 6.dp),
            horizontalArrangement = Arrangement.spacedBy(5.dp, Alignment.CenterHorizontally), verticalAlignment = Alignment.CenterVertically) {
            if (photo != null && p.number != null) Text(p.number, style = small(11, FontWeight.Bold), color = Color(0xFFB9C9C0), maxLines = 1)
            Text(surname(p), style = small(11, FontWeight.SemiBold), color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
        }
    }
    // Beside the head: a card at the left, goals at the right and the minute he went off under them (on a shirt: under the sleeve).
    val top = foot - high + 5
    if (shown && (p.yellow || p.red)) Box(Modifier.offset((x - 32).dp, top.dp).size(8.dp, 11.dp).clip(RoundedCornerShape(2.dp)).background(if (p.red) LiveRed else CardYellow))
    if (shown && p.goals > 0) Text(if (p.goals > 1) "$ball${p.goals}" else ball, style = small(11, FontWeight.Bold), color = Ink.Text, maxLines = 1, modifier = Modifier.offset((x + 19).dp, (top - 3).dp))
    Football.minute(p.off.orEmpty())?.let { Text("↓$it'", style = small(10, FontWeight.Medium), color = Ink.Text, maxLines = 1, modifier = if (photo != null) Modifier.offset((x + 21).dp, (top + 12).dp) else Modifier.offset((x + 17).dp, (foot - 4 - high * 0.39f).dp)) }
}

/* A shirt, drawn in a field of 104 by 96. */

private fun shape(d: String): Path = PathParser().parsePathString(d).toPath()
private val Body by lazy { shape("M34 8 C42 15 58 15 66 8 L78 12 C86 15 92 23 99 40 L83 48 L79 41 L79 92 C60 96 40 96 21 92 L21 41 L17 48 L1 40 C8 23 14 15 22 12 Z") }
private val Collar by lazy { shape("M34 8 C42 15 58 15 66 8 L70 9.5 C59 20 41 20 30 9.5 Z") }
private val Cuffs by lazy { shape("M1 40 L17 48 L19.5 43.5 L2.8 35.3 Z M99 40 L83 48 L80.5 43.5 L97.2 35.3 Z") }
private val Sleeves by lazy { shape("M22 12 C14 15 8 23 1 40 L17 48 L21 41 L25 11 Z M78 12 C86 15 92 23 99 40 L83 48 L79 41 L75 11 Z") }
private val Sash by lazy { shape("M14 20 L32 4 L90 76 L74 96 Z") }

/** The shirt a club plays in, with a number on it. Our own drawing: its colours and the pattern everybody knows. */
@Composable
private fun Jersey(shirt: Football.Shirt, number: String, modifier: Modifier) {
    val measure = rememberTextMeasurer()
    val density = LocalDensity.current
    val style = small(20, FontWeight.Bold)
    Canvas(modifier) {
        val k = size.width / 104
        val main = colourOf(shirt.main)
        val second = colourOf(shirt.second)
        val edge = colourOf(shirt.edge)
        withTransform({ scale(k, k, Offset.Zero); translate(2f, -2f) }) {
            clipPath(Body) {
                drawRect(main, Offset(-2f, 0f), Size(104f, 100f))
                when (shirt.pattern) {
                    Football.Pattern.STRIPES -> for (x in listOf(6.4f, 25.9f, 45.2f, 64.5f, 84f)) drawRect(second, Offset(x, 0f), Size(9.6f, 100f))
                    Football.Pattern.HALVES -> drawRect(second, Offset(50f, 0f), Size(52f, 100f))
                    Football.Pattern.BAND -> drawRect(second, Offset(36f, 0f), Size(28f, 100f))
                    Football.Pattern.HOOPS -> for (y in listOf(20f, 44f, 68f)) drawRect(second, Offset(-2f, y), Size(104f, 12f))
                    Football.Pattern.SLEEVES -> drawPath(Sleeves, second)
                    Football.Pattern.SASH -> drawPath(Sash, second)
                    Football.Pattern.PLAIN -> Unit
                }
                drawRect(Brush.horizontalGradient(0f to Color.Black.copy(alpha = 0.28f), 0.3f to Color.Transparent, 0.7f to Color.Transparent, 1f to Color.Black.copy(alpha = 0.28f), startX = 0f, endX = 100f), Offset(-2f, 0f), Size(104f, 100f))
                drawPath(Collar, edge)
                drawPath(Cuffs, edge)
            }
            drawPath(Body, Color.White.copy(alpha = 0.55f), style = Stroke(1.6f))
        }
        val ink = if (shirt.darkNumber) Color(0xFF12142A) else Color.White
        val text = measure.measure(number, style.copy(fontSize = with(density) { (40 * k).toSp() }), maxLines = 1)
        val at = Offset(52 * k - text.size.width / 2f, 52.5f * k - text.size.height / 2f)
        // An edge in the other colour: a number stays readable over stripes.
        if (shirt.pattern != Football.Pattern.PLAIN && shirt.pattern != Football.Pattern.SLEEVES)
            drawText(text, if (shirt.darkNumber) Color.White else main.takeIf { Football.light(shirt.main) < 0.55 } ?: second, at, drawStyle = Stroke(7 * k, join = StrokeJoin.Round))
        drawText(text, ink, at, drawStyle = Fill)
    }
}

/** "59'  Slory  for Gürbüz". */
@Composable
private fun Change(p: Player, shown: Boolean, ball: String) {
    Row(Modifier.fillMaxWidth().padding(horizontal = MatchSide, vertical = 2.dp), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(p.on.orEmpty(), style = small(12), color = Ink.Muted, modifier = Modifier.width(44.dp), maxLines = 1)
        Text(listOfNotNull(p.number, p.name).joinToString("  ") + (if (shown && p.goals > 0) "  $ball" else ""), style = small(12), color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f, fill = false))
        p.forName?.let { Text(stringResource(R.string.lineup_for, it), style = small(12), color = Ink.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis) }
    }
}
