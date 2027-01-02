package nl.boschtv.tv.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.layout
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.Icon
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Surface
import androidx.tv.material3.Text
import coil.compose.AsyncImage
import kotlinx.coroutines.delay
import nl.boschtv.tv.R
import nl.boschtv.tv.data.db.ProgrammeEntity
import nl.boschtv.tv.data.sport.AlertLook
import nl.boschtv.tv.data.sport.SportKind
import nl.boschtv.tv.player.hm

/* What the side panels and pop-ups are built of: a picture running into the panel, buttons side by side, chips, and the window that asks. */

/** Over the padding at the sides of a panel ([side]), up to its edges. */
internal fun Modifier.edgeToEdge(side: Dp): Modifier = layout { m, c ->
    val s = side.roundToPx()
    val p = m.measure(c.copy(minWidth = c.maxWidth + 2 * s, maxWidth = c.maxWidth + 2 * s))
    layout(c.maxWidth, p.height) { p.place(-s, 0) }
}

/** Fades out to the bottom, so a picture runs into what is under it. */
internal fun Modifier.fadesDown(from: Float = 0.35f): Modifier = this
    .graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }
    .drawWithContent {
        drawContent()
        drawRect(Brush.verticalGradient(from to Color.Black, 1f to Color.Transparent), blendMode = BlendMode.DstIn)
    }

/**
 * The top of a panel: its [picture] up to the edges, with the title over its foot, what it is about and, for what is
 * on now ([start] to [stop]), how far it is. Without a picture only the words.
 */
@Composable
internal fun PictureHeader(title: String, subtitle: String? = null, start: Long? = null, stop: Long? = null, height: Dp = 148.dp, side: Dp = 18.dp, picture: (@Composable BoxScope.() -> Unit)? = null) {
    Box(Modifier.edgeToEdge(side).fillMaxWidth()) {
        if (picture != null) Box(Modifier.fillMaxWidth().height(height).fadesDown()) { picture() }
        Column(Modifier.fillMaxWidth().padding(start = side + 4.dp, end = side + 4.dp, top = if (picture != null) height - 38.dp else 22.dp, bottom = 12.dp)) {
            Text(title, style = small(19, FontWeight.SemiBold), color = Ink.Text, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (!subtitle.isNullOrBlank()) Text(subtitle, style = small(12), color = Ink.Soft, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 3.dp))
            val now = System.currentTimeMillis()
            if (start != null && stop != null && now in start until stop) Row(Modifier.padding(top = 10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Box(Modifier.weight(1f).height(4.dp).clip(CircleShape).background(Color.White.copy(alpha = 0.16f))) {
                    Box(Modifier.fillMaxWidth(((now - start).toFloat() / (stop - start).coerceAtLeast(1)).coerceIn(0f, 1f)).height(4.dp).background(Ink.Accent))
                }
                Text(minutesLeft(stop - now), style = small(11), color = Ink.Muted, maxLines = 1)
            }
        }
    }
}

/** For a [PictureHeader] without a photo: the sport's own picture. */
@Composable
internal fun BoxScope.SportPicture(kind: SportKind) {
    Box(Modifier.fillMaxSize().background(look(kind)))
    Icon(signOf(kind).vector(true), null, Modifier.align(Alignment.CenterEnd).offset(x = 10.dp, y = 6.dp).requiredSize(150.dp), tint = Color.White.copy(alpha = 0.2f))
}

/** For a [PictureHeader] of a channel without a photo of what is on: its logo. */
@Composable
internal fun BoxScope.LogoPicture(url: String) {
    Box(Modifier.fillMaxSize().background(Ink.SurfaceHi))
    AsyncImage(url, null, contentScale = ContentScale.Fit, modifier = Modifier.align(Alignment.Center).padding(bottom = 26.dp).size(120.dp, 60.dp))
}

/** "25 min left". */
@Composable
private fun minutesLeft(ms: Long): String = stringResource(R.string.min_left_short, duration((ms + 59_999) / 60_000 * 60))

/** One of [PanelButtons]. [on]: what it switches is on, so its icon is filled. */
class PanelButton(val label: String, val icon: Sym, val on: Boolean? = null, val onClick: () -> Unit)

/** What is done most with something, as equal buttons side by side: the icon over its word. [first] is the left one. */
@Composable
internal fun PanelButtons(buttons: List<PanelButton>, first: FocusRequester) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp).padding(bottom = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        buttons.forEachIndexed { i, b ->
            Surface(
                onClick = b.onClick,
                modifier = Modifier.weight(1f).height(56.dp).then(if (i == 0) Modifier.focusRequester(first) else Modifier),
                shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(14.dp)),
                scale = ClickableSurfaceDefaults.scale(focusedScale = 1f),
                colors = choiceColours(b.on == true),
            ) {
                Column(Modifier.fillMaxSize().padding(horizontal = 6.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterVertically)) {
                    Icon(b.icon.vector(b.on == true), null, Modifier.size(20.dp))
                    Text(b.label, style = small(11, FontWeight.Medium), maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        }
    }
}

/** A faint wash until the remote is on it, a little lighter when it is [on]. */
@Composable
private fun choiceColours(on: Boolean) = ClickableSurfaceDefaults.colors(
    containerColor = Color.White.copy(alpha = if (on) 0.14f else 0.07f), focusedContainerColor = Ink.Text, pressedContainerColor = Ink.Text,
    contentColor = Ink.Text, focusedContentColor = Ink.Bg, pressedContentColor = Ink.Bg,
)

/** What comes after it on the same channel: "20:05  News at Eight   25 min". */
@Composable
internal fun AfterLine(p: ProgrammeEntity) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(hm(p.start), style = small(12), color = Ink.Muted, maxLines = 1)
        Text(p.title, style = small(12), color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        Text(duration((p.stop - p.start) / 1000), style = small(12), color = Ink.Muted, maxLines = 1)
    }
}

/** One thing out of several that can each be on: filled with a tick, or only an outline. */
@Composable
internal fun TickChip(text: String, on: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val shape = RoundedCornerShape(15.dp)
    Surface(
        onClick = onClick,
        modifier = modifier.height(30.dp).then(if (on) Modifier else Modifier.border(1.dp, Color.White.copy(alpha = 0.18f), shape)),
        shape = ClickableSurfaceDefaults.shape(shape),
        scale = ClickableSurfaceDefaults.scale(focusedScale = 1f),
        colors = ClickableSurfaceDefaults.colors(
            containerColor = if (on) Ink.SurfaceHi else Color.Transparent, focusedContainerColor = Ink.Text, pressedContainerColor = Ink.Text,
            contentColor = if (on) Ink.Text else Ink.Muted, focusedContentColor = Ink.Bg, pressedContentColor = Ink.Bg,
        ),
    ) {
        Row(Modifier.height(30.dp).padding(start = if (on) 9.dp else 13.dp, end = 13.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
            if (on) Icon(Sym.Check.vector(), null, Modifier.size(14.dp))
            Text(text, style = small(12, if (on) FontWeight.SemiBold else FontWeight.Normal), maxLines = 1)
        }
    }
}

/**
 * Where an alert shows, as little screens to choose from: a card, a small line, or only the bell. The chosen one
 * has the blue of the chosen chips and a tick, the others step back; only the one the remote is on has an outline.
 */
@Composable
internal fun LookScreens(chosen: AlertLook, left: Color, right: Color, onPick: (AlertLook) -> Unit) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        for (l in AlertLook.entries) {
            var focused by remember { mutableStateOf(false) }
            val on = chosen == l
            Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                val shape = RoundedCornerShape(9.dp)
                Surface(
                    onClick = { onPick(l) },
                    modifier = Modifier.fillMaxWidth().height(56.dp).onFocusChanged { focused = it.isFocused }
                        .border(if (focused) 3.dp else 1.dp, if (focused) Ink.Text else Color.White.copy(alpha = if (on) 0f else 0.14f), shape),
                    shape = ClickableSurfaceDefaults.shape(shape),
                    scale = ClickableSurfaceDefaults.scale(focusedScale = 1f),
                    colors = ClickableSurfaceDefaults.colors(containerColor = if (on) Ink.SurfaceHi else Color.Transparent, focusedContainerColor = if (on) Ink.SurfaceHi else Color.Transparent,
                        pressedContainerColor = Ink.SurfaceHi, contentColor = if (on) Ink.Text else Ink.Soft, focusedContentColor = Ink.Text),
                ) {
                    Box(Modifier.fillMaxSize().padding(7.dp).alpha(if (on || focused) 1f else 0.5f)) {
                        when (l) {
                            AlertLook.CARD -> Column(Modifier.align(Alignment.TopEnd).width(36.dp).clip(RoundedCornerShape(3.dp)).background(Ink.Bg)) {
                                Box(Modifier.fillMaxWidth().height(12.dp).halves(left, right, line = false))
                                Box(Modifier.padding(3.dp).width(20.dp).height(2.dp).background(Ink.Soft))
                            }
                            AlertLook.LINE -> Row(Modifier.align(Alignment.TopCenter).width(48.dp).height(7.dp).clip(RoundedCornerShape(2.dp)).background(Ink.Bg), verticalAlignment = Alignment.CenterVertically) {
                                Box(Modifier.width(18.dp).height(7.dp).halves(left, right, line = false))
                                Box(Modifier.padding(start = 4.dp).width(20.dp).height(2.dp).background(Ink.Soft))
                            }
                            AlertLook.LIST -> Icon(Sym.Notifications.vector(on), null, Modifier.align(Alignment.Center).size(20.dp))
                        }
                        if (on) Box(Modifier.align(Alignment.BottomStart).size(16.dp).clip(CircleShape).background(Ink.Text), contentAlignment = Alignment.Center) {
                            Icon(Sym.Check.vector(), null, Modifier.size(12.dp), tint = Ink.Bg)
                        }
                    }
                }
                Text(stringResource(when (l) { AlertLook.CARD -> R.string.alerts_short_card; AlertLook.LINE -> R.string.alerts_short_line; AlertLook.LIST -> R.string.notifications }),
                    style = small(11, if (on) FontWeight.SemiBold else FontWeight.Normal), color = if (on || focused) Ink.Text else Ink.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

/** What is new, as a line for each sentence: "New icons. Alerts of your own choice." are two. */
internal fun noteLines(notes: String): List<String> =
    notes.replace(Regex("""([.!?])\s+"""), "$1\n").split('\n').map { it.trim().removePrefix("-").trim().removeSuffix(".") }.filter { it.isNotEmpty() }

/** The glass of a window in the middle of the screen. */
@Composable
internal fun MiddleWindow(width: Dp, content: @Composable () -> Unit) {
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        Column(Modifier.floatingPanel(width, solid = true).padding(horizontal = 26.dp, vertical = 24.dp)) { content() }
    }
}

/** The top of a [MiddleWindow]: a picture of who or what it is about, the title and a line under it. */
@Composable
internal fun WindowHeader(title: String, about: String?, picture: @Composable () -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        picture()
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(title, style = small(18, FontWeight.SemiBold), color = Ink.Text, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (!about.isNullOrBlank()) Text(about, style = small(12), color = Ink.Soft, maxLines = 3, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** An icon in a soft circle, for a [WindowHeader] that is not about a person. */
@Composable
internal fun WindowIcon(icon: Sym) {
    Box(Modifier.size(42.dp).clip(CircleShape).background(Ink.SurfaceHi), contentAlignment = Alignment.Center) { Icon(icon.vector(), null, Modifier.size(22.dp), tint = Ink.AccentSoft) }
}

/** What a [QuestionWindow] does when asked to: in red when it cannot be undone. */
class Answer(val label: String, val red: Boolean = true, val onYes: () -> Unit)

/** Asks before something that cannot be undone: what goes and what stays, with the way out first. */
@Composable
internal fun QuestionWindow(title: String, about: String?, onDone: () -> Unit, answers: List<Answer>, goes: List<String> = emptyList(), stays: List<String> = emptyList(), picture: @Composable () -> Unit) {
    val first = remember { FocusRequester() }
    LaunchedEffect(Unit) { delay(80); runCatching { first.requestFocus() } }
    PanelOver(onDone) {
        MiddleWindow(460.dp) {
            WindowHeader(title, about, picture)
            if (goes.isNotEmpty() || stays.isNotEmpty()) Row(Modifier.fillMaxWidth().padding(top = 18.dp), horizontalArrangement = Arrangement.spacedBy(20.dp)) {
                if (goes.isNotEmpty()) Listed(stringResource(R.string.popup_goes), goes, Sym.Delete, RedText, Modifier.weight(1f))
                if (stays.isNotEmpty()) Listed(stringResource(R.string.popup_stays), stays, Sym.Check, Ink.AccentSoft, Modifier.weight(1f))
            }
            // Two answers and the way out do not fit beside each other in every language.
            val many = answers.size > 1
            @Composable fun Answers(modifier: Modifier) {
                WindowButton(stringResource(R.string.cancel), onDone, modifier.focusRequester(first))
                answers.forEach { WindowButton(it.label, it.onYes, modifier, red = it.red) }
            }
            if (many) Column(Modifier.fillMaxWidth().padding(top = 20.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { Answers(Modifier.fillMaxWidth()) }
            else Row(Modifier.fillMaxWidth().padding(top = 22.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) { Answers(Modifier.weight(1f)) }
        }
    }
}

private val RedText = Color(0xFFFF8A8E)

@Composable
private fun Listed(heading: String, lines: List<String>, icon: Sym, tint: Color, modifier: Modifier) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(7.dp)) {
        Text(heading.uppercase(), style = MaterialTheme.typography.labelMedium, color = Ink.Muted, maxLines = 1)
        for (l in lines) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(9.dp)) {
            Icon(icon.vector(), null, Modifier.size(15.dp), tint = tint)
            Text(l, style = small(12), color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** A button of a [MiddleWindow]. */
@Composable
internal fun WindowButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, red: Boolean = false, primary: Boolean = false) {
    Surface(
        onClick = onClick,
        modifier = modifier.height(38.dp),
        shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(12.dp)),
        scale = ClickableSurfaceDefaults.scale(focusedScale = 1f),
        colors = ClickableSurfaceDefaults.colors(
            containerColor = if (primary) Ink.Accent else Color.White.copy(alpha = 0.08f), focusedContainerColor = Ink.Text, pressedContainerColor = Ink.Text,
            contentColor = if (red) RedText else Ink.Text, focusedContentColor = if (red) Color(0xFFB3261E) else Ink.Bg, pressedContentColor = Ink.Bg,
        ),
    ) {
        Box(Modifier.fillMaxWidth().height(38.dp).padding(horizontal = 14.dp), contentAlignment = Alignment.Center) {
            Text(text, style = small(13, FontWeight.Medium), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}
