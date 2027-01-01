package nl.boschtv.tv.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Text
import nl.boschtv.tv.R
import nl.boschtv.tv.data.sport.Football
import nl.boschtv.tv.data.sport.MatchStats
import nl.boschtv.tv.data.sport.MomentKind
import nl.boschtv.tv.data.sport.ShotEnd
import nl.boschtv.tv.data.sport.SportEvent
import nl.boschtv.tv.player.LiveRed

/* The two drawings of a football match: who was on top when, and where the shots came from. */

/** How wide a drawing in a match panel is: the panel without its margins. */
private const val WIDE = 412f

/** The shots of every five minutes, the home side's up and the away side's down, with the goals and cards where they fell. */
@Composable
fun OnTopChart(s: MatchStats) {
    val measure = rememberTextMeasurer()
    val name = small(11, FontWeight.SemiBold).copy(color = Ink.Text)
    val tiny = small(10).copy(color = Ink.Muted)
    val half = stringResource(R.string.break_half_time)
    Canvas(Modifier.padding(horizontal = MatchSide).padding(top = 2.dp).fillMaxWidth().height(137.dp)) {
        val u = size.width / WIDE // one unit of the drawing, a dp
        val zero = 62 * u
        val slots = Football.slots(s)
        val step = size.width / slots
        val sides = listOf(true to Football.perSlot(s, true), false to Football.perSlot(s, false))
        val one = minOf(7f, 34f / maxOf(1, sides.maxOf { it.second.max() })) * u
        val middle = size.width * 45f / (slots * 5)
        drawLine(Color.White.copy(alpha = 0.16f), Offset(middle, 20 * u), Offset(middle, 104 * u), 1 * u)
        for ((home, counts) in sides) counts.forEachIndexed { i, n ->
            if (n > 0) drawRoundRect(if (home) HomeBar else AwayBar, Offset(i * step + 2 * u, if (home) zero - 1 * u - n * one else zero + 1 * u), Size(step - 4 * u, n * one), CornerRadius(2 * u))
        }
        drawLine(Color.White.copy(alpha = 0.28f), Offset(0f, zero), Offset(size.width, zero), 1 * u)
        for ((home, counts) in sides) {
            val at = (if (home) 9f else 115f) * u
            for (mark in Football.marks(s, home, WIDE)) {
                val x = mark.x * u
                if (mark.moment.kind == MomentKind.GOAL) {
                    val bar = counts[(x / step).toInt().coerceIn(0, slots - 1)] * one + 1 * u
                    drawLine(Color.White, Offset(x, at), Offset(x, if (home) zero - bar else zero + bar), 1.5f * u)
                    ball(Offset(x, at), 7 * u)
                    mark.label?.let { words ->
                        val text = measure.measure(words, name, maxLines = 1)
                        drawText(text, topLeft = Offset(if (mark.before) x - 11 * u - text.size.width else x + 11 * u, at - text.size.height / 2))
                    }
                } else drawRoundRect(if (mark.moment.kind == MomentKind.RED) LiveRed else CardYellow, Offset(x - 3 * u, at - 4 * u), Size(6 * u, 8 * u), CornerRadius(1.2f * u))
            }
        }
        val low = size.height - 7 * u
        fun label(text: String, x: (Int) -> Float) = measure.measure(text, tiny, maxLines = 1).let { drawText(it, topLeft = Offset(x(it.size.width), low - it.size.height / 2)) }
        label("1'") { 0f }
        label(half) { middle - it / 2 }
        label("${slots * 5}'") { size.width - it }
    }
}

/** A small white ball with its dark middle. */
private fun DrawScope.ball(at: Offset, r: Float) {
    drawCircle(Color.White, r, at)
    drawCircle(Ink.Bg, r * 0.42f, at)
}

/* On grass the two colours need to be lighter than on the panel. */
private val HomeShot = Color(0xFFFF7A6E)
private val AwayShot = Color(0xFF9BA6FF)
private val Grass = Color(0xFF17472F)
private val GrassLight = Color(0xFF1B5036)

private fun DrawScope.shot(end: ShotEnd, color: Color, at: Offset, u: Float) {
    when (end) {
        ShotEnd.GOAL -> { drawCircle(color, 8.5f * u, at); drawCircle(Color.White, 6 * u, at) }
        ShotEnd.TARGET -> { drawCircle(Color.White, 5.6f * u, at); drawCircle(color, 4.3f * u, at) }
        ShotEnd.OFF -> drawCircle(color, 3.6f * u, at)
        ShotEnd.BLOCKED -> drawCircle(color, 4.2f * u, at, style = Stroke(1.6f * u))
    }
}

/** The whole pitch with every shot where it was taken: the home side plays to the right, the away side to the left. */
@Composable
fun ShotMap(e: SportEvent, s: MatchStats) {
    val measure = rememberTextMeasurer()
    val name = small(12, FontWeight.SemiBold).copy(color = Ink.Text)
    Canvas(Modifier.padding(horizontal = MatchSide).padding(top = 9.dp).fillMaxWidth().height(244.dp).clip(RoundedCornerShape(10.dp))) {
        val u = size.width / WIDE
        for (i in 0 until 10) drawRect(if (i % 2 == 0) Grass else GrassLight, Offset(i * size.width / 10, 0f), Size(size.width / 10 + 1, size.height))
        val edge = 8 * u
        val w = size.width - 2 * edge
        val h = size.height - 2 * edge
        val line = Color.White.copy(alpha = 0.34f)
        val thin = Stroke(1.2f * u)
        drawRect(line, Offset(edge, edge), Size(w, h), style = thin)
        drawLine(line, Offset(size.width / 2, edge), Offset(size.width / 2, size.height - edge), 1.2f * u)
        drawCircle(line, w * 9.15f / 105, Offset(size.width / 2, size.height / 2), style = thin)
        // The penalty and the goal area at both ends, in metres of a real pitch.
        for ((deep, broad) in listOf(16.5f to 40.3f, 5.5f to 18.3f)) {
            val box = Size(w * deep / 105, h * broad / 68)
            drawRect(line, Offset(edge, (size.height - box.height) / 2), box, style = thin)
            drawRect(line, Offset(size.width - edge - box.width, (size.height - box.height) / 2), box, style = thin)
        }
        for ((home, middle) in listOf(false to 0.27f, true to 0.73f)) {
            val team = if (home) e.home else e.away
            val text = measure.measure("${team?.shortName.orEmpty()} ${s.shots.count { it.home == home }}", name, maxLines = 1)
            drawText(text, topLeft = Offset(size.width * middle - text.size.width / 2, edge + 5 * u))
        }
        // Goals last, so none is covered.
        for (x in s.shots.sortedBy { if (it.end == ShotEnd.GOAL) 2 else if (it.end == ShotEnd.TARGET) 1 else 0 }) {
            val along = (if (x.home) x.x else 100 - x.x).toFloat() / 100
            val across = (if (x.home) 100 - x.y else x.y).toFloat() / 100
            shot(x.end, if (x.home) HomeShot else AwayShot, Offset(edge + along * w, edge + across * h), u)
        }
    }
}

/** What the dots on the [ShotMap] say. */
@Composable
fun ShotKey() {
    Row(Modifier.fillMaxWidth().padding(start = MatchSide, end = MatchSide, top = 10.dp), horizontalArrangement = Arrangement.SpaceBetween) {
        for ((end, text) in listOf(ShotEnd.GOAL to R.string.shot_goal, ShotEnd.TARGET to R.string.stat_on_target, ShotEnd.OFF to R.string.shot_off, ShotEnd.BLOCKED to R.string.stat_blocked))
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Canvas(Modifier.size(17.dp)) { shot(end, HomeShot, center, size.width / 17) }
                Text(stringResource(text), style = small(11), color = Ink.Soft, maxLines = 1)
            }
    }
}

/** A player and a bar for each of his shots. */
@Composable
fun ShooterLine(p: Football.Shooter) {
    Row(Modifier.fillMaxWidth().height(21.dp).padding(horizontal = MatchSide), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(p.name, style = small(12), color = Ink.Soft, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.width(118.dp))
        repeat(minOf(p.shots, 9)) { Box(Modifier.size(20.dp, 6.dp).clip(RoundedCornerShape(3.dp)).background(if (p.home) HomeBar else AwayBar)) }
        Text("${p.shots}", style = small(13, FontWeight.SemiBold), color = Ink.Text, maxLines = 1, modifier = Modifier.padding(start = 5.dp))
    }
}
