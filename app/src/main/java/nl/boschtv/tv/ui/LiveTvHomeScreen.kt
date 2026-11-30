package nl.boschtv.tv.ui

import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.DateRange
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Icon
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import kotlinx.coroutines.launch
import nl.boschtv.tv.R
import nl.boschtv.tv.data.*
import nl.boschtv.tv.data.db.ChannelEntity
import nl.boschtv.tv.player.Playback

private data class LiveHomeRail(
    val id: String,
    val title: Int,
    val channels: List<ChannelEntity> = emptyList(),
    val events: List<LiveHighlight> = emptyList(),
    val actionIds: Set<String> = emptySet(),
) {
    fun contains(key: String?): Boolean = key != null && when (id) {
        "guide" -> key.startsWith("guide/") && key.substringAfter('/') in actionIds
        else -> channels.any { key == "$id/${it.id}" } || events.any { key == "$id/${it.id}" }
    }
}

/** The television home has its own channels, guide and programme discovery, independent of VOD. */
@Composable
fun LiveTvHomeScreen(focus: FocusRequester, active: Boolean = true, onDeep: (Boolean) -> Unit = {}) {
    val c = rememberContainer()
    val state = rememberLiveHome(active)
    val scope = rememberCoroutineScope()
    val first = remember { FocusRequester() }
    val restore = remember { FocusRequester() }
    val listState = rememberAheadListState(ahead = 260.dp, behind = 260.dp)
    val channel = remember(state) { mutableStateOf<ChannelEntity?>(null) }
    val event = remember(state) { mutableStateOf<LiveHighlight?>(null) }
    val lastId = remember(state) { arrayOfNulls<String>(1) }
    var lastRow by remember(state) { mutableStateOf<String?>(null) }
    var pendingRemoval by remember(state) { mutableStateOf<Long?>(null) }
    var rowsFocused by remember(state) { mutableStateOf(false) }
    val rowFocus = remember(state) { mutableMapOf<String, FocusRequester>() }
    val rails = remember(state.continuations, state.favorites, state.dutch, state.sports, state.recent,
        state.now, state.topNow, state.upcoming, state.genres, state.sportSchedules, state.sportProgrammes, state.clockMs) {
        val football = state.sportSchedules[LiveSportTopic.FOOTBALL]
        val formulaOne = state.sportSchedules[LiveSportTopic.FORMULA_ONE]
        val scheduledSports = (football?.upcoming.orEmpty() + formulaOne?.upcoming.orEmpty())
            .mapTo(HashSet()) { it.channel.id to it.programme.stop }
        val upcoming = (state.upcoming + state.genres.flatMap { it.events })
            .filter { it.programme.start > state.clockMs && (it.channel.id to it.programme.stop) !in scheduledSports }
            .distinctBy { it.id }.sortedBy { it.programme.start }.take(24)
        val currentIds = state.continuations.mapTo(HashSet()) { it.channel.id }
        val favoriteIds = state.favorites.mapTo(HashSet()) { it.id }
        val history = state.recent.filter { it.id !in currentIds && it.id !in favoriteIds }
        buildList {
            if (state.continuations.isNotEmpty()) add(LiveHomeRail("continue", R.string.live_continue,
                channels = state.continuations.sortedByDescending { it.watchedAt }.take(8).map { it.channel }))
            if (state.favorites.isNotEmpty()) add(LiveHomeRail("favorites", R.string.live_favorite_channels, channels = state.favorites))
            add(LiveHomeRail("guide", R.string.tv_guide, actionIds = buildSet {
                addAll(listOf("all", "dutch", "yours"))
                if (!football?.live.isNullOrEmpty() || !football?.upcoming.isNullOrEmpty()) add("football")
                if (!formulaOne?.live.isNullOrEmpty() || !formulaOne?.upcoming.isNullOrEmpty()) add("f1")
                if (state.sports.isNotEmpty()) add("sports")
            }))
            if (!football?.live.isNullOrEmpty()) add(LiveHomeRail("football", R.string.live_football_now, events = football!!.live))
            if (!formulaOne?.live.isNullOrEmpty()) add(LiveHomeRail("f1", R.string.live_f1_now, events = formulaOne!!.live))
            if (state.dutch.isNotEmpty()) add(LiveHomeRail("dutch", R.string.live_dutch, channels = state.dutch))
            if (state.topNow.isNotEmpty()) add(LiveHomeRail("recommended", R.string.live_recommended, events = state.topNow))
            if (state.sports.isNotEmpty()) add(LiveHomeRail("sports", R.string.live_sports_channels, channels = state.sports))
            if (state.sportProgrammes.isNotEmpty()) add(LiveHomeRail("sports-programmes", R.string.live_sports_programmes, events = state.sportProgrammes))
            state.genres.forEach { row ->
                val current = row.events.filter { it.programme.start <= state.clockMs && it.programme.stop > state.clockMs }.take(24)
                if (current.isNotEmpty()) add(LiveHomeRail("genre-${row.genre}", row.genre.label(), events = current))
            }
            if (!football?.upcoming.isNullOrEmpty()) add(LiveHomeRail("football-upcoming", R.string.live_football_upcoming, events = football!!.upcoming))
            if (!formulaOne?.upcoming.isNullOrEmpty()) add(LiveHomeRail("f1-upcoming", R.string.live_f1_upcoming, events = formulaOne!!.upcoming))
            if (upcoming.isNotEmpty()) add(LiveHomeRail("upcoming", R.string.live_upcoming, events = upcoming))
            if (history.isNotEmpty()) add(LiveHomeRail("history", R.string.live_history, channels = history))
        }
    }
    val deep by remember { derivedStateOf { listState.firstVisibleItemIndex > 0 } }
    val share by animateFloatAsState(if (deep) .585f else .485f, tween(250), label = "liveRows")
    LaunchedEffect(deep) { onDeep(deep) }
    DisposableEffect(Unit) { onDispose { onDeep(false) } }
    BackHandler(enabled = active && deep) {
        scope.launch { listState.scrollToItem(0); withFrameNanos { }; runCatching { first.requestFocus() } }
    }
    LaunchedEffect(state.loaded, state) {
        if (state.loaded && active) {
            listState.scrollToItem(0)
            withFrameNanos { }
            runCatching { first.requestFocus() }
        }
    }
    // Removal is owned by the screen, so deleting the last continuation cannot cancel the database
    // write or strand focus when its row leaves composition. Expiry follows the same path.
    // Capture ownership before a removed focused node disappears during layout. A refresh while
    // focus is in the navigation bar must never pull the remote back into the rows.
    val rowsHadFocus = remember(rails, pendingRemoval) { rowsFocused }
    LaunchedEffect(rails, pendingRemoval) {
        val old = lastId[0]
        val removed = pendingRemoval
        val gone = old != null && rails.none { it.contains(old) }
        val removalFinished = removed != null && state.recent.none { it.id == removed }
        if (gone || removalFinished) {
            lastId[0] = null
            lastRow = null
            channel.value = null
            event.value = null
            if (active && rowsHadFocus) {
                listState.scrollToItem(0)
                withFrameNanos { }
                runCatching { first.requestFocus() }
            }
            if (removalFinished) pendingRemoval = null
        }
    }
    val pageTint = remember { mutableStateOf(Ink.Bg) }
    BoxWithConstraints(Modifier.fillMaxSize()) {
        LiveScreenHero(state, channel, event, active, deep)
        val restingHeight = maxHeight * .485f
        Box(Modifier.align(Alignment.BottomStart).fillMaxWidth().fillMaxHeight(share)) {
            CompositionLocalProvider(LocalPageTint provides pageTint) {
                when {
                    !state.loaded -> Unit
                    !state.hasChannels -> Text(stringResource(R.string.no_channels), color = Ink.Soft,
                        modifier = Modifier.padding(EDGE), style = MaterialTheme.typography.titleLarge)
                    else -> WithPivot((ROW_TITLE_H + ROW_PAD_TOP).dp) {
                        LazyColumn(state = listState,
                            modifier = Modifier.fillMaxSize().focusRequester(focus)
                                .onFocusChanged { rowsFocused = it.hasFocus }
                                .focusProperties { enter = { if (rails.any { it.contains(lastId[0]) }) restore else first } }.focusGroup(),
                            contentPadding = PaddingValues(bottom = restingHeight - 60.dp)) {
                            itemsIndexed(rails, key = { _, rail -> rail.id }) { index, rail ->
                                val rowFirst = rowFocus.getOrPut(rail.id) { FocusRequester() }
                                val rowRestore = if (lastRow == rail.id) restore else null
                                // The row-level requester also works when jumping to a later rail.
                                Box(Modifier.focusRequester(rowFirst).focusGroup()) {
                                    when {
                                        rail.id == "guide" -> LiveGuideShortcuts(
                                            availableRows = rails.mapTo(HashSet()) { it.id },
                                            first = if (index == 0) first else null, restore = rowRestore,
                                            onFocus = { id -> lastRow = rail.id; lastId[0] = "guide/$id"; event.value = null; channel.value = null },
                                            onJump = { id ->
                                                val target = rails.indexOfFirst { it.id == id }
                                                if (target >= 0) scope.launch {
                                                    listState.scrollToItem(target)
                                                    withFrameNanos { }
                                                    runCatching { rowFocus[id]?.requestFocus() }
                                                }
                                                target >= 0
                                            })
                                        rail.channels.isNotEmpty() -> LiveChannelRow(state, rail.channels, rail.title,
                                            onFocus = { channel.value = it; event.value = null },
                                            first = if (index == 0) first else null, restore = rowRestore,
                                            onFocusId = { lastRow = rail.id; lastId[0] = "${rail.id}/$it" },
                                            onLongClick = if (rail.id == "continue" || rail.id == "history") ({ item ->
                                                pendingRemoval = item.id
                                                scope.launch { c.library.removeRecentChannel(item) }
                                            }) else null)
                                        else -> LiveEventRow(rail.title, rail.events, state,
                                            onFocus = { event.value = it; channel.value = null },
                                            first = if (index == 0) first else null, restore = rowRestore,
                                            onFocusId = { lastRow = rail.id; lastId[0] = "${rail.id}/$it" })
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

/** Read horizontal selection here; moving between cards does not rebuild every Home rail. */
@Composable
private fun LiveScreenHero(state: LiveHomeState, channel: State<ChannelEntity?>, event: State<LiveHighlight?>, active: Boolean, deep: Boolean) {
    val selected = event.value
    val refreshed = selected?.let { previous ->
        val latest = sequenceOf(state.now, state.upcoming, state.topNow, state.sportProgrammes).flatMap { it.asSequence() }
            .firstOrNull { it.id == previous.id }
            ?: state.sportSchedules.values.asSequence().flatMap { (it.live + it.upcoming).asSequence() }.firstOrNull { it.id == previous.id }
            ?: state.genres.asSequence().flatMap { it.events.asSequence() }.firstOrNull { it.id == previous.id }
            ?: previous
        val programme = state.programmes[latest.channel.id]?.firstOrNull { it.start == latest.programme.start } ?: latest.programme
        latest.copy(programme = programme).takeIf { it.programme.stop > state.clockMs }
    }
    LiveHomeHero(state, channel.value ?: selected?.channel ?: state.continuations.firstOrNull()?.channel ?: state.favorites.firstOrNull()
        ?: state.dutch.firstOrNull() ?: state.sports.firstOrNull(), refreshed, active, deep)
}

private data class GuideShortcut(val id: String, val title: Int, val filter: String? = null, val target: String? = null, val upcoming: Boolean = false)

@Composable
private fun LiveGuideShortcuts(availableRows: Set<String>, first: FocusRequester?, restore: FocusRequester?, onFocus: (String) -> Unit, onJump: (String) -> Boolean) {
    val context = LocalContext.current
    val guideShortcuts = remember(availableRows) {
        buildList {
            add(GuideShortcut("all", R.string.tv_guide))
            if ("football" in availableRows) add(GuideShortcut("football", R.string.live_football_now, target = "football"))
            else if ("football-upcoming" in availableRows) add(GuideShortcut("football", R.string.live_football_upcoming, target = "football-upcoming", upcoming = true))
            if ("f1" in availableRows) add(GuideShortcut("f1", R.string.live_f1_now, target = "f1"))
            else if ("f1-upcoming" in availableRows) add(GuideShortcut("f1", R.string.live_f1_upcoming, target = "f1-upcoming", upcoming = true))
            if ("sports" in availableRows) add(GuideShortcut("sports", R.string.live_sports_channels, target = "sports"))
            add(GuideShortcut("dutch", R.string.live_dutch, filter = "dutch"))
            add(GuideShortcut("yours", R.string.live_your_channels, filter = "yours"))
        }
    }
    Column(Modifier.fillMaxWidth()) {
        LiveRowTitle(R.string.tv_guide)
        RingRow(guideShortcuts.size, false, WIDE_W, 84.dp, ROW_PAD_TOP.dp) { ring ->
            WithPivot(EDGE) {
                LazyRow(state = rememberAheadListState(ahead = 520.dp, behind = 280.dp),
                    contentPadding = PaddingValues(start = EDGE, end = EDGE, top = ROW_PAD_TOP.dp, bottom = ROW_PAD_BOTTOM.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    itemsIndexed(guideShortcuts, key = { _, item -> item.id }) { index, item ->
                        Tile(onClick = {
                            if (item.target != null) onJump(item.target)
                            else Playback.live(context, guide = true, guideFilter = item.filter)
                        }, modifier = (if (index == 0 && first != null) Modifier.focusRequester(first) else Modifier)
                            .ringEntry(ring, index, restore).railEdge(index, guideShortcuts.size).width(WIDE_W).height(84.dp),
                            onFocus = { ring.pos = index; onFocus(item.id) }, scale = 1f, ring = false) {
                            Row(Modifier.fillMaxSize().background(Ink.Accent.copy(alpha = .18f)).padding(14.dp),
                                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                Icon(Icons.Rounded.DateRange, null, Modifier.size(30.dp), tint = Ink.AccentSoft)
                                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Text(stringResource(item.title), color = Ink.Text, style = MaterialTheme.typography.titleMedium, maxLines = 1)
                                    Text(stringResource(when {
                                        item.target == null -> R.string.live_guide_hint
                                        item.upcoming -> R.string.live_remind
                                        else -> R.string.live_watch_now
                                    }),
                                        color = Ink.Soft, style = MaterialTheme.typography.labelSmall, maxLines = 1)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

private fun LiveProgrammeGenre.label(): Int = when (this) {
    LiveProgrammeGenre.ACTION_MOVIES -> R.string.live_action_movies
    LiveProgrammeGenre.COMEDY_MOVIES -> R.string.live_comedy_movies
    LiveProgrammeGenre.DRAMA_MOVIES -> R.string.live_drama_movies
    LiveProgrammeGenre.MOVIES -> R.string.live_movies_on_tv
    LiveProgrammeGenre.DOCUMENTARIES -> R.string.live_documentary
    LiveProgrammeGenre.KIDS -> R.string.live_kids
    LiveProgrammeGenre.NEWS -> R.string.live_news
    LiveProgrammeGenre.REALITY -> R.string.live_reality
}
