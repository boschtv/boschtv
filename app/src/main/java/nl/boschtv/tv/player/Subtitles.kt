package nl.boschtv.tv.player

import android.graphics.Typeface
import android.text.Spanned
import android.text.style.StyleSpan
import android.text.style.UnderlineSpan
import android.view.View
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.Player
import androidx.media3.common.text.Cue
import androidx.media3.common.text.CueGroup
import androidx.media3.ui.PlayerView
import androidx.media3.ui.SubtitleView

/** The player's own subtitles are drawn by [Subtitles] instead. */
fun PlayerView.hideOwnSubtitles() { subtitleView?.visibility = View.GONE }

/**
 * Subtitles as streaming services show them: white letters with a thin black border and a sharp drop shadow,
 * no box behind them, so they stay readable on a bright scene without hiding the picture. (The player's
 * own outline is a fixed 2dp, too thin on a light sky.) Subtitles that are pictures (Blu-ray, DVD,
 * broadcast) are shown as they come.
 */
@Composable
fun Subtitles(player: Player, modifier: Modifier = Modifier, raised: Boolean = false) {
    var cues by remember { mutableStateOf<List<Cue>>(emptyList()) }
    DisposableEffect(player) {
        val listener = object : Player.Listener {
            override fun onCues(group: CueGroup) { cues = group.cues }
        }
        player.addListener(listener)
        cues = player.currentCues.cues
        onDispose { player.removeListener(listener) }
    }
    val pictures = cues.filter { it.bitmap != null }
    val texts = cues.filter { it.bitmap == null && !it.text.isNullOrBlank() }
    Box(modifier.fillMaxSize()) {
        if (pictures.isNotEmpty()) {
            AndroidView(factory = ::SubtitleView, modifier = Modifier.fillMaxSize(), update = { it.setCues(pictures) })
        }
        if (texts.isNotEmpty()) BoxWithConstraints(Modifier.fillMaxSize()) {
            val size = with(LocalDensity.current) { (maxHeight * SIZE).toSp() }
            val letter = with(LocalDensity.current) { (maxHeight * SIZE).toPx() }
            val outline = letter * 0.055f
            // A sharp shadow down and to the right, as streaming services do; blurred it looked smudgy.
            val shadow = Shadow(Color.Black.copy(alpha = 0.9f), Offset(letter * 0.06f, letter * 0.08f), 0f)
            // Room around the letters, so the shadow is not cut off at the end of a line.
            val room = Modifier.padding(horizontal = maxHeight * SIZE * 0.4f, vertical = maxHeight * SIZE * 0.25f)
            val base = MaterialTheme.typography.bodyLarge.copy(
                fontSize = size, lineHeight = size * 1.2f, fontWeight = FontWeight.Medium, textAlign = TextAlign.Center,
            )
            val (top, bottom) = texts.partition(::nearTop)
            @Composable
            fun Lines(list: List<Cue>, align: Alignment, edge: Modifier) = Column(
                Modifier.align(align).then(edge).padding(horizontal = maxWidth * 0.1f),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(0.dp),
            ) {
                list.forEach { cue ->
                    val text = annotated(cue.text!!)
                    Box {
                        Text(text, room, color = Color.Black, overflow = TextOverflow.Visible, style = base.copy(drawStyle = Stroke(outline, join = StrokeJoin.Round)))
                        Text(text, room, color = Color.White, overflow = TextOverflow.Visible, style = base.copy(shadow = shadow))
                    }
                }
            }
            if (top.isNotEmpty()) Lines(top, Alignment.TopCenter, Modifier.padding(top = maxHeight * (EDGE - SIZE * 0.25f)))
            val lift by animateDpAsState(maxHeight * (if (raised) RAISED else EDGE - SIZE * 0.25f), label = "lift")
            if (bottom.isNotEmpty()) Lines(bottom, Alignment.BottomCenter, Modifier.padding(bottom = lift))
        }
    }
}

/** Letter height as a part of the screen height: a little larger than the player's own 5.3%. */
private const val SIZE = 0.058f
private const val EDGE = 0.08f
/** Bottom of the lines while the time bar and buttons show: just above them. */
private const val RAISED = 0.26f

/** A line the file places in the top half (signs, or a speaker at the bottom of the picture). */
private fun nearTop(c: Cue): Boolean = when {
    c.line == Cue.DIMEN_UNSET -> false
    c.lineType == Cue.LINE_TYPE_FRACTION -> c.lineAnchor != Cue.ANCHOR_TYPE_END && c.line < 0.5f
    else -> c.line >= 0 // counted from the top; negative lines count from the bottom
}

/** Keeps italics, bold and underlines; colours and sizes from the file are left out. */
private fun annotated(text: CharSequence): AnnotatedString = buildAnnotatedString {
    append(text.toString().trim('\n'))
    val shift = text.toString().indexOfFirst { it != '\n' }.coerceAtLeast(0)
    if (text !is Spanned) return@buildAnnotatedString
    fun add(style: SpanStyle, start: Int, end: Int) {
        val s = (start - shift).coerceIn(0, length); val e = (end - shift).coerceIn(0, length)
        if (s < e) addStyle(style, s, e)
    }
    text.getSpans(0, text.length, Any::class.java).forEach { span ->
        val start = text.getSpanStart(span); val end = text.getSpanEnd(span)
        when (span) {
            is StyleSpan -> when (span.style) {
                Typeface.ITALIC -> add(SpanStyle(fontStyle = FontStyle.Italic), start, end)
                Typeface.BOLD -> add(SpanStyle(fontWeight = FontWeight.Bold), start, end)
                Typeface.BOLD_ITALIC -> add(SpanStyle(fontStyle = FontStyle.Italic, fontWeight = FontWeight.Bold), start, end)
            }
            is UnderlineSpan -> add(SpanStyle(textDecoration = TextDecoration.Underline), start, end)
        }
    }
}
