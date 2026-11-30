package nl.boschtv.tv.ui

import nl.boschtv.tv.R
import androidx.compose.ui.res.stringResource
import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.rounded.Search
import nl.boschtv.tv.data.db.KIND_SERIES
import nl.boschtv.tv.data.db.KIND_MOVIE
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.runtime.Composable
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clipToBounds
import coil.imageLoader
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.foundation.focusGroup
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import coil.compose.AsyncImage
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import nl.boschtv.tv.core.Genre
import nl.boschtv.tv.core.Service
import nl.boschtv.tv.data.Card
import nl.boschtv.tv.data.HomeRow
import nl.boschtv.tv.data.TitleQuery
import nl.boschtv.tv.data.kindLabel

@Immutable
data class BrowseArgs(val title: String, val query: TitleQuery, val filters: Boolean = false, /** TMDB's number of an actor: the page shows what the catalog has with them. */ val person: Long? = null)

class Nav(
    val openTitle: (String) -> Unit,
    val resumeTitle: (String) -> Unit,
    val openBrowse: (BrowseArgs) -> Unit,
    val openService: (Service) -> Unit,
    val openLive: (Long?) -> Unit,
)

/** Full-bleed artwork plus the essentials of whatever tile has focus. Purely local data: instant. */
@Composable
fun Hero(tile: Card?, modifier: Modifier = Modifier, preview: Boolean = false, showService: Boolean = true, compact: Boolean = false, textShown: Boolean = true, tintOut: androidx.compose.runtime.MutableState<Color>? = null) {
    // Compact (further down the rows, menu bar out of the way): everything moves up into the bar's place and
    // the picture fades out a little sooner, so the rows can come up without running into the text.
    val fadeEnd by androidx.compose.animation.core.animateFloatAsState(if (compact) 0.52f else 0.665f, tween(250), label = "fade")
    val top by androidx.compose.animation.core.animateDpAsState(if (compact) 26.dp else 84.dp, tween(250), label = "top")
    // Text follows focus immediately; the big image waits a beat so fast scrolling stays smooth.
    // What was fetched for this tile after its row was built (description, picture, genres): see Prefetch.
    val filled by rememberContainer().prefetch.filled.collectAsState()
    val card = tile?.let { base -> filled[base.key]?.let { f ->
        base.copy(plot = f.plot ?: base.plot, backdrop = f.backdrop ?: base.backdrop, genres = base.genres or f.genres, logo = f.logo ?: base.logo)
    } ?: base }
    var shown by remember { mutableStateOf(card) }
    LaunchedEffect(card?.key) { if (shown != null) delay(280); shown = card }
    // The same tile, completed while it is on screen (picture, logo, description): in without waiting again.
    LaunchedEffect(card) { if (shown?.key == card?.key) shown = card }

    // The whole screen takes on the colour of the picture, kept dark (see rememberTint).
    val bg = rememberTint(shown?.backdrop ?: shown?.poster, Ink.Bg)
    androidx.compose.runtime.SideEffect { tintOut?.value = bg }
    Box(modifier.fillMaxSize().background(bg)) {
        Crossfade(shown?.backdrop ?: shown?.poster, animationSpec = tween(350), label = "backdrop",
            modifier = Modifier.align(Alignment.TopEnd).fillMaxWidth(0.66f).fillMaxHeight(0.665f).clipToBounds()) { url ->
            if (url != null) AsyncImage(url, null, contentScale = ContentScale.Crop, alignment = Alignment.TopCenter, modifier = Modifier.fillMaxSize().drift(url))
        }
        val previews by rememberContainer().prefs.previews.collectAsState(true to true)
        if (preview && previews.first) Preview(card, previews.second, Modifier.align(Alignment.TopEnd).fillMaxWidth(0.66f).fillMaxHeight(0.665f))
        Box(Modifier.fillMaxSize().background(Brush.horizontalGradient(0f to bg, 0.34f to bg, 0.62f to bg.copy(alpha = 0.35f), 1f to Color.Transparent)))
        Box(Modifier.fillMaxSize().background(Brush.verticalGradient(0f to bg.copy(alpha = 0.55f), fadeEnd * 0.26f to Color.Transparent, fadeEnd * 0.65f to Color.Transparent, fadeEnd to bg)))

        // While you move along a row the text fades out, and the title you stop on fades in with its
        // picture: never the previous title next to the new tile.
        // A page opening on top (a title's own page) takes the text away at once: only the picture carries over.
        val visible = card?.key == shown?.key && textShown
        val textAlpha by androidx.compose.animation.core.animateFloatAsState(if (visible) 1f else 0f,
            tween(if (visible) 220 else 120), label = "heroText")
        val card = shown
        if (card != null) Column(Modifier.alpha(textAlpha).padding(start = EDGE, top = top).fillMaxWidth(0.5f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            val eyebrow = buildList {
                if (card.isNew) add(Texts.get(R.string.label_new))
                val inCinema = card.flags and nl.boschtv.tv.core.Flags.CINEMA != 0 && (card.year ?: 0) >= java.time.Year.now().value - 1
                if (inCinema) add(Texts.get(R.string.label_cinema)) else if (showService) Service.of(card.services).firstOrNull()?.let { add(it.label.uppercase()) }
                add(if (card.key.startsWith("__live")) Texts.get(R.string.live_home).uppercase() else card.kindLabel.uppercase())
            }.joinToString(" · ")
            Text(eyebrow, style = MaterialTheme.typography.labelSmall, color = Ink.AccentSoft)
            // A title that needs two lines leaves room for less description, so nothing runs into the rows below.
            var titleLines by remember(card.key) { mutableStateOf(1) }
            TitleOrLogo(card.title, card.logo, MaterialTheme.typography.displayMedium, Ink.Text, onLines = { titleLines = it })
            MetaLine(listOfNotNull(
                card.year?.toString(),
                card.rating.takeIf { it > 0 }?.let { "★ %.1f".format(it) },
                genreLine(card.genres).ifBlank { null },
                card.label,
            ))
            card.plot?.let {
                Text(it, style = MaterialTheme.typography.bodyLarge, color = Ink.Soft, maxLines = when { titleLines == 0 -> if (compact) 1 else 2; titleLines > 1 -> 1; compact -> 2; else -> 3 }, overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 2.dp))
            }
        }
    }
}

@Composable
fun HomeScreen(kind: Int?, service: Service?, nav: Nav, focus: FocusRequester, kids: Boolean = false, active: Boolean = true, onDeep: (Boolean) -> Unit = {}) {
    val c = rememberContainer()
    val ctx = androidx.compose.ui.platform.LocalContext.current
    val scope = rememberCoroutineScope()
    val catalogVersion by c.sync.version.collectAsState()
    val libraryVersion by c.library.version.collectAsState()
    val profileId = c.profiles.active.collectAsState().value?.id
    val liveHome = if (kind == null && service == null && !kids) rememberLiveHome(active) else null
    var homeSignals by remember(profileId) { mutableStateOf<nl.boschtv.tv.data.HomeSignals?>(null) }
    val homeDay = remember(profileId) { java.time.LocalDate.now(java.time.ZoneId.of("Europe/Amsterdam")).toEpochDay() }
    LaunchedEffect(profileId) { homeSignals = c.library.homeSignals() }
    val homeOrder by c.prefs.homeOrder.collectAsState("mixed")
    var liveChannel by remember { mutableStateOf<nl.boschtv.tv.data.db.ChannelEntity?>(null) }
    var liveEvent by remember { mutableStateOf<nl.boschtv.tv.data.LiveHighlight?>(null) }
    val liveFirst = remember { FocusRequester() }
    val cacheName = "s${c.subscription}-p$profileId-${kind ?: "all"}-${service?.name ?: "any"}-${if (kids) "kids" else "main"}"
    // A page seen before this session comes up at once with its rows (then refreshed); no logo screen.
    var rows by remember(kind, service) { mutableStateOf(c.homeRows[cacheName]) }
    var fresh by remember(kind, service) { mutableStateOf(false) }
    // Read only where it is shown (FocusedHero): moving along a row does not rebuild this screen or its rows.
    val focused = remember(kind, service) { mutableStateOf<Card?>(null) }
    val first = remember { FocusRequester() }
    // The row below the screen and the one that just left above are kept ready: moving down or back up
    // does not have to build a whole row of tiles at that moment.
    val listState = rememberAheadListState(ahead = 260.dp, behind = 260.dp)
    // Back deep inside the rows returns to the top row first, as the big streaming apps do. Focus goes
    // to the first tile explicitly: the tile that had it scrolls out of view and would take focus along.
    androidx.activity.compose.BackHandler(enabled = active && listState.firstVisibleItemIndex > 0) {
        scope.launch {
            listState.scrollToItem(0)
            delay(60)
            runCatching { first.requestFocus() }
        }
    }
    // Where to land when focus comes back into the rows (from the top bar, a detail page, the player):
    // the tile you were on if it is still there, otherwise the first one.
    val restore = remember { FocusRequester() }
    val continueStart = remember { FocusRequester() }
    var pendingRemoval by remember { mutableStateOf<String?>(null) }
    // The tile itself ("rowId/key") is only looked at when focus comes back or the rows are rebuilt, so it is
    // not state; the row it is in is, and changes only when the remote moves to another row.
    val lastId = remember(kind, service) { arrayOfNulls<String>(1) }
    var lastRow by remember(kind, service) { mutableStateOf<String?>(null) }

    LaunchedEffect(kind, service, catalogVersion, libraryVersion) {
        // The rows as they were last time come up at once; the fresh ones replace them when they are ready.
        val name = "s${c.subscription}-p${c.profiles.id()}-${kind ?: "all"}-${service?.name ?: "any"}-${if (kids) "kids" else "main"}"
        if (rows == null) c.homeCache.load(name)?.takeIf { it.isNotEmpty() }?.let { rows = it }
        val fromCache = !fresh && rows != null
        val built = c.recommender.home(kind, service?.bit ?: 0L, kids)
        val was = lastId[0]
        rows = built
        fresh = true
        c.homeRows[name] = built
        c.homeCache.save(name, built)
        // The tile the remote was on is gone from the fresh rows (or the remote is still on the first tile of
        // the stored rows): onto the first tile of the fresh ones, so it is never lost.
        val gone = was != null && !holds(built, was, liveHome?.continuations.orEmpty())
        if (active && pendingRemoval == null && (gone || fromCache && was == null)) { delay(60); runCatching { first.requestFocus() } }
    }
    LaunchedEffect(homeOrder) {
        listState.scrollToItem(0)
        delay(80)
        if (active) runCatching { first.requestFocus() }
    }
    val loaded = (rows != null || liveHome?.hasChannels == true) && (liveHome == null || liveHome.loaded)
    LaunchedEffect(liveHome?.continuations) {
        val old = lastId[0]
        if (pendingRemoval == null && old?.startsWith("continue/live:") == true &&
            !holds(rows.orEmpty(), old, liveHome?.continuations.orEmpty())) pendingRemoval = old
    }
    LaunchedEffect(pendingRemoval, rows, liveHome?.continuations) {
        val removed = pendingRemoval ?: return@LaunchedEffect
        if (!holds(rows.orEmpty(), removed, liveHome?.continuations.orEmpty())) {
            lastId[0] = null; lastRow = null
            focused.value = null
            androidx.compose.runtime.withFrameNanos { }
            if (active) {
                val hasContinue = rows.orEmpty().any { it.id == "continue" && it.cards.isNotEmpty() } || liveHome?.continuations?.isNotEmpty() == true
                if (hasContinue) runCatching { continueStart.requestFocus() }
                else { listState.scrollToItem(0); androidx.compose.runtime.withFrameNanos { }; runCatching { first.requestFocus() } }
            }
            pendingRemoval = null
        }
    }
    // Past the first row the menu bar steps aside and the title moves up into its place: the rows get that
    // room, so the top of the next one already shows. The picture and its preview stay as large as they
    // were. Up to the first row (or Back) brings the bar back.
    val deep by remember { androidx.compose.runtime.derivedStateOf { listState.firstVisibleItemIndex > 0 } }
    LaunchedEffect(deep) { onDeep(deep) }
    androidx.compose.runtime.DisposableEffect(Unit) { onDispose { onDeep(false) } }
    val liveFocused = focused.value?.key?.startsWith("__live") == true
    val share by androidx.compose.animation.core.animateFloatAsState(if (deep) 0.585f else 0.485f, tween(250), label = "rows")
    LaunchedEffect(loaded, kind, service) {
        if (loaded && active) { listState.scrollToItem(0); delay(60); runCatching { first.requestFocus() } }
    }

    // The page colour, for the rows to fade the tile left of their ring into.
    val pageTint = remember { mutableStateOf(Ink.Bg) }
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val list = (rows ?: if (liveHome?.loaded == true) emptyList() else null)?.let { original ->
            if (liveHome?.continuations?.isNotEmpty() == true && original.none { it.id == "continue" })
                listOf(HomeRow("continue", Texts.get(R.string.continue_watching), emptyList(), nl.boschtv.tv.data.RowStyle.WIDE)) + original
            else original
        }
        if (liveFocused && liveHome != null) LiveHomeHero(liveHome, liveChannel, liveEvent, active, deep)
        else FocusedHero(focused, list?.firstOrNull { it.cards.isNotEmpty() }?.cards?.first(), preview = active && focused.value?.key?.startsWith("__live") != true, showService = service == null, compact = deep, textShown = active, tintOut = pageTint)
        val football = remember(liveHome?.now, liveHome?.upcoming, liveHome?.scores) {
            nl.boschtv.tv.data.liveTopicEvents(liveHome?.let { it.now + it.upcoming }.orEmpty(), liveHome?.scores.orEmpty(), nl.boschtv.tv.data.LiveSportTopic.FOOTBALL, System.currentTimeMillis())
        }
        val formulaOne = remember(liveHome?.now, liveHome?.upcoming, liveHome?.scores) {
            nl.boschtv.tv.data.liveTopicEvents(liveHome?.let { it.now + it.upcoming }.orEmpty(), liveHome?.scores.orEmpty(), nl.boschtv.tv.data.LiveSportTopic.FORMULA_ONE, System.currentTimeMillis())
        }
        val sportIds = (football + formulaOne).mapTo(HashSet()) { it.id }
        val otherLive = liveHome?.now.orEmpty().filterNot { it.id in sportIds }
        val otherUpcoming = liveHome?.upcoming.orEmpty().filterNot { it.id in sportIds }
        val liveKeys = if (liveHome?.hasChannels == true) buildList {
            add("__live-quick")
            if (liveHome.dutch.isNotEmpty()) add("__live-dutch")
            if (liveHome.favorites.isNotEmpty()) add("__live-favorites")
            if (football.isNotEmpty()) add("__live-football")
            if (formulaOne.isNotEmpty()) add("__live-f1")
            if (otherLive.isNotEmpty()) add("__live-now")
            if (otherUpcoming.isNotEmpty()) add("__live-next")
            if (liveHome.highlightsLoaded && liveHome.now.isEmpty() && liveHome.upcoming.isEmpty()) add("__live-empty")
        } else emptyList()
        val order = nl.boschtv.tv.data.orderHomeRows(list.orEmpty(), liveKeys, homeOrder, profileId ?: 0L, homeDay, homeSignals ?: nl.boschtv.tv.data.HomeSignals())
        val railsHeight = maxHeight * 0.485f
        Box(Modifier.align(Alignment.BottomStart).fillMaxWidth().fillMaxHeight(share)) { androidx.compose.runtime.CompositionLocalProvider(LocalPageTint provides pageTint) {
            when {
                list == null || liveHome?.loaded == false -> Unit   // only the local channel list gates initial layout
                list.isEmpty() && liveHome?.hasChannels != true -> Text(stringResource(R.string.nothing_yet),
                    style = MaterialTheme.typography.titleLarge, color = Ink.Muted, modifier = Modifier.padding(EDGE))
                else -> WithPivot((ROW_TITLE_H + ROW_PAD_TOP).dp) {
                    LazyColumn(
                        state = listState,
                        modifier = Modifier.fillMaxSize().focusRequester(focus)
                            .focusProperties { enter = { if (lastRow != null && holds(list, lastId[0], liveHome?.continuations.orEmpty())) restore else first } }.focusGroup(),
                        contentPadding = PaddingValues(bottom = railsHeight - 60.dp),
                    ) {
                        order.forEachIndexed { i, key ->
                            if (key == "continue" && liveHome != null) item(key) {
                                UnifiedContinueRow(list!!.firstOrNull { it.id == "continue" }?.cards.orEmpty(), liveHome.continuations, liveHome, liveHome.vodTimes,
                                    first = if (i == 0) first else null,
                                    onVodFocus = { card -> focused.value = card; lastRow = "continue"; lastId[0] = "continue/${card.key}" },
                                    onLiveFocus = { channel ->
                                        liveChannel = channel; liveEvent = null; lastRow = "continue"; lastId[0] = "continue/live:${channel.id}"
                                        focused.value = Card("__live:continue:${channel.id}", -1, nl.boschtv.tv.data.LiveChannels.name(channel.name), null, null, null, 0.0, 0, 0, 0, 0, 0, null)
                                    },
                                    onVodClick = { nav.resumeTitle(it.key) },
                                    onRemove = { card, channel ->
                                        pendingRemoval = card?.let { "continue/${it.key}" } ?: channel?.let { "continue/live:${it.id}" }
                                        scope.launch {
                                            card?.let { c.library.removeFromContinue(it.key) }
                                            channel?.let { c.library.removeRecentChannel(it) }
                                        }
                                    }, start = continueStart,
                                    restore = if (lastRow == "continue") restore else null)
                            } else if (key.startsWith("__live") && liveHome != null) item(key) {
                                fun focusLive(channel: nl.boschtv.tv.data.db.ChannelEntity? = null, event: nl.boschtv.tv.data.LiveHighlight? = null) {
                                    // The shared focus pivot handles vertical movement. Horizontal focus must not scroll the column.
                                    liveChannel = channel; liveEvent = event
                                    lastId[0] = null; lastRow = null
                                    focused.value = Card("__live:$key:${channel?.id}:${event?.id}", -1, Texts.get(R.string.live_home), null, null, null, 0.0, 0, 0, 0, 0, 0, null)
                                }
                                when (key) {
                                    "__live-quick" -> LiveQuickRow(liveHome, if (i == 0) first else liveFirst) { focusLive() }
                                    "__live-dutch" -> LiveChannelRow(liveHome, liveHome.dutch, R.string.live_dutch) { focusLive(channel = it) }
                                    "__live-favorites" -> LiveChannelRow(liveHome, liveHome.favorites, R.string.live_favorite_channels) { focusLive(channel = it) }
                                    "__live-football" -> LiveEventRow(R.string.live_football_row, football.take(15), liveHome) { focusLive(event = it) }
                                    "__live-f1" -> LiveEventRow(R.string.live_f1_row, formulaOne.take(15), liveHome) { focusLive(event = it) }
                                    "__live-now" -> LiveEventRow(R.string.live_picks, otherLive.take(15), liveHome) { focusLive(event = it) }
                                    "__live-next" -> LiveEventRow(R.string.live_upcoming, otherUpcoming.take(15), liveHome) { focusLive(event = it) }
                                    else -> Text(stringResource(R.string.live_empty_schedule), color = Ink.Soft, modifier = Modifier.padding(horizontal = EDGE, vertical = 16.dp))
                                }
                            } else {
                                val row = list!!.first { it.id == key }
                                item(row.id, contentType = row.style) {
                            CardRow(
                                row = row,
                                onFocus = { card ->
                                    focused.value = card
                                    // Its description and picture, and those of the next few, just before they show.
                                    if (card != null) {
                                        val next = row.cards.dropWhile { it.key != card.key }.take(4)
                                        c.prefetch.want(next.map { it.key })
                                        // Their big picture and logo into the image cache, so they are there when you stop.
                                        next.forEach { n ->
                                            (n.backdrop ?: n.poster)?.let { ctx.imageLoader.enqueue(coil.request.ImageRequest.Builder(ctx).data(it).build()) }
                                            // Asked for the way TitleOrLogo asks, so the copy in memory is the one it uses.
                                            n.logo?.takeIf { it.isNotBlank() }?.let { ctx.imageLoader.enqueue(coil.request.ImageRequest.Builder(ctx).data(sized(it, "original")).allowHardware(false).build()) }
                                        }
                                    }
                                },
                                // "Continue watching" carries on right away; every other tile opens its page.
                                onClick = { if (row.id == "continue") nav.resumeTitle(it.key) else nav.openTitle(it.key) },
                                firstFocus = if (i == 0) first else null,
                                onService = nav.openService,
                                onMore = row.more?.let { q -> { nav.openBrowse(BrowseArgs(row.title, q.copy(limit = 60))) } },
                                onLongClick = if (row.id == "continue") { card -> scope.launch { c.library.removeFromContinue(card.key) }; Unit } else null,
                                restore = if (row.id == lastRow) restore else null, onFocusId = { lastId[0] = it; lastRow = row.id },
                            )
                                }
                            }
                        }
                    }
                }
            }
        } }
        // The logo only while the very first rows of this session are being made; a page switched to later
        // shows its own rows at once (above), or simply comes in when they are ready.
        if (list == null && c.homeRows.isEmpty()) Splash(Modifier.align(Alignment.Center))
    }
}

/** Whether the tile "rowId/key" is (still) in [rows]. */
private fun holds(rows: List<HomeRow>, id: String?, live: List<nl.boschtv.tv.data.LiveContinuation> = emptyList()): Boolean =
    id != null && (live.any { "continue/live:${it.channel.id}" == id } || rows.any { r ->
    id.startsWith(r.id + "/") && (r.cards.any { "${r.id}/${it.key}" == id } || r.services.any { "${r.id}/${it.name}" == id })
})

/** The big area for the tile the remote is on ([fallback] before it has been on any). */
@Composable
private fun FocusedHero(focused: androidx.compose.runtime.State<Card?>, fallback: Card?, preview: Boolean, showService: Boolean, compact: Boolean, textShown: Boolean, tintOut: androidx.compose.runtime.MutableState<Color>) {
    Hero(focused.value ?: fallback, preview = preview, showService = showService, compact = compact, textShown = textShown, tintOut = tintOut)
}

/** Shown for the moment the first rows load: the mark eases in and the wordmark follows. */
@Composable
fun Splash(modifier: Modifier = Modifier) {
    var on by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { on = true }
    val scale by androidx.compose.animation.core.animateFloatAsState(if (on) 1f else 0.6f,
        androidx.compose.animation.core.spring(dampingRatio = 0.55f, stiffness = 180f), label = "scale")
    val alpha by androidx.compose.animation.core.animateFloatAsState(if (on) 1f else 0f, tween(500, delayMillis = 150), label = "alpha")
    Row(modifier, verticalAlignment = Alignment.CenterVertically) {
        androidx.compose.foundation.Image(
            androidx.compose.ui.res.painterResource(nl.boschtv.tv.R.drawable.ic_logo), "boschtv",
            Modifier.width(84.dp).fillMaxHeight(0.16f).graphicsLayer { scaleX = scale; scaleY = scale },
        )
        Text("  boschtv", style = MaterialTheme.typography.displayLarge, color = Ink.Text, modifier = Modifier.graphicsLayer { this.alpha = alpha; translationX = (1f - alpha) * -24f })
    }
}

/**
 * Rest on a title for a moment and it starts playing, muted, where its artwork was. The rows stay
 * exactly where they are. Stops as soon as you move on, open something, or leave the screen.
 */
/** Where a preview of something not yet started begins: past the logos and opening titles. */
private const val INTRO_SKIP_MS = 240_000L

@Composable
private fun Preview(card: Card?, sound: Boolean, modifier: Modifier) {
    val c = rememberContainer()
    val ctx = androidx.compose.ui.platform.LocalContext.current
    var url by remember { mutableStateOf<String?>(null) }
    var startMs by remember { androidx.compose.runtime.mutableLongStateOf(INTRO_SKIP_MS) }
    val lifecycle = androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(card?.key) {
        url = null
        val key = card?.key ?: return@LaunchedEffect
        delay(2500)
        // Something this profile is in the middle of: show where they are, not the first episode.
        // Only the real player saves progress, so watching a preview never moves that spot.
        val resume = runCatching { c.library.progressOf(key).filter { !it.finished }.maxByOrNull { it.updatedAt } }.getOrNull()
        val resumeUrl = resume?.let { runCatching { c.catalog.resumeUrl(it) }.getOrNull() }
        startMs = if (resumeUrl != null && resume.positionMs > 0) (resume.positionMs - 3_000).coerceAtLeast(0) else INTRO_SKIP_MS
        // The screen can be left while the lines above wait (Home button, another app): starting now
        // would play sound behind whatever is on screen, with nothing left to stop it.
        if (!lifecycle.currentState.isAtLeast(androidx.lifecycle.Lifecycle.State.RESUMED)) return@LaunchedEffect
        url = resumeUrl ?: runCatching { c.catalog.previewUrl(key) }.getOrNull()
        delay(30_000)   // a taste, not the whole film: then back to the artwork
        url = null
    }
    // One stream at a time on this kind of line: the preview's connection is closed synchronously the
    // moment the screen is left, before the real player opens its own.
    // The player itself is kept from one preview to the next (making one takes a moment); between previews
    // it is stopped, which closes its connection. It is let go when the previews leave the screen.
    val holder = remember { arrayOfNulls<androidx.media3.exoplayer.ExoPlayer>(1) }
    fun kill() { holder[0]?.release(); holder[0] = null; url = null }
    androidx.lifecycle.compose.LifecycleEventEffect(androidx.lifecycle.Lifecycle.Event.ON_PAUSE) { kill() }
    androidx.compose.runtime.DisposableEffect(Unit) { onDispose { holder[0]?.release(); holder[0] = null } }
    val stream = url ?: return
    var showing by remember(stream) { mutableStateOf(false) }
    val player = remember(stream) {
        (holder[0] ?: nl.boschtv.tv.player.Playback.player(ctx, live = false).apply {
            trackSelectionParameters = trackSelectionParameters.buildUpon().setTrackTypeDisabled(androidx.media3.common.C.TRACK_TYPE_TEXT, true).build()
        }.also { holder[0] = it }).apply {
            volume = if (sound) 0.5f else 0f   // half volume, or silent when switched off in Settings
            setMediaItem(nl.boschtv.tv.player.Playback.item(stream), startMs)
            prepare(); playWhenReady = true
        }
    }
    androidx.compose.runtime.DisposableEffect(stream) {
        val listener = object : androidx.media3.common.Player.Listener {
            override fun onRenderedFirstFrame() { showing = true }
            override fun onPlayerError(error: androidx.media3.common.PlaybackException) { url = null }
        }
        player.addListener(listener)
        onDispose {
            player.removeListener(listener)
            // Stop, not pause: stopping closes the connection, and the line allows only one.
            if (holder[0] === player) { player.stop(); player.clearMediaItems() }
        }
    }
    val alpha by androidx.compose.animation.core.animateFloatAsState(if (showing) 1f else 0f, tween(500), label = "preview")
    // Drawn on a TextureView so its picture can be looked at: many films carry black bars in the picture
    // itself (a wide cinema image inside a 16:9 frame), and those are zoomed out of view like the
    // backdrops fill the area. The picture always fills the area, cropping what falls outside.
    var bars by remember(stream) { mutableStateOf(0f) }
    var videoW by remember(stream) { mutableStateOf(0f) }
    var videoH by remember(stream) { mutableStateOf(0f) }
    val view = remember(stream) { arrayOfNulls<android.view.TextureView>(1) }
    androidx.compose.runtime.DisposableEffect(stream) {
        val sizes = object : androidx.media3.common.Player.Listener {
            override fun onVideoSizeChanged(size: androidx.media3.common.VideoSize) {
                if (size.width > 0 && size.height > 0) { videoW = size.width * size.pixelWidthHeightRatio; videoH = size.height.toFloat() }
            }
        }
        player.addListener(sizes)
        onDispose { player.removeListener(sizes) }
    }
    LaunchedEffect(stream, showing) {
        if (!showing) return@LaunchedEffect
        for (wait in listOf(1_500L, 3_500L, 5_000L)) {
            delay(wait)
            val bmp = view[0]?.getBitmap(96, 54) ?: continue
            letterbox(bmp)?.let { if (it > bars) bars = it }
            bmp.recycle()
        }
    }
    // Fill the area (crop), and past the bars when there are any; again whenever the view or video changes size.
    fun fit(tv: android.view.TextureView) {
        val w = tv.width.toFloat(); val h = tv.height.toFloat()
        if (w <= 0 || h <= 0 || videoW <= 0 || videoH <= 0) return
        val scale = maxOf(w / videoW, h / (videoH * (1 - 2 * bars)))
        tv.setTransform(android.graphics.Matrix().apply { setScale(videoW * scale / w, videoH * scale / h, w / 2, h / 2) })
    }
    val fitNow = remember { arrayOf<(android.view.TextureView) -> Unit>({}) }
    fitNow[0] = ::fit
    androidx.compose.ui.viewinterop.AndroidView(
        factory = { context ->
            android.view.TextureView(context).also { tv ->
                view[0] = tv
                player.setVideoTextureView(tv)
                tv.addOnLayoutChangeListener { v, _, _, _, _, _, _, _, _ -> fitNow[0](v as android.view.TextureView) }
            }
        },
        update = { tv ->
            // The same view can carry on for the next title's preview: it then shows that player.
            if (view[0] !== tv) { view[0] = tv; player.setVideoTextureView(tv) }
            fit(tv)
        },
        modifier = modifier.graphicsLayer { this.alpha = alpha }.clipToBounds(),
    )
}

/**
 * The share of the picture's height taken by black bars at the top (and as much at the bottom), from a
 * small copy of a frame; null when there are none. A dark scene is not taken for bars: they have to be
 * equal at top and bottom, end sharply, and leave a picture with something in it between them.
 */
private fun letterbox(bmp: android.graphics.Bitmap): Float? {
    fun dark(y: Int): Boolean {
        var max = 0
        for (x in 0 until bmp.width step 2) {
            val c = bmp.getPixel(x, y)
            max = maxOf(max, (android.graphics.Color.red(c) + android.graphics.Color.green(c) + android.graphics.Color.blue(c)) / 3)
        }
        return max < 28
    }
    val h = bmp.height
    var top = 0
    while (top < h / 3 && dark(top)) top++
    var bottom = 0
    while (bottom < h / 3 && dark(h - 1 - bottom)) bottom++
    if (top < 3 || bottom < 3 || kotlin.math.abs(top - bottom) > 2) return null
    if (dark(top + 1) || dark(h / 2)) return null   // no sharp edge, or the whole picture is dark
    return (minOf(top, bottom) / h.toFloat()).coerceAtMost(0.2f)
}
