package nl.boschtv.tv.player

import nl.boschtv.tv.ui.LogoPicture
import nl.boschtv.tv.ui.floatingPanel
import androidx.compose.foundation.layout.widthIn
import nl.boschtv.tv.data.sport.LiveSport
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.animation.core.animateFloat
import kotlinx.coroutines.flow.first
import android.os.Bundle
import android.view.KeyEvent
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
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
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.lifecycleScope
import androidx.media3.common.Player
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import androidx.tv.material3.Icon
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import coil.compose.AsyncImage
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import nl.boschtv.tv.App
import nl.boschtv.tv.R
import nl.boschtv.tv.core.CameraKind
import nl.boschtv.tv.core.CameraSet
import nl.boschtv.tv.core.Cameras
import nl.boschtv.tv.data.LiveChannel
import nl.boschtv.tv.ui.programme
import nl.boschtv.tv.data.db.ProgrammeEntity
import nl.boschtv.tv.data.on
import nl.boschtv.tv.ui.BoschTheme
import nl.boschtv.tv.ui.ChoiceRow
import nl.boschtv.tv.ui.PanelHeader
import nl.boschtv.tv.ui.PanelSection
import nl.boschtv.tv.ui.IconAction
import nl.boschtv.tv.ui.Ink
import nl.boschtv.tv.ui.MainButton
import nl.boschtv.tv.ui.Sym
import nl.boschtv.tv.ui.Texts
import nl.boschtv.tv.ui.Tile
import nl.boschtv.tv.ui.languageName
import nl.boschtv.tv.ui.vector

/** What is over the picture right now. Only one of the panels is open at a time. */
enum class LivePanel { NONE, CHANNELS, SETTINGS, INFO, GUIDE, MATCH, MOMENTS, SEARCH, NOTICES, CAMERAS, OTHERS }

/** The settings panel's pages: its main list, and the list each line opens. */
enum class SettingsPage { MAIN, VERSION, SOUND, SUBTITLES, SIZE, SLEEP }

/** One clip on the box: what it is ("⚽ 23' Pavlidis · AZ – Sturm Graz") and its file. */
data class ClipItem(val label: String, val file: java.io.File)

/** Clips fetched to the box, played one after the other in a window over the programme ([ClipSize]) or full screen. */
data class ClipShow(val items: List<ClipItem>, val id: Long = System.nanoTime())

/** A short line bottom right ("⚽ 23' Pavlidis · added to Moments"); OK while it shows does [action]. */
/** [alert]: a match alert, which has a card or a small line of its own. */
data class LiveNote(val title: String, val text: String, val action: (() -> Unit)?, val alert: nl.boschtv.tv.data.sport.MatchAlerts.Alert? = null, val id: Long = System.nanoTime())

/** Moments saved for the break: at half time of the match being watched, or when the programme ends ([until]). */
data class BreakQueue(val moments: List<LiveSport.MatchMoment>, val halfTime: Boolean, val until: Long, val offered: Boolean = false,
                      /** The show it waits for ("ESPN Classics"): its end is the break. */ val show: String = "",
                      /** Kept in the second half: offered at full time, not at the half time already past. */ val fullTime: Boolean = false)

enum class ClipSize(val width: Float) { SMALL(0.4f), BIG(0.6f), FULL(1f) }

class LiveScreenUi {
    var note by mutableStateOf<LiveNote?>(null)
    /** Goals and cards of the matches on the viewer's channels with catch-up, newest match first. */
    var moments by mutableStateOf<List<LiveSport.MatchMoment>>(emptyList())
    var queue by mutableStateOf<BreakQueue?>(null)
    var clipShow by mutableStateOf<ClipShow?>(null)
    var clipSize by mutableStateOf(ClipSize.FULL)
    /** The clip's player while one plays: Left and Right skip in it. */
    var clipPlayer: Player? = null
    /** The clip being fetched ("⚽ 23' Pavlidis"), while the programme waits. */
    var clipLoading by mutableStateOf<String?>(null)
    var panel by mutableStateOf(LivePanel.NONE)
    var page by mutableStateOf(SettingsPage.MAIN)
    var banner by mutableStateOf(false)
    /** The playback bar (the film player's): while paused, and a few seconds after a key. */
    var bar by mutableStateOf(false)
    var digits by mutableStateOf("")
    /** A programme whose actions are open (Watch later, Remind me, Follow). */
    var actions by mutableStateOf<Pair<LiveChannel, ProgrammeEntity>?>(null)
    val grid = TimelineUi()
    /** A key this app does not know, last pressed: shown in the info panel, to find out what a remote sends. */
    var unknownKey by mutableStateOf<String?>(null)
    /** The match, race or tournament on the channel being watched: the settings offer its other channels. */
    var event by mutableStateOf<nl.boschtv.tv.data.sport.LiveSport.Match?>(null)

    /** The match on this channel, also before kick-off: its line-ups come in then. */
    var match by mutableStateOf<nl.boschtv.tv.data.sport.LiveSport.Match?>(null)
    /** [match] once it has begun. */
    val begun get() = match?.takeIf { it.event.state != nl.boschtv.tv.data.sport.EventState.PRE }
    /** The cameras of the race on the channel being watched (drivers, track map): a button in the bar. */
    var cameras by mutableStateOf<CameraSet<LiveChannel>?>(null)
    /** Where that race and the championship stand. */
    var race by mutableStateOf<nl.boschtv.tv.data.sport.RaceBoard?>(null)
    /** The darts or tennis tournament or the fight night on the channel being watched: its schedule and results are a button in the bar. */
    var tournament by mutableStateOf<nl.boschtv.tv.data.sport.LiveSport.Match?>(null)
    /** What is on is a match shown again (its programme's start): said in the banner and the bar. */
    var repeatAt by mutableStateOf<Long?>(null)
}

/**
 * Live TV full screen. OK opens the channel list, holding OK (or Menu) the settings; Info, Guide, the
 * channel keys, the numbers, the colour keys and the media keys do what they say. Back closes what is
 * open, goes back to live after a pause, and then returns to the Live TV page, which keeps playing the
 * channel in its big picture: the stream is not opened again ([LiveSession]).
 */
class LiveActivity : ComponentActivity() {
    override fun attachBaseContext(newBase: android.content.Context) = super.attachBaseContext(nl.boschtv.tv.ui.AppLanguage.wrap(newBase))

    private val c by lazy { (application as App).container }
    private val session by lazy { c.liveSession }
    private val s get() = session.state
    private val ui = LiveScreenUi()
    private var bannerJob: Job? = null
    private var barJob: Job? = null
    private var digitJob: Job? = null
    private lateinit var frameRate: FrameRateMatch
    private var media: androidx.media3.session.MediaSession? = null
    /** OK is down: a short press opens the channel list, a long one the settings. */
    private var okDown = false
    private var okLong = false
    /** OK went down in the guide: only then is its release for the guide (not that of the button that opened it). */
    private var gridOk = false
    private val screenOn = object : Player.Listener {
        override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) = keepOn()
        override fun onPlaybackStateChanged(playbackState: Int) = keepOn()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val player = session.player
        player.volume = 1f
        player.addListener(screenOn)
        keepOn()
        frameRate = FrameRateMatch(this, player)
        // Lets the TV and a voice assistant ("pause the TV") steer live TV through our own pause and resume,
        // which keep track of how far behind live the picture is.
        val steered = object : androidx.media3.common.ForwardingPlayer(player) {
            override fun pause() { session.pause(); showBar() }
            override fun play() { if (s.paused) session.resume() else super.play() }
            override fun setPlayWhenReady(playWhenReady: Boolean) { if (playWhenReady) play() else pause() }
        }
        media = runCatching { androidx.media3.session.MediaSession.Builder(this, steered).setId("live-${System.nanoTime()}").build() }.getOrNull()
        setContent { BoschTheme { Screen() } }
        val wanted = intent.getLongExtra(Playback.CHANNEL, 0).takeIf { it != 0L }
        session.attach(this)
        val replayAt = intent.getLongExtra(Playback.REPLAY_START, 0)
        lifecycleScope.launch {
            session.start(wanted)
            // Opened to watch a programme that already aired, from the archive.
            val ch = s.current
            val p = if (replayAt > 0 && ch != null) session.schedule(ch, 4, replayAt - 1).let { l -> l.firstOrNull { it.start == replayAt } ?: l.firstOrNull { replayAt >= it.start && replayAt < it.stop } } else null
            if (ch != null && p != null) { session.replay(ch, p); showBar() } else showBanner()
            // Opened from a goal's notification: that goal again, at once.
            val ev = intent.getStringExtra(Playback.EVENT)
            val mk = intent.getStringExtra(Playback.MOMENT)
            if (ev != null && mk != null && !replayMoment(ev, mk, s.current)) note(LiveNote(Texts.get(R.string.no_clip), "", null))
            // Opened from the Live TV page's "TV guide" or "All channels".
            when (intent.getStringExtra(Playback.PANEL)) {
                "guide" -> open(LivePanel.GUIDE)
                "channels" -> open(LivePanel.CHANNELS)
            }
        }
        lifecycleScope.launch {
            while (true) {
                delay(1000)
                // The sleep timer ran out: stop and leave the app, so the TV can go to sleep by itself.
                if (c.sleep.due()) finishAffinity()
                // Paused, the bar is there, also after a panel closes. Playing it stays away until a key, behind live too.
                if (ui.clipShow == null && s.paused && !ui.bar && ui.panel == LivePanel.NONE) showBar()
            }
        }
    }

    private fun keepOn() {
        val p = session.player
        val on = p.playWhenReady && (p.playbackState == Player.STATE_READY || p.playbackState == Player.STATE_BUFFERING)
        val flag = android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
        if (on) window.addFlags(flag) else window.clearFlags(flag)
    }

    override fun onStart() { super.onStart(); session.attach(this) }
    override fun onStop() { super.onStop(); closeClip(); if (isFinishing) session.notHere(); session.detach(this) }

    /** "⚽ 23' Pavlidis", with the match when it is not the one on this channel. */
    private fun momentLabel(mm: LiveSport.MatchMoment): String {
        val text = nl.boschtv.tv.ui.momentText(mm.moment)
        if (mm.channel.family == s.current?.family) return text
        val e = mm.match.event
        return "$text · ${e.home?.shortName.orEmpty()} ${e.home?.score ?: 0}–${e.away?.score ?: 0} ${e.away?.shortName.orEmpty()}"
    }

    private var noteJob: kotlinx.coroutines.Job? = null

    /** A note for [ms]; a newer one takes its place. */
    private fun note(n: LiveNote, ms: Long = 8_000) {
        ui.note = n
        noteJob?.cancel()
        noteJob = lifecycleScope.launch { delay(ms); if (ui.note?.id == n.id) ui.note = null }
    }

    /** Keeps [mm] for the break (again: takes it out). Offered at half time of the match on, else when the programme ends. */
    private fun saveForBreak(mm: LiveSport.MatchMoment) {
        val q = ui.queue
        val list = q?.moments.orEmpty().let { l -> if (l.any { it.key == mm.key }) l.filter { it.key != mm.key } else l + mm }
        ui.queue = if (list.isEmpty()) null else BreakQueue(list, halfTime = q?.halfTime ?: (ui.begun?.event?.sport == nl.boschtv.tv.data.sport.Sport.SOCCER),
            fullTime = q?.fullTime ?: (ui.match?.event?.secondHalf == true),
            show = q?.show ?: s.programmes.firstOrNull()?.title.orEmpty(),
            until = q?.until ?: (s.programmes.firstOrNull()?.stop ?: (System.currentTimeMillis() + 45 * 60_000)))
    }

    private var clipJob: kotlinx.coroutines.Job? = null

    /**
     * Goals or cards, fetched from catch-up to the box and played one after the other in a window over the
     * programme. Only ever on request. On a line with one stream the programme stops for the second or two
     * the fetch takes, then goes on where it was. A single moment of this channel that cannot be fetched
     * plays in the programme's place from catch-up instead.
     */
    private fun watchClips(list: List<LiveSport.MatchMoment>) {
        if (list.isEmpty()) return
        closeClip()
        clipJob = lifecycleScope.launch {
            ui.clipLoading = if (list.size == 1) momentLabel(list[0]) else Texts.get(R.string.n_moments, list.size)
            // The clock times first (from ESPN), while the programme still plays.
            val times = list.mapNotNull { mm -> runCatching { c.sport.timeOf(mm) }.getOrNull()?.let { mm to it } }
            // A goal just scored is not in catch-up yet (the TV shows it later than it fell): wait for it,
            // up to a few minutes, with "Fetching" on screen; the programme plays on meanwhile.
            val ready = times.maxOfOrNull { session.clipReadyAt(it.second) } ?: 0L
            val wait = ready - System.currentTimeMillis()
            if (wait in 1..(4 * 60_000L)) delay(wait)
            val wanted = times.mapNotNull { (mm, at) ->
                session.clipSources(at, mm.channel).takeIf { it.isNotEmpty() }?.let { Triple(mm, at, it) }
            }
            if (wanted.isEmpty()) { ui.clipLoading = null; note(LiveNote(Texts.get(R.string.no_clip), list[0].let(::momentLabel), null)); return@launch }
            val spare = c.prefs.account.first().maxConnections > 1
            if (!spare) session.hold()
            val items = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
                val tries = ClipTries()
                wanted.mapNotNull { (mm, _, sources) ->
                    val file = java.io.File(cacheDir, "clip-${System.nanoTime()}.ts")
                    val ok = tries.first(sources) { src ->
                        runCatching { ClipFetch.fetch(c.http, src.url, src.from, src.to, file) }
                            .onFailure { android.util.Log.w("BoschTV", "clip: fetch failed: ${it.javaClass.simpleName}") }.getOrDefault(false)
                            .also { if (!it) android.util.Log.w("BoschTV", "clip: no catch-up from copy ${src.copy}") }
                    }
                    if (ok) ClipItem(momentLabel(mm), file) else { file.delete(); null }
                }
            }
            if (!spare) session.release()
            ui.clipLoading = null
            if (items.isNotEmpty()) {
                // One picture at a time: the clip takes the whole screen and the box's video decoder; the
                // programme goes on underneath without sound or picture, and is back when the clip ends.
                ui.clipSize = ClipSize.FULL
                session.picture(false)
                session.mute(true)
                ui.clipShow = ClipShow(items)
            } else {
                note(LiveNote(Texts.get(R.string.no_clip), momentLabel(wanted.first().first), null))
            }
        }
    }

    /** A goal or card of a match again, as a clip (from a notification). False when it is not to be found. */
    private suspend fun replayMoment(event: String, moment: String, channel: LiveChannel?): Boolean =
        when (val f = Replays.find(c, event, moment, channel)) {
            is Replays.Found.Moment -> { watchClips(listOf(f.mm)); true }
            is Replays.Found.Unsure -> { note(LiveNote(Texts.get(R.string.no_clip_unsure), f.title, null)); true }
            Replays.Found.Gone -> false
        }

    private fun closeClip() {
        clipJob?.cancel()
        if (ui.clipLoading != null) { ui.clipLoading = null; session.release() }
        val show = ui.clipShow ?: return
        ui.clipShow = null
        ui.clipPlayer = null
        session.picture(true)
        session.mute(false)
        show.items.forEach { it.file.delete() }
    }

    override fun onDestroy() {
        super.onDestroy()
        frameRate.release()
        session.player.removeListener(screenOn)
        media?.release(); media = null
    }

    private fun showBanner() {
        ui.banner = true
        bannerJob?.cancel()
        bannerJob = lifecycleScope.launch { delay(5000); ui.banner = false; s.hint = null }
    }

    /** The playback bar, away again a few seconds after the last key unless paused. */
    private fun showBar() {
        ui.bar = true
        barJob?.cancel()
        barJob = lifecycleScope.launch { delay(6000); while (s.paused) delay(1000); ui.bar = false }
    }

    private fun open(panel: LivePanel, page: SettingsPage = SettingsPage.MAIN) {
        ui.panel = panel; ui.page = page; ui.banner = false; ui.bar = false
        if (panel == LivePanel.GUIDE) {
            val g = ui.grid
            g.show(s.zapGroup, s.zapList, onChannel())
            g.open(g.row)
            lifecycleScope.launch { g.lists = guideLists() }
        }
    }

    /** The channel you are on; with a camera of a race on screen that is the broadcast it belongs to. */
    private fun onChannel(): String? = (s.broadcast ?: s.current)?.family

    /** Every list there is something in, as in the list of channels. */
    private suspend fun guideLists(): List<Pair<String, String>> =
        (if (s.favorites.isEmpty() && s.zapGroup != GROUP_FAVORITES) emptyList() else listOf(GROUP_FAVORITES to Texts.get(R.string.favorites))) +
            c.live.snapshot().groups.map { it.id to it.name } + (GROUP_ALL to Texts.get(R.string.all_channels))

    private var listJob: Job? = null

    /** Another list of channels in the guide. Up and Down while watching follow it once a channel is chosen there. */
    private fun guideList(id: String) {
        val g = ui.grid
        g.list = id
        listJob?.cancel()
        listJob = lifecycleScope.launch { g.show(id, session.channelsOf(id), onChannel()) }
    }

    /** A channel was chosen in the guide: Up and Down go through the list it was chosen from. */
    private fun zapAsGuide() {
        if (ui.panel == LivePanel.GUIDE) { s.zapGroup = ui.grid.listShown; s.zapList = ui.grid.channels }
    }

    private fun close() { ui.panel = LivePanel.NONE; ui.page = SettingsPage.MAIN }

    private fun zap(delta: Int) {
        val list = s.zapList
        if (list.isEmpty()) return
        // On a camera of a race the channel is still the broadcast it belongs to.
        val i = list.indexOfFirst { it.family == (s.broadcast ?: s.current)?.family }
        session.tune(list[((if (i < 0) 0 else i + delta) % list.size + list.size) % list.size])
        showBanner()
    }

    /** Shows a camera of the race in place of the broadcast; [ch] can be a broadcast itself, the same one or another. */
    private fun camera(ch: LiveChannel, immediate: Boolean = true) {
        val main = ui.cameras?.broadcast
        session.tune(ch, immediate, broadcast = main?.takeIf { ui.cameras?.feeds.orEmpty().none { it.family == ch.family } })
    }

    private var camerasSaid = false

    /** The next camera ([delta] -1: the one before), round and round, the broadcast included. */
    private fun nextCamera(delta: Int) {
        val list = ui.cameras?.all.orEmpty()
        if (list.isEmpty()) return
        val i = list.indexOfFirst { it.family == s.current?.family }
        camera(list[((if (i < 0) 0 else i + delta) % list.size + list.size) % list.size], immediate = false)
        showBanner()
    }

    private fun pick(group: String, list: List<LiveChannel>, ch: LiveChannel) {
        s.zapGroup = group; s.zapList = list
        close()
        if (ch.family != s.current?.family || s.replay != null || s.behind) session.tune(ch, immediate = true)
        showBanner()
    }

    private fun digit(d: Int) {
        ui.digits = (ui.digits + d).takeLast(4)
        digitJob?.cancel()
        digitJob = lifecycleScope.launch {
            delay(1400)
            val n = ui.digits.toIntOrNull(); ui.digits = ""
            // The number on the channel (its place in the full list), whatever list is being zapped.
            val all = session.channelsOf(GROUP_ALL)
            all.firstOrNull { it.number == n }?.let { ch ->
                if (s.zapList.none { it.family == ch.family }) { s.zapGroup = GROUP_ALL; s.zapList = all }
                session.tune(ch, immediate = true); showBanner()
            }
        }
    }

    private fun toggleFavorite(ch: LiveChannel? = s.current) {
        ch ?: return
        lifecycleScope.launch { c.library.toggleFavorite(ch.copies) }
    }

    private fun cycleSize() {
        val next = PictureSize.entries[(s.size.ordinal + 1) % PictureSize.entries.size]
        session.setSize(next)
        s.hint = Texts.get(next.label)
        showBanner()
    }

    /** OK on a programme in the guide: watch it now, from the start, or see what can be done with it. */
    private fun guideOk() {
        val g = ui.grid
        val ch = g.channels.getOrNull(g.row) ?: return
        val p = g.selected(g.channels)
        val now = System.currentTimeMillis()
        when {
            p == null || p.start <= now && p.stop > now -> {
                zapAsGuide()
                close()
                if (ch.family != s.current?.family || s.replay != null || s.behind) session.tune(ch, immediate = true)
                showBanner()
            }
            else -> ui.actions = ch to p
        }
    }

    // Lint wrongly flags the documented super.dispatchKeyEvent call as restricted (androidx.core marker).
    @android.annotation.SuppressLint("RestrictedApi")
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (BackGuard.skips(event)) return true
        val code = event.keyCode
        // The stream is on another device: the question has the remote.
        if (s.elsewhere != null) {
            if (code == KeyEvent.KEYCODE_BACK) { if (event.action == KeyEvent.ACTION_DOWN) finish(); return true }
            return startsPlayer(code) || super.dispatchKeyEvent(event)
        }
        // What to be told of a match and how: that panel has every key, its Back too.
        if (nl.boschtv.tv.ui.AlertPanel.shown.value != null) return super.dispatchKeyEvent(event)
        val ok = code == KeyEvent.KEYCODE_DPAD_CENTER || code == KeyEvent.KEYCODE_ENTER || code == KeyEvent.KEYCODE_NUMPAD_ENTER
        // Watching with nothing open: a short OK brings up the playback bar (pause, back and forward: a Google
        // TV remote has no play key), a long one the settings. Decided on release (or once it is held), so
        // the press never lands on the first button of what it opened. Left opens the channel list.
        // A note with something to do (open Moments, watch the saved ones): OK does it, Back closes the note.
        ui.note?.let { n ->
            if (n.action != null && ui.clipShow == null && ui.panel == LivePanel.NONE && !ui.bar && ui.actions == null) {
                if (ok) { if (event.action == KeyEvent.ACTION_UP) { ui.note = null; n.action.invoke() }; return true }
                if (code == KeyEvent.KEYCODE_BACK && event.action == KeyEvent.ACTION_DOWN) { ui.note = null; return true }
            }
        }
        // A clip playing: Left and Right 10 seconds back and on (the moment may fall a little earlier or later
        // than the clip expects), OK pause, Back or Down the programme again.
        if (ui.clipShow != null && ui.panel == LivePanel.NONE && !ui.bar && ui.actions == null) {
            val cp = ui.clipPlayer
            if (ok) { if (event.action == KeyEvent.ACTION_UP) cp?.let { if (it.isPlaying) it.pause() else it.play() }; return true }
            if (event.action == KeyEvent.ACTION_DOWN) when (code) {
                KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_DPAD_DOWN -> { closeClip(); return true }
                KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_MEDIA_REWIND -> { cp?.let { it.seekTo((it.currentPosition - 10_000).coerceAtLeast(0)) }; return true }
                KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> { cp?.let { if (it.duration > 0 && it.currentPosition + 10_000 >= it.duration) closeClip() else it.seekTo(it.currentPosition + 10_000) }; return true }
                KeyEvent.KEYCODE_DPAD_UP -> return true
            }
        }
        if (ok && ui.panel == LivePanel.NONE && !ui.bar && ui.actions == null) {
            when (event.action) {
                KeyEvent.ACTION_DOWN -> {
                    if (event.repeatCount == 0) { okDown = true; okLong = false }
                    else if (okDown && !okLong && event.repeatCount >= 2) { okLong = true; open(LivePanel.SETTINGS) }
                }
                KeyEvent.ACTION_UP -> { if (okDown && !okLong) { barOnPlay = true; showBar() }; okDown = false }
            }
            return true
        }
        // In the guide too: a short OK is the programme, a long one goes to the strip of days.
        if (ok && ui.panel == LivePanel.GUIDE && ui.actions == null && !okDown) {
            val g = ui.grid
            when (event.action) {
                KeyEvent.ACTION_DOWN -> {
                    if (event.repeatCount == 0) { gridOk = true; okLong = false }
                    else if (gridOk && !okLong && event.repeatCount >= 2) { okLong = true; if (g.onDays) g.leaveStrips() else g.onDays = true }
                }
                KeyEvent.ACTION_UP -> { if (gridOk && !okLong) { if (g.onDays) g.leaveStrips() else guideOk() }; gridOk = false }
            }
            return true
        }
        // The OK that opened a panel is still held: its repeats and release are not for the panel.
        if (ok && okDown) { if (event.action == KeyEvent.ACTION_UP) okDown = false; return true }
        if (event.action != KeyEvent.ACTION_DOWN) return super.dispatchKeyEvent(event)

        if (ui.actions != null) {
            if (code == KeyEvent.KEYCODE_BACK) { ui.actions = null; return true }
            return super.dispatchKeyEvent(event)
        }
        // Keys that do the same wherever you are.
        when (code) {
            KeyEvent.KEYCODE_INFO -> { if (ui.panel == LivePanel.INFO) close() else open(LivePanel.INFO); return true }
            KeyEvent.KEYCODE_GUIDE -> { if (ui.panel == LivePanel.GUIDE) close() else open(LivePanel.GUIDE); return true }
            KeyEvent.KEYCODE_SEARCH -> { if (ui.panel != LivePanel.SEARCH) open(LivePanel.SEARCH); return true }
            KeyEvent.KEYCODE_MENU, KeyEvent.KEYCODE_SETTINGS -> { if (ui.panel == LivePanel.SETTINGS) close() else open(LivePanel.SETTINGS); return true }
            KeyEvent.KEYCODE_CAPTIONS -> { session.toggleSubtitles(); showBanner(); return true }
            KeyEvent.KEYCODE_MEDIA_AUDIO_TRACK -> { session.nextAudio(); s.hint = s.audio.firstOrNull { it.selected }?.label; showBanner(); return true }
            KeyEvent.KEYCODE_TV_ZOOM_MODE -> { cycleSize(); return true }
            KeyEvent.KEYCODE_PROG_RED -> { toggleFavorite(); showBanner(); return true }
            KeyEvent.KEYCODE_PROG_GREEN -> { open(LivePanel.SETTINGS, SettingsPage.VERSION); return true }
            KeyEvent.KEYCODE_PROG_YELLOW -> { open(LivePanel.SETTINGS, SettingsPage.SOUND); return true }
            KeyEvent.KEYCODE_PROG_BLUE -> { open(LivePanel.SETTINGS, SettingsPage.SIZE); return true }
            KeyEvent.KEYCODE_LAST_CHANNEL -> { s.previous?.let { session.tune(it, immediate = true); showBanner() }; return true }
            KeyEvent.KEYCODE_MEDIA_STOP -> { finish(); return true }
        }
        if (ui.panel == LivePanel.GUIDE) {
            val g = ui.grid
            val list = g.channels
            if (g.onLists) when (code) {
                KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_MEDIA_PREVIOUS -> { g.nextList(-1)?.let(::guideList); return true }
                KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_MEDIA_NEXT -> { g.nextList(1)?.let(::guideList); return true }
                KeyEvent.KEYCODE_DPAD_UP -> { g.onLists = false; return true }
            }
            if (g.onDays) when (code) {
                KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_MEDIA_PREVIOUS -> { g.pickDay(g.dayShown() - 1); return true }
                KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_MEDIA_NEXT -> { g.pickDay(g.dayShown() + 1); return true }
                KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_BACK -> { g.leaveStrips(); return true }
                KeyEvent.KEYCODE_DPAD_DOWN -> { g.toLists(); return true }
                KeyEvent.KEYCODE_CHANNEL_UP, KeyEvent.KEYCODE_CHANNEL_DOWN, KeyEvent.KEYCODE_PAGE_UP, KeyEvent.KEYCODE_PAGE_DOWN -> g.leaveStrips()
            }
            when (code) {
                KeyEvent.KEYCODE_DPAD_UP -> g.move(list, 0, -1)
                KeyEvent.KEYCODE_DPAD_DOWN -> if (g.row < list.size - 1) g.move(list, 0, 1) else g.onDays = true
                KeyEvent.KEYCODE_CHANNEL_UP, KeyEvent.KEYCODE_PAGE_DOWN -> g.move(list, 0, 6)
                KeyEvent.KEYCODE_CHANNEL_DOWN, KeyEvent.KEYCODE_PAGE_UP -> g.move(list, 0, -6)
                KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_MEDIA_REWIND -> g.move(list, -1, 0)
                KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> g.move(list, 1, 0)
                KeyEvent.KEYCODE_MEDIA_NEXT -> g.day(list, 1)
                KeyEvent.KEYCODE_MEDIA_PREVIOUS -> g.day(list, -1)
                KeyEvent.KEYCODE_BACK -> close()
                else -> return super.dispatchKeyEvent(event)
            }
            return true
        }
        if (ui.panel != LivePanel.NONE) {
            if (code == KeyEvent.KEYCODE_BACK) {
                if (ui.panel == LivePanel.SETTINGS && ui.page != SettingsPage.MAIN) ui.page = SettingsPage.MAIN else close()
                return true
            }
            return super.dispatchKeyEvent(event)
        }
        val shifted = s.replay != null || s.behind
        // The playback bar is up: its buttons take OK and the arrows; Left and Right on Play skip.
        if (ui.bar) {
            when (code) {
                // Playing behind live it only puts the bar away, as in a film; the next Back goes to live.
                KeyEvent.KEYCODE_BACK -> { ui.bar = false; if (shifted && s.paused) { session.goLive(); showBanner() }; return true }
                KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_MEDIA_PLAY, KeyEvent.KEYCODE_MEDIA_PAUSE -> { if (event.repeatCount == 0) session.togglePause(); showBar(); return true }
                KeyEvent.KEYCODE_MEDIA_REWIND -> { session.skip(-30_000); showBar(); return true }
                KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> { session.skip(30_000); showBar(); return true }
                KeyEvent.KEYCODE_DPAD_LEFT -> if (barOnPlay) { session.skip(-30_000); showBar(); return true }
                KeyEvent.KEYCODE_DPAD_RIGHT -> if (barOnPlay) { session.skip(30_000); showBar(); return true }
                // Up and down still zap while watching live; behind live they would lose your place.
                KeyEvent.KEYCODE_CHANNEL_UP, KeyEvent.KEYCODE_CHANNEL_DOWN -> if (shifted) return true else ui.bar = false
            }
            showBar()
            return super.dispatchKeyEvent(event)
        }
        when (code) {
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_MEDIA_PAUSE -> { if (event.repeatCount == 0) { session.togglePause(); showBar() } }
            KeyEvent.KEYCODE_MEDIA_PLAY -> { if (s.paused) session.resume(); if (shifted) showBar() }
            KeyEvent.KEYCODE_MEDIA_REWIND -> { session.skip(-30_000); showBar() }
            KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> { if (shifted) { session.skip(30_000); showBar() } }
            // Arrows follow the channel list: down is the next channel (1 -> 2), up the previous one.
            // On a camera of a race they go from camera to camera; the channel keys still change the channel.
            KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_MEDIA_NEXT -> if (!shifted) { if (s.broadcast != null) nextCamera(1) else zap(1) }
            KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_MEDIA_PREVIOUS -> if (!shifted) { if (s.broadcast != null) nextCamera(-1) else zap(-1) }
            KeyEvent.KEYCODE_CHANNEL_UP -> if (!shifted) zap(1)
            KeyEvent.KEYCODE_CHANNEL_DOWN -> if (!shifted) zap(-1)
            KeyEvent.KEYCODE_DPAD_LEFT -> if (shifted) { session.skip(-30_000); showBar() } else open(LivePanel.CHANNELS)
            KeyEvent.KEYCODE_DPAD_RIGHT -> if (shifted) { session.skip(30_000); showBar() } else open(LivePanel.GUIDE)
            in KeyEvent.KEYCODE_0..KeyEvent.KEYCODE_9 -> digit(code - KeyEvent.KEYCODE_0)
            in KeyEvent.KEYCODE_NUMPAD_0..KeyEvent.KEYCODE_NUMPAD_9 -> digit(code - KeyEvent.KEYCODE_NUMPAD_0)
            KeyEvent.KEYCODE_BACK -> when {
                shifted -> { session.goLive(); showBanner() }
                s.broadcast != null -> { session.tune(s.broadcast!!, immediate = true); showBanner() }
                ui.banner -> ui.banner = false
                else -> finish()
            }
            else -> {
                if (code !in passOn) {
                    ui.unknownKey = KeyEvent.keyCodeToString(code)
                    android.util.Log.i("BoschTV", "live: unhandled key ${KeyEvent.keyCodeToString(code)} ($code, scan ${event.scanCode})")
                }
                return super.dispatchKeyEvent(event)
            }
        }
        return true
    }

    /** Keys the system handles itself: not reported as unknown. */
    private val passOn = setOf(
        KeyEvent.KEYCODE_VOLUME_UP, KeyEvent.KEYCODE_VOLUME_DOWN, KeyEvent.KEYCODE_VOLUME_MUTE, KeyEvent.KEYCODE_MUTE,
        KeyEvent.KEYCODE_HOME, KeyEvent.KEYCODE_POWER, KeyEvent.KEYCODE_TV_POWER, KeyEvent.KEYCODE_SEARCH,
        KeyEvent.KEYCODE_ASSIST, KeyEvent.KEYCODE_VOICE_ASSIST, KeyEvent.KEYCODE_TV_INPUT, KeyEvent.KEYCODE_SLEEP, KeyEvent.KEYCODE_WAKEUP,
    )

    /** Whether the playback bar's Play button has the remote (then Left and Right skip). */
    private var barOnPlay = true

    @Composable
    private fun Screen() {
        val player = session.player
        val c = nl.boschtv.tv.ui.rememberContainer()
        LaunchedEffect(s.current?.family) {
            val family = s.current?.family
            // What the Live TV page knew already, at once: looking again can take a while, and until then there was no other channel to switch to.
            ui.event = family?.let { c.sport.knownOn(it) }
            ui.match = ui.event?.takeIf { LiveSport.hasStats(it.event) }
            // What the guide says is on: a channel named after Formula 1 shows darts too.
            kotlinx.coroutines.withTimeoutOrNull(1_500) { while (s.guideOf != family) delay(100) }
            try { while (true) {
                val on = family?.let { f -> runCatching { c.sport.onChannel(f) }.getOrNull() }
                ui.event = on
                val racing = on?.takeIf { it.event.sport == nl.boschtv.tv.data.sport.Sport.F1 }
                ui.cameras = s.current?.let { ch -> runCatching { c.live.cameras(ch, race = racing != null, broadcast = s.broadcast, showing = racing?.versions.orEmpty().map { it.channel },
                    other = nl.boschtv.tv.data.sport.SportTile.otherSport(on?.event, (s.passed ?: s.programmes.firstOrNull()).takeIf { s.guideOf == family })) }.getOrNull() }
                if (ui.cameras == null && ui.panel == LivePanel.CAMERAS) close()
                if (ui.panel == LivePanel.OTHERS && !s.refused && others().isEmpty() && commentary().isEmpty()) close()
                // Said once, the first time there are any: OK opens them.
                if (ui.cameras != null && !camerasSaid && s.broadcast == null && ui.panel == LivePanel.NONE && ui.note == null) {
                    camerasSaid = true
                    note(LiveNote(Texts.get(R.string.cameras), Texts.get(R.string.cameras_note), { open(LivePanel.CAMERAS) }))
                }
                ui.match = on
                    ?.takeIf { LiveSport.hasStats(it.event) }
                c.alerts.watching(ui.begun?.event.takeIf { s.replay == null }, s.current)
                // The last answer stays when the scoreboard doesn't give one now.
                ui.race = if (ui.cameras == null && racing == null) null else c.sport.race().takeIf { it.weekend.isNotEmpty() || it.standings != null } ?: ui.race
                // A boxing night is from the guide: only once its card is found there is something to show.
                ui.tournament = on?.takeIf { it.event.tournament?.let { t -> t.known || c.sport.night(t).known } == true }
                if (ui.match == null && ui.race == null && ui.tournament == null && ui.panel == LivePanel.MATCH) close()
                val at = System.currentTimeMillis()
                ui.repeatAt = family?.let { f -> runCatching { c.sport.repeatOn(f, at, at + 1) }.getOrNull() }?.start
                delay(if (c.sport.settled) 60_000 else 10_000)
            } } finally { c.alerts.left() }
        }
        // The Moments list, once a minute (today's scoreboard is fetched once a minute anyway). A goal or red
        // card that is new gets a short note; nothing is fetched or stopped for it.
        LaunchedEffect(Unit) {
            var seen: Set<String>? = null
            while (true) {
                val list = runCatching { c.sport.moments() }.getOrDefault(ui.moments)
                ui.moments = list
                val old = seen
                // A match with alerts on says so itself (below), with the score: not twice. Nor with its score hidden.
                // And only while a football match is on here: anyone watching something else did not ask for football.
                if (old != null && ui.begun?.event?.sport == nl.boschtv.tv.data.sport.Sport.SOCCER) list.firstOrNull { it.key !in old && nl.boschtv.tv.data.sport.Scores.visible(it.match.event) && it.moment.kind != nl.boschtv.tv.data.sport.MomentKind.YELLOW && nl.boschtv.tv.data.sport.MatchAlerts.keysOf(it.match).none { k -> k in c.alerts.on.value } && !c.alerts.followed(it.match.event) }?.let { mm ->
                    note(LiveNote(momentLabel(mm), Texts.get(R.string.moment_added), { open(LivePanel.MOMENTS) }))
                }
                seen = list.mapTo(HashSet()) { it.key }
                delay(60_000)
            }
        }
        // Alerts for a match you asked them for: a note, and OK goes to its channel when it is on another one.
        LaunchedEffect(Unit) {
            c.alerts.alerts.collect { a ->
                if (a.look == nl.boschtv.tv.data.sport.AlertLook.LIST) return@collect
                val (title, line) = nl.boschtv.tv.ui.alertText(a)
                val mo = nl.boschtv.tv.data.sport.MatchAlerts.momentOf(a.change)
                val ch = a.channel?.takeIf { it.family != s.current?.family && a.change !is nl.boschtv.tv.data.sport.MatchAlerts.Change.FullTime }
                // A goal or a card: OK plays it again (fetched as soon as catch-up has it). Anything else: OK goes to the match.
                val action: (() -> Unit)? = when {
                    a.look == nl.boschtv.tv.data.sport.AlertLook.LINE -> null
                    mo != null && a.channel?.archive == true -> { { lifecycleScope.launch { if (!replayMoment(a.event.id, nl.boschtv.tv.data.sport.MatchAlerts.momentKey(mo), a.channel)) ch?.let { session.tune(it, immediate = true); showBanner() } } } }
                    ch != null -> { { session.tune(ch, immediate = true); showBanner() } }
                    else -> null
                }
                note(LiveNote(title, line, action, a), if (a.look == nl.boschtv.tv.data.sport.AlertLook.LINE) nl.boschtv.tv.ui.ALERT_LINE_MS else 20_000)
            }
        }
        // A reminder ("Remind me") for another channel: a note, OK goes there. On that channel already: nothing to say.
        LaunchedEffect(Unit) {
            c.reminders.due.collect { d ->
                if (d == null) return@collect
                if (d.channel.family == s.current?.family) { c.reminders.done(); return@collect }
                note(LiveNote(Texts.get(R.string.reminder_now, hm(d.reminder.start)), "${d.reminder.title} · ${d.channel.name}",
                    { c.reminders.done(); session.tune(d.channel, immediate = true); showBanner() }), nl.boschtv.tv.data.Reminders.SHOWN_MS)
            }
        }
        // The break: saved moments are offered (not started) at half time, or when the programme ends.
        LaunchedEffect(ui.queue?.moments, ui.begun?.event?.clock) {
            while (true) {
                val q = ui.queue ?: break
                val e = ui.begun?.event
                val due = if (q.halfTime) (e == null || (if (q.fullTime) e.state == nl.boschtv.tv.data.sport.EventState.DONE else e.atBreak))
                    else System.currentTimeMillis() >= q.until
                if (due && !q.offered) {
                    ui.queue = q.copy(offered = true)
                    note(LiveNote(when { q.fullTime -> Texts.get(R.string.break_full_time); q.halfTime -> Texts.get(R.string.break_half_time)
                        else -> Texts.get(R.string.show_ended, q.show.ifBlank { s.current?.name.orEmpty() }) },
                        Texts.get(R.string.break_ready, q.moments.size), { ui.queue = null; watchClips(q.moments) }), 30_000)
                    break
                }
                delay(5_000)
            }
        }
        // Refused by the provider: straight to where else it can be seen. A moment later, as opening the channel again clears it.
        LaunchedEffect(s.refused) {
            if (!s.refused) return@LaunchedEffect
            delay(400)
            if (ui.panel == LivePanel.NONE && ui.actions == null && ui.clipShow == null) open(LivePanel.OTHERS)
        }
        Box(Modifier.fillMaxSize().background(Color.Black)) {
            Picture(player)
            // The last picture of the channel before would look like the one that was refused.
            if (s.refused) Box(Modifier.fillMaxSize().background(Color.Black))
            Subtitles(player)
            // Also between the attempts at a channel that does not start: it is still being tried.
            if ((s.buffering || !s.started) && s.problem == null && s.elsewhere == null && ui.panel != LivePanel.GUIDE) Spinner(Modifier.align(Alignment.Center))
            s.problem?.let {
                Text(it, style = MaterialTheme.typography.headlineMedium, color = Ink.Text,
                    // Next to the other channels, which open by themselves when the provider refuses this one.
                    textAlign = TextAlign.Center,
                    modifier = Modifier.align(Alignment.Center).then(if (ui.panel == LivePanel.OTHERS) Modifier.padding(start = 48.dp, end = 420.dp) else Modifier.widthIn(max = 800.dp))
                        .clip(RoundedCornerShape(16.dp)).background(Ink.Bg.copy(alpha = 0.85f)).padding(24.dp))
            }
            if (ui.digits.isNotEmpty()) Text(ui.digits, style = MaterialTheme.typography.displayLarge, color = Ink.Text,
                modifier = Modifier.align(Alignment.BottomEnd).padding(40.dp).clip(RoundedCornerShape(16.dp)).background(Ink.Bg.copy(alpha = 0.85f)).padding(horizontal = 24.dp, vertical = 8.dp))

            // At the top: channels put their own subtitles at the bottom, and the banner must not cover them.
            AnimatedVisibility(ui.banner && ui.panel == LivePanel.NONE && !ui.bar, enter = fadeIn(), exit = fadeOut(), modifier = Modifier.align(Alignment.BottomCenter)) {
                s.current?.let { Banner(it, s, ui.repeatAt, ui.race) }
            }
            AnimatedVisibility(ui.bar && ui.panel == LivePanel.NONE, enter = fadeIn(), exit = fadeOut()) { PlaybackBar() }
            s.clip?.let { clip -> if (ui.panel == LivePanel.NONE && !ui.bar) ClipBadge(clip, Modifier.align(Alignment.TopStart)) }
            ui.clipShow?.let { show -> ClipWindow(show, ui.clipSize, onEnd = { closeClip() }, onPlayer = { ui.clipPlayer = it }) }
            ui.clipLoading?.let { label -> ClipLoading(label, Modifier.align(Alignment.BottomEnd)) }
            // Notes at the top: the subtitles are at the bottom. Also while a panel is open (a goal is not
            // missed because the stats are up), then on the side the panel leaves free.
            ui.note?.let { n ->
                val right = ui.panel in setOf(LivePanel.SETTINGS, LivePanel.INFO, LivePanel.MATCH, LivePanel.MOMENTS, LivePanel.NOTICES, LivePanel.CAMERAS, LivePanel.OTHERS)
                val at = Modifier.align(if (right) Alignment.TopStart else Alignment.TopEnd)
                when {
                    n.alert == null -> NoteCard(n, at)
                    n.alert.look == nl.boschtv.tv.data.sport.AlertLook.LINE -> nl.boschtv.tv.ui.AlertLine(n.alert, at)
                    else -> nl.boschtv.tv.ui.AlertCard(n.alert, opens = n.action != null, at)
                }
            }
            AnimatedVisibility(ui.panel == LivePanel.MOMENTS, modifier = Modifier.align(Alignment.CenterEnd), enter = fadeIn(), exit = fadeOut()) {
                nl.boschtv.tv.ui.MomentsPanel(ui.moments, current = s.current?.family, queued = ui.queue?.moments.orEmpty().mapTo(HashSet()) { it.key },
                    breakLabel = stringResource(when { ui.begun?.event?.secondHalf == true -> R.string.at_full_time; ui.begun?.event?.sport == nl.boschtv.tv.data.sport.Sport.SOCCER -> R.string.at_half_time; else -> R.string.at_show_end }),
                    onWatch = { list -> close(); ui.bar = false; watchClips(list) },
                    onLater = { mm -> saveForBreak(mm) })
            }
            AnimatedVisibility(ui.panel == LivePanel.CHANNELS, enter = slideInHorizontally { -it / 3 } + fadeIn(), exit = slideOutHorizontally { -it / 3 } + fadeOut()) {
                ChannelList(s, session::channelsOf, ::pick, { toggleFavorite(it) },
                    onReplay = { ch, p -> close(); session.replay(ch, p); showBar() },
                    onActions = { ch, p -> ui.actions = ch to p },
                    onGuide = { open(LivePanel.GUIDE) }, onSearch = { open(LivePanel.SEARCH) })
            }
            // Search: a channel plays at once, a programme opens its page (watch, from the start, remind me).
            AnimatedVisibility(ui.panel == LivePanel.SEARCH, enter = fadeIn(), exit = fadeOut()) {
                nl.boschtv.tv.ui.LiveSearchPanel(onChannel = { ch -> close(); session.tune(ch, immediate = true); showBanner() },
                    onAiring = { ch, a -> ui.actions = ch to a.programme() }, covered = ui.actions != null)
            }
            AnimatedVisibility(ui.panel == LivePanel.SETTINGS, enter = slideInHorizontally { it / 3 } + fadeIn(), exit = slideOutHorizontally { it / 3 } + fadeOut(),
                modifier = Modifier.align(Alignment.CenterEnd)) { SettingsPanel() }
            AnimatedVisibility(ui.panel == LivePanel.CAMERAS, enter = slideInHorizontally { it / 3 } + fadeIn(), exit = slideOutHorizontally { it / 3 } + fadeOut(),
                modifier = Modifier.align(Alignment.CenterEnd)) {
                ui.cameras?.let { set -> nl.boschtv.tv.ui.CamerasPanel(set, ui.race, s.current?.family, onPick = { camera(it) }, onDone = { if (ui.panel == LivePanel.CAMERAS) close() }) }
            }
            AnimatedVisibility(ui.panel == LivePanel.OTHERS, enter = slideInHorizontally { it / 3 } + fadeIn(), exit = slideOutHorizontally { it / 3 } + fadeOut(),
                modifier = Modifier.align(Alignment.CenterEnd)) { OthersPanel() }
            AnimatedVisibility(ui.panel == LivePanel.INFO, enter = slideInHorizontally { it / 3 } + fadeIn(), exit = slideOutHorizontally { it / 3 } + fadeOut(),
                modifier = Modifier.align(Alignment.CenterEnd)) { InfoPanel(s, ui.unknownKey) }
            AnimatedVisibility(ui.panel == LivePanel.MATCH, enter = slideInHorizontally { it / 3 } + fadeIn(), exit = slideOutHorizontally { it / 3 } + fadeOut(),
                modifier = Modifier.align(Alignment.CenterEnd)) {
                if (ui.match == null && ui.race == null) ui.tournament?.let { nl.boschtv.tv.ui.TournamentPanel(it, channels = false) }
                if (ui.match == null) ui.race?.let { nl.boschtv.tv.ui.RacePanel(it, ui.cameras?.drivers.orEmpty()) }
                ui.match?.let { m ->
                    // A goal or a card again, as a short clip; live again when it ends.
                    nl.boschtv.tv.ui.MatchPanel(m, replay = if (s.current?.archive == true) { mo -> close(); ui.bar = false; s.current?.let { ch -> watchClips(listOf(LiveSport.MatchMoment(m, mo, ch))) } } else null)
                }
            }
            if (ui.panel == LivePanel.NOTICES) nl.boschtv.tv.ui.NotificationsPanel(onDone = { close() }, onOpen = { n, ch ->
                close()
                lifecycleScope.launch {
                    val replayed = n.event != null && n.moment != null && replayMoment(n.event, n.moment, ch)
                    if (!replayed && ch.family != s.current?.family) { session.tune(ch, immediate = true); showBanner() }
                }
            })
            AnimatedVisibility(ui.panel == LivePanel.GUIDE, enter = fadeIn(), exit = fadeOut()) {
                Timeline(ui.grid, ui.grid.channels, onChannel(), ::guideList, { ch -> session.schedule(ch, 600, ui.grid.earliest) })
            }
            ui.actions?.let { (ch, p) ->
                nl.boschtv.tv.ui.ProgrammePage(ch, p.on(ch), onDone = { ui.actions = null },
                    onWatch = { och -> ui.actions = null; zapAsGuide(); close(); session.tune(och, immediate = true); showBanner() },
                    onReplay = { och, oa -> ui.actions = null; zapAsGuide(); close(); session.replay(och, oa.programme()); showBar() })
            }
            nl.boschtv.tv.ui.AlertPanelHost()
            s.elsewhere?.let { WatchingElsewhere(it, s.current?.name.orEmpty(), session::watchHere, ::finish) }
        }
    }

    /** The picture, in the size chosen for this channel. */
    @Composable
    private fun Picture(player: Player) {
        val size = s.size
        val ratio = when (size) { PictureSize.WIDE -> 16f / 9f; PictureSize.STANDARD -> 4f / 3f; else -> null }
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            AndroidView(
                factory = { ctx -> PlayerView(ctx).apply { useController = false; this.player = player; isFocusable = false; hideOwnSubtitles() }.also { frameRate.view = it } },
                update = { v ->
                    if (v.player !== player) v.player = player
                    v.resizeMode = when (size) {
                        PictureSize.STRETCH -> AspectRatioFrameLayout.RESIZE_MODE_FILL
                        PictureSize.ZOOM -> AspectRatioFrameLayout.RESIZE_MODE_ZOOM
                        PictureSize.WIDE, PictureSize.STANDARD -> AspectRatioFrameLayout.RESIZE_MODE_FILL
                        PictureSize.ORIGINAL -> AspectRatioFrameLayout.RESIZE_MODE_FIT
                    }
                },
                onRelease = { v -> v.player = null },
                modifier = if (ratio != null) Modifier.fillMaxHeight().aspectRatio(ratio) else Modifier.fillMaxSize(),
            )
        }
    }

    /** The film player's controls, for live TV: the programme's title top left, Play in front of the time bar. */
    @Composable
    private fun PlaybackBar() {
        val now by produceState(System.currentTimeMillis()) { while (true) { value = System.currentTimeMillis(); delay(500) } }
        val ch = s.current ?: return
        val at = session.position()
        val p = s.replay ?: (s.programmes + listOfNotNull(s.passed)).firstOrNull { it.start <= at && it.stop > at } ?: if (s.behind) null else s.programmes.firstOrNull()
        val later = s.behind || s.replay != null
        val camera = raceCamera(ch, s)
        val name = camera?.let { nl.boschtv.tv.ui.cameraTitle(it) } ?: ch.name
        val play = remember { FocusRequester() }
        LaunchedEffect(Unit) { delay(80); runCatching { play.requestFocus() } }
        Box(Modifier.fillMaxSize().background(Brush.verticalGradient(0f to Color(0x99000000), 0.25f to Color.Transparent, 0.6f to Color.Transparent, 1f to Color(0xE6000000)))) {
            Column(Modifier.padding(start = 48.dp, top = 36.dp).fillMaxWidth(0.7f)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    if (p != null && ui.repeatAt == p.start) Tag(stringResource(R.string.repeat).uppercase())
                    Text(listOfNotNull(camera?.let { s.broadcast?.name } ?: ch.name, p?.let { "${hm(it.start)} – ${hm(it.stop)}" }).joinToString(" · ").uppercase(),
                        style = MaterialTheme.typography.labelLarge, color = Ink.AccentSoft, maxLines = 1)
                }
                Text(if (camera != null) name else p?.title ?: name, style = MaterialTheme.typography.headlineLarge, color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                (if (camera != null) listOfNotNull(camera.team?.title, nl.boschtv.tv.ui.spotLine(ui.race, ui.race?.spot(camera.driver)), p?.title) else listOfNotNull(p?.episode, p?.subtitle)).joinToString(" · ").ifBlank { null }?.let {
                    Text(it, style = MaterialTheme.typography.titleMedium, color = Ink.Soft, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                if (s.paused) p?.description?.let {
                    Text(it, style = MaterialTheme.typography.bodyLarge, color = Ink.Text, maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 10.dp))
                }
            }
            Column(Modifier.align(Alignment.BottomStart).fillMaxWidth().padding(horizontal = 48.dp, vertical = 32.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                    IconAction(if (s.paused) Sym.PlayArrow else Sym.Pause, stringResource(if (s.paused) R.string.play else R.string.pause), { session.togglePause(); showBar() },
                        Modifier.focusRequester(play).onFocusChanged { barOnPlay = it.isFocused }, size = 40.dp, caption = false)
                    Text(if (later) LiveBar.hms(at) else hm(at), style = MaterialTheme.typography.titleMedium, color = Ink.Text)
                    // The programme from start to end; the part up to the live moment is there, the rest is still to come.
                    val line = LiveBar.of(p?.start, p?.stop, at, now, s.replay != null)
                    Box(Modifier.weight(1f).height(18.dp), contentAlignment = Alignment.CenterStart) {
                        val live = line.live
                        Box(Modifier.fillMaxWidth().height(4.dp).clip(CircleShape).background(Color(0x33FFFFFF)))
                        if (live != null) Box(Modifier.fillMaxWidth(live).height(4.dp).clip(CircleShape).background(Color(0x55FFFFFF)))
                        Box(Modifier.fillMaxWidth(line.at).height(4.dp).clip(CircleShape).background(Ink.Accent))
                        // Where the programme on screen ends, when live is past it.
                        line.end?.let { Box(Modifier.fillMaxWidth(it).height(8.dp), contentAlignment = Alignment.CenterEnd) { Box(Modifier.width(2.dp).height(8.dp).background(Color(0xCCFFFFFF))) } }
                        if (live != null) Box(Modifier.fillMaxWidth(live).height(14.dp), contentAlignment = Alignment.CenterEnd) {
                            Box(Modifier.width(3.dp).height(14.dp).clip(RoundedCornerShape(2.dp)).background(LiveRed))
                        }
                    }
                    // How far behind live; of a programme that is over, how much of it is left.
                    if (later) Text("−" + clock(line.left), style = MaterialTheme.typography.titleMedium, color = Ink.Soft)
                    // Red is live; behind it the same word in grey stands for the line at the live moment.
                    if (line.live != null) LiveBadge(on = !later)
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    // Everything reachable from here with OK and the arrows: a Google TV remote has no Info, Guide
                    // or colour keys. What fits the moment comes first: back to live, the match with its other
                    // channels and moments, from the start; then the guide and the channels (search is in there), settings last.
                    if (s.refused) IconAction(Sym.Replay, stringResource(R.string.download_again), { again() }, plain = true)
                    if (s.behind || s.replay != null) IconAction(Sym.LiveTv, stringResource(R.string.to_live), { ui.bar = false; session.goLive(); showBanner() }, plain = true)
                    ui.match?.let { IconAction(Sym.Leaderboard, stringResource(R.string.match_stats), { open(LivePanel.MATCH) }, plain = true) }
                    if (ui.match == null && ui.race != null) IconAction(Sym.Leaderboard, stringResource(R.string.race_standings), { open(LivePanel.MATCH) }, plain = true)
                    if (ui.match == null && ui.race == null && ui.tournament != null) IconAction(Sym.Leaderboard, stringResource(R.string.tournament_panel), { open(LivePanel.MATCH) }, plain = true)
                    if (ui.cameras != null) IconAction(Sym.Videocam, stringResource(R.string.cameras), { open(LivePanel.CAMERAS) }, plain = true)
                    if (others().isNotEmpty() || commentary().isNotEmpty()) IconAction(Sym.SwapHoriz, stringResource(R.string.others_button), { open(LivePanel.OTHERS) }, plain = true)
                    if (ui.moments.isNotEmpty() && ui.begun?.event?.sport == nl.boschtv.tv.data.sport.Sport.SOCCER) IconAction(Sym.History, stringResource(R.string.moments), { open(LivePanel.MOMENTS) }, plain = true)
                    ui.match?.let { m -> nl.boschtv.tv.ui.AlertBell(nl.boschtv.tv.data.sport.MatchAlerts.key(m.event), nl.boschtv.tv.data.sport.MatchAlerts.until(m.event), m.event, plain = true) }
                    if (ch.archive && p != null && s.replay?.start != p.start) IconAction(Sym.Replay, stringResource(R.string.from_start), { session.replay(ch, p); showBar() }, plain = true)
                    IconAction(Sym.Calendar, stringResource(R.string.tv_guide), { open(LivePanel.GUIDE) }, plain = true)
                    IconAction(Sym.List, stringResource(R.string.channels), { open(LivePanel.CHANNELS) }, plain = true)
                    if (p != null) IconAction(Sym.Info, stringResource(R.string.about_programme), { ui.bar = false; ui.actions = ch to p }, plain = true)
                    IconAction(Sym.Settings, stringResource(R.string.settings), { open(LivePanel.SETTINGS) }, plain = true)
                }
            }
        }
    }

    /** The other channels with what is on this one, the ones that only may have it last. A race has its cameras for that. */
    private fun others(): List<LiveSport.Version> =
        if (ui.cameras != null) emptyList() else s.current?.family.let { f -> ui.event?.channelsNow(f).orEmpty().filter { it.channel.family != f } }

    /** The versions of this channel with another commentary: the same picture, in another language. */
    private fun commentary(): List<nl.boschtv.tv.data.ChannelVersion> =
        if (ui.cameras != null || s.versions.size < 2) emptyList() else nl.boschtv.tv.data.ChannelVersion.otherLanguages(s.versions, s.version)

    @Composable
    private fun CommentaryRow(v: nl.boschtv.tv.data.ChannelVersion, modifier: Modifier) = ChoiceRow(s.current?.name.orEmpty(), false, { close(); session.chooseVersion(v); showBanner() },
        modifier, detail = listOf(nl.boschtv.tv.ui.languageNames(v), v.label).joinToString(" · "))

    /** Asks the provider once more for the channel it refused. */
    private fun again() { close(); ui.bar = false; session.tryAgain() }

    @Composable
    private fun ChannelRow(v: LiveSport.Version, modifier: Modifier) = ChoiceRow(v.name, false, { close(); session.tune(v.channel, immediate = true); showBanner() },
        modifier, detail = listOfNotNull(languageName(v.language)?.trim('(', ')'), "${hm(v.start)} – ${hm(v.stop)}").joinToString(" · "))

    /** Where else the match can be seen: another country, another commentary. Also what a refused channel opens with. */
    @Composable
    private fun OthersPanel() {
        val first = remember { FocusRequester() }
        LaunchedEffect(Unit) { delay(80); runCatching { first.requestFocus() } }
        val (maybe, sure) = others().partition { it.guess }
        val spoken = commentary()
        val start: Any? = spoken.firstOrNull() ?: (sure + maybe).firstOrNull()
        fun at(v: LiveSport.Version) = if (v === start) Modifier.focusRequester(first) else Modifier
        val race = ui.event?.event?.sport == nl.boschtv.tv.data.sport.Sport.F1
        LazyColumn(
            Modifier.floatingPanel(360.dp),
            contentPadding = PaddingValues(horizontal = 14.dp, vertical = 18.dp), verticalArrangement = Arrangement.spacedBy(3.dp),
        ) {
            item {
                if (start == null) PanelHeader(s.current?.name.orEmpty(), s.programmes.getOrNull(0)?.title)
                else if (sure.isEmpty() && maybe.isEmpty()) PanelHeader(Texts.get(R.string.others_button), s.programmes.getOrNull(0)?.title)
                else PanelHeader(Texts.get(if (race) R.string.other_channels else R.string.others_title), ui.event?.event?.title)
            }
            items(spoken) { v -> CommentaryRow(v, if (v === start) Modifier.focusRequester(first) else Modifier) }
            items(sure) { v -> ChannelRow(v, at(v)) }
            if (maybe.isNotEmpty()) {
                item { PanelSection(Texts.get(R.string.channel_unsure)) }
                items(maybe) { v -> ChannelRow(v, at(v)) }
            }
            if (s.refused) item {
                ChoiceRow(Texts.get(R.string.download_again), false, { again() }, (if (start == null) Modifier.focusRequester(first) else Modifier).padding(top = if (start == null) 0.dp else 8.dp), icon = Sym.Replay.vector())
            }
        }
    }

    /** Settings for what is on screen, in the film player's panel: each line shows what is set and opens its list. */
    @Composable
    private fun SettingsPanel() {
        val first = remember(ui.page) { FocusRequester() }
        val spokenChoices by produceState(emptyList<String>()) { value = c.live.spoken() }
        LaunchedEffect(ui.page) { delay(80); runCatching { first.requestFocus() } }
        val alertLine = remember { FocusRequester() }
        val ch = s.current
        val alertsOn by c.alerts.on.collectAsState()
        // The same match or tournament on other channels: another country, another commentary.
        val showing = ui.event?.channelsNow(ch?.family).orEmpty()
        LazyColumn(
            Modifier.floatingPanel(360.dp),
            contentPadding = PaddingValues(horizontal = 14.dp, vertical = 18.dp), verticalArrangement = Arrangement.spacedBy(3.dp),
        ) {
            // Every page: its icon, its name, and the channel with what is on it.
            val about = listOfNotNull(ch?.name, s.programmes.getOrNull(0)?.title).joinToString(" · ")
            fun title(text: String, @Suppress("UNUSED_PARAMETER") icon: Sym) = item { PanelHeader(text, about) }
            when (ui.page) {
                SettingsPage.MAIN -> {
                    title(Texts.get(R.string.settings), Sym.Settings)
                    class Line(val label: String, val icon: Sym, val value: String? = null, val toggle: Boolean? = null, val back: FocusRequester? = null, val go: () -> Unit)
                    val rows = buildList {
                        if (s.versions.size > 1) add(Line(Texts.get(R.string.version), Sym.Hd, s.version?.label) { ui.page = SettingsPage.VERSION })
                        add(Line(Texts.get(R.string.sound), Sym.Audio, s.audio.firstOrNull { it.selected }?.label) { ui.page = SettingsPage.SOUND })
                        add(Line(Texts.get(R.string.subtitles), Sym.Subtitles, s.text.firstOrNull { it.selected }?.label ?: Texts.get(R.string.off)) { ui.page = SettingsPage.SUBTITLES })
                        add(Line(Texts.get(R.string.picture_size), Sym.AspectRatio, Texts.get(s.size.label)) { ui.page = SettingsPage.SIZE })
                        val left = c.sleep.minutesLeft()
                        add(Line(Texts.get(R.string.sleep_timer), Sym.Bedtime, if (left > 0) Texts.get(R.string.sleep_in, left) else Texts.get(R.string.off)) { ui.page = SettingsPage.SLEEP })
                        add(Line(Texts.get(R.string.favorite_channel), Sym.Star, toggle = ch != null && ch.family in s.favorites) { toggleFavorite() })
                        // The match on this channel: its alerts on or off, here too.
                        ui.match?.event?.takeIf { it.state != nl.boschtv.tv.data.sport.EventState.DONE }?.let { e ->
                            val key = nl.boschtv.tv.data.sport.MatchAlerts.key(e)
                            add(Line(Texts.get(R.string.alerts_for_match), Sym.Notifications, Texts.get(if (key in alertsOn) R.string.on else R.string.off), back = alertLine) {
                                lifecycleScope.launch { nl.boschtv.tv.ui.AlertPanel.start(c, nl.boschtv.tv.ui.AlertPanel.Shown(key, nl.boschtv.tv.data.sport.MatchAlerts.until(e), e, listOfNotNull(e.title, ch?.name).joinToString(" · "), back = alertLine)) } })
                        }
                        add(Line(Texts.get(R.string.programme_info), Sym.Info) { open(LivePanel.INFO) })
                        add(Line(Texts.get(R.string.notifications), Sym.Notifications) { open(LivePanel.NOTICES) })
                    }
                    itemsIndexed(rows) { i, l ->
                        ChoiceRow(l.label, false, l.go, (if (i == 0) Modifier.focusRequester(first) else Modifier).then(l.back?.let { Modifier.focusRequester(it) } ?: Modifier), icon = l.icon.vector(l.toggle == true),
                            value = l.value, toggle = l.toggle, opens = l.toggle == null)
                    }
                }
                SettingsPage.VERSION -> {
                    title(Texts.get(R.string.version), Sym.Hd)
                    itemsIndexed(s.versions) { i, v ->
                        ChoiceRow(v.label, v.copy.id == s.version?.copy?.id, { close(); session.chooseVersion(v); showBanner() },
                            if (v.copy.id == s.version?.copy?.id || (i == 0 && s.version == null)) Modifier.focusRequester(first) else Modifier,
                            detail = v.copy.name.takeIf { it != ch?.name }, badges = v.languages.map { nl.boschtv.tv.ui.languageOnly(it) }, tickRoom = true)
                    }
                    // One sound track: only the viewer knows what it speaks. With more of them the tracks say so.
                    if (s.audio.size < 2 && s.version != null) {
                        item { PanelSection(Texts.get(R.string.version_language)) }
                        items(spokenChoices) { l -> ChoiceRow(nl.boschtv.tv.ui.languageOnly(l), s.version?.fact?.spoken == l, { session.setSpoken(l) }, Modifier) }
                    }
                }
                SettingsPage.SOUND -> {
                    title(Texts.get(R.string.sound), Sym.Audio)
                    if (s.audio.isEmpty()) item { Text(stringResource(R.string.no_choice), style = MaterialTheme.typography.bodyLarge, color = Ink.Muted, modifier = Modifier.focusRequester(first)) }
                    itemsIndexed(s.audio) { i, o -> ChoiceRow(o.label, o.selected, { o.select(); close() }, if (o.selected || i == 0 && s.audio.none { it.selected }) Modifier.focusRequester(first) else Modifier, badges = o.badges, tickRoom = s.audio.any { it.selected }) }
                    // Another language is often another channel, not another track of this one.
                    val others = showing.filter { it.channel.family != ch?.family }
                    if (others.isNotEmpty()) {
                        item { PanelSection(Texts.get(R.string.other_channels)) }
                        items(others) { v -> ChannelRow(v, Modifier) }
                    }
                }
                SettingsPage.SUBTITLES -> {
                    title(Texts.get(R.string.subtitles), Sym.Subtitles)
                    if (s.text.isEmpty()) item { ChoiceRow(Texts.get(R.string.no_subtitles), true, { ui.page = SettingsPage.MAIN }, Modifier.focusRequester(first)) }
                    itemsIndexed(s.text) { _, o -> ChoiceRow(o.label, o.selected, { o.select(); close() }, if (o.selected) Modifier.focusRequester(first) else Modifier, detail = o.detail) }
                }
                SettingsPage.SIZE -> {
                    title(Texts.get(R.string.picture_size), Sym.AspectRatio)
                    // Stays open: the picture next to it changes at once, so the sizes can be compared.
                    items(PictureSize.entries.toList()) { size ->
                        ChoiceRow(Texts.get(size.label), size == s.size, { session.setSize(size) },
                            if (size == s.size) Modifier.focusRequester(first) else Modifier, detail = size.detail?.let { Texts.get(it) })
                    }
                }
                SettingsPage.SLEEP -> {
                    title(Texts.get(R.string.sleep_timer), Sym.Bedtime)
                    val left = c.sleep.minutesLeft()
                    val options = listOf(0) + nl.boschtv.tv.data.SleepTimer.STEPS
                    items(options) { m ->
                        // The step the timer was set to: the first one at or above what is left.
                        val on = if (m == 0) left == 0 else left > 0 && options.filter { it >= left }.minOrNull() == m
                        ChoiceRow(if (m == 0) Texts.get(R.string.off) else Texts.get(R.string.minutes_n, m), on, { c.sleep.set(m); ui.page = SettingsPage.MAIN },
                            if (m == 0) Modifier.focusRequester(first) else Modifier)
                    }
                }
            }
        }
    }
}

val LiveRed = Color(0xFFE5484D)

/**
 * The clip, from the file on the box, over the show: a window bottom right, or the whole screen.
 * [onShared]: the hardware could not take a second picture; the show's own picture has to be opened again.
 */
@Composable
private fun androidx.compose.foundation.layout.BoxScope.ClipWindow(show: ClipShow, size: ClipSize, onEnd: () -> Unit, onPlayer: (Player) -> Unit) {
    val ctx = androidx.compose.ui.platform.LocalContext.current
    val end by androidx.compose.runtime.rememberUpdatedState(onEnd)
    // The box's video decoder: the programme let go of it while the clip plays. The software one only when
    // the hardware one fails.
    var software by remember(show.id) { mutableStateOf(false) }
    val player = remember(show.id, software) {
        Playback.player(ctx, live = false, software = software || Playback.emulator).apply {
            // The programme underneath keeps the sound focus: two players asking for it pause each other.
            setAudioAttributes(androidx.media3.common.AudioAttributes.Builder().setUsage(androidx.media3.common.C.USAGE_MEDIA).setContentType(androidx.media3.common.C.AUDIO_CONTENT_TYPE_MOVIE).build(), false)
            setMediaItems(show.items.map { androidx.media3.common.MediaItem.fromUri(android.net.Uri.fromFile(it.file)) })
            addListener(object : Player.Listener {
                override fun onPlaybackStateChanged(state: Int) { if (state == Player.STATE_ENDED) end() }
                override fun onPlayerError(error: androidx.media3.common.PlaybackException) { if (software) end() else software = true }
            })
            prepare(); playWhenReady = true
        }
    }
    androidx.compose.runtime.DisposableEffect(player) { onPlayer(player); onDispose { player.release() } }
    val progress by androidx.compose.runtime.produceState(0f, player) {
        while (true) { value = player.duration.takeIf { it > 0 }?.let { (player.currentPosition.toFloat() / it).coerceIn(0f, 1f) } ?: 0f; delay(250) }
    }
    val index by androidx.compose.runtime.produceState(0, player) { while (true) { value = player.currentMediaItemIndex; delay(250) } }
    val label = show.items.getOrNull(index)?.label.orEmpty().let { if (show.items.size > 1) "$it  ·  ${index + 1}/${show.items.size}" else it }
    val full = size == ClipSize.FULL
    val width by androidx.compose.animation.core.animateFloatAsState(size.width, label = "clip")
    Column(
        Modifier.align(Alignment.BottomEnd).padding(if (full) 0.dp else 40.dp).fillMaxWidth(width)
            .clip(RoundedCornerShape(if (full) 0.dp else 14.dp)).background(Color.Black),
    ) {
        Box(Modifier.fillMaxWidth().aspectRatio(16f / 9f)) {
            AndroidView(
                // Over the programme's own video surface: without this the order of the two is undefined and the
                // clip can show one frozen picture.
                factory = { c -> PlayerView(c).apply { useController = false; this.player = player; isFocusable = false
                    (videoSurfaceView as? android.view.SurfaceView)?.setZOrderMediaOverlay(true) } },
                update = { v -> if (v.player !== player) v.player = player },
                onRelease = { v -> v.player = null },
                modifier = Modifier.fillMaxSize(),
            )
            Row(Modifier.align(Alignment.TopStart).padding(if (full) 40.dp else 12.dp).clip(RoundedCornerShape(8.dp)).background(Ink.Bg.copy(alpha = 0.78f)).padding(horizontal = 10.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(stringResource(R.string.replay_badge), style = MaterialTheme.typography.labelMedium, color = Color.White,
                    modifier = Modifier.clip(RoundedCornerShape(4.dp)).background(Ink.Accent).padding(horizontal = 6.dp, vertical = 1.dp))
                Text(label, style = MaterialTheme.typography.titleSmall, color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Box(Modifier.align(Alignment.BottomStart).fillMaxWidth().height(4.dp).background(Color.White.copy(alpha = 0.2f))) {
                Box(Modifier.fillMaxWidth(progress).height(4.dp).background(Ink.Accent))
            }
            // Full screen: the keys over the picture, as the window's strip below it would be off screen.
            if (full) Text(stringResource(R.string.clip_keys_full), style = MaterialTheme.typography.labelLarge, color = Ink.Text,
                modifier = Modifier.align(Alignment.BottomStart).padding(start = 40.dp, bottom = 28.dp).clip(RoundedCornerShape(8.dp))
                    .background(Ink.Bg.copy(alpha = 0.78f)).padding(horizontal = 12.dp, vertical = 6.dp))
        }
        if (!full) Text(stringResource(R.string.clip_keys), style = MaterialTheme.typography.labelMedium, color = Ink.Muted,
            maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.fillMaxWidth().background(Ink.Bg.copy(alpha = 0.9f)).padding(horizontal = 14.dp, vertical = 8.dp))
    }
}

/** A short note bottom right; with "OK" when it leads somewhere. */
@Composable
private fun NoteCard(n: LiveNote, modifier: Modifier) {
    Column(modifier.padding(28.dp).widthIn(max = 440.dp).clip(RoundedCornerShape(10.dp)).background(Ink.Bg.copy(alpha = 0.9f))
        .padding(horizontal = 14.dp, vertical = 9.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(n.title, style = MaterialTheme.typography.titleSmall, color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(n.text, style = MaterialTheme.typography.bodySmall, color = Ink.Soft, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
            if (n.action != null) Text("OK", style = MaterialTheme.typography.labelSmall, color = Ink.Bg,
                modifier = Modifier.clip(RoundedCornerShape(4.dp)).background(Ink.Text).padding(horizontal = 7.dp, vertical = 2.dp))
        }
    }
}

/** While a clip is fetched: what it is, where its window will be. */
@Composable
private fun ClipLoading(label: String, modifier: Modifier) {
    Row(modifier.padding(40.dp).clip(RoundedCornerShape(14.dp)).background(Ink.Bg.copy(alpha = 0.88f)).padding(horizontal = 18.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        val pulse by androidx.compose.animation.core.rememberInfiniteTransition(label = "fetch").animateFloat(0.3f, 1f,
            androidx.compose.animation.core.infiniteRepeatable(androidx.compose.animation.core.tween(600), androidx.compose.animation.core.RepeatMode.Reverse), label = "fetch")
        Box(Modifier.size(12.dp).graphicsLayer { alpha = pulse }.clip(CircleShape).background(Ink.Accent))
        Text(stringResource(R.string.clip_fetching, label), style = MaterialTheme.typography.titleMedium, color = Ink.Text)
    }
}

/** Over a clip: what it is, how far it has got, and that Back goes live. */
@Composable
private fun ClipBadge(clip: Clip, modifier: Modifier) {
    val session = nl.boschtv.tv.ui.rememberContainer().liveSession
    val f by androidx.compose.runtime.produceState(0f, clip) {
        while (true) { value = ((session.position() - clip.from).toFloat() / (clip.to - clip.from).coerceAtLeast(1)).coerceIn(0f, 1f); delay(250) }
    }
    Column(modifier.padding(40.dp).clip(RoundedCornerShape(14.dp)).background(Ink.Bg.copy(alpha = 0.82f)).padding(horizontal = 18.dp, vertical = 14.dp).width(360.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(stringResource(R.string.replay_badge), style = MaterialTheme.typography.labelMedium, color = Color.White,
                modifier = Modifier.clip(RoundedCornerShape(4.dp)).background(Ink.Accent).padding(horizontal = 7.dp, vertical = 2.dp))
            Text(clip.label, style = MaterialTheme.typography.titleMedium, color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Box(Modifier.fillMaxWidth().height(4.dp).clip(CircleShape).background(Ink.Line)) { Box(Modifier.fillMaxWidth(f).height(4.dp).background(Ink.Accent)) }
        Text(stringResource(R.string.clip_back_live), style = MaterialTheme.typography.labelMedium, color = Ink.Muted)
    }
}

@Composable
fun LiveBadge(modifier: Modifier = Modifier, on: Boolean = true) {
    Text(stringResource(R.string.live_badge), style = MaterialTheme.typography.labelMedium, color = Color.White,
        modifier = modifier.clip(RoundedCornerShape(4.dp)).background(if (on) LiveRed else Color(0x33FFFFFF)).padding(horizontal = 7.dp, vertical = 2.dp))
}

/** The camera of a race that is on, when it was picked as one ([LiveState.broadcast]); zapped to, it is a channel as any other. */
private fun raceCamera(ch: LiveChannel, s: LiveState) = if (s.broadcast != null) Cameras.read(ch.name) else null

/** Number, logo, name and what is on, at the top: shown for a few seconds after each switch. */
@Composable
private fun Banner(ch: LiveChannel, s: LiveState, repeatAt: Long? = null, race: nl.boschtv.tv.data.sport.RaceBoard? = null) {
    // At the bottom of the screen, as on (almost) every TV and TV box.
    Box(Modifier.fillMaxWidth().background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xF00A0D22)))).padding(start = 48.dp, end = 48.dp, top = 72.dp, bottom = 40.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(20.dp)) {
            val camera = raceCamera(ch, s)
            // A camera of a race: the driver as on the timing tower, in the place of the channel number.
            if (camera != null) {
                if (camera.kind == CameraKind.DRIVER) {
                    race?.spot(camera.driver)?.let { nl.boschtv.tv.ui.DriverPhoto(nl.boschtv.tv.data.sport.RaceBoard.photo(it.name, 3), Modifier.size(100.dp, 92.dp)) }
                    Text(camera.code, style = MaterialTheme.typography.displayLarge, color = Ink.Text)
                } else Icon(nl.boschtv.tv.ui.cameraIcon(camera.kind).vector(), null, Modifier.size(44.dp), tint = Ink.AccentSoft)
            } else Text("${ch.number}", style = MaterialTheme.typography.displayLarge, color = Ink.AccentSoft)
            if (camera == null && !ch.logo.isNullOrBlank()) AsyncImage(ch.logo, null, contentScale = ContentScale.Fit, modifier = Modifier.size(72.dp, 48.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(camera?.let { nl.boschtv.tv.ui.cameraTitle(it) } ?: ch.name, style = MaterialTheme.typography.headlineMedium, color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    if (s.versions.size > 1) s.version?.let { Tag(it.label) }
                    if (ch.family in s.favorites) Icon(Sym.Star.vector(true), null, Modifier.size(20.dp), tint = Ink.Accent)
                    if (s.replay == null && repeatAt != null && repeatAt == s.programmes.getOrNull(0)?.start) Tag(stringResource(R.string.repeat))
                    // The guide still has it on, the match or session is over.
                    val on = s.programmes.getOrNull(0)
                    if (s.replay == null && !s.behind && nl.boschtv.tv.ui.finishedOn(ch.family, on?.start, on?.stop) != null) Tag(stringResource(R.string.race_done))
                }
                val now = s.programmes.getOrNull(0)
                camera?.let { Text(listOfNotNull(nl.boschtv.tv.ui.spotLine(race, race?.spot(it.driver)), it.team?.title).joinToString("  ·  "), style = MaterialTheme.typography.titleLarge, color = Ink.Soft, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                when {
                    s.replay != null -> Text(stringResource(R.string.from_start_banner, hm(s.replay!!.start), s.replay!!.title), style = MaterialTheme.typography.titleLarge, color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    s.behind -> {
                        val minutes = (s.lagMs / 60_000).toInt()
                        Text(when { s.paused -> stringResource(R.string.live_paused); minutes < 1 -> stringResource(R.string.behind_live_short); else -> stringResource(R.string.behind_live, minutes) },
                            style = MaterialTheme.typography.titleLarge, color = Ink.Text, maxLines = 1)
                    }
                    now != null -> {
                        Text("${hm(now.start)}  ${now.title}" + (now.subtitle?.let { "  ·  $it" } ?: ""), style = MaterialTheme.typography.titleLarge, color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        ProgressLine(now, Modifier.fillMaxWidth(0.5f))
                        s.programmes.getOrNull(1)?.let { Text(stringResource(R.string.up_next, hm(it.start), it.title), style = MaterialTheme.typography.titleMedium, color = Ink.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                    }
                }
                s.hint?.let { Text(it, style = MaterialTheme.typography.titleMedium, color = Ink.AccentSoft, maxLines = 1, overflow = TextOverflow.Ellipsis) }
            }
            // A match on this channel: the score, from ESPN.
            val c = nl.boschtv.tv.ui.rememberContainer()
            val match by produceState<nl.boschtv.tv.data.sport.LiveSport.Match?>(null, ch.family) { value = runCatching { c.sport.onChannel(ch.family) }.getOrNull() }
            match?.takeIf { LiveSport.hasStats(it.event) && it.event.state != nl.boschtv.tv.data.sport.EventState.PRE }?.let { m ->
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        m.event.home?.logo?.let { AsyncImage(it, null, Modifier.size(36.dp)) }
                        Text(nl.boschtv.tv.ui.scoreLine(m), style = MaterialTheme.typography.headlineMedium, color = Ink.Text)
                        m.event.away?.logo?.let { AsyncImage(it, null, Modifier.size(36.dp)) }
                    }
                    Text(if (m.event.state == nl.boschtv.tv.data.sport.EventState.LIVE) m.event.clock else stringResource(R.string.match_done),
                        style = MaterialTheme.typography.labelLarge, color = if (m.event.state == nl.boschtv.tv.data.sport.EventState.LIVE) LiveRed else Ink.Muted)
                }
            }
            if (s.replay == null && !s.behind) Text(stringResource(when { camera != null -> R.string.live_keys_camera; match != null -> R.string.live_keys_match; else -> R.string.live_keys }), style = MaterialTheme.typography.labelLarge, color = Ink.Muted,
                // Next to a score in two lines: the name of the channel and what is on need the room.
                textAlign = TextAlign.End, modifier = if (match != null) Modifier.widthIn(max = 250.dp) else Modifier)
        }
    }
}

@Composable
fun Tag(text: String, modifier: Modifier = Modifier) {
    Text(text, style = MaterialTheme.typography.labelMedium, color = Ink.Soft,
        modifier = modifier.clip(RoundedCornerShape(5.dp)).background(Color(0x24FFFFFF)).padding(horizontal = 7.dp, vertical = 2.dp))
}

@Composable
fun ProgressLine(p: ProgrammeEntity, modifier: Modifier = Modifier) {
    val f = ((System.currentTimeMillis() - p.start).toFloat() / (p.stop - p.start).coerceAtLeast(1)).coerceIn(0f, 1f)
    Box(modifier.height(4.dp).clip(CircleShape).background(Ink.Line)) { Box(Modifier.fillMaxWidth(f).height(4.dp).background(Ink.Accent)) }
}

/** What is on and the stream itself, for when something looks or sounds wrong. */
@Composable
private fun InfoPanel(s: LiveState, unknownKey: String?) {
    val first = remember { FocusRequester() }
    LaunchedEffect(Unit) { delay(80); runCatching { first.requestFocus() } }
    val ch = s.current
    val p = s.replay ?: s.programmes.firstOrNull()
    val st = s.stats
    val chips = listOfNotNull(
        s.version?.label, st?.takeIf { it.height > 0 }?.let { "${it.height}p" }, st?.fps?.takeIf { it > 0 }?.let { "%.0f fps".format(it) }, st?.videoCodec,
        st?.bitrate?.takeIf { it > 0 }?.let { "%.1f Mbit/s".format(it / 1_000_000f) }, st?.audio, st?.let { stringResource(R.string.seconds_buffer, (it.buffered / 1000).toInt()) },
    ).filter { it.isNotBlank() }.distinct()
    LazyColumn(
        Modifier.floatingPanel(400.dp).focusRequester(first),
        contentPadding = PaddingValues(start = 18.dp, end = 18.dp, bottom = 20.dp), verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        item {
            val title = p?.title ?: ch?.name.orEmpty()
            val line = if (p == null) Texts.get(R.string.no_guide_channel)
                else listOfNotNull(listOfNotNull(ch?.number?.toString(), ch?.name).joinToString(" "), "${dayTime(p.start)} – ${hm(p.stop)}", p.episode, p.subtitle).joinToString(" · ")
            nl.boschtv.tv.ui.PictureHeader(title, line, p?.start, p?.stop, height = if (p?.image != null) 210.dp else 110.dp, picture = when {
                p?.image != null -> { { nl.boschtv.tv.ui.GuideImage(p.image, wide = true, width = 800, modifier = Modifier.fillMaxSize()) } }
                !ch?.logo.isNullOrBlank() -> { { LogoPicture(ch!!.logo!!) } }
                else -> null
            })
        }
        p?.description?.let { item { Text(it, style = nl.boschtv.tv.ui.small(12), color = Ink.Soft, maxLines = 8, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(horizontal = 4.dp)) } }
        item {
            androidx.compose.foundation.layout.FlowRow(Modifier.padding(start = 4.dp, end = 4.dp, top = 6.dp), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) { chips.forEach { Tag(it) } }
        }
        // Only when something was wrong: what, for a question about it.
        val lines = buildList {
            s.version?.copy?.name?.takeIf { it != ch?.name }?.let { add(Texts.get(R.string.version) to it) }
            if (st != null && st.stalls > 0) add(Texts.get(R.string.stalls) to "${st.stalls}")
            st?.cause?.let { add(Texts.get(R.string.stopped_last) to Texts.get(when (it) {
                StopCause.NOTHING_CAME -> R.string.stopped_nothing
                StopCause.TOO_SLOW -> R.string.stopped_slow
                StopCause.SOUND_STOPPED -> R.string.stopped_sound
            })) }
            unknownKey?.let { add(Texts.get(R.string.last_unknown_key) to it) }
        }
        items(lines) { (k, v) ->
            Row(Modifier.padding(horizontal = 4.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(k, style = nl.boschtv.tv.ui.small(12), color = Ink.Muted, modifier = Modifier.width(120.dp))
                Text(v, style = nl.boschtv.tv.ui.small(12), color = Ink.Text)
            }
        }
        if (p != null) s.programmes.firstOrNull { it.start >= p.stop - 60_000L }?.let { n ->
            item { Column { nl.boschtv.tv.ui.PanelSection(stringResource(R.string.popup_after)); nl.boschtv.tv.ui.AfterLine(n) } }
        }
    }
}

/**
 * Three panes: lists, channels (each once, with what is on now), and the focused channel's schedule.
 * OK watches, holding OK stars a channel.
 */
@android.annotation.SuppressLint("ProduceStateDoesNotAssignValue")   // both produceState blocks do assign; lint misreads them
@Composable
private fun ChannelList(
    s: LiveState,
    channelsOf: suspend (String) -> List<LiveChannel>,
    onPick: (String, List<LiveChannel>, LiveChannel) -> Unit,
    onFavorite: (LiveChannel) -> Unit,
    onReplay: (LiveChannel, ProgrammeEntity) -> Unit,
    onActions: (LiveChannel, ProgrammeEntity) -> Unit,
    onGuide: () -> Unit,
    onSearch: () -> Unit,
) {
    val c = nl.boschtv.tv.ui.rememberContainer()
    var group by remember { mutableStateOf(s.zapGroup) }
    var channels by remember { mutableStateOf(s.zapList) }
    var focused by remember { mutableStateOf(s.current) }
    val currentFocus = remember { FocusRequester() }
    val startIndex = remember { s.zapList.indexOfFirst { it.family == s.current?.family }.coerceAtLeast(0) }
    val listState = rememberLazyListState(initialFirstVisibleItemIndex = (startIndex - 2).coerceAtLeast(0))
    val groups by produceState(emptyList<Pair<String, String>>()) {
        value = listOf(GROUP_FAVORITES to Texts.get(R.string.favorites)) + c.live.snapshot().groups.map { it.id to it.name } + (GROUP_ALL to Texts.get(R.string.all_channels))
    }

    LaunchedEffect(group, s.favorites) { if (group != s.zapGroup || channels.isEmpty() || group == GROUP_FAVORITES) channels = channelsOf(group) }
    // Another list: it opens at the channel you are watching when it is in there, otherwise at its top
    // (not where the list before happened to be, which on a long list is past the end of a short one).
    var shownGroup by remember { mutableStateOf(group) }
    LaunchedEffect(channels) {
        if (group == shownGroup) return@LaunchedEffect
        shownGroup = group
        val i = channels.indexOfFirst { it.family == s.current?.family }
        runCatching { listState.scrollToItem(if (i >= 0) (i - 2).coerceAtLeast(0) else 0) }
    }
    LaunchedEffect(Unit) { delay(120); runCatching { currentFocus.requestFocus() } }

    Row(Modifier.fillMaxSize().background(Brush.horizontalGradient(0f to Ink.Bg, 0.7f to Ink.Bg.copy(alpha = 0.94f), 1f to Ink.Bg.copy(alpha = 0.55f)))) {
        LazyColumn(Modifier.width(206.dp).fillMaxHeight(), contentPadding = PaddingValues(start = 28.dp, top = 36.dp, bottom = 36.dp, end = 8.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp)) {
            item(key = "timeline") { MainButton(stringResource(R.string.tv_guide), onGuide, Modifier.fillMaxWidth(), icon = Sym.Calendar) }
            item(key = "search") { MainButton(stringResource(R.string.search), onSearch, Modifier.fillMaxWidth().padding(top = 4.dp, bottom = 8.dp), icon = Sym.Search, primary = false) }
            items(groups, key = { it.first }) { (id, name) -> ChoiceRow(name, id == group, { group = id; if (id == s.zapGroup) channels = s.zapList }) }
        }
        LazyColumn(Modifier.width(390.dp).fillMaxHeight(), state = listState,
            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 36.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            if (channels.isEmpty()) item {
                Text(stringResource(if (group == GROUP_FAVORITES) R.string.no_favorites else R.string.no_channels_list),
                    style = MaterialTheme.typography.titleMedium, color = Ink.Muted, modifier = Modifier.padding(16.dp))
            }
            itemsIndexed(channels, key = { _, ch -> ch.family }) { i, ch ->
                val isCurrent = ch.family == s.current?.family
                Tile(
                    onClick = { onPick(group, channels, ch) },
                    onLongClick = { onFavorite(ch) },
                    onFocus = { focused = ch },
                    modifier = Modifier.fillMaxWidth().height(60.dp).then(if (isCurrent || (startIndex == 0 && i == 0 && channels.none { it.family == s.current?.family })) Modifier.focusRequester(currentFocus) else Modifier),
                    scale = 1.03f,
                    color = if (isCurrent) Ink.SurfaceHi else Color.Transparent,
                    focusedColor = Ink.Text, ring = false, focusedContent = Ink.Bg,
                ) {
                    Row(Modifier.fillMaxSize().padding(horizontal = 14.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Text("${ch.number}", style = MaterialTheme.typography.titleMedium, modifier = Modifier.width(44.dp), maxLines = 1)
                        if (!ch.logo.isNullOrBlank()) AsyncImage(ch.logo, null, contentScale = ContentScale.Fit, modifier = Modifier.size(44.dp, 30.dp))
                        Column(Modifier.weight(1f)) {
                            Text(ch.name, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            val now by produceState<ProgrammeEntity?>(null, ch.family) { delay(350); value = c.liveSession.schedule(ch, 1).firstOrNull() }
                            now?.let { Text(it.title, style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                        }
                        // More than one version: the one that plays on this TV says what to expect ("Full HD"), not
                        // the highest the provider lists (an "8K" copy is never played on a TV box).
                        if (ch.copies.size > 1) Text(c.live.playsFirst(ch).label.substringBefore(" ·"), style = MaterialTheme.typography.labelSmall, maxLines = 1)
                        if (ch.family in s.favorites) Icon(Sym.Star.vector(true), stringResource(R.string.favorite), tint = Ink.Accent, modifier = Modifier.size(18.dp))
                    }
                }
            }
        }
        Column(Modifier.weight(1f).fillMaxHeight().padding(start = 20.dp, end = 40.dp, top = 40.dp)) {
            val ch = focused
            if (ch != null) {
                Text(ch.name, style = MaterialTheme.typography.headlineLarge, color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                val list by produceState<List<ProgrammeEntity>?>(null, ch.family) { value = null; delay(300); value = c.liveSession.schedule(ch, 8) }
                when {
                    list == null -> Unit
                    list!!.isEmpty() -> Text(stringResource(R.string.no_guide_channel), style = MaterialTheme.typography.titleMedium, color = Ink.Muted, modifier = Modifier.padding(top = 14.dp))
                    else -> list!!.take(8).let { shown -> shown.forEachIndexed { i, p ->
                        Row(Modifier.padding(top = if (i == 0) 16.dp else 10.dp), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                            Text(hm(p.start), style = MaterialTheme.typography.titleMedium, color = if (i == 0) Ink.AccentSoft else Ink.Muted, modifier = Modifier.width(48.dp))
                            Column(Modifier.weight(1f)) {
                                Text(p.title, style = if (i == 0) MaterialTheme.typography.titleLarge else MaterialTheme.typography.titleMedium,
                                    color = if (i == 0) Ink.Text else Ink.Soft, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                // A title on more than once (a biathlon day, a series): which one each is.
                                if (i > 0 && shown.count { it.title == p.title } > 1) (p.subtitle ?: p.episode)?.let {
                                    Text(it, style = MaterialTheme.typography.titleSmall, color = Ink.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                }
                                if (i == 0) {
                                    p.subtitle?.let { Text(it, style = MaterialTheme.typography.titleSmall, color = Ink.Soft, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                                    ProgressLine(p, Modifier.fillMaxWidth().padding(vertical = 6.dp))
                                    p.description?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = Ink.Muted, maxLines = 3, overflow = TextOverflow.Ellipsis) }
                                    Row(Modifier.padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                        // Channels with catch-up: start the current programme from its beginning.
                                        // Beside that wide button the actions fit only as a round one, as on a film's page.
                                        if (ch.archive && p.start < System.currentTimeMillis()) {
                                            MainButton(stringResource(R.string.watch_from_start), { onReplay(ch, p) }, primary = false, icon = Sym.Replay)
                                            IconAction(Sym.BookmarkAdd, stringResource(R.string.more_actions), { onActions(ch, p) })
                                        } else MainButton(stringResource(R.string.more_actions), { onActions(ch, p) }, primary = false, icon = Sym.BookmarkAdd)
                                    }
                                }
                            }
                        }
                    } }
                }
                Text(stringResource(R.string.guide_keys), style = MaterialTheme.typography.labelLarge, color = Ink.Muted, modifier = Modifier.padding(top = 22.dp))
            }
        }
    }
}

