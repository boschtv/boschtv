package nl.boschtv.tv.player

import nl.boschtv.tv.ui.Texts
import nl.boschtv.tv.R
import nl.boschtv.tv.data.LiveChannels
import androidx.compose.ui.res.stringResource
import android.os.Bundle
import android.os.SystemClock
import android.view.KeyEvent
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.background
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.rememberScrollState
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.DateRange
import androidx.compose.material.icons.rounded.Star
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.material.icons.rounded.Pause
import nl.boschtv.tv.ui.IconAction
import androidx.compose.material.icons.automirrored.rounded.List
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.LiveTv
import androidx.compose.material.icons.rounded.Forward30
import androidx.compose.material.icons.rounded.Replay30
import androidx.compose.material.icons.rounded.Bedtime
import androidx.compose.material.icons.rounded.History
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.lifecycleScope
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.PlayerView
import androidx.tv.material3.Icon
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import coil.compose.AsyncImage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import nl.boschtv.tv.App
import nl.boschtv.tv.data.db.ChannelEntity
import nl.boschtv.tv.data.db.ProgrammeEntity
import nl.boschtv.tv.ui.BoschTheme
import nl.boschtv.tv.ui.Ink
import nl.boschtv.tv.ui.ChoiceRow
import nl.boschtv.tv.ui.MainButton
import nl.boschtv.tv.ui.Tile
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

const val GROUP_FAVORITES = "__fav"
const val GROUP_ALL = "__all"

data class LiveGroup(val id: String, val name: String)

class LiveUi {
    var qualityPicker by mutableStateOf(false)
    var groups by mutableStateOf<List<LiveGroup>>(emptyList())
    /** The list you zap through with up/down. */
    var zapGroup by mutableStateOf(GROUP_ALL)
    var zapList by mutableStateOf<List<ChannelEntity>>(emptyList())
    var current by mutableStateOf<ChannelEntity?>(null)
    var programmes by mutableStateOf<List<ProgrammeEntity>>(emptyList())
    var banner by mutableStateOf(false)
    var guide by mutableStateOf(false)
    /** The full timeline guide (all channels of the list, time along the top). */
    var timeline by mutableStateOf(false)
    var gridChannels by mutableStateOf<List<ChannelEntity>>(emptyList())
    val grid = TimelineUi()
    var digits by mutableStateOf("")
    var buffering by mutableStateOf(true)
    var problem by mutableStateOf<String?>(null)
    var favorites by mutableStateOf<Set<Long>>(emptySet())
    /** Set while watching a programme from its beginning instead of live. */
    var replay by mutableStateOf<ProgrammeEntity?>(null)
    /** Live TV that was paused or rewound: no longer at the live moment until Back (or another channel). */
    var behind by mutableStateOf(false)
    var paused by mutableStateOf(false)
    /** How far behind live the picture is, while [behind]. */
    var lagMs by mutableLongStateOf(0L)
    /** The options bar over the picture (pause, skip, channels, guide): OK brings it up. */
    var bar by mutableStateOf(false)
    /** Minutes until the sleep timer stops playback; 0 when it is off. */
    var sleepLeft by mutableStateOf(0)
    /** A short remark in the banner ("this channel cannot be rewound"). */
    var hint by mutableStateOf<String?>(null)
}

private val HHMM = SimpleDateFormat("HH:mm", Locale.getDefault())
private fun hhmm(ms: Long) = HHMM.format(Date(ms))

/** Live TV that behaves like a TV: opens on the last channel, zaps with up/down, numbers jump, OK opens the guide. */
class LiveActivity : ComponentActivity() {
    private val c by lazy { (application as App).container }
    private lateinit var player: ExoPlayer
    private val ui = LiveUi()
    private var tuneJob: Job? = null
    private var bannerJob: Job? = null
    private var digitJob: Job? = null
    private var attempt = 0
    private var retryJob: Job? = null
    private var stallJob: Job? = null
    private var streamPlan = emptyList<Pair<Long, String>>()
    private var streamStep = 0
    private var activeSource: Long? = null
    private var released = false
    private var onScreen = false
    private var ext = "m3u8"
    private lateinit var frameRate: FrameRateMatch
    private var session: androidx.media3.session.MediaSession? = null
    // Pausing and rewinding live TV. On the live stream itself a pause plays on from what the player
    // holds in memory, and [lag] counts how far behind that is. A channel with an archive goes on from
    // the provider's catch-up stream instead, which begins at [shiftStart] (clock time).
    private var shiftStart: Long? = null
    private var lag = 0L
    private var pausedAt = 0L
    private var barJob: Job? = null
    /** The OK press that brought the bar up is still down: its release must not press the bar's first button. */
    private var opening = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        countAsWatching()
        player = Playback.player(this, live = true)
        keepScreenOnWhilePlaying(player)
        frameRate = FrameRateMatch(this, player)
        // Lets the TV and a voice assistant ("pause the TV") steer live TV. Pause and play go through our own
        // pause and resume, which keep track of how far behind live the picture is.
        val steered = object : androidx.media3.common.ForwardingPlayer(player) {
            override fun pause() { this@LiveActivity.pause() }
            override fun play() { if (ui.paused) resume() else super.play() }
            override fun setPlayWhenReady(playWhenReady: Boolean) { if (playWhenReady) play() else pause() }
        }
        session = androidx.media3.session.MediaSession.Builder(this, steered).setId("live").build()
        player.addListener(object : Player.Listener {
            override fun onPlaybackStateChanged(state: Int) {
                ui.buffering = state == Player.STATE_BUFFERING
                if (state == Player.STATE_READY) { stallJob?.cancel(); ui.problem = null }
                if (state == Player.STATE_BUFFERING && ui.replay == null && !ui.behind) watchForStall()
                if (state == Player.STATE_ENDED) retry()
            }
            override fun onIsPlayingChanged(isPlaying: Boolean) {
                updateWatchProgress(forceSave = !isPlaying)
                healthySourceJob?.cancel()
                if (isPlaying) ui.current?.let { channel ->
                    healthySourceJob = lifecycleScope.launch {
                        delay(10_000)
                        if (player.isPlaying && ui.current?.id == channel.id) {
                            // READY alone may be a bad feed producing one frame then failing. Only a
                            // sustained picture resets retries and remembers this working source.
                            attempt = 0
                            activeSource?.let { workingSources[channel.id] = it }
                            preferredSources.remove(channel.id)
                        }
                    }
                }
            }
            override fun onPlayerError(error: PlaybackException) = retry()
        })
        setContent { BoschTheme { LiveScreen(player, ui, ::channelsOf, ::pick, ::toggleFavorite, ::schedule, ::replay, ::openTimeline, ::gridSchedule) } }
        lifecycleScope.launch { c.library.favoriteChannelIds().collect { ids -> ui.favorites = ids.map { id -> catalog.canonicalById[id]?.id ?: id }.toSet() } }
        lifecycleScope.launch { init() }
        lifecycleScope.launch {
            while (true) {
                delay(1000)
                updateWatchProgress()
                if (ui.behind && ui.replay == null) ui.lagMs = (System.currentTimeMillis() - position()).coerceAtLeast(0)
                // The sleep timer ran out: stop and leave the app, so the TV can go to sleep by itself.
                if (onScreen && c.sleep.due()) finishAffinity()
                ui.sleepLeft = c.sleep.minutesLeft()
            }
        }
    }

    override fun onNewIntent(intent: android.content.Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        ui.timeline = false
        ui.guide = false
        ui.qualityPicker = false
        lifecycleScope.launch { init() }
    }

    private var healthySourceJob: Job? = null
    private data class WatchVisit(val channel: ChannelEntity, val profileId: Long, val elapsed: LiveWatchSession = LiveWatchSession())
    private var watchVisit: WatchVisit? = null
    private var watchForeground = false
    private var watchSourceOpened = false
    private var playbackProfileId: Long? = null
    private var watchSaveJob: Job? = null

    /** A new station/visit must earn its own two minutes; quality fallback keeps the same visit. */
    private fun beginWatchVisit(channel: ChannelEntity) {
        watchSourceOpened = false
        updateWatchProgress(forceSave = true)
        val profileId = c.profiles.active.value?.id ?: playbackProfileId ?: return
        if (watchVisit?.channel?.id != channel.id || watchVisit?.profileId != profileId) watchVisit = WatchVisit(channel, profileId)
    }

    private fun updateWatchProgress(forceSave: Boolean = false) {
        val visit = watchVisit ?: return
        val now = SystemClock.elapsedRealtime()
        visit.elapsed.setPlaying(watchForeground && onScreen && !released && watchSourceOpened && player.isPlaying, now)
        val watchedMs = visit.elapsed.checkpoint(now, forceSave) ?: return
        val watchedAt = System.currentTimeMillis()
        val previous = watchSaveJob
        val library = c.library
        // The final save must survive Activity destruction, and an older checkpoint must not win a race.
        watchSaveJob = c.scope.launch {
            previous?.join()
            library.watchedChannel(visit.channel, watchedMs, profileId = visit.profileId, watchedAt = watchedAt)
        }
    }

    private fun endWatchVisit() {
        watchSourceOpened = false
        updateWatchProgress(forceSave = true)
        watchVisit = null
    }

    private data class LiveCatalog(
        val copiesById: Map<Long, List<ChannelEntity>> = emptyMap(),
        val canonicalById: Map<Long, ChannelEntity> = emptyMap(),
        val sections: Map<LiveChannels.Category, List<ChannelEntity>> = emptyMap(),
        val channels: List<ChannelEntity> = emptyList(),
    )
    private var catalog = LiveCatalog()
    private val sections get() = catalog.sections
    private var guidePersonal = emptyList<ChannelEntity>()
    private var guideSports = emptyList<ChannelEntity>()
    private var rawChannels = emptyList<ChannelEntity>()
    private var providerGroups = emptyList<nl.boschtv.tv.data.db.ChannelGroupEntity>()
    private val selectedSources = mutableMapOf<Long, Long>()
    private val preferredSources = mutableMapOf<Long, Long>()
    private val workingSources = mutableMapOf<Long, Long>()
    private fun copies(ch: ChannelEntity) = catalog.copiesById[ch.id].orEmpty()
    private fun canonical(ch: ChannelEntity) = catalog.canonicalById[ch.id] ?: ch
    private fun choose(ch: ChannelEntity): ChannelEntity {
        val list = LiveChannels.variants(copies(ch))
        val id = canonical(ch).id
        return list.firstOrNull { it.id == selectedSources[id] }
            ?: list.firstOrNull { it.id == preferredSources[id] }
            ?: list.firstOrNull { it.id == workingSources[id] }
            ?: list.firstOrNull() ?: ch
    }

    private suspend fun init() {
        ext = c.prefs.liveExt()
        playbackProfileId = c.profiles.id()
        val dao = c.db.channels()
        val all = dao.all()
        val groups = dao.groups()
        rawChannels = all
        providerGroups = groups
        // Provider catalogs can contain thousands of quality copies. Build their identities once,
        // away from the UI/player thread, then publish all lookups together.
        catalog = withContext(Dispatchers.Default) {
            val names = groups.associate { it.id to it.name }
            val copiesById = HashMap<Long, List<ChannelEntity>>(all.size)
            val canonicalById = HashMap<Long, ChannelEntity>(all.size)
            val grouped = linkedMapOf<LiveChannels.Category, MutableList<ChannelEntity>>()
            val channels = ArrayList<ChannelEntity>()
            for (copies in LiveChannels.bundles(all)) {
                val station = LiveChannels.station(copies)
                val preferred = copies.first { it.id == station.id }
                val category = LiveChannels.category(names[preferred.groupId].orEmpty(), preferred.name)
                grouped.getOrPut(category) { mutableListOf() }.add(station)
                channels.add(station)
                for (source in copies) {
                    copiesById[source.id] = copies
                    canonicalById[source.id] = station
                }
            }
            LiveCatalog(copiesById, canonicalById, grouped.mapValues { (_, list) -> list.sortedBy { it.sort } }, channels.sortedBy { it.sort })
        }
        val starred = c.library.favoriteChannels()
        val familiar = (c.library.recentLiveContinuations().map { it.channel } + starred)
            .flatMap { copies(it).ifEmpty { listOf(it) } }.mapTo(HashSet()) { it.id }
        guideSports = withContext(Dispatchers.Default) { LiveChannels.sportsGuide(all, groups, familiar) }
        ui.groups = listOf(LiveGroup("__recent", Texts.get(R.string.live_recent)), LiveGroup(GROUP_FAVORITES, Texts.get(R.string.favorites))) +
            LiveChannels.Category.entries.filter { if (it == LiveChannels.Category.SPORTS) guideSports.isNotEmpty() else !sections[it].isNullOrEmpty() }
                .map { LiveGroup(it.name, Texts.get(it.label)) } + LiveGroup(GROUP_ALL, Texts.get(R.string.all_channels))
        ui.favorites = starred.map { canonical(it).id }.toSet()
        val (lastId, lastGroup) = c.prefs.lastChannel()
        val wantedId = intent.getLongExtra(Playback.CHANNEL, 0).takeIf { it != 0L }
        val stationName = intent.getStringExtra("stationName")
        val stationGuide = intent.getStringExtra("stationGuide")
        val stationMatches = withContext(Dispatchers.Default) {
            if (stationName != null) all.filter { !stationGuide.isNullOrBlank() && it.epgId == stationGuide }
                .ifEmpty { all.filter { LiveChannels.key(it) == stationName } } else emptyList()
        }
        if (stationName != null && withContext(Dispatchers.Default) { LiveChannels.bundles(stationMatches).size } != 1) { ui.problem = Texts.get(R.string.no_channels); return }
        val wanted = if (stationName != null) stationMatches.firstOrNull() else (wantedId ?: lastId)?.let { dao.channel(it) }
        val first = (wanted ?: all.firstOrNull())?.let(::canonical)
        if (first == null) { ui.problem = Texts.get(R.string.no_channels); return }
        // A highlight points at the feed whose guide contains this event. Try that exact feed first,
        // retaining automatic fallback to its other qualities if it is unavailable.
        if (wantedId != null && wanted != null) preferredSources[first.id] = wanted.id
        val suggestedGroup = if (wantedId == null && lastGroup != null && channelsOf(lastGroup).any { it.id == first.id }) lastGroup else sections.entries.firstOrNull { (_, list) -> list.any { it.id == first.id } }?.key?.name ?: GROUP_ALL
        val group = if (suggestedGroup == LiveChannels.Category.SPORTS.name && guideSports.none { it.id == first.id }) GROUP_ALL else suggestedGroup
        ui.zapGroup = group
        ui.zapList = channelsOf(group)
        tune(first, immediate = true)
        if (intent.getBooleanExtra("guide", false)) openTimeline(when (intent.getStringExtra(Playback.GUIDE_FILTER)) {
            "yours" -> GuideFilter.YOURS
            "dutch" -> GuideFilter.DUTCH
            "sports" -> GuideFilter.SPORTS
            else -> null
        })
    }

    private suspend fun channelsOf(group: String): List<ChannelEntity> = when (group) {
        "__recent" -> c.library.recentChannels().map(::canonical).distinctBy { it.id }
        GROUP_FAVORITES -> c.library.favoriteChannels().map(::canonical).distinctBy { it.id }
        GROUP_ALL -> catalog.channels
        LiveChannels.Category.SPORTS.name -> guideSports
        else -> sections.entries.firstOrNull { it.key.name == group }?.value.orEmpty()
    }

    private suspend fun schedule(ch: ChannelEntity): List<ProgrammeEntity> {
        val out = ArrayList<ProgrammeEntity>()
        for (p in c.epg.upcoming(ch, 18)) {
            val last = out.lastOrNull()
            if (last != null && last.title == p.title && p.start - last.stop < 60_000) out[out.lastIndex] = last.copy(stop = p.stop) else out += p
        }
        return out
    }

    /** A longer stretch of a channel's guide for the timeline, starting an hour back. */
    private suspend fun gridSchedule(ch: ChannelEntity): List<ProgrammeEntity> {
        val out = ArrayList<ProgrammeEntity>()
        for (p in c.epg.upcoming(ch, 48, from = ui.grid.earliest)) {
            val last = out.lastOrNull()
            if (last != null && last.title == p.title && p.start - last.stop < 60_000) out[out.lastIndex] = last.copy(stop = p.stop) else out += p
        }
        // The provider's guide sometimes overlaps (a programme listed until 10:00 while the next starts
        // at 09:10). A timeline can only show one thing at a time: each programme ends where the next begins.
        out.sortBy { it.start }
        for (i in 0 until out.lastIndex) if (out[i].stop > out[i + 1].start) out[i] = out[i].copy(stop = out[i + 1].start)
        return out.filter { it.stop > it.start }
    }

    private fun openTimeline() = openTimeline(null)

    private fun openTimeline(requestedFilter: GuideFilter?) {
        lifecycleScope.launch {
            val starred = c.library.favoriteChannels()
            guidePersonal = (c.library.recentChannels() + starred).map(::canonical).distinctBy { it.id }
            val familiar = (c.library.recentLiveContinuations().map { it.channel } + starred)
                .flatMap { copies(it).ifEmpty { listOf(it) } }.mapTo(HashSet()) { it.id }
            guideSports = withContext(Dispatchers.Default) { LiveChannels.sportsGuide(rawChannels, providerGroups, familiar) }
            val initial = requestedFilter ?: when {
                guidePersonal.isNotEmpty() -> GuideFilter.YOURS
                !sections[LiveChannels.Category.DUTCH].isNullOrEmpty() -> GuideFilter.DUTCH
                else -> GuideFilter.ALL
            }
            applyGuideFilter(initial)
            ui.grid.open(ui.gridChannels.indexOfFirst { it.id == ui.current?.id }.coerceAtLeast(0))
            ui.guide = false; ui.banner = false; ui.timeline = true
        }
    }

    private fun applyGuideFilter(filter: GuideFilter) {
        val selected = ui.gridChannels.getOrNull(ui.grid.row)?.id ?: ui.current?.id
        ui.gridChannels = when (filter) {
            GuideFilter.YOURS -> guidePersonal
            GuideFilter.DUTCH -> sections[LiveChannels.Category.DUTCH].orEmpty()
            GuideFilter.SPORTS -> guideSports
            GuideFilter.ALL -> catalog.channels
        }
        ui.grid.filter = filter
        ui.grid.filterCursor = filter.ordinal
        ui.grid.row = ui.gridChannels.indexOfFirst { it.id == selected }.coerceAtLeast(0)
        ui.grid.note = null
    }

    /** OK in the timeline: watch what is on now, or start a past programme from its beginning. */
    private fun timelineOk() {
        val g = ui.grid
        val ch = ui.gridChannels.getOrNull(g.row) ?: return
        val p = g.selected(ui.gridChannels)
        val now = System.currentTimeMillis()
        when {
            p == null || p.start <= now && p.stop > now -> {
                ui.timeline = false
                if (ch.id != ui.current?.id || ui.replay != null) pick(GROUP_ALL, ui.gridChannels, ch)
            }
            p.stop <= now && ch.archive -> { ui.timeline = false; replay(ch, p) }
            p.stop <= now -> g.note = Texts.get(R.string.no_catchup)
            else -> g.note = Texts.get(R.string.starts_at, hhmm(p.start))
        }
    }

    /** Number a channel answers to in the current list. */
    private fun numberOf(ch: ChannelEntity) = ui.zapList.indexOfFirst { it.id == ch.id } + 1

    private fun pick(group: String, list: List<ChannelEntity>, ch: ChannelEntity) {
        ui.zapGroup = group; ui.zapList = list; ui.guide = false
        tune(ch, immediate = true)
    }

    /** Watch a programme from its start through the provider's catch-up. Left/right skip, Back returns to live. */
    private fun replay(ch: ChannelEntity, p: ProgrammeEntity) {
        cancelReconnects()
        beginWatchVisit(canonical(ch))
        ui.guide = false; ui.current = ch; ui.replay = p; ui.problem = null; ui.buffering = true
        tuneJob?.cancel()
        tuneJob = lifecycleScope.launch {
            val minutes = ((p.stop - p.start) / 60_000).toInt().coerceIn(5, 360) + 5
            player.setMediaItem(Playback.item(c.prefs.source().timeshift(ch.id, p.start, minutes, c.prefs.serverZone())))
            player.prepare(); player.playWhenReady = true
            watchSourceOpened = true
            updateWatchProgress()
        }
        showBanner()
    }

    /** The clock time of the picture on screen. */
    private fun position(): Long {
        val start = shiftStart
        return when {
            start != null -> start + player.currentPosition
            ui.paused -> pausedAt - lag
            else -> System.currentTimeMillis() - lag
        }
    }

    private fun toLive() { shiftStart = null; lag = 0; ui.behind = false; ui.paused = false; ui.lagMs = 0; ui.hint = null }

    private fun pause() {
        if (ui.paused) return
        if (ui.replay == null && !ui.behind) ui.lagMs = 0
        ui.paused = true
        if (ui.replay == null) ui.behind = true
        pausedAt = System.currentTimeMillis()
        player.pause()
        showBar()
    }

    private fun resume() {
        if (!ui.paused) return
        val ch = ui.current ?: return
        val onLiveStream = shiftStart == null && ui.replay == null
        val gap = System.currentTimeMillis() - pausedAt
        if (onLiveStream) lag += gap
        ui.paused = false
        // A short pause plays on from memory. After a longer one the stream has moved on: a channel with
        // an archive goes on from there; one without plays what is still in memory and then returns to live.
        if (onLiveStream && ch.archive && gap > 20_000) openShift(ch, System.currentTimeMillis() - lag) else player.play()
        showBanner()
    }

    /** Goes on from the provider's archive at [fromMs] (clock time): after a long pause, or when rewinding live TV. */
    private fun openShift(ch: ChannelEntity, fromMs: Long) {
        cancelReconnects()
        val start = fromMs - fromMs % 60_000   // catch-up addresses count in whole minutes
        val minutes = ((System.currentTimeMillis() - start) / 60_000).toInt().coerceIn(2, 360) + 3
        shiftStart = start; lag = 0; ui.behind = true; ui.paused = false; ui.problem = null; ui.buffering = true
        tuneJob?.cancel()
        tuneJob = lifecycleScope.launch {
            player.setMediaItem(Playback.item(c.prefs.source().timeshift(ch.id, start, minutes, c.prefs.serverZone())), fromMs - start)
            player.prepare(); player.playWhenReady = true
        }
    }

    private fun skip(ms: Long) {
        val ch = ui.current ?: return
        ui.hint = null
        if (ui.replay != null) { player.seekTo((player.currentPosition + ms).coerceAtLeast(0)); showBanner(); return }
        val now = System.currentTimeMillis()
        val target = position() + ms
        val start = shiftStart
        val length = player.duration.takeIf { it != androidx.media3.common.C.TIME_UNSET && it > 0 }
        when {
            target >= now - 10_000 -> { tune(ch, immediate = true); return }   // caught up: live again
            start != null && target >= start && (length == null || target - start < length) -> { player.seekTo(target - start); player.play(); ui.paused = false }
            ch.archive -> openShift(ch, target)
            // No archive: only as far as the stream itself reaches back (a few seconds to a few minutes).
            ms < 0 && player.isCurrentMediaItemSeekable && player.currentPosition > 5_000 -> {
                val back = minOf(-ms, player.currentPosition)
                if (ui.paused) { lag += now - pausedAt; ui.paused = false }
                player.seekTo(player.currentPosition - back); player.play(); lag += back; ui.behind = true
            }
            ms > 0 && start == null && player.isCurrentMediaItemSeekable -> {
                if (ui.paused) { lag += now - pausedAt; ui.paused = false }
                player.seekTo(player.currentPosition + ms); player.play(); lag = (lag - ms).coerceAtLeast(0)
            }
            else -> ui.hint = Texts.get(R.string.no_rewind)
        }
        ui.lagMs = (System.currentTimeMillis() - position()).coerceAtLeast(0)
        showBanner()
    }

    private fun tune(ch: ChannelEntity, immediate: Boolean = false) {
        cancelReconnects()
        val station = canonical(ch)
        beginWatchVisit(station)
        ui.replay = null; toLive()
        ui.current = station; ui.programmes = emptyList(); ui.problem = null; ui.buffering = true
        showBanner()
        tuneJob?.cancel()
        tuneJob = lifecycleScope.launch {
            if (!immediate) delay(280)      // holding up/down flips through the list without opening every stream
            attempt = 0
            val first = choose(ch)
            val candidates = if (selectedSources[canonical(ch).id] != null) listOf(first) else LiveChannels.variants(copies(ch)).ifEmpty { listOf(first) }
            streamPlan = liveSourceAttempts(candidates.map { it.id }, first.id, ext)
            streamStep = 0
            open(first, streamPlan.first().second)
            c.prefs.saveLastChannel(ch.id, ui.zapGroup)
            ui.programmes = c.epg.upcoming(ch, 2)

        }
    }

    private suspend fun open(ch: ChannelEntity, extension: String = ext) {
        if (released || !onScreen) return
        toLive()
        activeSource = ch.id
        player.setMediaItem(Playback.item(c.prefs.source().live(ch.id, extension), ch.name))
        player.prepare()
        player.playWhenReady = true
        watchSourceOpened = true
        updateWatchProgress()
    }

    private fun cancelReconnects() { retryJob?.cancel(); stallJob?.cancel() }

    private fun watchForStall() {
        stallJob?.cancel()
        val stationId = ui.current?.id
        stallJob = lifecycleScope.launch {
            delay(15_000)
            if (onScreen && !released && ui.current?.id == stationId && player.playbackState == Player.STATE_BUFFERING && !ui.paused) retry()
        }
    }

    /** Try both containers for every copy, staying within the same logical station. */
    private fun retry() {
        val ch = ui.current ?: return
        if (!onScreen || released) return      // never reconnect from the background: it would steal the single stream
        if (ui.replay != null) { ui.problem = Texts.get(R.string.replay_failed); return }
        // The archive piece ran out (caught up with live) or failed, or the memory of a pause is used up: live again.
        if (ui.behind) { tune(ch, immediate = true); return }
        cancelReconnects()
        attempt++
        if (streamPlan.isEmpty()) streamPlan = liveSourceAttempts(listOf(ch.id), ch.id, ext)
        streamStep = (streamStep + 1) % streamPlan.size
        val (sourceId, extension) = streamPlan[streamStep]
        val source = copies(ch).firstOrNull { it.id == sourceId } ?: ch
        if (attempt >= streamPlan.size) ui.problem = Texts.get(R.string.channel_down)
        player.stop() // close the old connection before opening its replacement
        retryJob = lifecycleScope.launch {
            delay(if (attempt >= streamPlan.size) 8_000 else 900)
            if (onScreen && !released && ui.current?.id == ch.id) open(source, extension)
        }
    }

    private fun zap(delta: Int) {
        val list = ui.zapList
        if (list.isEmpty()) return
        val i = list.indexOfFirst { it.id == ui.current?.id }
        tune(list[((if (i < 0) 0 else i + delta) % list.size + list.size) % list.size])
    }

    /** Brings the options bar up, and takes it away again a few seconds after the last key (it stays while paused). */
    private fun showBar() {
        ui.bar = true
        barJob?.cancel()
        barJob = lifecycleScope.launch { delay(6000); while (ui.paused) delay(1000); ui.bar = false }
        showBanner()
    }

    private fun togglePause() { if (ui.paused) resume() else pause() }

    private fun showBanner() {
        ui.banner = true
        bannerJob?.cancel()
        bannerJob = lifecycleScope.launch { delay(5000); while (ui.paused) delay(1000); ui.banner = false; ui.hint = null }
    }

    private fun digit(d: Int) {
        ui.digits = (ui.digits + d).takeLast(4)
        digitJob?.cancel()
        digitJob = lifecycleScope.launch {
            delay(1400)
            val n = ui.digits.toIntOrNull(); ui.digits = ""
            ui.zapList.getOrNull((n ?: 0) - 1)?.let { tune(it, immediate = true) }
        }
    }

    private fun toggleFavorite(ch: ChannelEntity) {
        lifecycleScope.launch { c.library.toggleFavorite(ch) }
    }

    // Lint wrongly flags the documented super.dispatchKeyEvent call as restricted (androidx.core marker).
    @android.annotation.SuppressLint("RestrictedApi")
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (ui.qualityPicker) return super.dispatchKeyEvent(event)
        val code = event.keyCode
        val ok = code == KeyEvent.KEYCODE_DPAD_CENTER || code == KeyEvent.KEYCODE_ENTER
        // Watching, nothing on screen: OK brings up the options bar (pause, skip, channels, guide). The channel
        // list is also on Left and the guide on Right. Only a fresh press counts, not one still held from a menu.
        if (ok && !ui.timeline && !ui.guide && !ui.bar) {
            if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) { opening = true; showBar() }
            return true
        }
        if (ok && opening) { if (event.action == KeyEvent.ACTION_UP) opening = false; return true }
        if (event.action != KeyEvent.ACTION_DOWN) return if (ui.timeline) true else super.dispatchKeyEvent(event)
        if (ui.timeline) {
            val g = ui.grid
            val list = ui.gridChannels
            if (g.filtersFocused) {
                when (code) {
                    KeyEvent.KEYCODE_DPAD_LEFT -> g.filterCursor = (g.filterCursor - 1).coerceAtLeast(0)
                    KeyEvent.KEYCODE_DPAD_RIGHT -> g.filterCursor = (g.filterCursor + 1).coerceAtMost(GuideFilter.entries.lastIndex)
                    KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> {
                        applyGuideFilter(GuideFilter.entries[g.filterCursor]); g.filtersFocused = false
                    }
                    KeyEvent.KEYCODE_BACK -> g.filtersFocused = false
                    KeyEvent.KEYCODE_GUIDE -> ui.timeline = false
                }
                return true
            }
            when (code) {
                KeyEvent.KEYCODE_DPAD_UP -> if (g.row == 0) { g.filterCursor = g.filter.ordinal; g.filtersFocused = true } else g.move(list, 0, -1)
                KeyEvent.KEYCODE_DPAD_DOWN -> g.move(list, 0, 1)
                KeyEvent.KEYCODE_CHANNEL_UP, KeyEvent.KEYCODE_PAGE_DOWN -> g.move(list, 0, 6)
                KeyEvent.KEYCODE_CHANNEL_DOWN, KeyEvent.KEYCODE_PAGE_UP -> g.move(list, 0, -6)
                KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_MEDIA_REWIND -> g.move(list, -1, 0)
                KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> g.move(list, 1, 0)
                KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> timelineOk()
                KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_GUIDE -> ui.timeline = false
                else -> return super.dispatchKeyEvent(event)
            }
            return true
        }
        if (ui.guide) {
            if (code == KeyEvent.KEYCODE_BACK || code == KeyEvent.KEYCODE_GUIDE) { ui.guide = false; return true }
            return super.dispatchKeyEvent(event)
        }
        // The options bar is up: left, right and OK belong to its buttons.
        if (ui.bar) {
            val shifted = ui.replay != null || ui.behind
            when (code) {
                KeyEvent.KEYCODE_BACK -> { ui.bar = false; if (shifted) ui.current?.let { tune(it, immediate = true) }; return true }
                KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_MEDIA_PLAY, KeyEvent.KEYCODE_MEDIA_PAUSE -> { if (event.repeatCount == 0) togglePause(); return true }
                // Up and down still zap while watching live; behind live they would lose your place, so they do nothing.
                KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_CHANNEL_UP, KeyEvent.KEYCODE_CHANNEL_DOWN ->
                    if (shifted) return true else ui.bar = false
                else -> { showBar(); return super.dispatchKeyEvent(event) }
            }
        }
        if (ui.replay != null || ui.behind) when (code) {
            KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_MEDIA_REWIND -> { skip(-30_000); return true }
            KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> { skip(30_000); return true }
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_MEDIA_PLAY, KeyEvent.KEYCODE_MEDIA_PAUSE -> {
                if (event.repeatCount == 0) togglePause()
                return true
            }
            KeyEvent.KEYCODE_BACK -> { ui.current?.let { tune(it, immediate = true) }; return true }   // back to live
        }
        when (code) {
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_MEDIA_PAUSE -> pause()
            KeyEvent.KEYCODE_MEDIA_REWIND -> skip(-30_000)
            // Arrows follow the channel list: down is the next channel (1 -> 2), up the previous one.
            KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_CHANNEL_UP -> zap(1)
            KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_CHANNEL_DOWN -> zap(-1)
            KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_MENU -> { ui.banner = false; ui.guide = true }
            // Right (or the remote's guide key) opens the timeline guide.
            KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_GUIDE -> openTimeline()
            KeyEvent.KEYCODE_INFO -> if (ui.banner) ui.banner = false else showBanner()
            in KeyEvent.KEYCODE_0..KeyEvent.KEYCODE_9 -> digit(code - KeyEvent.KEYCODE_0)
            KeyEvent.KEYCODE_BACK -> if (ui.banner) ui.banner = false else return super.dispatchKeyEvent(event)
            else -> return super.dispatchKeyEvent(event)
        }
        return true
    }

    private fun releasePlayer() {
        if (released) return
        endWatchVisit()
        released = true
        tuneJob?.cancel()
        cancelReconnects()
        session?.release(); session = null
        player.release()
    }

    override fun onStart() {
        super.onStart()
        val wasAway = !onScreen
        onScreen = true
        val ch = ui.current
        if (wasAway && ch != null && !released) tune(ch, immediate = true)
    }

    override fun onResume() {
        super.onResume()
        watchForeground = true
        updateWatchProgress()
    }

    override fun onPause() {
        watchForeground = false
        updateWatchProgress(forceSave = true)
        super.onPause()
        if (isFinishing) releasePlayer()
    }

    override fun onStop() {
        super.onStop()
        onScreen = false
        endWatchVisit()
        cancelReconnects()
        if (!released) player.stop()   // closes the connection; pausing would keep the stream slot occupied
    }

    override fun onDestroy() { super.onDestroy(); releasePlayer() }

    @Composable
    private fun LiveScreen(
        player: ExoPlayer, ui: LiveUi,
        channelsOf: suspend (String) -> List<ChannelEntity>,
        onPick: (String, List<ChannelEntity>, ChannelEntity) -> Unit,
        onFavorite: (ChannelEntity) -> Unit,
        schedule: suspend (ChannelEntity) -> List<ProgrammeEntity>,
        onReplay: (ChannelEntity, ProgrammeEntity) -> Unit,
        onTimeline: () -> Unit,
        gridSchedule: suspend (ChannelEntity) -> List<ProgrammeEntity>,
    ) {
        Box(Modifier.fillMaxSize().background(Color.Black)) {
            AndroidView(
                factory = { ctx -> PlayerView(ctx).apply { useController = false; this.player = player; isFocusable = false }.also { frameRate.view = it } },
                modifier = Modifier.fillMaxSize(),
            )
            if (ui.buffering && ui.problem == null && !ui.guide && !ui.timeline) Spinner(Modifier.align(Alignment.Center))
            ui.problem?.let {
                Text(it, style = MaterialTheme.typography.headlineMedium, color = Ink.Text,
                    modifier = Modifier.align(Alignment.Center).clip(RoundedCornerShape(16.dp)).background(Ink.Bg.copy(alpha = 0.85f)).padding(24.dp))
            }
            if (ui.digits.isNotEmpty()) Text(ui.digits, style = MaterialTheme.typography.displayLarge, color = Ink.Text,
                modifier = Modifier.align(Alignment.BottomEnd).padding(40.dp).clip(RoundedCornerShape(16.dp)).background(Ink.Bg.copy(alpha = 0.85f)).padding(horizontal = 24.dp, vertical = 8.dp))

            // At the top: channels put their own subtitles at the bottom, and the banner must not cover them.
            AnimatedVisibility(ui.banner && !ui.guide && !ui.timeline, enter = fadeIn(), exit = fadeOut(), modifier = Modifier.align(Alignment.TopCenter)) {
                ui.current?.let { Banner(it, numberOf(it), ui.programmes, ui.replay, ui) }
            }
            AnimatedVisibility(ui.guide, enter = slideInHorizontally { -it / 3 } + fadeIn(), exit = slideOutHorizontally { -it / 3 } + fadeOut()) {
                Guide(ui, channelsOf, onPick, onFavorite, schedule, onReplay, onTimeline)
            }
            // The options bar: what you can do with the channel you are on, as round icons that name themselves.
            AnimatedVisibility(ui.bar && !ui.guide && !ui.timeline, enter = fadeIn(), exit = fadeOut(), modifier = Modifier.align(Alignment.BottomCenter)) {
                val first = remember { FocusRequester() }
                LaunchedEffect(Unit) { delay(80); runCatching { first.requestFocus() } }
                val shifted = ui.behind || ui.replay != null
                Row(
                    Modifier.fillMaxWidth().background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xE6000000)))).padding(start = 48.dp, end = 48.dp, top = 56.dp, bottom = 18.dp),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    IconAction(if (ui.paused) Icons.Rounded.PlayArrow else Icons.Rounded.Pause, stringResource(if (ui.paused) R.string.play else R.string.pause), ::togglePause,
                        Modifier.focusRequester(first), size = 40.dp)
                    IconAction(Icons.Rounded.Replay30, stringResource(R.string.back_30), { skip(-30_000) }, plain = true)
                    if (shifted) IconAction(Icons.Rounded.Forward30, stringResource(R.string.forward_30), { skip(30_000) }, plain = true)
                    if (shifted) IconAction(Icons.Rounded.LiveTv, stringResource(R.string.to_live), { ui.bar = false; ui.current?.let { tune(it, immediate = true) } }, plain = true)
                    nl.boschtv.tv.ui.Pill(stringResource(R.string.live_quality), { ui.qualityPicker = true }, selected = true)
                    Box(Modifier.weight(1f))
                    IconAction(Icons.AutoMirrored.Rounded.List, stringResource(R.string.channels), { ui.bar = false; ui.banner = false; ui.guide = true }, plain = true)
                    IconAction(Icons.Rounded.DateRange, stringResource(R.string.tv_guide), { ui.bar = false; openTimeline() }, plain = true)
                    IconAction(Icons.Rounded.Bedtime, if (ui.sleepLeft > 0) stringResource(R.string.sleep_in, ui.sleepLeft) else stringResource(R.string.sleep_timer),
                        { c.sleep.cycle(); ui.sleepLeft = c.sleep.minutesLeft() }, active = ui.sleepLeft > 0, pinned = ui.sleepLeft > 0, plain = true)
                }
            }
            if (ui.qualityPicker) androidx.compose.ui.window.Dialog(onDismissRequest = { ui.qualityPicker = false }) {
                val firstQuality = remember { FocusRequester() }
                LaunchedEffect(Unit) { firstQuality.requestFocus() }
                Column(Modifier.width(420.dp).height(420.dp).background(Ink.Bg, RoundedCornerShape(16.dp)).padding(24.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(stringResource(R.string.live_quality), color = Ink.Text, style = MaterialTheme.typography.titleLarge)
                    val current = ui.current
                    if (current != null) {
                        nl.boschtv.tv.ui.Pill(stringResource(R.string.live_auto), {
                            val id = canonical(current).id
                            selectedSources.remove(id); preferredSources.remove(id); workingSources.remove(id)
                            ui.qualityPicker = false; ui.bar = false; tune(canonical(current), true)
                        }, Modifier.focusRequester(firstQuality), selected = selectedSources[canonical(current).id] == null)
                        LiveChannels.variants(copies(current)).forEachIndexed { index, source ->
                            nl.boschtv.tv.ui.Pill("${source.name} · ${index + 1}", {
                                selectedSources[canonical(current).id] = source.id; ui.qualityPicker = false; ui.bar = false; tune(canonical(current), true)
                            }, selected = selectedSources[canonical(current).id] == source.id)
                        }
                    }
                }
            }
            AnimatedVisibility(ui.timeline, enter = fadeIn(), exit = fadeOut()) {
                Timeline(ui.grid, ui.gridChannels, stringResource(ui.grid.filter.label), ui.current?.id, gridSchedule, ::applyGuideFilter)
            }
        }
    }
}

@Composable
private fun Banner(ch: ChannelEntity, number: Int, programmes: List<ProgrammeEntity>, replay: ProgrammeEntity?, ui: LiveUi) {
    Box(Modifier.fillMaxWidth().background(Brush.verticalGradient(listOf(Color(0xF00A0A24), Color.Transparent))).padding(start = 48.dp, end = 48.dp, top = 32.dp, bottom = 64.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(20.dp)) {
            Text(if (number > 0) "$number" else "", style = MaterialTheme.typography.displayLarge, color = Ink.AccentSoft)
            if (!ch.logo.isNullOrBlank()) AsyncImage(ch.logo, null, contentScale = ContentScale.Fit, modifier = Modifier.size(72.dp, 48.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(LiveChannels.name(ch.name), style = MaterialTheme.typography.headlineMedium, color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                val now = programmes.getOrNull(0)
                if (replay != null) {
                    Text(stringResource(R.string.from_start_banner, hhmm(replay.start), replay.title), style = MaterialTheme.typography.titleLarge, color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    (ui.hint ?: if (ui.bar) null else stringResource(R.string.replay_keys))?.let { Text(it, style = MaterialTheme.typography.titleMedium, color = Ink.Muted) }
                } else if (ui.behind) {
                    val minutes = (ui.lagMs / 60_000).toInt()
                    val state = when {
                        ui.paused -> stringResource(R.string.live_paused)
                        minutes < 1 -> stringResource(R.string.behind_live_short)
                        else -> stringResource(R.string.behind_live, minutes)
                    }
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        androidx.tv.material3.Icon(if (ui.paused) Icons.Rounded.Pause else Icons.Rounded.History, null, Modifier.size(22.dp), tint = Ink.AccentSoft)
                        Text(state, style = MaterialTheme.typography.titleLarge, color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    (ui.hint ?: if (ui.bar) null else stringResource(R.string.replay_keys))?.let { Text(it, style = MaterialTheme.typography.titleMedium, color = Ink.Muted) }
                } else if (now != null) {
                    Text("${hhmm(now.start)}  ${now.title}", style = MaterialTheme.typography.titleLarge, color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    ProgressLine(now, Modifier.fillMaxWidth(0.5f))
                    programmes.getOrNull(1)?.let { Text(stringResource(R.string.up_next, hhmm(it.start), it.title), style = MaterialTheme.typography.titleMedium, color = Ink.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                }
            }
            if (replay == null && !ui.behind) Text(stringResource(R.string.live_keys), style = MaterialTheme.typography.labelLarge, color = Ink.Muted)
        }
    }
}

@Composable
private fun ProgressLine(p: ProgrammeEntity, modifier: Modifier = Modifier) {
    val f = ((System.currentTimeMillis() - p.start).toFloat() / (p.stop - p.start).coerceAtLeast(1)).coerceIn(0f, 1f)
    Box(modifier.height(4.dp).clip(CircleShape).background(Ink.Line)) { Box(Modifier.fillMaxWidth(f).height(4.dp).background(Ink.Accent)) }
}

/** Three panes: lists, channels (with what is on now), and the selected channel's schedule. */
@android.annotation.SuppressLint("ProduceStateDoesNotAssignValue")   // both produceState blocks do assign; lint misreads them
@Composable
private fun Guide(
    ui: LiveUi,
    channelsOf: suspend (String) -> List<ChannelEntity>,
    onPick: (String, List<ChannelEntity>, ChannelEntity) -> Unit,
    onFavorite: (ChannelEntity) -> Unit,
    schedule: suspend (ChannelEntity) -> List<ProgrammeEntity>,
    onReplay: (ChannelEntity, ProgrammeEntity) -> Unit,
    onTimeline: () -> Unit,
) {
    var group by remember { mutableStateOf(ui.zapGroup) }
    var channels by remember { mutableStateOf(ui.zapList) }
    var focused by remember { mutableStateOf(ui.current) }
    val currentFocus = remember { FocusRequester() }
    val startIndex = remember { ui.zapList.indexOfFirst { it.id == ui.current?.id }.coerceAtLeast(0) }
    val listState = rememberLazyListState(initialFirstVisibleItemIndex = (startIndex - 2).coerceAtLeast(0))

    LaunchedEffect(group) { if (group != ui.zapGroup || channels.isEmpty()) channels = channelsOf(group) }
    LaunchedEffect(Unit) { delay(120); runCatching { currentFocus.requestFocus() } }

    Row(Modifier.fillMaxSize().background(Brush.horizontalGradient(0f to Ink.Bg, 0.7f to Ink.Bg.copy(alpha = 0.94f), 1f to Ink.Bg.copy(alpha = 0.55f)))) {
        LazyColumn(Modifier.width(206.dp).fillMaxHeight(), contentPadding = PaddingValues(start = 28.dp, top = 36.dp, bottom = 36.dp, end = 8.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp)) {
            item(key = "timeline") {
                MainButton(stringResource(R.string.tv_guide), onTimeline, Modifier.fillMaxWidth().padding(bottom = 8.dp), icon = Icons.Rounded.DateRange)
            }
            items(ui.groups, key = { it.id }) { g ->
                ChoiceRow(g.name, g.id == group, { group = g.id; if (g.id == ui.zapGroup) channels = ui.zapList })
            }
        }
        LazyColumn(Modifier.width(370.dp).fillMaxHeight(), state = listState,
            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 36.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            if (channels.isEmpty()) item {
                Text(stringResource(if (group == GROUP_FAVORITES) R.string.no_favorites else R.string.no_channels_list),
                    style = MaterialTheme.typography.titleMedium, color = Ink.Muted, modifier = Modifier.padding(16.dp))
            }
            itemsIndexed(channels, key = { _, ch -> ch.id }) { i, ch ->
                val isCurrent = ch.id == ui.current?.id
                Tile(
                    onClick = { onPick(group, channels, ch) },
                    onLongClick = { onFavorite(ch) },
                    onFocus = { focused = ch },
                    modifier = Modifier.fillMaxWidth().height(60.dp).then(if (isCurrent || (startIndex == 0 && i == 0 && channels.none { it.id == ui.current?.id })) Modifier.focusRequester(currentFocus) else Modifier),
                    scale = 1.03f,
                    color = if (isCurrent) Ink.SurfaceHi else Color.Transparent,
                    focusedColor = Ink.Text, ring = false, focusedContent = Ink.Bg,
                ) {
                    Row(Modifier.fillMaxSize().padding(horizontal = 14.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Text("${i + 1}", style = MaterialTheme.typography.titleLarge, modifier = Modifier.width(38.dp), maxLines = 1)
                        if (!ch.logo.isNullOrBlank()) AsyncImage(ch.logo, null, contentScale = ContentScale.Fit, modifier = Modifier.size(44.dp, 30.dp))
                        Column(Modifier.weight(1f)) {
                            Text(LiveChannels.name(ch.name), style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            val now by produceState<ProgrammeEntity?>(null, ch.id) { delay(350); value = schedule(ch).firstOrNull() }
                            now?.let { Text(it.title, style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                        }
                        if (ch.id in ui.favorites) Icon(Icons.Rounded.Star, stringResource(R.string.favorite), tint = Ink.Accent, modifier = Modifier.size(18.dp))
                    }
                }
            }
        }
        Column(Modifier.weight(1f).fillMaxHeight().padding(start = 20.dp, end = 40.dp, top = 40.dp)) {
            val ch = focused
            if (ch != null) {
                Text(LiveChannels.name(ch.name), style = MaterialTheme.typography.headlineLarge, color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                val list by produceState<List<ProgrammeEntity>?>(null, ch.id) { value = null; delay(300); value = schedule(ch) }
                when {
                    list == null -> Unit
                    list!!.isEmpty() -> Text(stringResource(R.string.no_guide_channel), style = MaterialTheme.typography.titleMedium, color = Ink.Muted, modifier = Modifier.padding(top = 14.dp))
                    else -> list!!.take(8).forEachIndexed { i, p ->
                        Row(Modifier.padding(top = if (i == 0) 16.dp else 10.dp), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                            Text(hhmm(p.start), style = MaterialTheme.typography.titleMedium, color = if (i == 0) Ink.AccentSoft else Ink.Muted, modifier = Modifier.width(48.dp))
                            Column(Modifier.weight(1f)) {
                                Text(p.title, style = if (i == 0) MaterialTheme.typography.titleLarge else MaterialTheme.typography.titleMedium,
                                    color = if (i == 0) Ink.Text else Ink.Soft, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                if (i == 0) {
                                    ProgressLine(p, Modifier.fillMaxWidth().padding(vertical = 6.dp))
                                    p.description?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = Ink.Muted, maxLines = 3, overflow = TextOverflow.Ellipsis) }
                                    // Channels with catch-up: start the current programme from its beginning.
                                    if (ch.archive && p.start < System.currentTimeMillis()) {
                                        MainButton(stringResource(R.string.watch_from_start), { onReplay(ch, p) }, Modifier.padding(top = 8.dp), primary = false)
                                    }
                                }
                            }
                        }
                    }
                }
                Text(stringResource(R.string.guide_keys), style = MaterialTheme.typography.labelLarge, color = Ink.Muted, modifier = Modifier.padding(top = 22.dp))
            }
        }
    }
}
