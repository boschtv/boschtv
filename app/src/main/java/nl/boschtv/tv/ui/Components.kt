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
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.relocation.bringIntoViewResponder
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.text.withStyle
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.runtime.LaunchedEffect
import kotlinx.coroutines.delay
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.foundation.focusGroup
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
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
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.unit.toSize
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.graphics.drawscope.Stroke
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
import nl.boschtv.tv.data.CALENDAR_ROW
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

/** A card with more than one button in it: whichever the remote is on, the list scrolls for the whole card, so its title stays in sight. */
@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
@Composable
fun Modifier.scrollsWhole(): Modifier {
    val size = remember { arrayOf(androidx.compose.ui.geometry.Size.Zero) }
    val whole = remember {
        object : androidx.compose.foundation.relocation.BringIntoViewResponder {
            override fun calculateRectForParent(localRect: androidx.compose.ui.geometry.Rect) = androidx.compose.ui.geometry.Rect(androidx.compose.ui.geometry.Offset.Zero, size[0])
            override suspend fun bringChildIntoView(localRect: () -> androidx.compose.ui.geometry.Rect?) = Unit
        }
    }
    return onGloballyPositioned { size[0] = it.size.toSize() }.bringIntoViewResponder(whole)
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
    val alphaState = androidx.compose.animation.core.animateFloatAsState(if (focused) 1f else 0f, tween(120), label = "ring")
    val alpha by alphaState
    val glowOn = LocalLook.current.glow
    // Inside a GlowLayer (Home: the row of services) the layer draws the glow, so the list around the row
    // does not cut it off; the tile only says where it is.
    val spot = LocalGlowSpot.current
    val me = remember { Any() }
    val coords = remember { arrayOfNulls<androidx.compose.ui.layout.LayoutCoordinates>(1) }
    fun rectOf(c: androidx.compose.ui.layout.LayoutCoordinates) = androidx.compose.ui.geometry.Rect(c.positionInRoot(), c.size.toSize())
    val report: Modifier = if (spot == null) Modifier else {
        androidx.compose.runtime.SideEffect {
            if (focused) { spot.owner = me; spot.radius = radius }
            if (spot.owner === me) {
                spot.alpha = alphaState.value
                coords[0]?.takeIf { it.isAttached }?.let { spot.rect = rectOf(it) }
            }
        }
        Modifier.onGloballyPositioned { c ->
            coords[0] = c
            if (spot.owner === me) spot.rect = rectOf(c)
        }
    }
    return onFocusChanged {
        val now = it.isFocused || it.hasFocus
        if (now && spot != null) { spot.owner = me; spot.radius = radius }
        focused = now
    }.then(report).drawWithContent {
        if (spot == null && alpha > 0f && glowOn) drawGlow(androidx.compose.ui.geometry.Offset.Zero, size, radius.toPx(), GlowTint.color, alpha)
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
                androidx.compose.ui.geometry.Size(host.w.value, host.h.value), CORNER.toPx(), GlowTint.color, alpha)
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

/**
 * The edge of a tile with a picture: a hairline of see-through white just inside it, so a dark picture stands out from
 * the page. Put over the picture, under the bar that says how far it is.
 */
@Composable
fun TileEdge(corner: Dp = CORNER) = Box(Modifier.fillMaxSize().drawBehind {
    // Twice as wide and right on the tile's outline: the tile cuts off the outer half. A line that ends at the outline
    // itself is softened twice in the corners, and gets thin and faint there.
    drawRoundRect(Color.White.copy(alpha = 0.28f), cornerRadius = CornerRadius(corner.toPx()), style = Stroke(1.dp.toPx()))
})

/** The calm grey of a tile without a picture ([EndTile], the slim buttons of Live TV), and a little lighter under the remote. */
val CalmTile = Ink.Text.copy(alpha = 0.07f)
val CalmTileHi = Ink.Text.copy(alpha = 0.14f)

/** The tile at the end of a row that leads on (See all): an icon and its name on calm grey. [turn]: the icon turned, degrees. */
@Composable
fun EndTile(icon: Sym, name: String, onClick: () -> Unit, modifier: Modifier = Modifier, onFocus: (() -> Unit)? = null, turn: Float = 0f) {
    Tile(onClick, modifier, onFocus = onFocus, scale = 1f, ring = false, color = CalmTile, focusedColor = CalmTileHi) {
        Column(Modifier.fillMaxSize().padding(horizontal = 8.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(9.dp, Alignment.CenterVertically)) {
            Icon(icon.vector(), null, Modifier.size(26.dp).graphicsLayer { rotationZ = turn }, tint = Ink.Text)
            Text(name, style = MaterialTheme.typography.titleMedium, color = Ink.Text, textAlign = TextAlign.Center)
        }
    }
}

/** At most this many cards on a [FanTile]. */
const val FAN = 3

/** The titles whose posters lie on a [FanTile]: the first few that have one, else the first. */
internal fun fanFaces(cards: List<Card>): List<Card> = cards.filter { !it.poster.isNullOrBlank() }.take(FAN).ifEmpty { cards.take(1) }

/** Behind the posters of the episode calendar. */
val CalendarLook: Brush = Brush.linearGradient(listOf(Color(0xFF2C2C38), Color(0xFF15151D)))

/**
 * The tile at the end of a row of wide tiles that leads to more of it (Episode calendar, All sports): its name, a few
 * words below it ([line]), and a small fan of what is in there. The first [card] lies in front. [open]: smaller cards,
 * further apart, where the sign on each one has to be seen.
 */
@Composable
fun FanTile(name: String, line: String?, cards: Int, look: Brush, onClick: () -> Unit, modifier: Modifier = Modifier, onFocus: (() -> Unit)? = null, open: Boolean = false, card: @Composable (Int) -> Unit) {
    Tile(onClick, modifier, onFocus = onFocus, scale = 1f, ring = false) {
        Box(Modifier.fillMaxSize().background(look)) {
            for (i in minOf(cards, FAN) - 1 downTo 0) {
                Box(Modifier.align(Alignment.TopEnd).offset(x = (-13 - i * (if (open) 40 else 22)).dp, y = ((if (open) 25f else 17.5f) + i * 4.5f).dp)
                    .size(if (open) 48.dp else 65.dp, if (open) 72.dp else 97.5.dp)
                    .graphicsLayer { rotationZ = 6f - i * 6f; shadowElevation = 8.dp.toPx(); shape = RoundedCornerShape(7.dp); clip = true }) { card(i) }
            }
            Column(Modifier.align(Alignment.BottomStart).padding(start = 12.dp, bottom = 11.dp).width(if (open) 84.dp else 98.dp)) {
                Text(name, style = MaterialTheme.typography.titleMedium.copy(hyphens = androidx.compose.ui.text.style.Hyphens.Auto), color = Ink.Text)
                if (line != null) Text(line, style = MaterialTheme.typography.bodyMedium.copy(fontSize = 12.sp, lineHeight = 16.sp), color = Color(0xFFC4C8E6), modifier = Modifier.padding(top = 2.dp))
            }
            TileEdge()
        }
    }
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
    /** An arrow in front of or behind the text: where left or right would take it. */
    back: Boolean = false,
    forward: Boolean = false,
) {
    var focused by remember { mutableStateOf(false) }
    @Composable fun Arrow(turn: Float) = Icon(Sym.ExpandMore.vector(false), contentDescription = null, modifier = Modifier.size(18.dp).rotate(turn))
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
        val side = if (text.isEmpty()) 8.dp else 14.dp
        Row(Modifier.padding(start = if (back) 6.dp else side, end = if (forward) 6.dp else side).height(height), verticalAlignment = Alignment.CenterVertically) {
            if (back) Arrow(90f)
            if (icon != null) Icon(icon.vector(focused), contentDescription = text.ifEmpty { null }, modifier = Modifier.size(18.dp))
            if (icon != null && text.isNotEmpty() || back) Box(Modifier.width(if (back) 4.dp else 8.dp))
            if (text.isNotEmpty()) Text(text, style = MaterialTheme.typography.labelLarge, maxLines = 1)
            if (forward) { Box(Modifier.width(4.dp)); Arrow(-90f) }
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
    /** A few characters in place of the icon, for a button that shows what is set ("1.5×"). */
    glyph: String? = null,
) {
    var focused by remember { mutableStateOf(false) }
    // A button on a page (no size given, not plain) gets the new look; the player's buttons keep theirs.
    val page = size == Dp.Unspecified && !plain
    val size = if (size != Dp.Unspecified) size else if (plain) 36.dp else 31.dp
    // On a page the circle sits level with the main button beside it (34 dp high, the circle 31).
    Column(Modifier.width(size).padding(top = if (page) 1.5.dp else 0.dp), horizontalAlignment = Alignment.CenterHorizontally) {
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
            Box(Modifier.size(size), contentAlignment = Alignment.Center) {
                if (glyph != null) Text(glyph, style = MaterialTheme.typography.labelLarge.copy(fontSize = if (glyph.length > 4) 11.sp else 13.sp, fontWeight = androidx.compose.ui.text.font.FontWeight.Bold), maxLines = 1, softWrap = false)
                else Icon(icon.vector(focused || active), contentDescription = label, modifier = Modifier.size(size * when { plain -> 0.62f; page -> 0.55f; else -> 0.5f }))
            }
        }
        // Wider than the button it belongs to, so it is laid out without pushing the neighbours aside.
        if (caption) Text(
            if (focused || pinned) label else "", style = MaterialTheme.typography.labelMedium, color = if (focused) Ink.Text else Ink.Soft,
            maxLines = 1, softWrap = false,
            modifier = Modifier.padding(top = 6.dp).wrapContentWidth(Alignment.CenterHorizontally, unbounded = true),
        )
    }
}

/**
 * One line in a list or panel (a subtitle or audio track, a setting, an action). Its icon sits in a small
 * rounded tile; a choice that is on has a blue tick, an on/off setting a switch ([toggle]), a line that
 * opens a list of its own a chevron ([opens]) with what is set now as a chip ([value]).
 */
@Composable
fun ChoiceRow(text: String, selected: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier, icon: ImageVector? = null, detail: String? = null,
              /** What is set now ("Original"), as a chip at the end of the line. */ value: String? = null,
              /** An on/off setting: a switch instead of a tick. */ toggle: Boolean? = null,
              /** Goes somewhere or opens a list: a chevron at the end. */ opens: Boolean = false,
              /** In place of [icon]: a picture of its own (a club crest). */ leading: (@Composable () -> Unit)? = null,
              /** How wide [value] may get before it is cut off. */ valueMax: Dp = 150.dp,
              /** What it is in a word or two each ("5.1", "HDR"), as chips before the tick. */ badges: List<String> = emptyList(),
              /** [value] goes up and down with right and left: an arrow on either side of it. */ steps: Boolean = false,
              /** Another line of the list has a tick: its place stays free here, so the chips stand under each other. */ tickRoom: Boolean = false) {
    val h = if (detail.isNullOrBlank()) 34.dp else 42.dp
    var focused by remember { mutableStateOf(false) }
    val on = toggle ?: selected
    Surface(
        onClick = onClick,
        modifier = modifier.fillMaxWidth().height(h).onFocusChanged { focused = it.isFocused },
        shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(10.dp)),
        scale = ClickableSurfaceDefaults.scale(focusedScale = 1f),
        colors = ClickableSurfaceDefaults.colors(
            containerColor = Color.Transparent, focusedContainerColor = Ink.Text, pressedContainerColor = Ink.Text,
            contentColor = if (on) Ink.Text else Ink.Soft, focusedContentColor = Ink.Bg,
        ),
    ) {
        Row(Modifier.fillMaxWidth().height(h).padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            if (leading != null || icon != null) {
                Box(Modifier.size(20.dp), contentAlignment = Alignment.Center) {
                    if (leading != null) leading()
                    else Icon(icon!!, contentDescription = null, modifier = Modifier.size(16.dp))
                }
                Box(Modifier.width(12.dp))
            }
            androidx.compose.foundation.layout.Column(Modifier.weight(1f)) {
                Text(text, style = MaterialTheme.typography.bodyMedium.copy(fontSize = 12.sp, lineHeight = 16.sp).let { if (on) it.copy(fontWeight = androidx.compose.ui.text.font.FontWeight.SemiBold) else it }, maxLines = 1, overflow = TextOverflow.Ellipsis)
                // What it is underneath, smaller: "1080p · HEVC · 3.1 Mbps".
                if (!detail.isNullOrBlank()) Text(detail, style = MaterialTheme.typography.bodyMedium.copy(fontSize = 11.sp, lineHeight = 14.sp), maxLines = 1, overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.graphicsLayer { alpha = 0.7f })
            }
            @Composable fun Chip(text: String, start: Dp) = Text(text, style = MaterialTheme.typography.labelMedium.copy(fontSize = 11.sp, letterSpacing = 0.sp, fontWeight = androidx.compose.ui.text.font.FontWeight.Medium), maxLines = 1, overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(start = start).widthIn(max = valueMax).clip(RoundedCornerShape(6.dp))
                    .background(if (focused) Ink.Bg.copy(alpha = 0.08f) else Color.White.copy(alpha = 0.08f)).padding(horizontal = 8.dp, vertical = 3.dp))
            if (steps && value != null) {
                @Composable fun Arrow(turn: Float) = Icon(Sym.ExpandMore.vector(), contentDescription = null, modifier = Modifier.size(20.dp).graphicsLayer { rotationZ = turn; alpha = 0.6f })
                Arrow(90f)
                Text(value, style = MaterialTheme.typography.bodyMedium.copy(fontSize = 12.sp, lineHeight = 16.sp, fontWeight = androidx.compose.ui.text.font.FontWeight.SemiBold),
                    textAlign = TextAlign.Center, maxLines = 1, modifier = Modifier.width(52.dp))
                Arrow(-90f)
            } else if (!value.isNullOrBlank()) Chip(value, 10.dp)
            badges.forEachIndexed { i, b -> Chip(b, if (i == 0) 10.dp else 5.dp) }
            when {
                toggle != null -> PanelSwitch(toggle, focused, Modifier.padding(start = 10.dp))
                selected -> Icon(Sym.Check.vector(), contentDescription = null, modifier = Modifier.padding(start = 10.dp).size(18.dp),
                    tint = if (focused) Ink.Accent else Ink.AccentSoft)
                opens -> Icon(Sym.ExpandMore.vector(), contentDescription = null, modifier = Modifier.padding(start = 6.dp).size(20.dp).graphicsLayer { rotationZ = -90f; alpha = 0.6f })
                tickRoom -> Box(Modifier.width(28.dp))
            }
        }
    }
}

/** An on/off switch at the end of a [ChoiceRow]. */
@Composable
private fun PanelSwitch(on: Boolean, focused: Boolean, modifier: Modifier = Modifier) {
    val x by androidx.compose.animation.core.animateDpAsState(if (on) 14.dp else 0.dp, label = "switch")
    Box(modifier.size(32.dp, 18.dp).clip(CircleShape).background(when {
        on -> Ink.Accent
        focused -> Ink.Bg.copy(alpha = 0.2f)
        else -> Color.White.copy(alpha = 0.18f)
    }).padding(2.dp)) {
        Box(Modifier.offset(x = x).size(14.dp).clip(CircleShape).background(Color.White))
    }
}

/**
 * The top of a panel: its icon in a blue tile, the title, and what it is about underneath ("ESPN 1 ·
 * ESPN Schakelen"); a thin line below it.
 */
@Composable
fun PanelHeader(title: String, subtitle: String? = null, modifier: Modifier = Modifier, line: Boolean = true) {
    androidx.compose.foundation.layout.Column(modifier.fillMaxWidth()) {
        androidx.compose.foundation.layout.Column(Modifier.padding(start = 12.dp, end = 12.dp, bottom = 10.dp)) {
            Text(title, style = MaterialTheme.typography.titleMedium.copy(fontSize = 14.sp), color = Ink.Text, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (!subtitle.isNullOrBlank()) Text(subtitle, style = MaterialTheme.typography.bodyMedium.copy(fontSize = 11.sp, lineHeight = 14.sp), color = Ink.Muted, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        if (line) Box(Modifier.fillMaxWidth().padding(bottom = 4.dp).height(1.dp).background(Color.White.copy(alpha = 0.07f)))
    }
}

/** A small heading between the groups of a panel. */
@Composable
fun PanelSection(text: String, modifier: Modifier = Modifier) {
    Text(text.uppercase(), style = MaterialTheme.typography.labelMedium.copy(fontSize = 10.sp, letterSpacing = 1.2.sp), color = Ink.Muted,
        modifier = modifier.padding(start = 14.dp, top = 14.dp, bottom = 4.dp))
}

/** One of [PanelTabs]: its name with an [icon], over what is set there now ("Subtitles", "Dutch"). Without [title]: a plain choice. */
class PanelTab(val title: String?, val value: String, val icon: Sym? = null)

/**
 * The remote on a row of tabs: [enter] sends it to the open one when it comes in from elsewhere, [go] to a
 * certain one (left and right from the lines below). Without [going] the row would send that to the open one as well.
 */
class TabFocus(count: Int) {
    val requesters = List(count) { FocusRequester() }
    private var going: Int? = null
    fun enter(open: Int): FocusRequester = requesters.getOrNull(going ?: open) ?: FocusRequester.Default
    fun go(i: Int) {
        going = i
        runCatching { requesters.getOrNull(i)?.requestFocus() }
        going = null
    }
}

/** The height of [PanelTabs] with titles. */
val PANEL_TABS = 52.dp

/**
 * Tabs at the top of a panel: one dark rail with a part for each, so it reads as a switch between them. The open
 * one lies on it as a piece of glass. [onFocus]: the remote only has to be on one for it to count (pages of a
 * panel); without it OK chooses. Coming in from elsewhere goes to the one that is [open].
 */
@Composable
fun PanelTabs(tabs: List<PanelTab>, open: Int, onClick: (Int) -> Unit, focus: TabFocus, modifier: Modifier = Modifier, onFocus: ((Int) -> Unit)? = null) {
    Row(modifier.fillMaxWidth().clip(RoundedCornerShape(13.dp)).background(Color.Black.copy(alpha = 0.28f)).padding(3.dp)
        .focusProperties { enter = { focus.enter(open) } }.focusGroup()) {
        tabs.forEachIndexed { i, tab ->
            var focused by remember { mutableStateOf(false) }
            val on = i == open
            val h = if (tab.title != null) PANEL_TABS - 6.dp else 32.dp
            Surface(
                onClick = { onClick(i) },
                modifier = Modifier.weight(1f).height(h).focusRequester(focus.requesters[i])
                    .onFocusChanged { if (it.isFocused && !focused) onFocus?.invoke(i); focused = it.isFocused },
                shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(10.dp)),
                scale = ClickableSurfaceDefaults.scale(focusedScale = 1f),
                colors = ClickableSurfaceDefaults.colors(
                    containerColor = if (on) Color.White.copy(alpha = 0.17f) else Color.Transparent, focusedContainerColor = Ink.Text, pressedContainerColor = Ink.Text,
                    contentColor = if (on) Ink.Text else Ink.Soft, focusedContentColor = Ink.Bg, pressedContentColor = Ink.Bg,
                ),
            ) {
                val name = MaterialTheme.typography.bodyMedium.copy(fontSize = 12.sp, lineHeight = 16.sp, fontWeight = androidx.compose.ui.text.font.FontWeight.SemiBold)
                if (tab.title == null) Box(Modifier.fillMaxWidth().height(h), contentAlignment = Alignment.Center) { Text(tab.value, style = name, maxLines = 1) }
                else Column(Modifier.fillMaxWidth().height(h).padding(horizontal = 6.dp), verticalArrangement = Arrangement.spacedBy(2.dp, Alignment.CenterVertically), horizontalAlignment = Alignment.CenterHorizontally) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                        tab.icon?.let { Icon(it.vector(on), contentDescription = null, modifier = Modifier.size(15.dp)) }
                        Text(tab.title, style = name, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    Text(tab.value, style = MaterialTheme.typography.bodyMedium.copy(fontSize = 10.sp, lineHeight = 13.sp), maxLines = 1, overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.graphicsLayer { alpha = 0.75f })
                }
            }
        }
    }
}

private val tmdbSize = Regex("""(image\.tmdb\.org/t/p/)[^/]+/""")

/** Most artwork comes from TMDB, which serves any width: ask for one that fits the tile, not a full-size poster. */
fun sized(url: String?, size: String): String? = url?.let { tmdbSize.replace(it, "$1$size/") }

@Composable
fun Art(url: String?, title: String, modifier: Modifier = Modifier, scale: ContentScale = ContentScale.Crop, size: String = "w342",
        /** Shown when [url] does not load. */ instead: String? = null, onMissing: (() -> Unit)? = null) {
    var missing by remember(url) { mutableStateOf(false) }
    val shown = if (missing) instead?.takeIf { it != url } else url
    if (shown.isNullOrBlank()) {
        Box(modifier.background(Ink.SurfaceHi), contentAlignment = Alignment.Center) {
            Text(title, style = MaterialTheme.typography.labelLarge, color = Ink.Soft, textAlign = TextAlign.Center,
                maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(8.dp))
        }
    } else {
        AsyncImage(model = remember(shown, size) { sized(shown, size) }, contentDescription = title, contentScale = scale, modifier = modifier.background(Ink.Surface),
            onError = { if (!missing) { missing = true; onMissing?.invoke() } })
    }
}

val POSTER_W = 118.dp
val POSTER_H = 177.dp
/** The selected tile in a poster row with the wide look: 16:9 at the posters' height. */
val FOCUS_WIDE_W = 315.dp

@Composable
fun PosterCard(card: Card, onClick: () -> Unit, modifier: Modifier = Modifier, onFocus: (() -> Unit)? = null, badge: Boolean = true, framed: Boolean = false,
    /** The wide look: selected, the tile grows to [FOCUS_WIDE_W] and shows its key art instead of the poster. */
    wideOnFocus: Boolean = false,
    /** Told the tile's width while it is selected (the row's ring follows it). */
    onWidth: ((Dp) -> Unit)? = null,
    /** Holding OK: this, or else the film/series menu ([CardMenu]), told the row it is in ([menuRow]). */
    onLongClick: (() -> Unit)? = null, menuRow: String? = null,
    /** Smaller than usual: where something stands beside the posters. */ small: Dp = POSTER_W,
    /** The word on the tile, instead of what is new about it. */ word: String? = null) {
    val me = remember { FocusRequester() }
    // No poster from the provider and none from TMDB yet: asked for now, shown as soon as it comes in.
    var poster = card.poster
    if (poster.isNullOrBlank()) {
        val prefetch = rememberContainer().prefetch
        LaunchedEffect(card.key) { prefetch.needPosters(listOf(card.key)) }
        val found by prefetch.posters.collectAsState()
        poster = found[card.key]
    }
    val ctx = LocalContext.current
    // In a row the row draws one fixed ring and the tiles slide under it ([framed]); in a grid the tile carries
    // its own ring, outside the picture. Tiles never grow: calmer, and the picture keeps its place.
    var selected by remember { mutableStateOf(false) }
    // The wide look: the selected tile is wide at once, and so is the ring around it. Its wide picture is
    // decoded in memory ahead by the row (FetchAhead), so it shows at once.
    val wide = wideOnFocus && selected
    val width = if (wide) FOCUS_WIDE_W else small
    if (selected && onWidth != null) androidx.compose.runtime.SideEffect { onWidth(width) }
    Tile(onClick, modifier.size(width, if (small == POSTER_W) POSTER_H else small * 1.5f).focusRing(!framed).focusRequester(me).onFocusChanged {
            val now = it.isFocused || it.hasFocus
            if (now && !selected) GlowTint.select(ctx, poster)
            selected = now
        }, onFocus = onFocus, scale = 1f, ring = false, onLongClick = onLongClick ?: { CardMenu.open(card, menuRow, me) }) {
        Box(Modifier.fillMaxSize()) {
            if (wide) KeyArt(card.copy(poster = poster)) else Art(poster, card.title, Modifier.fillMaxSize())
            TileEdge()
            (word ?: card.newBadge.takeIf { badge })?.let {
                Text(it, style = MaterialTheme.typography.labelSmall, color = Color.White, maxLines = 1, overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(6.dp).clip(RoundedCornerShape(4.dp)).background(Ink.Accent).padding(horizontal = 6.dp, vertical = 2.dp))
            }
        }
    }
}

/** The wide picture of a title, decoded and ready to draw: the picture, and the title logo to lay on it (if any). */
class WideArtReady(val picture: android.graphics.Bitmap, val logo: android.graphics.Bitmap?)

/**
 * The picture a wide tile shows: TMDB's key art (its backdrop with the title in it) when there is one;
 * otherwise a backdrop without text (another one than the big picture above the rows, when TMDB has two),
 * with the title logo laid on it. Null when the title has no wide picture at all.
 */
fun wideArtUrls(c: Card): Pair<String, String?>? {
    c.keyArt?.takeIf { it.isNotBlank() }?.let { return sized(it, "w780")!! to null }
    // Not known yet, or TMDB has no key art (or does not know the title at all): another wide picture of it,
    // TMDB's or the provider's own, so a tile is never left empty.
    val pic = listOf(c.altBackdrop, c.backdrop, c.wideImage).firstOrNull { !it.isNullOrBlank() } ?: return null
    return sized(pic, "w780")!! to c.logo?.takeIf { it.isNotBlank() }?.let { sized(it, "w300") }
}

/** The title as TMDB filled it in since its row was built. */
@Composable
private fun rememberFilled(card: Card): Card {
    val prefetch = rememberContainer().prefetch
    val filled by prefetch.filled.collectAsState()
    val c = filled[card.key]?.let { if (it.poster.isNullOrBlank()) it.copy(poster = card.poster) else it } ?: card
    // Not known yet: asked at TMDB once (Prefetch), and shown here when it comes in.
    LaunchedEffect(card.key, c.keyArt == null) { if (c.keyArt == null) prefetch.needArt(card.key, soon = true) }
    return c
}

/** The decoded wide picture of [card], or null until it is in memory (it is fetched now if it is not). */
@Composable
fun rememberWideArt(card: Card): WideArtReady? {
    val ctx = LocalContext.current
    val urls = wideArtUrls(rememberFilled(card))
    var tick by remember { mutableStateOf(0) }
    val ready = remember(urls, tick) {
        urls?.let { (pic, logo) ->
            val p = WideWarm.get(ctx, pic) ?: return@let null
            val l = logo?.let { WideWarm.get(ctx, it) ?: return@let null }
            WideArtReady(p, l)
        }
    }
    LaunchedEffect(urls, ready == null) {
        if (urls == null || ready != null) return@LaunchedEffect
        listOfNotNull(urls.first, urls.second).forEach { ctx.imageLoader.execute(wideRequest(ctx, it)) }
        tick++
    }
    // TMDB's key art found while the tile shows another wide picture of the title: that one stays until the
    // new one is decoded, instead of the tile going empty in between.
    val last = remember { arrayOfNulls<WideArtReady>(1) }
    if (ready != null) last[0] = ready
    return if (urls == null) null else ready ?: last[0]
}

/** How a wide picture is fetched: decoded at about the size of the widest tile, so more of them fit in memory. */
fun wideRequest(ctx: android.content.Context, url: String): coil.request.ImageRequest =
    coil.request.ImageRequest.Builder(ctx).data(url).size(640, 360).precision(coil.size.Precision.INEXACT).build()

/**
 * Gets wide pictures decoded into memory ahead of the ring, each once at a time. A row holds on to the ones
 * its ring is on or about to reach: the image cache is shared with every poster and big picture, and drops
 * what was not used for a while, which is exactly the tile of the row below you have not been to yet.
 * Used from the main thread only.
 */
object WideWarm {
    private val busy = HashSet<String>()
    private val wanted = HashMap<Any, Set<String>>()
    private val held = HashMap<Any, HashMap<String, android.graphics.Bitmap>>()

    /** The decoded picture at [url]: one a row holds, or one still in the image cache. */
    fun get(ctx: android.content.Context, url: String): android.graphics.Bitmap? {
        for (m in held.values) m[url]?.let { return it }
        return cachedBitmap(ctx, url)
    }

    /** [owner] (a row) needs [urls] the moment its ring lands on them: fetched if need be, kept until it says otherwise. */
    fun hold(ctx: android.content.Context, owner: Any, urls: Collection<String>) {
        val set = urls.toSet()
        wanted[owner] = set
        val mine = held.getOrPut(owner) { HashMap() }
        mine.keys.retainAll(set)
        for (u in set) if (u !in mine) { val b = get(ctx, u); if (b != null) mine[u] = b else warm(ctx, u) }
    }

    /** [owner] is gone from the screen: its pictures are the image cache's to keep or drop again. */
    fun release(owner: Any) { wanted.remove(owner); held.remove(owner) }

    fun warm(ctx: android.content.Context, url: String) {
        if (cachedBitmap(ctx, url) != null || !busy.add(url)) return
        ctx.imageLoader.enqueue(wideRequest(ctx, url).newBuilder().listener(
            onSuccess = { _, r ->
                busy.remove(url)
                val b = (r.drawable as? android.graphics.drawable.BitmapDrawable)?.bitmap
                if (b != null) for ((o, s) in wanted) if (url in s) held.getOrPut(o) { HashMap() }[url] = b
            },
            onError = { _, _ -> busy.remove(url) }, onCancel = { busy.remove(url) }).build())
    }
}

/** Gets tile pictures into memory before their tiles come on screen: each asked for once while it is on its way. */
object Warm {
    private val busy = java.util.Collections.synchronizedSet(HashSet<String>())
    fun picture(ctx: android.content.Context, url: String?, onError: ((coil.request.ErrorResult) -> Unit)? = null) {
        if (url.isNullOrBlank() || cachedBitmap(ctx, url) != null || !busy.add(url)) return
        ctx.imageLoader.enqueue(coil.request.ImageRequest.Builder(ctx).data(url).listener(
            onSuccess = { _, _ -> busy.remove(url) }, onError = { _, e -> busy.remove(url); onError?.invoke(e) }, onCancel = { busy.remove(url) }).build())
    }
}

/**
 * The pictures of a row that is about to come on screen, into memory before it does: as many as fit across
 * the screen from the tile the row stands on ([from]: where you left it, the first one in a row not been to),
 * and ([widen]) the wide picture of that tile, which the ring lands on.
 */
fun warmRow(ctx: android.content.Context, row: HomeRow, widen: Boolean, from: Int = 0) {
    val n = row.cards.size
    if (n == 0) return
    val wide = row.style == RowStyle.WIDE
    // One before it too: the tile left of the ring is still half in view.
    for (step in -1 until minOf(n - 1, if (wide) 5 else 8)) {
        val c = row.cards[Math.floorMod(from + step, n)]
        Warm.picture(ctx, sized(if (wide) c.wideImage ?: c.backdrop ?: c.poster else c.poster, if (wide) "w500" else "w342"))
    }
    if (widen && row.style == RowStyle.POSTER) wideArtUrls(row.cards[Math.floorMod(from, n)])?.let { (pic, logo) ->
        WideWarm.warm(ctx, pic); logo?.let { WideWarm.warm(ctx, it) }
    }
}

/** Draws a ready wide picture: no loading, no fade. */
@Composable
private fun WideArt(art: WideArtReady, title: String) {
    Box(Modifier.fillMaxSize().background(Ink.Surface)) {
        val pic = remember(art.picture) { art.picture.asImageBitmap() }
        androidx.compose.foundation.Image(pic, title, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
        val logo = art.logo ?: return@Box
        Box(Modifier.fillMaxSize().background(Brush.verticalGradient(0.35f to Color.Transparent, 1f to Color(0xD9000000))))
        Box(Modifier.fillMaxSize().background(Brush.horizontalGradient(0f to Color(0x99000000), 0.6f to Color.Transparent)))
        val l = remember(logo) { logo.asImageBitmap() }
        androidx.compose.foundation.Image(l, title, contentScale = ContentScale.Fit, alignment = Alignment.BottomStart,
            modifier = Modifier.align(Alignment.BottomStart).padding(12.dp).fillMaxWidth(0.55f).fillMaxHeight(0.36f))
    }
}

/**
 * The wide picture of a title in a tile that is always wide: drawn at once when it is ready, else the poster
 * until it is, then the wide picture fades in over it.
 */
@Composable
fun KeyArt(card: Card, modifier: Modifier = Modifier) {
    val art = rememberWideArt(card)
    // Ready when the tile came on screen: no fade at all.
    val wasReady = remember { art != null }
    // Not ready (only the very first time a title is shown, before the row could fetch it ahead): the dark
    // tile, and the picture fades in over it as soon as it is there.
    val alpha by androidx.compose.animation.core.animateFloatAsState(if (art != null) 1f else 0f, if (wasReady) androidx.compose.animation.core.snap() else tween(180), label = "wideIn")
    // A title without any wide picture: its poster, rather than an empty tile.
    val none = wideArtUrls(rememberFilled(card)) == null
    Box(modifier.fillMaxSize().background(Ink.Surface)) {
        if (none) Art(card.poster, card.title, Modifier.fillMaxSize())
        if (art != null) Box(Modifier.fillMaxSize().alpha(alpha)) { WideArt(art, card.title) }
    }
}

/** A tile in a row of all-wide tiles (Settings › Look): the title's wide picture, at one of three sizes. */
@Composable
fun WideArtCard(card: Card, onClick: () -> Unit, width: Dp, height: Dp, modifier: Modifier = Modifier, onFocus: (() -> Unit)? = null, badge: Boolean = true,
                onLongClick: (() -> Unit)? = null, menuRow: String? = null) {
    val ctx = LocalContext.current
    val me = remember { FocusRequester() }
    Tile(onClick, modifier.size(width, height).focusRequester(me).onFocusChanged { if (it.isFocused) GlowTint.select(ctx, card.poster) }, onFocus = onFocus, scale = 1f, ring = false,
        onLongClick = onLongClick ?: { CardMenu.open(card, menuRow, me) }) {
        Box(Modifier.fillMaxSize()) {
            KeyArt(card)
            TileEdge()
            if (badge) card.newBadge?.let { word -> Text(word, style = MaterialTheme.typography.labelSmall, color = Color.White,
                modifier = Modifier.padding(6.dp).clip(RoundedCornerShape(4.dp)).background(Ink.Accent).padding(horizontal = 6.dp, vertical = 2.dp)) }
        }
    }
}

/** Width and height of an all-wide tile for [size] 0 small, 1 medium, 2 large. */
fun allWideSize(size: Int): Pair<Dp, Dp> = when (size) { 0 -> 200.dp to 113.dp; 2 -> 284.dp to 160.dp; else -> 236.dp to 133.dp }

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

/**
 * How far something is ([f], 0 to 1), along the bottom edge of its tile. The tile's round corner cuts off the
 * start of the bar, so what has only just begun is drawn a little further than it is, or nothing of it would show.
 */
@Composable
fun TileProgress(f: Float, modifier: Modifier) {
    Box(modifier.fillMaxWidth().height(4.dp).background(Color(0x66000000))) {
        Box(Modifier.widthIn(min = 18.dp).fillMaxWidth(f.coerceIn(0f, 1f)).height(4.dp).background(Ink.Accent))
    }
}

@Composable
fun WideCard(card: Card, onClick: () -> Unit, modifier: Modifier = Modifier, onFocus: (() -> Unit)? = null, onLongClick: (() -> Unit)? = null, description: String? = null, framed: Boolean = false, isNew: Boolean = false,
             /** Seen before: keeps the tick while it is being watched again, next to the bar. */ seen: Boolean = false,
             /** Holding OK opens the film/series menu ([CardMenu]), told this row. */ menuRow: String? = null,
             /** Its picture did not load; the title's own is shown. */ onMissing: (() -> Unit)? = null) {
    val ctx = LocalContext.current
    val me = remember { FocusRequester() }
    Column(Modifier.width(WIDE_W)) {
        // An episode that is not here yet: nothing to open, so OK says when it comes.
        val press = card.soon?.let { s -> { EpisodePanel.open(card, s, me, onClick) } } ?: onClick
        Tile(press, modifier.size(WIDE_W, WIDE_H).focusRing(!framed).focusRequester(me).onFocusChanged { if (it.isFocused) GlowTint.select(ctx, card.wideImage ?: card.backdrop ?: card.poster) }, onFocus = onFocus,
            onLongClick = onLongClick ?: menuRow?.let { r -> { CardMenu.open(card, r, me) } }, scale = 1f, ring = false) {
            Box(Modifier.fillMaxSize()) {
                Art(card.wideImage ?: card.backdrop ?: card.poster, card.title, Modifier.fillMaxSize(), size = "w500", instead = card.backdrop ?: card.poster, onMissing = onMissing)
                // Not to be watched yet: the picture steps back, and says when it comes.
                card.soon?.let { s ->
                    Box(Modifier.fillMaxSize().background(Color(0x99000000)))
                    Text(nl.boschtv.tv.data.soonWord(s, java.time.LocalDate.now()), style = MaterialTheme.typography.labelLarge, color = Ink.Bg, maxLines = 1,
                        modifier = Modifier.padding(8.dp).background(Ink.Text, RoundedCornerShape(6.dp)).padding(horizontal = 9.dp, vertical = 4.dp))
                }
                TileEdge()
                card.progress?.let { p ->
                    val done = p >= 0.999f
                    // Seen to the end: the picture steps back a little, so what is still to watch stands out,
                    // and a solid tick in the corner says it at a glance on any image.
                    if (done) Box(Modifier.fillMaxSize().background(Color(0x59000000)))
                    if (done || seen) {
                        Box(Modifier.align(Alignment.TopEnd).padding(8.dp).size(28.dp)
                            .border(1.5.dp, Color(0x40000000), CircleShape).padding(1.5.dp)
                            .background(Ink.Accent, CircleShape), contentAlignment = Alignment.Center) {
                            Icon(Sym.Check.vector(), contentDescription = null, tint = Color.White, modifier = Modifier.size(19.dp))
                        }
                    }
                    if (!done && p > 0f) {
                        // How far you are. Not started yet (the next episode), or the length is unknown: no bar, rather than a stub.
                        TileProgress(p, Modifier.align(Alignment.BottomStart))
                    }
                }
            }
        }
        Text(card.title, style = MaterialTheme.typography.titleMedium, color = Ink.Text, maxLines = 1,
            overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 10.dp))
        if (isNew || card.label != null) {
            val word = stringResource(R.string.new_word)
            val line = androidx.compose.ui.text.buildAnnotatedString {
                if (isNew) {
                    withStyle(androidx.compose.ui.text.SpanStyle(color = Ink.AccentSoft, fontWeight = androidx.compose.ui.text.font.FontWeight.SemiBold)) { append(word) }
                    if (card.label != null) append(" · ")
                }
                card.label?.let { append(it) }
            }
            Text(line, style = MaterialTheme.typography.bodyMedium, color = Ink.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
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
    Tile(onClick, modifier.size(104.dp).focusRing(true, 27.dp).onFocusChanged { if (it.isFocused) GlowTint.select(Color(service.color)) }, onFocus = onFocus, scale = 1f, ring = false, shape = shape, color = Color(service.color), focusedColor = Color(service.color)) {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Text(service.label, style = MaterialTheme.typography.titleMedium, color = Color.White, textAlign = TextAlign.Center, maxLines = 2, modifier = Modifier.padding(8.dp))
            if (logo != null) AsyncImage(logo, service.label, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
            TileEdge(27.dp)
        }
    }
}

/**
 * The places of the first rows while they are being made: names and tiles in a quiet grey, so a page that takes a
 * moment reads as on its way and not as empty. Not at once: a page that is there within a blink shows its rows only.
 */
@Composable
fun WaitingRows(wide: Boolean) {
    var shown by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { delay(200); shown = true }
    val alpha by animateFloatAsState(if (shown) 1f else 0f, tween(300), label = "waiting")
    val grey = Ink.Text.copy(alpha = 0.07f)
    Column(Modifier.fillMaxWidth().wrapContentHeight(Alignment.Top, unbounded = true).graphicsLayer { this.alpha = alpha }) {
        repeat(2) { row ->
            Box(Modifier.height(ROW_TITLE_H.dp).padding(start = EDGE), contentAlignment = Alignment.CenterStart) {
                Box(Modifier.size(if (row == 0) 150.dp else 110.dp, 12.dp).clip(RoundedCornerShape(4.dp)).background(grey))
            }
            Row(Modifier.wrapContentWidth(Alignment.Start, unbounded = true).padding(start = EDGE, top = ROW_PAD_TOP.dp, bottom = ROW_PAD_BOTTOM.dp),
                horizontalArrangement = Arrangement.spacedBy(if (wide) 16.dp else 12.dp)) {
                repeat(if (wide) 4 else 7) { Box(Modifier.size(if (wide) WIDE_W else POSTER_W, if (wide) WIDE_H else POSTER_H).clip(Shape).background(grey)) }
            }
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
    var radius by mutableStateOf(CORNER)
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
        if (spot.alpha > 0f && glowOn) drawGlow(r.topLeft - origin, r.size, spot.radius.toPx(), GlowTint.color, spot.alpha)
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
    /** Width of the selected tile, in a row where it can turn wide (null: as wide as the others). */
    var selW by mutableStateOf<Dp?>(null)

    companion object {
        /**
         * Keeps [pos] while the row is far off screen: the list lets go of the row, but keeps its saved state,
         * as it keeps the row's scroll. Coming back, the remote then lands on the tile it was on, not on
         * whichever tile is nearest under the restored scroll.
         */
        val Saver = androidx.compose.runtime.saveable.Saver<RingRowState, Int>(save = { it.pos }, restore = { RingRowState().apply { pos = it } })
    }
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
    ringW: Dp = tileW, /** The tile the ring starts on. */ start: Int = 0, content: @Composable (RingRowState) -> Unit) {
    val s = androidx.compose.runtime.saveable.rememberSaveable(saver = RingRowState.Saver) { RingRowState().apply { pos = start } }
    val density = LocalDensity.current
    // A row whose selected tile can turn wide: the ring is as wide as that tile is now (it stays a poster
    // until its wide picture is ready).
    val rw = if (ringW != tileW) s.selW ?: tileW else tileW
    // How far the row has slid left under the ring: 0 when nothing is left of it.
    val slid: Dp
    val target = if (loops) { slid = if (s.pos > 0) 1.dp else 0.dp; EDGE } else {
        val step = tileW + 12.dp
        val needed = step * s.pos
        val total = EDGE * 2 + tileW * count + 12.dp * (count - 1).coerceAtLeast(0) + (rw - tileW)
        val maxScroll = (total - s.viewport).coerceAtLeast(0.dp)
        slid = needed.coerceIn(0.dp, maxScroll)
        EDGE + needed - slid
    }
    // The fade left of the ring only where a tile has slid out there; at the start of a row it would darken
    // the empty space, a dark bar where no tile is.
    val fade by androidx.compose.animation.core.animateFloatAsState(if (slid > 0.dp) 1f else 0f, tween(RING_MOVE_MS), label = "fade")
    val x by androidx.compose.animation.core.animateDpAsState(target,
        tween(RING_MOVE_MS, easing = androidx.compose.animation.core.FastOutSlowInEasing), label = "ring")
    val alpha by androidx.compose.animation.core.animateFloatAsState(if (s.focused) 1f else 0f, tween(120), label = "ringAlpha")
    val tint = LocalPageTint.current
    Box(Modifier.fillMaxWidth().onSizeChanged { s.viewport = with(density) { it.width.toDp() } }
        .onFocusChanged { s.focused = it.hasFocus }
        .focusProperties { enter = { if (s.enterHeld > 0) s.enter else FocusRequester.Default } }
        .drawWithContent {
            drawContent()
            if (framed && fade > 0f) {
                // The tile that slid out to the left of the ring: its outer edge fades into the page, the part
                // next to the ring stays visible.
                val end = (EDGE - 8.dp).toPx()
                val c = tint.value
                // Only as tall as the tiles: above and below them the glow of the ring may show.
                drawRect(Brush.horizontalGradient(0f to c.copy(alpha = 0.9f * fade), 1f to c.copy(alpha = 0f), startX = 0f, endX = end),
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
                if (s.focused) { spot.owner = s; spot.radius = CORNER }
                if (spot.owner === s) { spot.alpha = alpha; mine?.let { spot.rect = it } }
            }
            Box(Modifier.offset(x = x + inset, y = top).size(rw - inset, tileH).onGloballyPositioned { c ->
                mine = androidx.compose.ui.geometry.Rect(c.positionInRoot(), c.size.toSize())
                if (spot.owner === s) spot.rect = mine
            })
        } else if (framed && alpha > 0f && LocalLook.current.glow) Box(Modifier.offset(x = x + inset, y = top).size(rw - inset, tileH).drawBehind {
            drawGlow(androidx.compose.ui.geometry.Offset.Zero, size, CORNER.toPx(), GlowTint.color, alpha)
        })
        content(s)
        if (framed && alpha > 0f) {
            val out = RING_GAP + RING_W
            Box(Modifier.offset(x = x + inset - out, y = top - out).size(rw - inset + out * 2, tileH + out * 2).alpha(alpha)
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
    /** The tile [firstFocus] is on, and the row starts at: where you are in a film series. */
    start: Int = 0,
    /** Keeps its two ends however long it is: an order with a first and a last (a film series). */
    ends: Boolean = false,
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
        val loops = !ends && row.style != RowStyle.SERVICES && row.style != RowStyle.TOP &&
            row.cards.size >= if (row.style == RowStyle.WIDE || allWide) 5 else 8
        // The row of new episodes ends in the calendar however short it is: there is no other way in.
        val hasMore = onMore != null && (row.cards.size >= 12 || row.id == CALENDAR_ROW)
        val cycle = row.cards.size + if (hasMore) 1 else 0
        val framed = row.style != RowStyle.SERVICES
        val wide = row.style == RowStyle.WIDE
        val top = row.style == RowStyle.TOP
        // The wide look (Settings, a try-out): in a plain poster row the selected tile turns wide.
        val widen = look.wideFocus && row.style == RowStyle.POSTER
        val tileW = when { wide -> WIDE_W; top -> RANK_W; allWide -> awW; else -> POSTER_W }
        val tileH = when { wide -> WIDE_H; allWide -> awH; else -> POSTER_H }
        RingRow(cycle, loops, tileW, tileH, ROW_PAD_TOP.dp, framed, inset = if (top) RANK_INSET else 0.dp,
            ringW = if (widen) FOCUS_WIDE_W else tileW, start = start) { ring ->
        // The posters of the next tiles are fetched ahead, so a held button does not run past blank tiles
        // whose pictures are only asked for when they come on screen.
        FetchAhead(ring, row, wide, widen || allWide, loops)
        // The poster of a Top 10 tile stops at the ring; its numeral stands left of it.
        WithPivot(if (top) EDGE + RANK_INSET else EDGE) {
            androidx.compose.runtime.key(loops, cycle) {
            LazyRow(
                // Three tiles ahead and two behind are ready before they are needed.
                state = rememberAheadListState(ahead = if (wide) 520.dp else 400.dp, behind = 270.dp, index = start),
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
                    val n = cycle
                    @Composable
                    fun Slot(i: Int, m: Modifier, pos: Int = i) {
                        val entry = m.ringEntry(ring, pos, restore)
                        if (i == row.cards.size) {
                            val w = if (wide) WIDE_W else if (allWide) awW else POSTER_W
                            val end = entry.size(w, if (wide) WIDE_H else if (allWide) awH else POSTER_H).onFocusChanged { if (it.isFocused || it.hasFocus) ring.selW = w }
                            val seen = { ring.pos = pos; onFocus(null) }
                            if (row.id == CALENDAR_ROW) {
                                val faces = remember(row.cards) { fanFaces(row.cards) }
                                FanTile(stringResource(R.string.episode_calendar), row.note, faces.size, CalendarLook, onMore ?: {}, end, seen) { Art(faces[it].poster, faces[it].title, Modifier.fillMaxSize()) }
                            } else EndTile(Sym.ExpandMore, stringResource(R.string.see_all), onMore ?: {}, end, seen, turn = -90f)
                            return
                        }
                        val c = row.cards[i]
                        val id = "${row.id}/${c.key}"
                        val focused = { ring.pos = pos; onFocus(c); onFocusId?.invoke(id); Unit }
                        val hold = onLongClick?.let { f -> { f(c) } }
                        when (row.style) {
                            RowStyle.WIDE -> WideCard(c, { onClick(c) }, entry, onFocus = focused, onLongClick = hold, framed = framed, menuRow = row.id)
                            RowStyle.TOP -> Box(Modifier.size(RANK_W, POSTER_H)) {
                                RankNumeral(i + 1, Modifier.align(Alignment.BottomStart))
                                PosterCard(c, { onClick(c) }, Modifier.align(Alignment.CenterEnd).then(entry), onFocus = focused, framed = framed, onLongClick = hold, menuRow = row.id)
                            }
                            else -> if (allWide) WideArtCard(c, { onClick(c) }, awW, awH, entry, onFocus = focused, badge = showNew, onLongClick = hold, menuRow = row.id)
                                else PosterCard(c, { onClick(c) }, entry, onFocus = focused, badge = showNew, framed = framed, wideOnFocus = widen,
                                    onWidth = if (widen) { w -> ring.selW = w } else null, onLongClick = hold, menuRow = row.id)
                        }
                    }
                    if (loops) {
                        // Endless to the right: the cards repeat; the very first card is the row's only end.
                        items(n * LOOP_ROUNDS, key = { idx -> idx },   // the place itself: no text is put together for every tile on every pass
                            contentType = { idx -> if (idx % n == row.cards.size) "more" else row.style }) { idx ->
                            Slot(idx % n, (if (idx == start && firstFocus != null) Modifier.focusRequester(firstFocus) else Modifier)
                                .then(if (idx == 0) Modifier.railEdge(0, 2) else Modifier), pos = idx)
                        }
                    } else {
                        items(n, key = { i -> if (i == row.cards.size) "more" else row.cards[i].key }, contentType = { i -> if (i == row.cards.size) "more" else row.style }) { i ->
                            Slot(i, (if (i == start && firstFocus != null) Modifier.focusRequester(firstFocus) else Modifier).railEdge(i, n))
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
private fun FetchAhead(ring: RingRowState, row: HomeRow, wide: Boolean, widen: Boolean = false, loops: Boolean = true) {
    val ctx = LocalContext.current
    val prefetch = rememberContainer().prefetch
    val glow = LocalLook.current.glow
    // The wide look: which wide picture each tile of the row has is looked up as soon as the row is there, so
    // it is known long before the ring gets to it.
    if (widen) LaunchedEffect(row.cards) { row.cards.forEach { if (it.keyArt == null) prefetch.needArt(it.key) } }
    val filled = if (widen) prefetch.filled.collectAsState().value else emptyMap()
    if (widen) androidx.compose.runtime.DisposableEffect(ring) { onDispose { WideWarm.release(ring) } }
    LaunchedEffect(ring.pos, ring.focused, filled) {
        if (row.cards.isEmpty()) return@LaunchedEffect
        val n = row.cards.size
        fun cardAt(step: Int): Card {
            val c0 = row.cards[Math.floorMod(ring.pos + step, n)]
            return filled[c0.key]?.let { if (it.poster.isNullOrBlank()) it.copy(poster = c0.poster) else it } ?: c0
        }
        // The wide look: the wide pictures around the ring decoded in memory, so a tile is wide with its
        // picture the moment the ring reaches it. In the rows above and below too, where the ring would land.
        if (widen) {
            val need = ArrayList<String>()
            // Behind the ring too: going back left, those tiles turn wide again.
            for (step in if (ring.focused) -BEHIND..8 else 0..1) {
                val c = cardAt(step)
                if (c.keyArt == null) prefetch.needArt(c.key, soon = true)
                val urls = wideArtUrls(c) ?: continue
                need += urls.first; urls.second?.let { need += it }
            }
            // Held by the row, so they are still there when the ring gets to them (see WideWarm).
            WideWarm.hold(ctx, ring, need)
        }
        if (!ring.focused) return@LaunchedEffect
        // Left of the ring as well as right of it: memory lets go of the tiles you passed a while ago, and
        // going back left they came on screen empty.
        for (step in -BEHIND..AHEAD) {
            if (step == 0) continue
            // A row with ends does not go round: nothing past its first or last tile.
            if (!loops && ring.pos + step !in 0 until n) continue
            val c = cardAt(step)
            // The glow's colour for the tiles either side, so it is there when the ring lands.
            if (glow && step in -2..4) GlowTint.prepare(ctx, if (wide) c.wideImage ?: c.backdrop ?: c.poster else c.poster)
            val url = if (wide) c.wideImage ?: c.backdrop ?: c.poster else c.poster
            Warm.picture(ctx, sized(url, if (wide) "w500" else "w342"))
        }
    }
}

/** How many tiles ahead of the selection a row fetches pictures for. */
private const val AHEAD = 12
/** And how many behind it, for going back left. */
private const val BEHIND = 5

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
    description: String = label, modifier: Modifier = Modifier, dot: Boolean = false, onClick: () -> Unit,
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
                // Something new in here (a new season): a small dot, like an unread mark.
                if (dot) Box(Modifier.size(7.dp).background(Ink.Accent, CircleShape))
            }
            // A short underline under the word marks the page you are on.
            if (selected && !focused) Box(Modifier.align(Alignment.BottomCenter).padding(bottom = 3.dp).width(if (label.isEmpty()) 14.dp else 22.dp).height(3.dp).background(Ink.Accent, PillShape))
        }
    }
}



/**
 * The fades that blend the big picture (in the top-right [width] x [height] share of the screen) into the
 * page: [across] and [down] are laid out over the whole screen, as fractions of it, but only drawn over the
 * picture. Elsewhere they would be the page colour over the page colour: full-screen layers that cost the
 * TV's graphics chip a whole screen of drawing every frame, for nothing.
 */
fun Modifier.pictureFades(width: Float, height: Float, across: Array<Pair<Float, Color>>, down: Array<Pair<Float, Color>>): Modifier = drawWithCache {
    val screenW = size.width / width
    val screenH = size.height / height
    val left = screenW - size.width
    val h = androidx.compose.ui.graphics.Brush.horizontalGradient(*across, startX = -left, endX = size.width)
    val v = androidx.compose.ui.graphics.Brush.verticalGradient(*down, startY = 0f, endY = screenH)
    onDrawBehind { drawRect(h); drawRect(v) }
}


/**
 * The frame of every side panel and pop-up: a card that floats off the edge of the screen, rounded, with a
 * shadow and a faint edge, only as tall as what is in it. [width] wide.
 */
/** How much of the floating panels is tint; the rest is the picture behind them. */
private const val PANEL_ALPHA = 0.74f

fun Modifier.floatingPanel(width: androidx.compose.ui.unit.Dp, /** Over a page full of words, not a picture: nothing shows through. */ solid: Boolean = false): Modifier = this
    .padding(28.dp)
    .width(width)
    // No drop shadow: under see-through glass it would show as a dark smudge.
    .clip(RoundedCornerShape(22.dp))
    .then(if (solid) Modifier.background(Ink.Bg) else Modifier)
    // Tinted glass: the picture shows through, the words stay easy to read. No real blur: the video plays on
    // its own layer (SurfaceView) that a blur cannot reach, and the Chromecast's GPU could not afford it.
    .background(androidx.compose.ui.graphics.Brush.verticalGradient(listOf(Color(0xFF15153C).copy(alpha = PANEL_ALPHA), Color(0xFF0A0A22).copy(alpha = PANEL_ALPHA + 0.08f))))
    // A faint sheen from the top-left corner, as light on glass.
    .background(androidx.compose.ui.graphics.Brush.linearGradient(listOf(Color.White.copy(alpha = 0.09f), Color.Transparent),
        start = androidx.compose.ui.geometry.Offset.Zero, end = androidx.compose.ui.geometry.Offset(900f, 700f)))
    // A bright rim along the top that fades down the sides: the edge of the glass.
    .border(1.dp, androidx.compose.ui.graphics.Brush.verticalGradient(listOf(Color.White.copy(alpha = 0.30f), Color.White.copy(alpha = 0.06f))), RoundedCornerShape(22.dp))
    // The remote stays in the panel: Down past the last line does not land on something behind it.
    .focusProperties { exit = { FocusRequester.Cancel } }.focusGroup()
