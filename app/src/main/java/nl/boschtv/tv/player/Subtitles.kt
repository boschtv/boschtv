package nl.boschtv.tv.player

import android.graphics.Typeface
import android.text.Spanned
import android.text.style.StyleSpan
import android.text.style.UnderlineSpan
import android.view.View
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
fun Subtitles(player: Player, modifier: Modifier = Modifier, online: OnlineSubs? = null, offsetMs: Long = 0) {
    var cues by remember { mutableStateOf<List<Cue>>(emptyList()) }
    DisposableEffect(player, online) {
        val listener = object : Player.Listener {
            override fun onCues(group: CueGroup) { if (online == null) cues = group.cues }
        }
        player.addListener(listener)
        cues = if (online == null) player.currentCues.cues else emptyList()
        onDispose { player.removeListener(listener) }
    }
    // Subtitles downloaded on their own: the lines for where the film is now, with the viewer's timing.
    if (online != null) androidx.compose.runtime.LaunchedEffect(online, offsetMs) {
        var shown: List<nl.boschtv.tv.core.SubCue>? = null
        while (true) {
            val now = online.cues.at(player.currentPosition, offsetMs, online.scale)
            if (now != shown) { shown = now; cues = now.map { Cue.Builder().setText(tagged(it.text)).build() } }
            kotlinx.coroutines.delay(50)
        }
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
            if (bottom.isNotEmpty()) Lines(bottom, Alignment.BottomCenter, Modifier.padding(bottom = maxHeight * (EDGE - SIZE * 0.25f)))
        }
    }
}

/** Subtitles from OpenSubtitles being shown: the lines, how much to stretch them, and in which language. */
class OnlineSubs(val cues: nl.boschtv.tv.core.SubtitleCues, val scale: Double, val language: String, val contentKey: String)

/** <i>, <b> and <u> in a downloaded line, as the styles [annotated] keeps. */
private fun tagged(text: String): CharSequence {
    val out = android.text.SpannableStringBuilder()
    val open = HashMap<Char, Int>()
    var i = 0
    while (i < text.length) {
        val m = Regex("""^</?([ibu])>""").find(text.substring(i, minOf(text.length, i + 4)))
        if (m != null) {
            val k = m.groupValues[1][0]
            if (!m.value.startsWith("</")) open[k] = out.length
            else open.remove(k)?.let { s ->
                val span: Any = when (k) { 'i' -> StyleSpan(Typeface.ITALIC); 'b' -> StyleSpan(Typeface.BOLD); else -> UnderlineSpan() }
                if (s < out.length) out.setSpan(span, s, out.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            }
            i += m.value.length
        } else { out.append(text[i]); i++ }
    }
    // A tag left open runs to the end of the line.
    open.forEach { (k, s) ->
        val span: Any = when (k) { 'i' -> StyleSpan(Typeface.ITALIC); 'b' -> StyleSpan(Typeface.BOLD); else -> UnderlineSpan() }
        if (s < out.length) out.setSpan(span, s, out.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
    }
    return out
}

/** Letter height as a part of the screen height: about what streaming services use, a little under the player's own 5.3%. */
private const val SIZE = 0.046f
private const val EDGE = 0.08f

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
