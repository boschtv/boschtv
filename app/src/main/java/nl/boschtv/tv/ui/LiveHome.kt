package nl.boschtv.tv.ui

import android.Manifest
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.runtime.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.DateRange
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.Alignment
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import androidx.tv.material3.*
import androidx.work.WorkManager
import coil.compose.AsyncImage
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import nl.boschtv.tv.R
import nl.boschtv.tv.data.*
import nl.boschtv.tv.data.db.ProgrammeEntity
import nl.boschtv.tv.data.db.ChannelEntity
import nl.boschtv.tv.player.Playback
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

class LiveHomeState {
    var programmes by mutableStateOf<Map<Long, List<ProgrammeEntity>>>(emptyMap())
    fun current(ch: ChannelEntity): ProgrammeEntity? = programmes[ch.id]?.firstOrNull { it.start <= System.currentTimeMillis() && it.stop > System.currentTimeMillis() }
    fun next(ch: ChannelEntity): ProgrammeEntity? = programmes[ch.id]?.firstOrNull { it.start >= (current(ch)?.stop ?: System.currentTimeMillis()) }

    var favoriteIds by mutableStateOf<Set<Long>>(emptySet())
    var continuations by mutableStateOf<List<LiveContinuation>>(emptyList())
    var vodTimes by mutableStateOf<Map<String, Long>>(emptyMap())
    var dutch by mutableStateOf<List<ChannelEntity>>(emptyList())
    var favorites by mutableStateOf<List<ChannelEntity>>(emptyList())
    var recent by mutableStateOf<List<ChannelEntity>>(emptyList())
    var now by mutableStateOf<List<LiveHighlight>>(emptyList())
    var upcoming by mutableStateOf<List<LiveHighlight>>(emptyList())
    var scores by mutableStateOf<List<SportScore>>(emptyList())
    var loaded by mutableStateOf(false)
    var highlightsLoaded by mutableStateOf(false)
    var hasChannels by mutableStateOf(false)
    var profile by mutableStateOf(0L)
}

private data class HomeLiveChannels(
    val all: List<ChannelEntity>,
    val groups: List<nl.boschtv.tv.data.db.ChannelGroupEntity>,
    val recent: List<ChannelEntity>,
    val continuations: List<LiveContinuation>,
    val favorites: List<ChannelEntity>,
    val dutch: List<ChannelEntity>,
    val favoriteIds: Set<Long>,
    val familiarIds: Set<Long>,
    val vodTimes: Map<String, Long>,
)

@Composable
fun rememberLiveHome(active: Boolean): LiveHomeState {
    val c = rememberContainer()
    val owner = LocalLifecycleOwner.current
    val profile by c.profiles.active.collectAsState()
    val state = remember(c.subscription, profile?.id) { LiveHomeState() }
    val version by c.sync.version.collectAsState()
    val libraryVersion by c.library.version.collectAsState()
    val scores = remember { SportsScores() }
    var channels by remember(state) { mutableStateOf<HomeLiveChannels?>(null) }
    // Publish locally available channels first. Neither the complete guide scan nor a sports/API
    // response belongs on Home's initial display path.
    LaunchedEffect(active, state, version, libraryVersion) {
        if (!active) return@LaunchedEffect
        owner.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            val data = withContext(Dispatchers.IO) {
                val all = c.db.channels().all()
                val groups = c.db.channels().groups()
                val recent = c.library.recentChannels(all)
                val favoriteChannels = c.library.favoriteChannels()
                val familiar = (favoriteChannels + recent).map { LiveChannels.key(it) }.toSet()
                val mainStations = listOf("npo1", "npo2", "npo3", "rtl4", "rtl5", "sbs6", "rtl7", "rtl8", "net5", "veronica", "sbs9", "comedycentral")
                val dutch = LiveChannels.grouped(all, groups)[LiveChannels.Category.DUTCH].orEmpty()
                    .sortedWith(compareBy<ChannelEntity> {
                        mainStations.indexOf(LiveChannels.key(it).replace(" ", "")).takeIf { n -> n >= 0 } ?: 100
                    }.thenBy { it.sort }).take(24)
                HomeLiveChannels(all, groups, recent, c.library.recentLiveContinuations(all),
                    LiveChannels.distinct(favoriteChannels), dutch,
                    LiveChannels.homeFavoriteIds(favoriteChannels, recent) + favoriteChannels.map { it.id },
                    all.filter { LiveChannels.key(it) in familiar }.mapTo(HashSet()) { it.id },
                    c.library.continueUpdatedAt())
            }
            state.profile = c.profiles.id()
            state.hasChannels = data.all.isNotEmpty()
            state.recent = data.recent
            state.continuations = data.continuations
            state.vodTimes = data.vodTimes
            state.favorites = data.favorites
            state.favoriteIds = data.favoriteIds
            state.dutch = data.dutch
            channels = data
            state.loaded = true
        }
    }
    // Programme recommendations enrich the visible rows independently, using one channel index.
    LaunchedEffect(active, state, channels, state.scores) {
        val data = channels ?: return@LaunchedEffect
        if (!active) return@LaunchedEffect
        owner.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                val now = System.currentTimeMillis()
                val programmes = withContext(Dispatchers.IO) { c.db.channels().window(now, now + 24 * 3600_000L) }
                val byChannel = withContext(Dispatchers.Default) { programmes.groupBy { it.channelId } }
                val visible = (data.recent + data.dutch + data.favorites + data.continuations.map { it.channel }).distinctBy { it.id }
                state.programmes = visible.associate { ch ->
                    ch.id to byChannel[ch.id].orEmpty().ifEmpty { state.programmes[ch.id].orEmpty().filter { it.stop > now } }
                }
                val highlights = withContext(Dispatchers.Default) {
                    selectHighlights(data.all, programmes, data.familiarIds, now, state.scores, data.groups)
                }
                state.now = highlights.filter { it.programme.start <= now }
                state.upcoming = highlights.filter { it.programme.start > now }
                state.highlightsLoaded = true
                delay(30_000)
            }
        }
    }
    LaunchedEffect(active, state, channels) {
        val data = channels ?: return@LaunchedEffect
        if (active) owner.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            // Two EPG requests can run together (Epg owns the limit). A slow provider must not
            // hold up every following channel, and cached listings stay visible during refresh.
            coroutineScope {
                val requests = Semaphore(2)
                (data.recent.take(4) + data.dutch.take(6) + data.favorites.take(4)).distinctBy { it.id }.forEach { channel ->
                    launch {
                        val listing = requests.withPermit { withTimeoutOrNull(8_000) { c.epg.upcoming(channel, 8) } }
                        if (!listing.isNullOrEmpty()) state.programmes = state.programmes + (channel.id to listing)
                    }
                }
            }
        }
    }
    LaunchedEffect(active, state) {
        if (active) owner.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) { state.scores = scores.load(); delay(30_000) }
        }
    }
    // A channel can cross the 24-hour boundary while Home remains open. Expire the in-memory
    // continuation without rereading the catalogue or waiting for another playback/library event.
    LaunchedEffect(active, state) {
        if (active) owner.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                val now = System.currentTimeMillis()
                val keep = state.continuations.filter { it.watchedAt <= now && it.watchedAt > now - LiveContinuationPolicy.MAX_AGE_MS }
                if (keep.size != state.continuations.size) state.continuations = keep
                val nextExpiry = keep.minOfOrNull { it.watchedAt + LiveContinuationPolicy.MAX_AGE_MS }
                // Check at least once a minute, also covering wall-clock changes and a refreshed list.
                delay(((nextExpiry ?: (now + 60_000L)) - now).coerceIn(1L, 60_000L))
            }
        }
    }
    return state
}

@Composable
fun LiveQuickRow(state: LiveHomeState, first: FocusRequester, onFocus: () -> Unit) {
    val ctx = LocalContext.current
    Column(Modifier.padding(vertical = 8.dp)) {
        Text(stringResource(R.string.live_home), style = MaterialTheme.typography.titleLarge, color = Ink.Text, modifier = Modifier.padding(horizontal = EDGE))
        LazyRow(contentPadding = PaddingValues(horizontal = EDGE, vertical = 12.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            item("guide") {
                Tile(onClick = { Playback.live(ctx, guide = true) }, modifier = Modifier.width(320.dp).height(84.dp).focusRequester(first).onFocusChanged { if (it.isFocused) onFocus() }) {
                    Row(Modifier.fillMaxSize().background(Ink.Accent.copy(alpha = .2f)).padding(16.dp), horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Rounded.DateRange, contentDescription = null, modifier = Modifier.size(32.dp))
                        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(stringResource(R.string.tv_guide), style = MaterialTheme.typography.titleLarge)
                            Text(stringResource(R.string.live_guide_hint), style = MaterialTheme.typography.bodySmall)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ProgrammeProgress(programme: ProgrammeEntity, modifier: Modifier = Modifier) {
    val amount = ((System.currentTimeMillis() - programme.start).toFloat() / (programme.stop - programme.start).coerceAtLeast(1)).coerceIn(0f, 1f)
    Box(modifier.fillMaxWidth().height(3.dp).background(Ink.Muted.copy(alpha = .3f))) {
        Box(Modifier.fillMaxWidth(amount).height(3.dp).background(Ink.Accent))
    }
}

private fun programmeTime(p: ProgrammeEntity): String {
    val f = DateTimeFormatter.ofPattern("HH:mm").withZone(ZoneId.systemDefault())
    return "${f.format(Instant.ofEpochMilli(p.start))} – ${f.format(Instant.ofEpochMilli(p.stop))}"
}

@Composable
fun LiveChannelRow(state: LiveHomeState, channels: List<ChannelEntity>, title: Int, onFocus: (ChannelEntity) -> Unit) {
    val ctx = LocalContext.current
    Column(Modifier.padding(vertical = 8.dp)) {
        Text(stringResource(title), style = MaterialTheme.typography.titleLarge, color = Ink.Text, modifier = Modifier.padding(horizontal = EDGE))
        RingRow(channels.size, false, WIDE_W, WIDE_H, 12.dp) { ring ->
        WithPivot(EDGE) {
        LazyRow(state = rememberAheadListState(ahead = 520.dp, behind = 280.dp), contentPadding = PaddingValues(horizontal = EDGE, vertical = 12.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            itemsIndexed(channels, key = { _, ch -> ch.id }) { index, ch ->
                val programme = state.current(ch)
                LiveProgrammeCard(ch, programme, programme?.title ?: stringResource(R.string.live_no_guide), programme?.let { matchedScore(state.scores, it) }, favorite = ch.id in state.favoriteIds,
                    modifier = Modifier.ringEntry(ring, index).railEdge(index, channels.size),
                    onFocus = { ring.pos = index; onFocus(ch) }, onClick = { Playback.live(ctx, ch.id) })
            }
        }
        }
        }
    }
}

/** Uses the same cinematic background geometry as movie/series heroes. */
@Composable
fun LiveHomeHero(state: LiveHomeState, channel: ChannelEntity?, event: LiveHighlight?, active: Boolean, compact: Boolean) {
    val station = event?.channel ?: channel ?: state.continuations.firstOrNull()?.channel ?: state.dutch.firstOrNull()
    val programme = event?.programme ?: station?.let(state::current)
    val c = rememberContainer()
    LaunchedEffect(station?.id, active) {
        if (active && station != null) {
            val listing = c.epg.upcoming(station, 8)
            if (listing.isNotEmpty()) state.programmes = state.programmes + (station.id to listing)
        }
    }
    val artwork = rememberProgrammeImage(station?.id, programme)
    val previews by rememberContainer().prefs.previews.collectAsState(true to true)
    val playing = station != null && programme?.let { it.start <= System.currentTimeMillis() && it.stop > System.currentTimeMillis() } != false
    val fadeEnd = if (compact) .52f else .665f
    Box(Modifier.fillMaxSize().background(Ink.Bg)) {
        Box(Modifier.align(Alignment.TopEnd).fillMaxWidth(.66f).fillMaxHeight(.665f).clipToBounds(), contentAlignment = Alignment.Center) {
            if (artwork != null) AsyncImage(artwork, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
            else {
                Box(Modifier.fillMaxSize().background(Brush.linearGradient(listOf(Ink.Accent.copy(alpha=.35f), Ink.Bg))))
                if (station != null) AsyncImage(station.logo, null, Modifier.size(160.dp), contentScale = ContentScale.Fit)
            }
            LiveChannelPreview(station, enabled = active && playing && previews.first, modifier = Modifier.fillMaxSize(), artworkKey = if (station != null && programme != null) "${rememberContainer().subscription}:${station.id}:${programme.start}" else null)
        }
        Box(Modifier.fillMaxSize().background(Brush.horizontalGradient(0f to Ink.Bg, .34f to Ink.Bg, .62f to Ink.Bg.copy(alpha=.35f), 1f to Color.Transparent)))
        Box(Modifier.fillMaxSize().background(Brush.verticalGradient(0f to Ink.Bg.copy(alpha=.55f), fadeEnd*.26f to Color.Transparent, fadeEnd*.65f to Color.Transparent, fadeEnd to Ink.Bg)))
        Column(Modifier.padding(start = EDGE, top = if (compact) 26.dp else 84.dp).fillMaxWidth(.52f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(station?.let { stringResource(R.string.live_topic_title, LiveChannels.name(it.name)) } ?: stringResource(R.string.live_home), color = Ink.AccentSoft, style = MaterialTheme.typography.labelLarge)
            Text(event?.let { displayEventTitle(it.programme, state.scores) } ?: programme?.title ?: stringResource(R.string.live_explore), color = Ink.Text, style = MaterialTheme.typography.displayMedium, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(programme?.let(::programmeTime) ?: stringResource(R.string.live_explore_hint), color = Ink.Soft, style = MaterialTheme.typography.bodyLarge, maxLines = 2)
            if (programme != null) {
                if (playing) ProgrammeProgress(programme, Modifier.width(300.dp))
                val next = station?.let(state::next)
                Text(next?.let { stringResource(R.string.live_next_title, it.title) } ?: programme.description.orEmpty(), color = Ink.Soft, maxLines = if (compact) 1 else 2, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodyMedium)
            }
        }
    }
}

@Composable
fun LiveEventRow(title: Int, events: List<LiveHighlight>, state: LiveHomeState, onFocus: (LiveHighlight) -> Unit) {
    val ctx = LocalContext.current
    var pending by remember { mutableStateOf<LiveHighlight?>(null) }
    var permissionDenied by remember { mutableStateOf(false) }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) pending?.let { LiveReminder.set(ctx, state.profile, it) } else permissionDenied = true
        pending = null
    }
    Column(Modifier.padding(vertical = 10.dp)) {
        Text(stringResource(title), color = Ink.Text, style = MaterialTheme.typography.titleLarge, modifier = Modifier.padding(horizontal = EDGE))
        if (permissionDenied) Text(stringResource(R.string.live_reminder_permission), color = Ink.Soft, modifier = Modifier.padding(horizontal = EDGE))
        RingRow(events.size, false, WIDE_W, WIDE_H, 12.dp) { ring ->
        WithPivot(EDGE) {
        LazyRow(state = rememberAheadListState(ahead = 520.dp, behind = 280.dp), contentPadding = PaddingValues(horizontal = EDGE, vertical = 12.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            itemsIndexed(events, key = { _, event -> event.id }) { index, event ->
                val workName = LiveReminder.id(state.profile, event)
                val work by remember(workName) { WorkManager.getInstance(ctx).getWorkInfosForUniqueWorkFlow(workName) }.collectAsState(emptyList())
                val reminder = work.any { !it.state.isFinished }
                val now = System.currentTimeMillis()
                val live = event.programme.start <= now
                val score = matchedScore(state.scores, event.programme)
                LiveProgrammeCard(event.channel, event.programme, displayEventTitle(event.programme, state.scores), score,
                    favorite = event.channel.id in state.favoriteIds, reminder = reminder,
                    modifier = Modifier.ringEntry(ring, index).railEdge(index, events.size),
                    onFocus = { ring.pos = index; onFocus(event) }, onClick = {
                    if (live) Playback.live(ctx, event.channel.id)
                    else if (reminder) WorkManager.getInstance(ctx).cancelUniqueWork(workName)
                    else if (Build.VERSION.SDK_INT >= 33 && androidx.core.content.ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                        pending = event; permission.launch(Manifest.permission.POST_NOTIFICATIONS)
                    } else LiveReminder.set(ctx, state.profile, event)
                })
            }
        }
        }
        }
    }
}
