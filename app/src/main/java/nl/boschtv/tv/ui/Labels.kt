package nl.boschtv.tv.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text

/** How a [Label] looks: plain facts in grey, picture quality outlined, New in blue, Live in red. */
enum class LabelKind { PLAIN, QUALITY, NEW, LIVE }

data class LabelSpec(val text: String, val kind: LabelKind = LabelKind.PLAIN)

private val LabelShape = RoundedCornerShape(4.dp)
private val LabelGrey = Color(0xFF26264A)
private val LabelGreyText = Color(0xFFDFE3F5)
private val LiveRed = Color(0xFFE5484D)

/**
 * A small label in capitals: "MOVIE · NETFLIX", "4K", "NEW". Square-cornered and small on purpose, so it
 * reads as information and never as something to press.
 */
@Composable
fun Label(spec: LabelSpec, modifier: Modifier = Modifier) {
    val (bg, fg) = when (spec.kind) {
        LabelKind.PLAIN -> LabelGrey to LabelGreyText
        LabelKind.QUALITY -> Color.Transparent to Ink.Text
        LabelKind.NEW -> Ink.Accent to Color.White
        LabelKind.LIVE -> LiveRed to Color.White
    }
    val shaped = modifier.height(18.dp).background(bg, LabelShape)
        .then(if (spec.kind == LabelKind.QUALITY) Modifier.border(1.dp, Ink.Text.copy(alpha = 0.55f), LabelShape) else Modifier)
    Row(shaped.padding(horizontal = 6.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        if (spec.kind == LabelKind.LIVE) Box(Modifier.size(5.dp).background(Color.White, CircleShape))
        Text(spec.text.uppercase(), maxLines = 1, color = fg,
            style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.9.sp))
    }
}

/** A row of [Label]s; nothing at all when there are none. */
@Composable
fun Labels(specs: List<LabelSpec>, modifier: Modifier = Modifier) {
    if (specs.isEmpty()) return
    Row(modifier, horizontalArrangement = Arrangement.spacedBy(5.dp), verticalAlignment = Alignment.CenterVertically) {
        specs.forEach { Label(it) }
    }
}

/** "Movie · Netflix": what it is and where it is from, in one label. */
fun kindAndService(kind: String, services: List<String>): LabelSpec =
    LabelSpec((listOf(kind) + services).joinToString(" · "))

/** Version tokens that name a picture quality ("4K", "HEVC", "Dolby Vision"), not a language. */
fun qualityLabels(tokens: List<String>): List<LabelSpec> = tokens
    .filter { it !in setOf("original", "Origineel", "en", "Engels", "Engels gesproken", "dub", "Nederlands gesproken", "other", "Andere versie") }
    .distinct().map { LabelSpec(it, LabelKind.QUALITY) }
