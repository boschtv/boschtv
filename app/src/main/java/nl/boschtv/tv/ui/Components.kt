package nl.boschtv.tv.ui

import nl.boschtv.tv.R
import androidx.compose.ui.res.stringResource
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.focus.focusProperties
import androidx.compose.foundation.gestures.BringIntoViewSpec
import androidx.compose.foundation.gestures.LocalBringIntoViewSpec
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.animation.core.tween
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import coil.imageLoader
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.unit.toSize
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.tv.material3.Border
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.Icon
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Surface
import androidx.tv.material3.Text
import coil.compose.AsyncImage
import nl.boschtv.tv.App
import nl.boschtv.tv.AppContainer
import nl.boschtv.tv.core.Service
import nl.boschtv.tv.data.Card
import nl.boschtv.tv.data.HomeRow
import nl.boschtv.tv.data.RowStyle
import kotlin.math.abs

/** Corner of tiles and buttons: rounder than it was, closer to how current TV apps look. */
val CORNER = 14.dp
val Shape = RoundedCornerShape(CORNER)

/** One step of a list on a press: how long the slide to the next tile or row takes. */
const val SCROLL_MS = 180
/** The same step while an arrow button is held: quicker, so the list still comes to rest on every tile. */
const val HOLD_SCROLL_MS = 120
/**
 * A held arrow button: the time between steps, sideways and up/down. A little longer than a held step
 * takes, so the list stops on every tile for a moment; far quicker than pressing by hand.
 */
const val HOLD_STEP_MS = 150L
const val HOLD_ROW_MS = 220L

/** Whether an arrow button is being held right now (set where the keys come in, in MainActivity). */
object Holding {
    @Volatile var active = false
}
val PillShape = RoundedCornerShape(50)
val EDGE = 48.dp

@Composable
fun rememberContainer(): AppContainer {
    val ctx = LocalContext.current
    return remember { (ctx.applicationContext as App).container }
}

/**
 * A list that builds the tiles (or rows) just outside the screen while nothing moves, and keeps the ones
 * that just left, so a step only has to slide them in: building a tile is the bulk of the work of a step,
 * and done at the moment of the step it is what makes a list stutter.
 */
@Composable
fun rememberAheadListState(ahead: Dp, behind: Dp = ahead, index: Int = 0): androidx.compose.foundation.lazy.LazyListState {
    val window = remember(ahead, behind) { androidx.compose.foundation.lazy.layout.LazyLayoutCacheWindow(ahead = ahead, behind = behind) }
    return androidx.compose.foundation.lazy.rememberLazyListState(cacheWindow = window, initialFirstVisibleItemIndex = index)
}

/**
 * Keeps the focused item at a fixed spot, so lists glide under a stationary selection like on a real TV app.
 * Each step starts at full speed and settles within a fifth of a second: crisp, with no long drift at the end.
 * A held button steps at a steady pace (see [HOLD_STEP_MS]), so every tile is seen for a moment.
 */
class PivotSpec(private val pivotPx: Float) : BringIntoViewSpec {
    @Suppress("DEPRECATION")
    override val scrollAnimationSpec: androidx.compose.animation.core.AnimationSpec<Float>
        get() = if (Holding.active) heldStep else step

    private val step = tween<Float>(SCROLL_MS, easing = androidx.compose.animation.core.LinearOutSlowInEasing)
    private val heldStep = tween<Float>(HOLD_SCROLL_MS, easing = androidx.compose.animation.core.LinearOutSlowInEasing)

    override fun calculateScrollDistance(offset: Float, size: Float, containerSize: Float): Float {
        val d = offset - pivotPx
        return if (abs(d) < 1f) 0f else d
    }
}

@Composable
fun WithPivot(pivot: Dp, content: @Composable () -> Unit) {
    val px = with(LocalDensity.current) { pivot.toPx() }
    val spec = remember(px) { PivotSpec(px) }
    CompositionLocalProvider(LocalBringIntoViewSpec provides spec, content = content)
}

/**
 * The selection ring outside a tile, with a small gap, so the picture keeps its full size: it fades in on the
 * tile the remote lands on. [on] false: the tile shows no ring of its own (a row draws one fixed ring).
 */
@Composable
fun Modifier.focusRing(on: Boolean, radius: Dp = CORNER): Modifier {
    if (!on) return this
    // In a grid with a ring host: one ring that slides from tile to tile (see RingHostBox).
    LocalRingHost.current?.let { host -> return hostedRing(host) }
    var focused by remember { mutableStateOf(false) }
    val alpha by androidx.compose.animation.core.animateFloatAsState(if (focused) 1f else 0f, tween(120), label = "ring")
    val tint = LocalPageTint.current
    val glowOn = LocalLook.current.glow
    return onFocusChanged { focused = it.isFocused || it.hasFocus }.drawWithContent {
        if (alpha > 0f && glowOn) drawGlow(androidx.compose.ui.geometry.Offset.Zero, size, radius.toPx(), glowOf(tint.value), alpha)
        drawContent()
        if (alpha > 0f) {
            val o = (RING_GAP + RING_W / 2).toPx()
            drawRoundRect(Ink.Text.copy(alpha = alpha), topLeft = androidx.compose.ui.geometry.Offset(-o, -o),
                size = androidx.compose.ui.geometry.Size(size.width + 2 * o, size.height + 2 * o),
                cornerRadius = androidx.compose.ui.geometry.CornerRadius(radius.toPx() + o),
                style = androidx.compose.ui.graphics.drawscope.Stroke(RING_W.toPx()))
        }
    }
}

/**
 * One selection ring for a whole grid: it slides from the tile you leave to the tile you land on, and
 * stays on that tile while the grid scrolls, instead of one ring going out and another coming on.
 */
class RingHost {
    val x = androidx.compose.animation.core.Animatable(0f)
    val y = androidx.compose.animation.core.Animatable(0f)
    val w = androidx.compose.animation.core.Animatable(0f)
    val h = androidx.compose.animation.core.Animatable(0f)
    var owner: Any? = null
    var visible by mutableStateOf(false)
    var origin = androidx.compose.ui.geometry.Offset.Zero
    private var moving = false
    private var job: kotlinx.coroutines.Job? = null

    fun report(who: Any, at: androidx.compose.ui.geometry.Offset, size: androidx.compose.ui.unit.IntSize, scope: kotlinx.coroutines.CoroutineScope) {
        val fresh = who !== owner || !visible
        val first = !visible
        owner = who
        visible = true
        val tx = at.x - origin.x; val ty = at.y - origin.y
        val tw = size.width.toFloat(); val th = size.height.toFloat()
        if (first) {
            job?.cancel()
            job = scope.launch { x.snapTo(tx); y.snapTo(ty); w.snapTo(tw); h.snapTo(th) }
            return
        }
        if (fresh || moving) {
            moving = true
            job?.cancel()
            job = scope.launch {
                val spec = tween<Float>(RING_MOVE_MS, easing = androidx.compose.animation.core.FastOutSlowInEasing)
                kotlinx.coroutines.coroutineScope {
                    launch { x.animateTo(tx, spec) }; launch { y.animateTo(ty, spec) }
                    launch { w.animateTo(tw, spec) }; launch { h.animateTo(th, spec) }
                }
                moving = false
            }
        } else {
            job?.cancel()
            job = scope.launch { x.snapTo(tx); y.snapTo(ty); w.snapTo(tw); h.snapTo(th) }
        }
    }

    fun left(who: Any) { if (owner === who) visible = false }
}

val LocalRingHost = androidx.compose.runtime.staticCompositionLocalOf<RingHost?> { null }

/** A grid (or any area) whose tiles share one sliding selection ring. */
@Composable
fun RingHostBox(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    val host = remember { RingHost() }
    val alpha by androidx.compose.animation.core.animateFloatAsState(if (host.visible) 1f else 0f, tween(120), label = "hostRing")
    val tint = LocalPageTint.current
    val glowOn = LocalLook.current.glow
    Box(modifier.onGloballyPositioned { host.origin = it.positionInRoot() }) {
        // The glow goes under the tiles, the ring over them.
        Box(Modifier.matchParentSize().drawBehind {
            if (alpha > 0f && glowOn) drawGlow(androidx.compose.ui.geometry.Offset(host.x.value, host.y.value),
                androidx.compose.ui.geometry.Size(host.w.value, host.h.value), CORNER.toPx(), glowOf(tint.value), alpha)
        })
        CompositionLocalProvider(LocalRingHost provides host) { content() }
        Box(Modifier.matchParentSize().clipToBounds().drawBehind {
            if (alpha <= 0f) return@drawBehind
            val o = (RING_GAP + RING_W / 2).toPx()
            drawRoundRect(Ink.Text.copy(alpha = alpha), topLeft = androidx.compose.ui.geometry.Offset(host.x.value - o, host.y.value - o),
                size = androidx.compose.ui.geometry.Size(host.w.value + 2 * o, host.h.value + 2 * o),
                cornerRadius = androidx.compose.ui.geometry.CornerRadius(CORNER.toPx() + o),
                style = androidx.compose.ui.graphics.drawscope.Stroke(RING_W.toPx()))
        })
    }
}

@Composable
private fun Modifier.hostedRing(host: RingHost): Modifier {
    val scope = rememberCoroutineScope()
    val me = remember { Any() }
    var focused by remember { mutableStateOf(false) }
    var coords by remember { mutableStateOf<androidx.compose.ui.layout.LayoutCoordinates?>(null) }
    androidx.compose.runtime.DisposableEffect(Unit) { onDispose { host.left(me) } }
    return onFocusChanged { f ->
        val now = f.isFocused || f.hasFocus
        if (now && !focused) coords?.takeIf { it.isAttached }?.let { host.report(me, it.positionInRoot(), it.size, scope) }
        if (!now && focused) host.left(me)
        focused = now
    }.onGloballyPositioned { c ->
        coords = c
        if (focused) host.report(me, c.positionInRoot(), c.size, scope)
    }
}

/** Any focusable tile: grows slightly and gets a white ring when the remote lands on it. */
@Composable
fun Tile(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    onLongClick: (() -> Unit)? = null,
    onFocus: (() -> Unit)? = null,
    shape: RoundedCornerShape = Shape,
    scale: Float = 1.07f,
    color: Color = Ink.Surface,
    focusedColor: Color = Ink.SurfaceHi,
    ring: Boolean = true,
    focusedContent: Color = Ink.Text,
    content: @Composable () -> Unit,
) {
    Surface(
        onClick = onClick,
        onLongClick = onLongClick,
        modifier = if (onFocus != null) modifier.onFocusChanged { if (it.isFocused) onFocus() } else modifier,
        shape = ClickableSurfaceDefaults.shape(shape),
        scale = ClickableSurfaceDefaults.scale(focusedScale = scale),
        colors = ClickableSurfaceDefaults.colors(
            containerColor = color, focusedContainerColor = focusedColor, pressedContainerColor = focusedColor,
            contentColor = Ink.Soft, focusedContentColor = focusedContent,
        ),
        border = ClickableSurfaceDefaults.border(
            focusedBorder = if (ring) Border(BorderStroke(2.5.dp, Ink.Text), shape = shape) else Border.None,
        ),
        glow = ClickableSurfaceDefaults.glow(),
    ) { content() }
}

/** Small button or choice (season, filter, setting): the same soft rectangle as [MainButton], white when focused. */
@Composable
fun Pill(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    selected: Boolean = false,
    primary: Boolean = false,
    icon: Sym? = null,
    height: Dp = 32.dp,
) {
    var focused by remember { mutableStateOf(false) }
    Surface(
        onClick = onClick,
        modifier = modifier.height(height).onFocusChanged { focused = it.isFocused },
        shape = ClickableSurfaceDefaults.shape(Shape),
        scale = ClickableSurfaceDefaults.scale(focusedScale = 1.03f),
        glow = FocusGlow,
        colors = ClickableSurfaceDefaults.colors(
            containerColor = when { primary -> Ink.Accent; selected -> Ink.SurfaceHi; else -> Color.Transparent },
            focusedContainerColor = Ink.Text, pressedContainerColor = Ink.Text,
            contentColor = if (selected || primary) Ink.Text else Ink.Soft, focusedContentColor = Ink.Bg,
        ),
    ) {
        Row(Modifier.padding(horizontal = if (text.isEmpty()) 8.dp else 14.dp).height(height), verticalAlignment = Alignment.CenterVertically) {
            if (icon != null) Icon(icon.vector(focused), contentDescription = text.ifEmpty { null }, modifier = Modifier.size(18.dp))
            if (icon != null && text.isNotEmpty()) Box(Modifier.width(8.dp))
            if (text.isNotEmpty()) Text(text, style = MaterialTheme.typography.labelLarge, maxLines = 1)
        }
    }
}

/** What is not under the remote sits on a faint white wash, so it reads on any picture behind it. */
private val Wash = Color(0x24FFFFFF)

/** A soft blue light under a focused button: where the remote is, seen from the sofa. */
private val FocusGlow @Composable get() = ClickableSurfaceDefaults.glow(
    focusedGlow = androidx.tv.material3.Glow(Ink.Accent.copy(alpha = 0.7f), 10.dp),
    pressedGlow = androidx.tv.material3.Glow(Ink.Accent.copy(alpha = 0.7f), 6.dp),
)

/** The one labelled button of a screen (Play, Skip intro): a soft rectangle, blue until the remote is on it. */
@Composable
fun MainButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    icon: Sym? = null,
    primary: Boolean = true,
    height: Dp = 34.dp,
) {
    var focused by remember { mutableStateOf(false) }
    Surface(
        onClick = onClick,
        modifier = modifier.height(height).onFocusChanged { focused = it.isFocused },
        shape = ClickableSurfaceDefaults.shape(Shape),
        scale = ClickableSurfaceDefaults.scale(focusedScale = 1.03f),
        glow = FocusGlow,
        colors = ClickableSurfaceDefaults.colors(
            containerColor = if (primary) Ink.Accent else Wash,
            focusedContainerColor = Ink.Text, pressedContainerColor = Ink.Text,
            contentColor = Ink.Text, focusedContentColor = Ink.Bg,
        ),
    ) {
        Row(Modifier.height(height).padding(start = if (icon != null) 12.dp else 16.dp, end = 16.dp), verticalAlignment = Alignment.CenterVertically) {
            if (icon != null) { Icon(icon.vector(focused), contentDescription = null, modifier = Modifier.size(19.dp)); Box(Modifier.width(6.dp)) }
            Text(text, style = MaterialTheme.typography.labelLarge.copy(fontWeight = androidx.compose.ui.text.font.FontWeight.Bold), maxLines = 1)
        }
    }
}

/**
 * Round icon button for everything beside the main one. It says what it does in a line underneath, only
 * while the remote is on it ([pinned]: always, for a countdown). [active] marks a choice that is on.
 */
@Composable
fun IconAction(
    icon: Sym,
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    /** Unspecified: 31 dp for a button beside the main one, 36 dp in a bar of plain ones (the player's). */
    size: Dp = Dp.Unspecified,
    active: Boolean = false,
    pinned: Boolean = false,
    /** Just the icon, no disc behind it until the remote is on it: for a bar of many buttons over a picture. */
    plain: Boolean = false,
    /** False: no line underneath at all, for a button that sits inside a row of other things. */
    caption: Boolean = true,
) {
    var focused by remember { mutableStateOf(false) }
    // A button on a page (no size given, not plain) gets the new look; the player's buttons keep theirs.
    val page = size == Dp.Unspecified && !plain
    val size = if (size != Dp.Unspecified) size else if (plain) 36.dp else 31.dp
    Column(Modifier.width(size), horizontalAlignment = Alignment.CenterHorizontally) {
        Surface(
            onClick = onClick,
            modifier = modifier.size(size).onFocusChanged { focused = it.isFocused },
            shape = ClickableSurfaceDefaults.shape(CircleShape),
            // The player's bar keeps how it was; the round buttons on a page grow less and get the glow.
            scale = ClickableSurfaceDefaults.scale(focusedScale = if (page) 1.06f else 1.12f),
            glow = if (page) FocusGlow else ClickableSurfaceDefaults.glow(),
            colors = ClickableSurfaceDefaults.colors(
                containerColor = when { active -> Ink.Accent; plain -> Color.Transparent; else -> Wash },
                focusedContainerColor = Ink.Text, pressedContainerColor = Ink.Text,
                contentColor = Ink.Text, focusedContentColor = Ink.Bg,
            ),
        ) {
            Box(Modifier.size(size), contentAlignment = Alignment.Center) { Icon(icon.vector(focused || active), contentDescription = label, modifier = Modifier.size(size * when { plain -> 0.62f; page -> 0.55f; else -> 0.5f })) }
        }
        // Wider than the button it belongs to, so it is laid out without pushing the neighbours aside.
        if (caption) Text(
            if (focused || pinned) label else "", style = MaterialTheme.typography.labelMedium, color = if (focused) Ink.Text else Ink.Soft,
            maxLines = 1, softWrap = false,
            modifier = Modifier.padding(top = 6.dp).wrapContentWidth(Alignment.CenterHorizontally, unbounded = true),
        )
    }
}

/** One line in a list (a subtitle or audio track, a channel list, an action): a row with a tick on the one that is on. */
@Composable
fun ChoiceRow(text: String, selected: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier, icon: ImageVector? = null) {
    Surface(
        onClick = onClick,
        modifier = modifier.fillMaxWidth().height(38.dp),
        shape = ClickableSurfaceDefaults.shape(Shape),
        scale = ClickableSurfaceDefaults.scale(focusedScale = 1.02f),
        colors = ClickableSurfaceDefaults.colors(
            containerColor = Color.Transparent, focusedContainerColor = Ink.Text, pressedContainerColor = Ink.Text,
            contentColor = if (selected) Ink.Text else Ink.Soft, focusedContentColor = Ink.Bg,
        ),
    ) {
        Row(Modifier.fillMaxWidth().height(38.dp).padding(horizontal = 14.dp), verticalAlignment = Alignment.CenterVertically) {
            if (icon != null) { Icon(icon, contentDescription = null, modifier = Modifier.size(18.dp)); Box(Modifier.width(10.dp)) }
            Text(text, style = if (selected) MaterialTheme.typography.titleMedium else MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            if (selected) Icon(Sym.Check.vector(), contentDescription = null, modifier = Modifier.size(20.dp))
        }
    }
}

private val tmdbSize = Regex("""(image\.tmdb\.org/t/p/)[^/]+/""")

/** Most artwork comes from TMDB, which serves any width: ask for one that fits the tile, not a full-size poster. */
fun sized(url: String?, size: String): String? = url?.let { tmdbSize.replace(it, "$1$size/") }

@Composable
fun Art(url: String?, title: String, modifier: Modifier = Modifier, scale: ContentScale = ContentScale.Crop, size: String = "w342") {
    if (url.isNullOrBlank()) {
        Box(modifier.background(Ink.SurfaceHi), contentAlignment = Alignment.Center) {
            Text(title, style = MaterialTheme.typography.labelLarge, color = Ink.Soft, textAlign = TextAlign.Center,
                maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(8.dp))
        }
    } else {
        AsyncImage(model = remember(url, size) { sized(url, size) }, contentDescription = title, contentScale = scale, modifier = modifier.background(Ink.Surface))
    }
}

val POSTER_W = 118.dp
val POSTER_H = 177.dp
/** The selected tile in a poster row with the wide look: 16:9 at the posters' height. */
val FOCUS_WIDE_W = 315.dp

@Composable
fun PosterCard(card: Card, onClick: () -> Unit, modifier: Modifier = Modifier, onFocus: (() -> Unit)? = null, badge: Boolean = true, framed: Boolean = false,
    /** The wide look: selected, the tile grows to [FOCUS_WIDE_W] and shows its key art instead of the poster. */
    wideOnFocus: Boolean = false) {
    // No poster from the provider and none from TMDB yet: asked for now, shown as soon as it comes in.
    var poster = card.poster
    if (poster.isNullOrBlank()) {
        val prefetch = rememberContainer().prefetch
        LaunchedEffect(card.key) { prefetch.needPosters(listOf(card.key)) }
        val found by prefetch.posters.collectAsState()
        poster = found[card.key]
    }
    // In a row the row draws one fixed ring and the tiles slide under it ([framed]); in a grid the tile carries
    // its own ring, outside the picture. Tiles never grow: calmer, and the picture keeps its place.
    var selected by remember { mutableStateOf(false) }
    // The width changes at once, not in steps: the row slides the wide tile under the ring as it slides any
    // tile, and the ring never holds a tile that is half grown (or several narrow ones, when keys come fast).
    val width = if (wideOnFocus && selected) FOCUS_WIDE_W else POSTER_W
    Tile(onClick, modifier.size(width, POSTER_H).focusRing(!framed).then(if (wideOnFocus) Modifier.onFocusChanged { selected = it.isFocused || it.hasFocus } else Modifier),
        onFocus = onFocus, scale = 1f, ring = false) {
        Box(Modifier.fillMaxSize()) {
            Art(poster, card.title, Modifier.fillMaxSize())
            if (wideOnFocus && selected) KeyArt(card.copy(poster = poster))
            if (badge && card.isNew) {
                Text(stringResource(R.string.label_new), style = MaterialTheme.typography.labelSmall, color = Color.White,
                    modifier = Modifier.padding(6.dp).clip(RoundedCornerShape(4.dp)).background(Ink.Accent).padding(horizontal = 6.dp, vertical = 2.dp))
            }
        }
    }
}

/**
 * The wide picture of a title: TMDB's key art (its backdrop with the title in it) when there is one;
 * otherwise a backdrop without text (another one than the big picture above the rows, when TMDB has two)
 * with the title logo laid on it at the bottom left, over a soft dark fade, where the services put it.
 */
@Composable
fun KeyArt(card: Card, modifier: Modifier = Modifier) {
    val prefetch = rememberContainer().prefetch
    val filled by prefetch.filled.collectAsState()
    val c = filled[card.key] ?: card
    // Not known yet: asked at TMDB once (Prefetch), and shown here when it comes in.
    LaunchedEffect(card.key) { if (c.keyArt == null) prefetch.needArt(card.key) }
    val art = c.keyArt?.takeIf { it.isNotBlank() }
    Box(modifier.fillMaxSize().background(Ink.Surface)) {
        // Underneath, the poster that was just on screen (already loaded): never an empty tile while the wide
        // picture comes in, which then fades in over it.
        Art(card.poster, c.title, Modifier.fillMaxSize())
        if (art != null) {
            FadeInArt(art, c.title)
            return@Box
        }
        // A second backdrop when there is one: the big picture above the rows already shows the first.
        FadeInArt(c.altBackdrop?.takeIf { it.isNotBlank() } ?: c.backdrop ?: return@Box, c.title)
        // No logo: the picture alone. The title stands large above the row already, and some backdrops have
        // it written in them, so a name in text here could say it twice.
        val logo = c.logo?.takeIf { it.isNotBlank() } ?: return@Box
        Box(Modifier.fillMaxSize().background(Brush.verticalGradient(0.35f to Color.Transparent, 1f to Color(0xD9000000))))
        Box(Modifier.fillMaxSize().background(Brush.horizontalGradient(0f to Color(0x99000000), 0.6f to Color.Transparent)))
        AsyncImage(sized(logo, "w300"), c.title, contentScale = ContentScale.Fit, alignment = Alignment.BottomStart,
            modifier = Modifier.align(Alignment.BottomStart).padding(12.dp).fillMaxWidth(0.55f).fillMaxHeight(0.36f))
    }
}

/** A tile in a row of all-wide tiles (Settings › Look): the title's wide picture, at one of three sizes. */
@Composable
fun WideArtCard(card: Card, onClick: () -> Unit, width: Dp, height: Dp, modifier: Modifier = Modifier, onFocus: (() -> Unit)? = null, badge: Boolean = true) {
    Tile(onClick, modifier.size(width, height), onFocus = onFocus, scale = 1f, ring = false) {
        Box(Modifier.fillMaxSize()) {
            KeyArt(card)
            if (badge && card.isNew) Text(stringResource(R.string.label_new), style = MaterialTheme.typography.labelSmall, color = Color.White,
                modifier = Modifier.padding(6.dp).clip(RoundedCornerShape(4.dp)).background(Ink.Accent).padding(horizontal = 6.dp, vertical = 2.dp))
        }
    }
}

/** Width and height of an all-wide tile for [size] 0 small, 1 medium, 2 large. */
fun allWideSize(size: Int): Pair<Dp, Dp> = when (size) { 0 -> 200.dp to 113.dp; 2 -> 284.dp to 160.dp; else -> 236.dp to 133.dp }

/** A picture that fades in once it has loaded (instead of popping in over what is under it). */
@Composable
private fun FadeInArt(url: String, title: String) {
    var loaded by remember(url) { mutableStateOf(false) }
    val alpha by androidx.compose.animation.core.animateFloatAsState(if (loaded) 1f else 0f, tween(160), label = "fadeIn")
    AsyncImage(model = remember(url) { sized(url, "w780") }, contentDescription = title, contentScale = ContentScale.Crop,
        onSuccess = { loaded = true }, modifier = Modifier.fillMaxSize().alpha(alpha))
}

/** A Top 10 tile: the numeral takes this much room left of its poster, which covers the numeral's right edge. */
val RANK_INSET = 64.dp
val RANK_W = POSTER_W + RANK_INSET

/**
 * The place in a Top 10: a very large numeral standing behind the left edge of its poster, bright at the
 * top and running out towards the bottom, as the big streaming services show their charts.
 */
@Composable
fun RankNumeral(rank: Int, modifier: Modifier = Modifier) {
    val two = rank >= 10
    val style = MaterialTheme.typography.displayLarge.copy(
        fontSize = if (two) 92.sp else 132.sp, lineHeight = 132.sp, letterSpacing = if (two) (-9).sp else 0.sp,
        fontWeight = androidx.compose.ui.text.font.FontWeight.ExtraBold,
        brush = Brush.verticalGradient(0f to Ink.Text, 0.55f to Ink.Text.copy(alpha = 0.8f), 1f to Ink.Text.copy(alpha = 0.12f)),
    )
    Text("$rank", style = style, maxLines = 1, softWrap = false,
        modifier = modifier.wrapContentWidth(Alignment.Start, unbounded = true).offset(x = if (two) (-10).dp else (-2).dp, y = if (two) 6.dp else 18.dp))
}

val WIDE_W = 236.dp
val WIDE_H = 133.dp

@Composable
fun WideCard(card: Card, onClick: () -> Unit, modifier: Modifier = Modifier, onFocus: (() -> Unit)? = null, onLongClick: (() -> Unit)? = null, description: String? = null, framed: Boolean = false) {
    Column(Modifier.width(WIDE_W)) {
        Tile(onClick, modifier.size(WIDE_W, WIDE_H).focusRing(!framed), onFocus = onFocus, onLongClick = onLongClick, scale = 1f, ring = false) {
            Box(Modifier.fillMaxSize()) {
                Art(card.wideImage ?: card.backdrop ?: card.poster, card.title, Modifier.fillMaxSize(), size = "w500")
                card.progress?.let { p ->
                    if (p >= 0.999f) {
                        // Seen to the end: the picture steps back a little, so what is still to watch stands out,
                        // and a solid tick in the corner says it at a glance on any image.
                        Box(Modifier.fillMaxSize().background(Color(0x59000000)))
                        Box(Modifier.align(Alignment.TopEnd).padding(8.dp).size(28.dp)
                            .border(1.5.dp, Color(0x40000000), CircleShape).padding(1.5.dp)
                            .background(Ink.Accent, CircleShape), contentAlignment = Alignment.Center) {
                            Icon(Sym.Check.vector(), contentDescription = null, tint = Color.White, modifier = Modifier.size(19.dp))
                        }
                    } else if (p > 0f) {
                        // How far you are: a rounded bar that floats inside the picture, on a shade so it reads on any image.
                        // Not started yet (the next episode), or the length is unknown: no bar, rather than a stub.
                        Box(Modifier.align(Alignment.BottomStart).fillMaxWidth().height(44.dp).background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xB3000000)))))
                        Box(Modifier.align(Alignment.BottomStart).padding(start = 10.dp, end = 10.dp, bottom = 9.dp).fillMaxWidth().height(4.dp).background(Color(0x59FFFFFF), CircleShape)) {
                            Box(Modifier.fillMaxWidth(p.coerceIn(0.03f, 1f)).height(4.dp).background(Ink.Text, CircleShape))
                        }
                    }
                }
            }
        }
        Text(card.title, style = MaterialTheme.typography.titleMedium, color = Ink.Text, maxLines = 1,
            overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 10.dp))
        card.label?.let {
            Text(it, style = MaterialTheme.typography.bodyMedium, color = Ink.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        // An episode: what it is about, in a few lines.
        if (!description.isNullOrBlank()) Text(description, style = MaterialTheme.typography.bodyMedium, color = Ink.Soft, maxLines = 3,
            overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 4.dp))
    }
}

/** Your own logo files in app/src/main/assets/icons (not in git), by lower-case name without extension. */
@Composable
private fun ownLogos(): Map<String, String> {
    val ctx = LocalContext.current
    return remember {
        runCatching { ctx.assets.list("icons")?.toList() }.getOrNull().orEmpty()
            .filter { it.substringAfterLast('.').lowercase() in setOf("png", "webp", "jpg", "svg") }
            .associate { it.substringBeforeLast('.').lowercase() to "file:///android_asset/icons/$it" }
    }
}

/**
 * The logo for a streaming service: your own file in app/src/main/assets/icons/<name>.png|svg when
 * there is one, otherwise the official logo from TMDB ([width] in TMDB's steps: w92, w154, w300).
 */
@Composable
fun serviceLogo(service: Service?, width: String = "w300"): String? {
    service ?: return null
    ownLogos()[service.name.lowercase()]?.let { return it }
    val logos by rememberContainer().trends.logos.collectAsState()
    return logos[service]?.let { "https://image.tmdb.org/t/p/$width$it" }
}

/**
 * A streaming service as its own app icon, so the row looks like a shelf of apps. Without a logo (no
 * TMDB token, or TMDB does not list the service): the name on the service's brand colour.
 */
@Composable
fun ServiceCard(service: Service, onClick: () -> Unit, onFocus: (() -> Unit)? = null, modifier: Modifier = Modifier) {
    val logo = serviceLogo(service)
    val shape = RoundedCornerShape(27.dp)   // squircle: a quarter of the side, like app icons on a phone
    // The same ring outside the picture as a poster gets; it does not grow either.
    Tile(onClick, modifier.size(104.dp).focusRing(true, 27.dp), onFocus = onFocus, scale = 1f, ring = false, shape = shape, color = Color(service.color), focusedColor = Color(service.color)) {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Text(service.label, style = MaterialTheme.typography.titleMedium, color = Color.White, textAlign = TextAlign.Center, maxLines = 2, modifier = Modifier.padding(8.dp))
            if (logo != null) AsyncImage(logo, service.label, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
        }
    }
}

const val ROW_TITLE_H = 26
/** Row names a little smaller than other titles: they label the row, the pictures are what counts. */
const val ROW_TITLE_SP = 15
/** Room above and below the tiles of a row: just enough for the selection ring around the tile. */
const val ROW_PAD_TOP = 8
const val ROW_PAD_BOTTOM = 10
/** The selection ring sits outside the tile, with a little gap, so the picture itself keeps its full size. */
val RING_GAP = 1.5.dp
val RING_W = 3.dp

/**
 * The light under the focused tile: the page's own colour (taken from the picture, see rememberTint)
 * made bright, so the glow is warm under a sunset and blue under a night scene.
 */
fun glowOf(tint: Color): Color {
    val hsl = FloatArray(3)
    androidx.core.graphics.ColorUtils.colorToHSL(tint.toArgb(), hsl)
    // A grey picture has no colour worth showing: then the app's own soft blue.
    if (hsl[1] < 0.18f) return Ink.AccentSoft
    hsl[1] = hsl[1].coerceIn(0.6f, 0.95f)
    hsl[2] = 0.6f
    return Color(androidx.core.graphics.ColorUtils.HSLToColor(hsl))
}

/**
 * A glow around a tile, as a real blur: a bright light close around it (about 34 dp, a little lower than
 * the tile, as if lit from above) and a wide faint halo (about 90 dp). The tile itself covers the middle.
 * Android draws the blurred shape once and keeps it, so only the colour changes cost anything. Before
 * Android 9 blurred shapes are not drawn on the graphics chip: there, rounded shapes of falling strength.
 */
fun androidx.compose.ui.graphics.drawscope.DrawScope.drawGlow(
    topLeft: androidx.compose.ui.geometry.Offset, tile: androidx.compose.ui.geometry.Size, radius: Float, color: Color, alpha: Float,
) {
    if (android.os.Build.VERSION.SDK_INT >= 28) {
        drawIntoCanvas { canvas ->
            fun layer(spread: Float, blur: Float, strength: Float, down: Float) {
                val paint = Glow.paint(blur)
                paint.color = color.copy(alpha = (alpha * strength).coerceIn(0f, 1f)).toArgb()
                canvas.nativeCanvas.drawRoundRect(topLeft.x - spread, topLeft.y - spread + down,
                    topLeft.x + tile.width + spread, topLeft.y + tile.height + spread + down, radius + spread, radius + spread, paint)
            }
            layer(12.dp.toPx(), 80.dp.toPx(), 0.5f, 0f)
            layer(5.dp.toPx(), 36.dp.toPx(), 1f, 6.dp.toPx())
        }
        return
    }
    val step = 2.6.dp.toPx()
    for (i in 1..GLOW_STEPS) {
        val o = step * i
        drawRoundRect(color.copy(alpha = alpha * 0.09f * (1f - (i - 1).toFloat() / GLOW_STEPS)),
            topLeft = androidx.compose.ui.geometry.Offset(topLeft.x - o, topLeft.y - o),
            size = androidx.compose.ui.geometry.Size(tile.width + 2 * o, tile.height + 2 * o),
            cornerRadius = androidx.compose.ui.geometry.CornerRadius(radius + o))
    }
}

private const val GLOW_STEPS = 16

/** Where the glow of a list of rows goes: the focused row's ring, in screen coordinates. */
class GlowSpot {
    var rect by mutableStateOf<androidx.compose.ui.geometry.Rect?>(null)
    var alpha by mutableStateOf(0f)
    var owner: Any? = null
}

val LocalGlowSpot = androidx.compose.runtime.staticCompositionLocalOf<GlowSpot?> { null }

/** How the rows look (Settings): glow on or off, wide selected tile on or off. */
val LocalLook = androidx.compose.runtime.staticCompositionLocalOf { nl.boschtv.tv.data.Look() }

/**
 * Draws the glow of the rows inside it on a layer behind them all. A scrolling list cuts off whatever is
 * drawn past its edges, so a row cannot draw its own glow above itself; this layer sits outside the list,
 * and the light spreads over row titles and neighbouring rows, under their tiles.
 */
@Composable
fun GlowLayer(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    val spot = remember { GlowSpot() }
    val tint = LocalPageTint.current
    val glowOn = LocalLook.current.glow
    var origin by remember { mutableStateOf(androidx.compose.ui.geometry.Offset.Zero) }
    Box(modifier.onGloballyPositioned { origin = it.positionInRoot() }.drawBehind {
        val r = spot.rect ?: return@drawBehind
        if (spot.alpha > 0f && glowOn) drawGlow(r.topLeft - origin, r.size, CORNER.toPx(), glowOf(tint.value), spot.alpha)
    }) {
        CompositionLocalProvider(LocalGlowSpot provides spot) { content() }
    }
}

/** One paint per blur size, made once: drawing the glow allocates nothing. */
private object Glow {
    private val paints = HashMap<Int, android.graphics.Paint>()
    fun paint(blur: Float): android.graphics.Paint = paints.getOrPut(blur.toInt()) {
        android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply {
            maskFilter = android.graphics.BlurMaskFilter(blur, android.graphics.BlurMaskFilter.Blur.NORMAL)
        }
    }
}

/** One horizontal rail. The focused tile always sits at the left edge; everything else slides under it. */
/**
 * The colour of the page behind the rows (the colour of its picture), as a state that is read while
 * drawing only: the rows fade the tile left of the ring into it without being rebuilt when it changes.
 */
val LocalPageTint = androidx.compose.runtime.staticCompositionLocalOf<androidx.compose.runtime.State<Color>> { mutableStateOf(Ink.Bg) }

/** How long the ring takes to move to another tile, where a row cannot scroll under it. */
private const val RING_MOVE_MS = 160

/** Where the remote is in a row with one fixed ring ([RingRow]). */
class RingRowState {
    var focused by mutableStateOf(false)
    /** Position of the selected tile in the row (in an endless row: among all its repeats). */
    var pos by mutableStateOf(0)
    var viewport by mutableStateOf(0.dp)
    /** The tile to land on when the remote comes into this row from above or below: where it was. */
    val enter = FocusRequester()
    var enterHeld by mutableStateOf(0)
}

/**
 * A row with one fixed selection ring, as on Prime: the ring stays at the left while the tiles slide under
 * it; only where the row cannot scroll further (its end, a short row) does it move along to the tile. The
 * tile left of the ring fades into the page. Coming into the row from above or below lands on the tile it
 * was on before (the first one the first time), so the ring is where it was, never wherever the nearest
 * tile happens to be.
 */
@Composable
fun RingRow(count: Int, loops: Boolean, tileW: Dp, tileH: Dp, top: Dp, framed: Boolean = true, /** Part of the tile left of what the ring goes round (a Top 10 numeral). */ inset: Dp = 0.dp,
    /** Width of the selected tile when it is wider than the rest ([FOCUS_WIDE_W]); the tiles before it are all [tileW]. */
    ringW: Dp = tileW, content: @Composable (RingRowState) -> Unit) {
    val s = remember { RingRowState() }
    val density = LocalDensity.current
    val target = if (loops) EDGE else {
        val step = tileW + 12.dp
        val needed = step * s.pos
        val total = EDGE * 2 + tileW * count + 12.dp * (count - 1).coerceAtLeast(0) + (ringW - tileW)
        val maxScroll = (total - s.viewport).coerceAtLeast(0.dp)
        EDGE + needed - needed.coerceIn(0.dp, maxScroll)
    }
    val x by androidx.compose.animation.core.animateDpAsState(target,
        tween(RING_MOVE_MS, easing = androidx.compose.animation.core.FastOutSlowInEasing), label = "ring")
    val alpha by androidx.compose.animation.core.animateFloatAsState(if (s.focused) 1f else 0f, tween(120), label = "ringAlpha")
    val tint = LocalPageTint.current
    Box(Modifier.fillMaxWidth().onSizeChanged { s.viewport = with(density) { it.width.toDp() } }
        .onFocusChanged { s.focused = it.hasFocus }
        .focusProperties { enter = { if (s.enterHeld > 0) s.enter else FocusRequester.Default } }
        .drawWithContent {
            drawContent()
            if (framed) {
                // The tile that slid out to the left of the ring: its outer edge fades into the page, the part
                // next to the ring stays visible.
                val end = (EDGE - 8.dp).toPx()
                val c = tint.value
                // Only as tall as the tiles: above and below them the glow of the ring may show.
                drawRect(Brush.horizontalGradient(0f to c.copy(alpha = 0.9f), 1f to c.copy(alpha = 0f), startX = 0f, endX = end),
                    topLeft = androidx.compose.ui.geometry.Offset(0f, top.toPx()),
                    size = androidx.compose.ui.geometry.Size(end, tileH.toPx()))
            }
        }) {
        // Under the tiles: the glow around the place of the ring; the tile itself covers its middle. With a
        // GlowLayer around the rows the layer draws it (it may reach past the list's edges); without, here.
        val spot = LocalGlowSpot.current
        if (spot != null && framed) {
            var mine by remember { mutableStateOf<androidx.compose.ui.geometry.Rect?>(null) }
            androidx.compose.runtime.SideEffect {
                if (s.focused) spot.owner = s
                if (spot.owner === s) { spot.alpha = alpha; mine?.let { spot.rect = it } }
            }
            Box(Modifier.offset(x = x + inset, y = top).size(ringW - inset, tileH).onGloballyPositioned { c ->
                mine = androidx.compose.ui.geometry.Rect(c.positionInRoot(), c.size.toSize())
                if (spot.owner === s) spot.rect = mine
            })
        } else if (framed && alpha > 0f && LocalLook.current.glow) Box(Modifier.offset(x = x + inset, y = top).size(ringW - inset, tileH).drawBehind {
            drawGlow(androidx.compose.ui.geometry.Offset.Zero, size, CORNER.toPx(), glowOf(tint.value), alpha)
        })
        content(s)
        if (framed && alpha > 0f) {
            val out = RING_GAP + RING_W
            Box(Modifier.offset(x = x + inset - out, y = top - out).size(ringW - inset + out * 2, tileH + out * 2).alpha(alpha)
                .border(RING_W, Ink.Text, RoundedCornerShape(CORNER + out)))
        }
    }
}

/** Marks the tile at [pos] as the one to come back to in its [RingRow]. */
@Composable
fun Modifier.ringEntry(s: RingRowState, pos: Int, restore: FocusRequester? = null): Modifier {
    // Only the tile the ring leaves and the one it lands on are rebuilt when it moves, not the whole row.
    val mine by remember(s, pos) { androidx.compose.runtime.derivedStateOf { s.pos == pos } }
    if (!mine) return this
    androidx.compose.runtime.DisposableEffect(s) { s.enterHeld++; onDispose { s.enterHeld-- } }
    return focusRequester(s.enter).then(if (restore != null) Modifier.focusRequester(restore) else Modifier)
}

@Composable
fun CardRow(
    row: HomeRow,
    onFocus: (Card?) -> Unit,
    onClick: (Card) -> Unit,
    modifier: Modifier = Modifier,
    firstFocus: FocusRequester? = null,
    onService: (Service) -> Unit = {},
    onMore: (() -> Unit)? = null,
    onLongClick: ((Card) -> Unit)? = null,
    /** Set on the row the remote was last in: the tile it was on there answers to it. */
    restore: FocusRequester? = null,
    onFocusId: ((String) -> Unit)? = null,
) {
    // A row that is already called "new" does not need a NIEUW label on every tile.
    val showNew = !(row.id.startsWith("new") || row.id.startsWith("svc"))
    Column(modifier.fillMaxWidth()) {
        Box(Modifier.height(ROW_TITLE_H.dp).padding(start = EDGE), contentAlignment = Alignment.CenterStart) {
            Text(row.title, style = MaterialTheme.typography.titleLarge.copy(fontSize = ROW_TITLE_SP.sp), color = Ink.Text, maxLines = 1)
        }
        // Rows longer than the screen go round one way, as on the big streaming services: they start on the first card with
        // nothing to its left, and past the last card comes the first again; once round, left goes back
        // across that seam. Ranked rows (Top 10, Popular) keep their ends, and so do short rows, so a card
        // never shows twice at once.
        val look = LocalLook.current
        // Plain poster rows can show all-wide tiles instead (Settings › Look, a try-out).
        val allWide = look.allWide && row.style == RowStyle.POSTER
        val (awW, awH) = allWideSize(look.wideSize)
        val loops = row.style != RowStyle.SERVICES && row.style != RowStyle.TOP &&
            row.cards.size >= if (row.style == RowStyle.WIDE || allWide) 5 else 8
        val cycle = row.cards.size + if (onMore != null && row.cards.size >= 12) 1 else 0
        val framed = row.style != RowStyle.SERVICES
        val wide = row.style == RowStyle.WIDE
        val top = row.style == RowStyle.TOP
        // The wide look (Settings, a try-out): in a plain poster row the selected tile turns wide.
        val widen = look.wideFocus && row.style == RowStyle.POSTER
        val tileW = when { wide -> WIDE_W; top -> RANK_W; allWide -> awW; else -> POSTER_W }
        val tileH = when { wide -> WIDE_H; allWide -> awH; else -> POSTER_H }
        RingRow(cycle, loops, tileW, tileH, ROW_PAD_TOP.dp, framed, inset = if (top) RANK_INSET else 0.dp,
            ringW = if (widen) FOCUS_WIDE_W else tileW) { ring ->
        // The posters of the next tiles are fetched ahead, so a held button does not run past blank tiles
        // whose pictures are only asked for when they come on screen.
        FetchAhead(ring, row, wide, widen || allWide)
        // The poster of a Top 10 tile stops at the ring; its numeral stands left of it.
        WithPivot(if (top) EDGE + RANK_INSET else EDGE) {
            androidx.compose.runtime.key(loops, cycle) {
            LazyRow(
                // Three tiles ahead and two behind are ready before they are needed.
                state = rememberAheadListState(ahead = if (wide) 520.dp else 400.dp, behind = 270.dp),
                contentPadding = PaddingValues(start = EDGE, end = EDGE, top = ROW_PAD_TOP.dp, bottom = ROW_PAD_BOTTOM.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                if (row.style == RowStyle.SERVICES) {
                    itemsIndexed(row.services, key = { _, s -> s.name }) { i, s ->
                        val id = "${row.id}/${s.name}"
                        ServiceCard(s, { onService(s) }, onFocus = { ring.pos = i; onFocus(null); onFocusId?.invoke(id) },
                            modifier = (if (i == 0 && firstFocus != null) Modifier.focusRequester(firstFocus) else Modifier)
                                .ringEntry(ring, i, restore).railEdge(i, row.services.size))
                    }
                } else {
                    val more = onMore != null && row.cards.size >= 12
                    val n = row.cards.size + if (more) 1 else 0
                    @Composable
                    fun Slot(i: Int, m: Modifier, pos: Int = i) {
                        val entry = m.ringEntry(ring, pos, restore)
                        if (i == row.cards.size) {
                            var on by remember { mutableStateOf(false) }
                            val w = when { allWide -> awW; widen && on -> FOCUS_WIDE_W; else -> POSTER_W }
                            Tile(onMore ?: {}, entry.size(w, if (allWide) awH else POSTER_H).focusRing(false).onFocusChanged { on = it.isFocused || it.hasFocus }, onFocus = { ring.pos = pos; onFocus(null) }, scale = 1f, ring = false) {
                                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                                    Text(stringResource(R.string.see_all), style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center)
                                }
                            }
                            return
                        }
                        val c = row.cards[i]
                        val id = "${row.id}/${c.key}"
                        val focused = { ring.pos = pos; onFocus(c); onFocusId?.invoke(id); Unit }
                        when (row.style) {
                            RowStyle.WIDE -> WideCard(c, { onClick(c) }, entry, onFocus = focused, onLongClick = onLongClick?.let { { it(c) } }, framed = framed)
                            RowStyle.TOP -> Box(Modifier.size(RANK_W, POSTER_H)) {
                                RankNumeral(i + 1, Modifier.align(Alignment.BottomStart))
                                PosterCard(c, { onClick(c) }, Modifier.align(Alignment.CenterEnd).then(entry), onFocus = focused, framed = framed)
                            }
                            else -> if (allWide) WideArtCard(c, { onClick(c) }, awW, awH, entry, onFocus = focused, badge = showNew)
                                else PosterCard(c, { onClick(c) }, entry, onFocus = focused, badge = showNew, framed = framed, wideOnFocus = widen)
                        }
                    }
                    if (loops) {
                        // Endless to the right: the cards repeat; the very first card is the row's only end.
                        items(n * LOOP_ROUNDS, key = { idx -> idx },   // the place itself: no text is put together for every tile on every pass
                            contentType = { idx -> if (idx % n == row.cards.size) "more" else row.style }) { idx ->
                            Slot(idx % n, (if (idx == 0 && firstFocus != null) Modifier.focusRequester(firstFocus) else Modifier)
                                .then(if (idx == 0) Modifier.railEdge(0, 2) else Modifier), pos = idx)
                        }
                    } else {
                        items(n, key = { i -> if (i == row.cards.size) "more" else row.cards[i].key }, contentType = { i -> if (i == row.cards.size) "more" else row.style }) { i ->
                            Slot(i, (if (i == 0 && firstFocus != null) Modifier.focusRequester(firstFocus) else Modifier).railEdge(i, n))
                        }
                    }
                }
            }
            }
        }
        }
    }
}

/** Reads where the ring is by itself, so the row around it is not rebuilt on every step. */
@Composable
private fun FetchAhead(ring: RingRowState, row: HomeRow, wide: Boolean, widen: Boolean = false) {
    val ctx = LocalContext.current
    LaunchedEffect(ring.pos, ring.focused) {
        if (!ring.focused || row.cards.isEmpty()) return@LaunchedEffect
        val n = row.cards.size
        for (step in 1..AHEAD) {
            val c = row.cards[(ring.pos + step) % n]
            val url = if (wide) c.wideImage ?: c.backdrop ?: c.poster else c.poster
            val data = sized(url, if (wide) "w500" else "w342") ?: continue
            if (Ahead.seen(data)) ctx.imageLoader.enqueue(coil.request.ImageRequest.Builder(ctx).data(data).build())
            // The wide look: the picture the tile shows when the ring reaches it.
            if (widen && step <= 4) sized(c.keyArt?.takeIf { it.isNotBlank() } ?: c.backdrop, "w780")?.let { w ->
                if (Ahead.seen(w)) ctx.imageLoader.enqueue(coil.request.ImageRequest.Builder(ctx).data(w).build())
            }
        }
    }
}

/** How many tiles ahead of the selection a row fetches pictures for. */
private const val AHEAD = 12

/** Pictures already fetched ahead (most recent few hundred): each is asked for once. */
private object Ahead {
    private val urls = object : LinkedHashMap<String, Unit>(256, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Unit>?) = size > 600
    }
    /** True the first time [url] comes by. */
    fun seen(url: String): Boolean = synchronized(urls) { urls.put(url, Unit) == null }
}

/** How many times an endless row repeats its cards: far more than anyone scrolls right in one go. */
private const val LOOP_ROUNDS = 2000

/** First and last tile of a rail: left/right stays put instead of jumping to whatever else is on screen. */
fun Modifier.railEdge(index: Int, count: Int): Modifier = if (index != 0 && index != count - 1) this else focusProperties {
    if (index == 0) left = FocusRequester.Cancel
    if (index == count - 1) right = FocusRequester.Cancel
}

@Composable
fun Dot(modifier: Modifier = Modifier) = Box(modifier.size(4.dp).clip(CircleShape).background(Ink.Muted))

/** "2026 • 1 u 49 min • Komedie, Romantiek" */
@Composable
fun MetaLine(parts: List<String>, modifier: Modifier = Modifier) {
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        parts.filter { it.isNotBlank() }.forEachIndexed { i, p ->
            if (i > 0) Dot()
            Text(p, style = MaterialTheme.typography.titleMedium, color = Ink.Soft, maxLines = 1)
        }
    }
}

fun duration(secs: Long): String = when {
    secs <= 0 -> ""
    secs >= 3600 -> Texts.get(R.string.duration_hm, secs / 3600, (secs % 3600) / 60)
    else -> Texts.get(R.string.duration_m, secs / 60)
}

/**
 * One entry in a menu bar (the top bar, and the bar inside a streaming service). The page you are on is marked with a blue underline; the white fill is
 * reserved for where the remote is right now, so the two never get confused.
 */
@Composable
fun NavItem(
    label: String, selected: Boolean, icon: Sym? = null,
    description: String = label, modifier: Modifier = Modifier, onClick: () -> Unit,
) {
    var focused by remember { mutableStateOf(false) }
    androidx.tv.material3.Surface(
        onClick = onClick,
        modifier = modifier.then(Modifier.height(34.dp).then(androidx.compose.ui.Modifier).onFocusChanged { focused = it.isFocused }),
        shape = androidx.tv.material3.ClickableSurfaceDefaults.shape(Shape),
        scale = androidx.tv.material3.ClickableSurfaceDefaults.scale(focusedScale = 1.06f),
        colors = androidx.tv.material3.ClickableSurfaceDefaults.colors(
            containerColor = Color.Transparent, focusedContainerColor = Ink.Text, pressedContainerColor = Ink.Text,
            contentColor = if (selected) Color.White else Ink.Muted, focusedContentColor = Ink.Bg,
        ),
    ) {
        Box(Modifier.height(34.dp).padding(horizontal = if (label.isEmpty()) 9.dp else 14.dp), contentAlignment = Alignment.Center) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                if (icon != null) androidx.tv.material3.Icon(icon.vector(focused), description, Modifier.size(if (label.isEmpty()) 20.dp else 17.dp))
                if (label.isNotEmpty()) Text(label, style = if (selected) MaterialTheme.typography.titleMedium.copy(fontWeight = androidx.compose.ui.text.font.FontWeight.Bold) else MaterialTheme.typography.titleMedium, maxLines = 1)
            }
            // A short underline under the word marks the page you are on.
            if (selected && !focused) Box(Modifier.align(Alignment.BottomCenter).padding(bottom = 3.dp).width(if (label.isEmpty()) 14.dp else 22.dp).height(3.dp).background(Ink.Accent, PillShape))
        }
    }
}

