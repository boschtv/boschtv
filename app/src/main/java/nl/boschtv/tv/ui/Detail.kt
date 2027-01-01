package nl.boschtv.tv.ui

import androidx.compose.foundation.focusGroup
import androidx.compose.ui.focus.focusProperties
import nl.boschtv.tv.R
import androidx.compose.ui.res.stringResource
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.items
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.layout.width
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import coil.compose.AsyncImage
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import nl.boschtv.tv.core.Genre
import nl.boschtv.tv.core.Service
import nl.boschtv.tv.data.Card
import nl.boschtv.tv.data.HomeRow
import nl.boschtv.tv.data.resumeMs
import nl.boschtv.tv.data.rewatching
import nl.boschtv.tv.data.db.EpisodeEntity
import nl.boschtv.tv.data.db.KIND_MOVIE
import nl.boschtv.tv.data.db.ProgressEntity
import nl.boschtv.tv.data.db.TitleEntity
import nl.boschtv.tv.data.toCard
import nl.boschtv.tv.data.backdrop
import nl.boschtv.tv.player.Playback

/**
 * [focus] lands on the play button. [back] is put on the tile that opened a page over this one (an actor, a
 * film in a row), so Back from that page lands on it again.
 */
@Composable
fun DetailScreen(key: String, nav: Nav, focus: FocusRequester, back: FocusRequester, atEpisode: Boolean = false) {
    val c = rememberContainer()
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val libraryVersion by c.library.version.collectAsState()

    var title by remember(key) { mutableStateOf<TitleEntity?>(null) }
    var loading by remember(key) { mutableStateOf(true) }
    var episodes by remember(key) { mutableStateOf<List<EpisodeEntity>>(emptyList()) }
    var progress by remember(key) { mutableStateOf<Map<String, ProgressEntity>>(emptyMap()) }
    var resume by remember(key) { mutableStateOf<Pair<EpisodeEntity, Long>?>(null) }
    var inList by remember(key) { mutableStateOf(false) }
    var liked by remember(key) { mutableStateOf<Boolean?>(null) }
    var similar by remember(key) { mutableStateOf<List<Card>>(emptyList()) }
    /** The other films of the film series this one is part of, in order of release, under the series' name. */
    var series by remember(key) { mutableStateOf<Pair<String, List<Card>>?>(null) }
    var trailer by remember(key) { mutableStateOf<String?>(null) }
    /** Who is in it: asked of TMDB only when the Cast button is pressed, null until then. */
    var cast by remember(key) { mutableStateOf<List<nl.boschtv.tv.data.Trends.Person>?>(null) }
    /** The Cast button is on: the people show in a row right under the buttons. Off again on every page. */
    var showCast by remember(key) { mutableStateOf(false) }
    val rowsState = androidx.compose.foundation.lazy.rememberLazyListState()
    var season by remember(key) { mutableIntStateOf(-1) }
    /** Every episode seen: the last one. The page opens there, and Play offers to start over. */
    var allSeen by remember(key) { mutableStateOf<nl.boschtv.tv.data.db.EpisodeEntity?>(null) }
    /** The episode and season the row of episodes was last put on, so that scrolling back to the row leaves it where it was. */
    var rowPut by remember(key) { mutableStateOf<Pair<String?, Int>?>(null) }
    /** A season chosen with the remote stays; until then the page follows the episode list as it comes in. */
    var seasonPicked by remember(key) { mutableStateOf(false) }
    /** All seasons as a list, for a series with many of them. */
    var seasonList by remember(key) { mutableStateOf(false) }
    /** The seasons, to tick off without playing them ([WatchedPanel]). */
    var marking by remember(key) { mutableStateOf(false) }
    val markButton = remember { FocusRequester() }
    /** The episode OK was held on: what can be done with it, on the right. */
    var held by remember(key) { mutableStateOf<EpisodeEntity?>(null) }
    var heldMenu by remember(key) { mutableStateOf(false) }
    val heldTile = remember { FocusRequester() }
    val seasonTab = remember { FocusRequester() }
    // The year each season was first shown, where the provider says.
    val seasonYears = remember(episodes) { episodes.filter { it.airedYear > 0 }.groupBy { it.season }.mapValues { (_, l) -> l.minOf { it.airedYear } } }
    /** Episodes added lately (a new season): marked NEW, and the page opens on their season. */
    val fresh = remember(episodes) { nl.boschtv.tv.data.newEpisodes(episodes) }
    val photos by c.episodePhotos.instead.collectAsState()
    val playFocus = focus
    /** What opened the page that is over this one now: "cast/<person>", "series" or "similar". */
    var opened by remember(key) { mutableStateOf<String?>(null) }
    /** The episode being watched, for landing on it when coming back from the player. */
    val episodeFocus = remember { FocusRequester() }
    var inRows by remember(key) { mutableStateOf(false) }
    /** Set once focus has been in the rows: only then does entering the buttons mean "coming up from below". */
    var inRowsBefore by remember(key) { mutableStateOf(false) }
    val focusManager = androidx.compose.ui.platform.LocalFocusManager.current
    var titleLines by remember(key) { mutableIntStateOf(1) }

    var attempt by remember(key) { mutableIntStateOf(0) }
    LaunchedEffect(key, attempt) {
        loading = true
        title = c.catalog.title(key)                    // instant, from the local catalog
        inList = c.library.inList(key); liked = c.library.rating(key)
        episodes = c.catalog.episodes(key)
        if (attempt == 0 && !atEpisode) { delay(80); runCatching { playFocus.requestFocus() } }
        title = c.catalog.detail(key) ?: title          // then plot, cast and a fresh episode list
        // The provider's description is often English only: TMDB may have it in the viewer's language
        // (and the poster, genres and picture), when that was not looked up yet.
        if (c.trends.lookUpOne(key)) {
            title = c.catalog.title(key) ?: title
            // Its page was read while it went by another film's name: read again ([nl.boschtv.tv.data.Trends.lookUpOne]).
            if (title?.detailAt == 0L) title = c.catalog.detail(key) ?: title
        }
        episodes = c.catalog.episodes(key)
        loading = false
        // What each of a film's versions is, so the player's list has their names at once. Not next to a stream.
        title?.takeIf { it.kind == KIND_MOVIE }?.let { t -> launch { c.catalog.askFiles(t, go = { !nl.boschtv.tv.data.Watching.active }) } }
        series = runCatching { c.recommender.filmSeries(key) }.getOrNull()
        title?.let { similar = c.recommender.similar(it.toCard()) }
        trailer = runCatching { c.trends.trailer(key) }.getOrNull()
    }
    LaunchedEffect(key, libraryVersion, episodes.size) {
        progress = c.library.progressOf(key).associateBy { it.contentId }
        resume = c.library.resumePoint(key)
        allSeen = c.library.seenAllOf(key)
        if (!seasonPicked || episodes.none { it.season == season }) {
            // Not watched here yet but a new season is in: open on that, not on season 1. Watching it
            // already: the season of the episode you are at (that is the new one once you are caught up); all of it
            // seen: the last season, not back to the first.
            val newSeason = episodes.filter { it.id in fresh && progress[nl.boschtv.tv.data.db.ContentIds.of(it)] == null }.minOfOrNull { it.season }
            season = (if (progress.isEmpty()) newSeason else null) ?: (allSeen ?: resume?.first)?.season ?: newSeason ?: episodes.firstOrNull()?.season ?: -1
        }
    }

    // Back from the player: on the episode being watched when this page was opened from "Continue watching"
    // (and it is a series), otherwise on the play button.
    val landOnEpisode = atEpisode && episodes.isNotEmpty()
    androidx.lifecycle.compose.LifecycleEventEffect(androidx.lifecycle.Lifecycle.Event.ON_RESUME) {
        held = null   // back from the player: the row may go to the episode you are at now
        if (!landOnEpisode || !runCatching { episodeFocus.requestFocus() }.getOrDefault(false)) runCatching { playFocus.requestFocus() }
    }
    val t = title
    val bg = rememberTint(title?.let { it.backdrop() ?: it.poster }, Ink.Bg)
    val pageTint = remember { mutableStateOf(Ink.Bg) }
    androidx.compose.runtime.SideEffect { pageTint.value = bg }
    // Nothing painted until the title is read (a moment): the page fades in over the one underneath.
    Box(Modifier.fillMaxSize().then(if (t != null) Modifier.background(bg) else Modifier)) {
        if (t == null) return@Box
        val backdrop = t.backdrop() ?: t.poster
        if (backdrop != null) AsyncImage(backdrop, null, contentScale = ContentScale.Crop, alignment = Alignment.TopCenter,
            modifier = Modifier.align(Alignment.TopEnd).fillMaxWidth(0.66f).fillMaxHeight(0.665f).clipToBounds().drift(backdrop))
        Box(Modifier.align(Alignment.TopEnd).fillMaxWidth(0.66f).fillMaxHeight(0.665f).pictureFades(0.66f, 0.665f,
            arrayOf(0f to bg, 0.32f to bg, 0.62f to bg.copy(alpha = 0.35f), 1f to Color.Transparent),
            arrayOf(0.3f to Color.Transparent, 0.66f to bg)))

        // The header never scrolls; only the episodes / "more like this" area underneath does.
        androidx.compose.runtime.CompositionLocalProvider(LocalPageTint provides pageTint) {
        Column(Modifier.fillMaxSize()) {
            // Full header while you are on its buttons; once you move down into seasons and episodes it
            // collapses to the title line so the list gets the room. Going back up expands it again.
            // The full header leaves room for the line that names the focused button.
            val headerHeight by androidx.compose.animation.core.animateDpAsState(
                when { inRows && titleLines > 1 -> 174.dp; inRows -> 134.dp; titleLines > 1 -> 344.dp; else -> 304.dp }, label = "header")
            Box(Modifier.fillMaxWidth().height(headerHeight).clipToBounds()) {
                Column(Modifier.padding(start = EDGE, top = 40.dp).fillMaxWidth(0.52f).wrapContentHeight(Alignment.Top, unbounded = true), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    // A new season or new episodes in that you have not watched: said first, above the title.
                    val unseen = remember(fresh, progress) { fresh.filter { id -> episodes.firstOrNull { it.id == id }?.let { progress[nl.boschtv.tv.data.db.ContentIds.of(it)]?.finished } != true }.toSet() }
                    val news = when {
                        unseen.isEmpty() -> null
                        nl.boschtv.tv.data.newSeason(episodes, fresh) != null -> stringResource(R.string.new_season).uppercase()
                        else -> stringResource(R.string.new_episodes).uppercase()
                    }
                    val eyebrow = (listOfNotNull(news) + listOf(stringResource(if (t.kind == KIND_MOVIE) R.string.kind_movie else R.string.kind_series).uppercase()) + Service.of(t.services).take(2).map { it.label.uppercase() }).joinToString(" · ")
                    Text(eyebrow, style = MaterialTheme.typography.labelSmall, color = Ink.AccentSoft)
                    TitleOrLogo(t.name, t.tLogo, MaterialTheme.typography.displayMedium, Ink.Text, onLines = { titleLines = if (it == 0) 2 else it })
                    val seasons = episodes.map { it.season }.distinct().size
                    MetaLine(listOfNotNull(
                        t.year?.toString(),
                        duration(if (t.kind == KIND_MOVIE) nl.boschtv.tv.data.filmLength(t.durationSecs, t.tRuntime, progress["m:${t.key}"]?.durationMs) else t.durationSecs).ifBlank { null },
                        if (seasons > 0) androidx.compose.ui.res.pluralStringResource(R.plurals.n_seasons, seasons, seasons) else null,
                        t.rating.takeIf { it > 0 }?.let { "★ %.1f".format(AppLanguage.locale, it) },
                        genreLine(t.genres).ifBlank { null },
                    ))
                    Text(t.lPlot ?: t.dPlot ?: t.pPlot ?: if (loading) "" else stringResource(R.string.no_description), style = MaterialTheme.typography.bodyLarge,
                        color = Ink.Soft, maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.height(66.dp))
                    t.actors?.let { Text(stringResource(R.string.with_cast, it), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis) }

                    // The buttons may run wider than the text column above them.
                    // Coming up from the rows below: always the first button (Play / Continue), not the one that
                    // happens to sit above the tile. Moving left and right inside the row is left alone.
                    var buttonsHadFocus by remember { mutableStateOf(false) }
                    Row(Modifier.padding(top = 10.dp).wrapContentWidth(Alignment.Start, unbounded = true)
                        .onFocusChanged { f -> if (f.hasFocus && !buttonsHadFocus && inRowsBefore) runCatching { playFocus.requestFocus() }; buttonsHadFocus = f.hasFocus }
                        .focusGroup(),   // so the row knows when focus is anywhere inside it, not only on its first button
                        horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        if (t.kind == KIND_MOVIE) {
                            val p = progress["m:${t.key}"]?.takeIf { it.resumeMs > 0 }
                            val left = p?.let { (it.durationMs - it.positionMs) / 60_000 }
                            MainButton(if (p != null) stringResource(R.string.continue_left, duration(left!! * 60)) else stringResource(R.string.play), { Playback.title(ctx, t.key) },
                                Modifier.focusRequester(playFocus), icon = Sym.PlayArrow)
                            if (p != null) IconAction(Sym.Replay, stringResource(R.string.from_start), { Playback.title(ctx, t.key, restart = true) })
                            c.catalog.versions(t).drop(1).forEach { v ->
                                MainButton(versionLabel(v.label), { Playback.title(ctx, t.key, streamId = v.streamId, container = v.container) }, primary = false)
                            }
                        } else {
                            val r = resume
                            val label = when {
                                // Nothing came back: the provider did not answer. Offer another try rather than claim there is nothing.
                                r == null -> if (loading || episodes.isNotEmpty()) stringResource(R.string.loading) else stringResource(R.string.play)
                                allSeen != null -> stringResource(R.string.from_start)
                                r.second > 0 -> stringResource(R.string.continue_ep, r.first.season, r.first.number)
                                progress.isNotEmpty() -> stringResource(R.string.next_ep, r.first.season, r.first.number)
                                else -> stringResource(R.string.play_ep, r.first.season, r.first.number)
                            }
                            MainButton(label, { if (r != null) Playback.title(ctx, t.key, episodeId = r.first.id) else if (!loading) attempt++ }, Modifier.focusRequester(playFocus),
                                icon = if (allSeen != null) Sym.Replay else Sym.PlayArrow)
                            // A sharper listing in the same language ("4K"): a choice for the whole series, on or off,
                            // remembered. With it on, Play, every episode below and the next episodes all play from there.
                            // Without a choice, the sharpest this TV shows is on by itself; turning it off sticks.
                            val chosenAll by Playback.Quality.chosen.collectAsState()
                            val pick = when (val stored = chosenAll[t.key]) {
                                Playback.Quality.REGULAR -> null
                                null -> Playback.sharpest(ctx, c.catalog, t)?.streamId
                                else -> stored
                            }
                            c.catalog.versions(t).drop(1).forEach { v ->
                                val on = pick == v.streamId
                                MainButton(versionLabel(v.label), { Playback.Quality.choose(ctx, t.key, if (on) Playback.Quality.REGULAR else v.streamId) },
                                    primary = false, icon = if (on) Sym.Check else null)
                            }
                        }
                        // Only when there is one: from the provider, or TMDB's official trailer.
                        trailer?.let { id ->
                            IconAction(Sym.Movie, stringResource(R.string.trailer), { Playback.trailer(ctx, id, t.name, t.backdrop() ?: t.poster) })
                        }
                        // Who is in it, only when wanted: the row comes under the buttons, pressed again it goes.
                        if (c.trends.knowsCast(key)) IconAction(Sym.Group, stringResource(R.string.cast), {
                            showCast = !showCast
                            // The row goes in above the others: the rows go to the top with it, or it would come in out of sight.
                            if (showCast && cast != null) rowsState.requestScrollToItem(0)
                            else if (showCast) scope.launch {
                                val people = runCatching { c.trends.cast(key) }.getOrDefault(emptyList())
                                rowsState.requestScrollToItem(0); cast = people
                            }
                        }, active = showCast)
                        IconAction(if (inList) Sym.BookmarkAdded else Sym.BookmarkAdd, if (inList) stringResource(R.string.in_my_list) else stringResource(R.string.tab_my_list), { scope.launch { inList = c.library.toggleList(t.key) } })
                        // Seen before, somewhere else: all of it ticked off, or some seasons.
                        if (t.kind != KIND_MOVIE) IconAction(Sym.Check, stringResource(R.string.mark_watched), { marking = true }, Modifier.focusRequester(markButton),
                            active = episodes.isNotEmpty() && episodes.all { progress[nl.boschtv.tv.data.db.ContentIds.of(it)]?.finished == true })
                        IconAction(Sym.ThumbUp, stringResource(R.string.like), { scope.launch { liked = if (liked == true) null else true; c.library.rate(t.key, liked) } }, active = liked == true)
                        IconAction(Sym.ThumbDown, stringResource(R.string.dislike), { scope.launch { liked = if (liked == false) null else false; c.library.rate(t.key, liked) } }, active = liked == false)
                    }
                }
            }
            // The pivot leaves room for the season buttons above the episode that has focus.
            GlowLayer(Modifier.fillMaxSize()) { WithPivot(64.dp) { LazyColumn(Modifier.fillMaxSize().onFocusChanged { if (it.hasFocus) inRowsBefore = true; inRows = it.hasFocus }
                // Up from the top row goes back to the play button (which also expands the header again).
                .onPreviewKeyEvent { e ->
                    if (e.type == KeyEventType.KeyDown && e.key == Key.DirectionUp) {
                        if (!focusManager.moveFocus(FocusDirection.Up)) runCatching { playFocus.requestFocus() }
                        true
                    } else false
                }, state = rowsState, contentPadding = PaddingValues(top = 4.dp, bottom = 260.dp)) {
            // Who is in it, with their photo, when the Cast button is on: OK shows what else the catalog has with
            // them. First, so it shows right under the button; nothing while TMDB is asked, words when it knows no one.
            val people = cast
            if (showCast && people != null) item("cast") {
                if (people.isEmpty()) Text(stringResource(R.string.no_cast), style = MaterialTheme.typography.titleMedium, color = Ink.Soft, modifier = Modifier.padding(start = EDGE, top = 4.dp, bottom = 12.dp))
                else Column(Modifier.padding(top = 6.dp)) {
                    Box(Modifier.height(ROW_TITLE_H.dp).padding(start = EDGE), contentAlignment = Alignment.CenterStart) {
                        Text(stringResource(R.string.cast), style = MaterialTheme.typography.titleLarge.copy(fontSize = ROW_TITLE_SP.sp), color = Ink.Text, maxLines = 1)
                    }
                    WithPivot(EDGE) {
                        LazyRow(contentPadding = PaddingValues(start = EDGE, end = EDGE, top = ROW_PAD_TOP.dp, bottom = ROW_PAD_BOTTOM.dp), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                            items(people.size, key = { people[it].id }) { i ->
                                val p = people[i]
                                Column(Modifier.width(92.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                                    Tile({ opened = "cast/${p.id}"; nav.openBrowse(BrowseArgs(p.name, nl.boschtv.tv.data.TitleQuery(), person = p.id)) },
                                        Modifier.size(76.dp).focusRing(true, 38.dp).railEdge(i, people.size)
                                            .then(if (opened == "cast/${p.id}") Modifier.focusRequester(back) else Modifier), shape = androidx.compose.foundation.shape.RoundedCornerShape(50), scale = 1f, ring = false) {
                                        AsyncImage(p.photo, p.name, contentScale = ContentScale.Crop, alignment = Alignment.TopCenter, modifier = Modifier.fillMaxSize())
                                    }
                                    Text(p.name, style = MaterialTheme.typography.labelLarge, color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 8.dp))
                                    p.role?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = Ink.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                                }
                            }
                        }
                    }
                }
            }
            if (episodes.isNotEmpty()) {
                val seasons = episodes.map { it.season }.distinct().sorted()
                item("seasons") {
                    // Many seasons (South Park has 26): "All seasons" first opens them as a list, and the row goes
                    // round, so Left on the first season reaches the last one.
                    val many = seasons.size > 6
                    val tabs = androidx.compose.foundation.lazy.rememberLazyListState()
                    val firstTab = remember { FocusRequester() }
                    val lastTab = remember { FocusRequester() }
                    val count = seasons.size + if (many) 1 else 0
                    fun around(toEnd: Boolean) = scope.launch {
                        tabs.scrollToItem(if (toEnd) count - 1 else 0); delay(60)
                        runCatching { (if (toEnd) lastTab else firstTab).requestFocus() }
                    }
                    LazyRow(Modifier.padding(top = 4.dp), state = tabs, contentPadding = PaddingValues(horizontal = EDGE - 14.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        if (many) item("all") {
                            NavItem(stringResource(R.string.all_seasons), false, Sym.List, modifier = Modifier.focusRequester(firstTab)
                                .onPreviewKeyEvent { e -> if (e.type == KeyEventType.KeyDown && e.key == Key.DirectionLeft) { around(true); true } else false }) { seasonList = true }
                        }
                        // Tabs, as in the menu bar: a line under the season that is open, white only where the remote is.
                        itemsIndexed(seasons, key = { _, s -> s }) { i, s ->
                            val isNew = episodes.any { it.season == s && it.id in fresh && progress[nl.boschtv.tv.data.db.ContentIds.of(it)]?.finished != true }
                            val first = i == 0 && !many
                            val last = i == seasons.lastIndex
                            val m = Modifier.then(if (first) Modifier.focusRequester(firstTab) else Modifier).then(if (last) Modifier.focusRequester(lastTab) else Modifier)
                                .then(if (s == season) Modifier.focusRequester(seasonTab) else Modifier)
                                .onPreviewKeyEvent { e ->
                                    if (e.type != KeyEventType.KeyDown) return@onPreviewKeyEvent false
                                    when {
                                        first && e.key == Key.DirectionLeft -> { around(true); true }
                                        last && e.key == Key.DirectionRight -> { around(false); true }
                                        else -> false
                                    }
                                }
                            NavItem(seasonLabel(s, seasonYears[s]), s == season, dot = isNew, modifier = m) { season = s; seasonPicked = true }
                        }
                    }
                    // The season chosen in the list: the row shows it, with the remote on it.
                    LaunchedEffect(seasonList) {
                        if (seasonList) return@LaunchedEffect
                        val i = seasons.indexOf(season)
                        if (i < 0 || !seasonPicked) return@LaunchedEffect
                        tabs.scrollToItem((i + if (many) 1 else 0)); delay(60); runCatching { seasonTab.requestFocus() }
                    }
                }
                item("episodes") {
                    val shown = episodes.filter { it.season == season }
                    val current = (allSeen ?: resume?.first)?.id
                    // However the page was opened, the row starts at the episode you are at, not at the first one.
                    val rowState = androidx.compose.foundation.lazy.rememberLazyListState(
                        shown.indexOfFirst { it.id == current }.coerceAtLeast(0))
                    // The same fixed ring as the rows on the home screen: the episodes slide under it.
                    RingRow(shown.size, loops = false, tileW = WIDE_W, tileH = WIDE_H, top = 12.dp) { ring ->
                    LaunchedEffect(current, season) {
                        val put = current to season
                        if (rowPut == put) return@LaunchedEffect
                        // An episode ticked off in its menu: the row does not slide away under the remote.
                        val ticked = held != null && rowPut?.second == season
                        rowPut = put
                        if (ring.focused || ticked) return@LaunchedEffect
                        val i = shown.indexOfFirst { it.id == current }.coerceAtLeast(0)
                        ring.pos = i   // coming down from the buttons lands on it too
                        rowState.scrollToItem(i)
                    }
                    WithPivot(EDGE) {
                        LazyRow(state = rowState, contentPadding = PaddingValues(start = EDGE, end = EDGE, top = 12.dp, bottom = 8.dp),
                            horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            items(shown.size, key = { shown[it].id }) { index ->
                                val e = shown[index]
                                val p = progress[nl.boschtv.tv.data.db.ContentIds.of(e)]
                                val frac = p?.let { if (it.finished && !it.rewatching) 1f else if (it.durationMs > 0) it.positionMs.toFloat() / it.durationMs else 0f }
                                val card = Card(e.id, 1, "${e.number}. ${e.name}", null, null, backdrop, 0.0, 0, 0, 0, 0, 0, e.plot,
                                    progress = frac, label = listOfNotNull(duration(e.durationSecs).ifBlank { null }, if (p?.finished == true) stringResource(R.string.watched) else null).joinToString(" · ").ifBlank { null },
                                    wideImage = nl.boschtv.tv.data.EpisodePhotos.of(e, photos) ?: backdrop)
                                WideCard(card, { Playback.title(ctx, t.key, episodeId = e.id) },
                                    Modifier.ringEntry(ring, index).railEdge(index, shown.size).then(if (e.id == current) Modifier.focusRequester(episodeFocus) else Modifier)
                                        .then(if (e.id == held?.id) Modifier.focusRequester(heldTile) else Modifier),
                                    onFocus = { ring.pos = index }, onLongClick = { held = e; heldMenu = true }, description = e.plot, framed = true, isNew = e.id in fresh && p == null, seen = p?.finished == true,
                                    onMissing = { c.episodePhotos.missing(e) })
                            }
                        }
                    }
                    }
                }
            }
            // The episodes did not come (the provider did not answer): say so in words; Play tries again.
            if (t.kind != KIND_MOVIE && episodes.isEmpty() && !loading) item("failed") {
                Text(stringResource(R.string.episodes_failed), style = MaterialTheme.typography.titleMedium, color = Ink.Soft, modifier = Modifier.padding(start = EDGE, top = 4.dp, bottom = 12.dp))
            }
            series?.let { (name, films) ->
                item("series") {
                    Box(Modifier.padding(top = 6.dp)) {
                        CardRow(HomeRow("series", name, films), onFocus = {}, onClick = { opened = "series"; nav.openTitle(it.key) },
                            restore = if (opened == "series") back else null)
                    }
                }
            }
            if (similar.size >= 5) item("similar") {
                Box(Modifier.padding(top = 6.dp)) {
                    CardRow(HomeRow("similar", stringResource(R.string.more_like_this), similar), onFocus = {}, onClick = { opened = "similar"; nav.openTitle(it.key) },
                        restore = if (opened == "similar") back else null)
                }
            }
            } } }
        }
        }
        held?.takeIf { heldMenu }?.let { e ->
            EpisodeMenu(e, progress[nl.boschtv.tv.data.db.ContentIds.of(e)]?.finished == true, { Playback.title(ctx, t.key, episodeId = e.id) },
                // The panel lets the remote out only once it is gone: then the tile gets it back.
                onDone = { heldMenu = false; scope.launch { delay(60); runCatching { heldTile.requestFocus() } } })
        }
        if (marking) WatchedPanel(key, t.name) { marking = false; scope.launch { delay(60); runCatching { markButton.requestFocus() } } }
        if (seasonList) {
            val seasons = episodes.map { it.season }.distinct().sorted()
            val first = remember { FocusRequester() }
            val last = remember { FocusRequester() }
            val top = remember { FocusRequester() }
            SidePanel(androidx.compose.ui.res.pluralStringResource(R.plurals.n_seasons, seasons.size, seasons.size), { seasonList = false }, first = first, icon = Sym.List,
                startAt = seasons.indexOf(season).coerceAtLeast(0), top = top, last = last) {
                itemsIndexed(seasons) { i, s ->
                    val n = episodes.count { it.season == s }
                    // The open season takes the focus; Up on the first goes to the last and back round.
                    ChoiceRow(stringResource(R.string.season_n, s), s == season, { season = s; seasonPicked = true; seasonList = false },
                        Modifier.then(if (s == season) Modifier.focusRequester(first) else Modifier).then(if (i == seasons.lastIndex) Modifier.focusRequester(last) else Modifier)
                            .then(if (i == 0) Modifier.focusRequester(top) else Modifier),
                        detail = listOfNotNull(seasonYears[s]?.toString(), androidx.compose.ui.res.pluralStringResource(R.plurals.n_episodes, n, n)).joinToString(" · "))
                }
            }
        }
    }
}

/** Holding OK on an episode: play it, or set its checkmark by hand. The tile gets the remote back. */
@Composable
private fun EpisodeMenu(e: EpisodeEntity, watched: Boolean, onPlay: () -> Unit, onDone: () -> Unit) {
    val c = rememberContainer()
    val first = remember { FocusRequester() }
    SidePanel("${e.number}. ${e.name}", onDone, subtitle = stringResource(R.string.season_n, e.season), first = first, header = {
        PictureHeader("${e.number}. ${e.name}", listOfNotNull(stringResource(R.string.season_n, e.season), e.durationSecs.takeIf { it > 0 }?.let(::duration)).joinToString(" · "),
            picture = e.image?.let { url -> { AsyncImage(url, null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize()) } })
    }) {
        item("buttons") {
            PanelButtons(listOf(
                PanelButton(Texts.get(R.string.play), Sym.PlayArrow) { onDone(); onPlay() },
                PanelButton(Texts.get(if (watched) R.string.mark_not_watched else R.string.mark_watched), if (watched) Sym.Replay else Sym.Check) {
                    c.scope.launch { if (watched) c.library.markNotWatched(e) else c.library.markWatched(e) }
                    onDone()
                },
            ), first)
        }
    }
}

/** "Season 5 · 2001", or "Season 5" when the year is not known. */
@Composable
private fun seasonLabel(season: Int, year: Int?): String =
    stringResource(R.string.season_n, season) + (year?.let { " · $it" } ?: "")
