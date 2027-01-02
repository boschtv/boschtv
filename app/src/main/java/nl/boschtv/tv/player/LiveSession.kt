package nl.boschtv.tv.player

import android.os.Handler
import android.os.Looper
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.media3.common.C
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.exoplayer.ExoPlayer
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import nl.boschtv.tv.core.ChannelCopies
import nl.boschtv.tv.AppContainer
import nl.boschtv.tv.R
import nl.boschtv.tv.data.ChannelVersion
import nl.boschtv.tv.data.LiveChannel
import nl.boschtv.tv.data.Watching
import nl.boschtv.tv.core.PlayTime
import nl.boschtv.tv.data.db.LiveHistoryEntity
import nl.boschtv.tv.data.db.ProgrammeEntity
import nl.boschtv.tv.data.household.Given
import nl.boschtv.tv.ui.Texts
import java.util.Locale

const val GROUP_FAVORITES = "__fav"
const val GROUP_ALL = "__all"

/** How the picture fills the screen. Remembered per channel. */
enum class PictureSize(val label: Int, val detail: Int?) {
    ORIGINAL(R.string.size_original, R.string.size_original_detail),
    WIDE(R.string.size_16_9, null),
    STANDARD(R.string.size_4_3, R.string.size_4_3_detail),
    STRETCH(R.string.size_stretch, R.string.size_stretch_detail),
    ZOOM(R.string.size_zoom, R.string.size_zoom_detail),
}

/** What the stream on screen is: for the info panel ("1920×1080 · 50 fps · H.264 · 7.8 Mbit/s"). */
data class StreamStats(
    val width: Int, val height: Int, val fps: Float, val videoCodec: String?, val audio: String?,
    val bitrate: Long, val buffered: Long, val stalls: Int, val cause: StopCause? = null,
)

/** A picture that plays this long has really started; one that freezes sooner counts as a failed attempt. */
private const val STEADY_S = 10

/** An empty guide is looked at again this often (seconds). */
private const val EMPTY_GUIDE_S = 20

/** With no version left to try, the screen says the channel is down after this many attempts (and goes on trying). */
private const val GIVE_UP = 6
/** The wait between attempts from then on: a provider that is asked too often shuts the whole line. */
private const val DOWN_WAIT_MS = 20_000L
/**
 * A channel the provider refuses (403) is asked for this many times, its versions included, and then no more: the
 * first two because the channel before it may still count for a moment.
 */
private const val REFUSALS = 5
/** Opened again this long after the app moved to a lighter version by itself, a channel starts on its sharpest one again. */
private const val SHARP_AGAIN_MS = 120_000L

/**
 * How far the picture runs behind ESPN's clock: ESPN gives the moment a goal fell, the TV shows it later
 * (broadcast, then the provider's own restream), and the provider's catch-up has it at that later time.
 * A clip of 20 s before to 25 s after the goal by ESPN's clock showed the chance before it, not the goal.
 */
const val CLIP_LAG_MS = 30_000L
/** A clip starts this long before the moment as it is on TV, and ends this long after. */
const val CLIP_BEFORE_MS = 25_000L
const val CLIP_AFTER_MS = 30_000L
/** Failed clip requests after which a run of clips stops asking the provider. */
const val CLIP_MISSES = 3

/** A moment of a match played again ("⚽ 23' Pavlidis"): from [from] to [to], clock times; then live again. */
data class Clip(val label: String, val from: Long, val to: Long)

/** Everything about live TV that outlives one screen: the Live TV page and the full screen share it. */
class LiveState {
    /** A goal or a card being played again: a short piece from catch-up, back to live when it ends. */
    var clip by mutableStateOf<Clip?>(null)
    var current by mutableStateOf<LiveChannel?>(null)
    var version by mutableStateOf<ChannelVersion?>(null)
    var versions by mutableStateOf<List<ChannelVersion>>(emptyList())
    /** What is on now (first) and next, as far as the guide knows. */
    var programmes by mutableStateOf<List<ProgrammeEntity>>(emptyList())
    /** The channel [programmes] are of: just after a switch they are still the last one's. */
    var guideOf: String? = null
    /** Watching behind live: the programme on screen, which may be over on TV. */
    var passed by mutableStateOf<ProgrammeEntity?>(null)
    var buffering by mutableStateOf(true)
    /**
     * The stream opened last has played. Until then the picture still shows what played before it (another
     * channel's last frame), also between the attempts at a channel that keeps failing.
     */
    var started by mutableStateOf(false)
    var problem by mutableStateOf<String?>(null)
    /** The provider refuses this channel: nothing is tried any more until the viewer asks for it ([LiveSession.tryAgain]). */
    var refused by mutableStateOf(false)
    /** The stream is on another device, or wanted there: a question, and nothing else on screen. */
    var elsewhere by mutableStateOf<ElsewhereWindow?>(null)
    /** Set while watching a programme from its beginning instead of live. */
    var replay by mutableStateOf<ProgrammeEntity?>(null)
    /** Paused or rewound: no longer at the live moment until Back, To live or another channel. */
    var behind by mutableStateOf(false)
    var paused by mutableStateOf(false)
    /** How far behind live the picture is, while [behind]. */
    var lagMs by mutableLongStateOf(0L)
    /** A short remark for the banner ("this channel cannot be rewound", "moved to the HD version"). */
    var hint by mutableStateOf<String?>(null)
    /** The list up and down zap through. */
    var zapGroup by mutableStateOf(GROUP_ALL)
    var zapList by mutableStateOf<List<LiveChannel>>(emptyList())
    var audio by mutableStateOf<List<TrackOption>>(emptyList())
    var text by mutableStateOf<List<TrackOption>>(emptyList())
    var size by mutableStateOf(PictureSize.ORIGINAL)
    var stats by mutableStateOf<StreamStats?>(null)
    /** Families starred by the profile watching. */
    var favorites by mutableStateOf<Set<String>>(emptySet())
    /** The channel before this one: the "last channel" key goes back to it. */
    var previous by mutableStateOf<LiveChannel?>(null)
    /** While a camera of a race is on (a driver, the track map): the broadcast it was picked from, one press away. */
    var broadcast by mutableStateOf<LiveChannel?>(null)
    /** Changes whenever the picture starts again: a host can wait for the first frame. */
    var opened by mutableIntStateOf(0)
}

/**
 * The live TV player, one for the whole app: the Live TV page plays the channel in its big picture, OK
 * takes that same picture full screen, and Back brings it back to the page, without opening the stream
 * again. A provider line usually allows one stream at a time: the moment nothing shows live TV (the app
 * goes to the background, a film starts) the stream is closed, and opened again when live TV is back.
 */
class LiveSession(private val c: AppContainer) {
    val state = LiveState()
    private val main = Handler(Looper.getMainLooper())
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate + nl.boschtv.tv.keepRunning)
    private var made: ExoPlayer? = null
    private var tuneJob: Job? = null
    private var attempt = 0
    /** Times in a row the provider refused the channel. */
    private var refusals = 0
    /** When the app last moved to another version by itself; 0 on the one the channel started with. */
    private var movedAt = 0L
    private var tried = HashSet<Long>()
    private var ext = "ts"
    private val containers = nl.boschtv.tv.core.Containers()
    /** The container the player has open now: [ext] may already be the one to try next. */
    private var opened = "ts"
    private var shiftStart: Long? = null
    /** The moment catch-up is being opened at, until the player has it: its own position is still the old one's. */
    private var opening: Long? = null
    private var lag = 0L
    private var pausedAt = 0L
    private val hosts = LinkedHashSet<Any>()
    private val watchers = HashSet<Any>()
    private var counted = false
    /** Times the picture stopped to load since the version started: too many, and a lighter version takes over. */
    private val stalls = ArrayDeque<Long>()
    private var wasReady = false
    /** What comes in of the channel, per track. */
    private val incoming = LiveTracks()
    /** Why the picture stopped last on this version. */
    private var cause: StopCause? = null
    /** The picture plays on without the sound, which stopped coming. */
    private var soundOff = false
    /** Seconds the sound that had stopped has been coming in again. */
    private var soundBack = 0
    /** Since when the picture stands still, and how far it had come in then. */
    private var haltedAt = 0L
    private var haltedPicture = 0L
    /** Seconds the picture has played on without stopping, since it last came. */
    private var steadyFor = 0
    private var retryJob: Job? = null
    /** Other devices with the same subscription (one stream), from the first time live TV is shown. */
    private var others: Elsewhere? = null

    /** The player, made the first time live TV is shown. */
    val player: ExoPlayer get() = made ?: Playback.player(c.context, live = true, incoming = incoming).also { p ->
        made = p
        p.addAnalyticsListener(LoadFailures { others?.loadFailed() })
        p.addListener(object : Player.Listener {
            override fun onPlaybackStateChanged(s: Int) {
                state.buffering = s == Player.STATE_BUFFERING
                others?.playback(s)
                // It came after all, while the next try was waiting: that one is off.
                if (s == Player.STATE_READY && state.replay == null && shiftStart == null) { retryJob?.cancel(); ext = opened }
                if (s == Player.STATE_READY) { if (attempt <= GIVE_UP) state.problem = null; state.refused = false; state.started = true; wasReady = true; state.opened++; if (state.replay == null && shiftStart == null) state.current?.let { containers.played(opened, it.family, System.currentTimeMillis()) } }
                if (s == Player.STATE_BUFFERING && wasReady && !state.paused) stalled()
                if (s == Player.STATE_ENDED) { if (replayDone()) goLive() else if (!goesOn()) { if (state.started) cause = StopCause.NOTHING_CAME; retry() } }
            }
            override fun onPlayerError(error: PlaybackException) {
                val others = others
                if (error.errorCode in undecodable) beyondBox()
                else if (!maybeRefused(error)) retry()
                else if (others == null) askAgain(error)
                else {
                    val ch = state.current
                    scope.launch { if (!others.refusal() && p.playbackState == Player.STATE_IDLE && state.current == ch) askAgain(error) }
                }
            }
            override fun onTracksChanged(tracks: Tracks) {
                // A picture this box can't decode (a real 8K copy): the next copy at once, not after three tries.
                if (tracks.containsType(C.TRACK_TYPE_VIDEO) && !tracks.isTypeSupported(C.TRACK_TYPE_VIDEO, false)) beyondBox() else readTracks(tracks)
            }
        })
    }

    /** Whether something on screen shows live TV right now. */
    val shown: Boolean get() = hosts.isNotEmpty()

    /**
     * A screen showing live TV came up ([host]: anything that stands for it). The stream opens again if it
     * was closed while nothing showed it.
     */
    fun attach(host: Any, watching: Boolean = true) {
        val first = hosts.isEmpty()
        hosts += host
        if (watching) watchers += host
        shareStream()
        count()
        others?.seen()
        if (watching && others?.wanted() == true) return
        if (state.elsewhere != null) return
        if (first && made?.playbackState == Player.STATE_IDLE) state.current?.let { ch -> if (state.replay == null) {
            attempt = 0
            if (movedAt != 0L) tune(ch, immediate = true, broadcast = state.broadcast) else { ext = containers.first(System.currentTimeMillis()); scope.launch { open(ch) } }
        } }
    }

    /** The screen went. When none is left (checked once the next screen had its chance to come up) the stream closes. */
    fun detach(host: Any) {
        hosts -= host
        watchers -= host
        main.post {
            count()
            others?.seen()
            if (hosts.isNotEmpty()) return@post
            others?.leave()
            tuneJob?.cancel(); retryJob?.cancel()
            made?.stop()   // closes the connection; pausing would keep the stream slot occupied
        }
    }

    /**
     * Counts as watching (catalog updates and app updates wait) only in full screen: the picture on the Live
     * TV page is a preview, and the page may be left on for hours.
     */
    private fun count() {
        val now = watchers.isNotEmpty()
        if (now && !counted) { counted = true; Watching.started() }
        if (!now && counted) { counted = false; Watching.stopped() }
    }

    private fun sharpAgain() = movedAt != 0L && System.currentTimeMillis() - movedAt > SHARP_AGAIN_MS && state.replay == null && !state.behind

    /** The channel to show when live TV opens: [channelId] if given, else the last one watched, else the first. */
    suspend fun start(channelId: Long? = null) {
        val snap = c.live.snapshot()
        containers.begin(c.prefs.liveExt())
        val (lastId, lastGroup) = c.prefs.lastChannel()
        val wanted = channelId?.let { snap.of(it) }
        val last = c.prefs.lastFamily()?.let { snap.byFamily[it] } ?: lastId?.let { snap.of(it) }
        val ch = wanted ?: state.current?.let { snap.byFamily[it.family] } ?: last ?: snap.all.firstOrNull()
        if (ch == null) { state.problem = Texts.get(R.string.no_channels); return }
        val group = state.zapGroup.takeIf { state.zapList.isNotEmpty() } ?: lastGroup ?: GROUP_ALL
        val list = channelsOf(group)
        if (list.any { it.family == ch.family }) { state.zapGroup = group; state.zapList = list }
        else { state.zapGroup = GROUP_ALL; state.zapList = snap.listed }
        if (ch.family == state.current?.family && made?.playbackState != Player.STATE_IDLE && wanted?.let { ch.has(it.main.id) } != false && !sharpAgain()) return
        tune(ch, immediate = true)
    }

    suspend fun channelsOf(group: String): List<LiveChannel> {
        val snap = c.live.snapshot()
        return when (group) {
            GROUP_FAVORITES -> snap.all.filter { it.family in state.favorites }
            GROUP_ALL -> snap.listed
            else -> snap.group(group)?.channels ?: snap.listed
        }
    }

    /**
     * Switches to [ch] ([version]: a chosen copy, else the one to try first). Held up/down waits a beat before
     * opening. [broadcast]: [ch] is a camera of what is on that channel; it is not remembered as the last one
     * watched, as there is no picture on it once the race is over.
     */
    fun tune(ch: LiveChannel, immediate: Boolean = false, version: ChannelVersion? = null, broadcast: LiveChannel? = null) {
        if (state.current?.family != ch.family) state.current?.let { state.previous = it }
        state.replay = null; others?.dismiss(); toLive()
        state.broadcast = broadcast
        state.current = ch; state.problem = null; state.refused = false; refusals = 0; state.buffering = true; state.started = false; state.hint = null
        if (version == null || state.version?.copy?.id != version.copy.id) { tried.clear(); stalls.clear(); movedAt = 0; wasReady = false; cause = null; incoming.patient = false }
        tuneJob?.cancel(); retryJob?.cancel()
        tuneJob = scope.launch {
            val main = broadcast ?: c.live.broadcastOf(ch)
            state.broadcast = main
            if (!immediate) delay(280)
            attempt = 0
            ext = containers.first(System.currentTimeMillis())
            val versions = c.live.versions(ch)
            state.versions = c.live.offered(ch)
            state.version = version ?: versions.firstOrNull { it.copy.id !in tried } ?: versions.firstOrNull()
            state.size = c.live.setting(ch.family)?.aspect?.let { PictureSize.entries.getOrNull(it) } ?: PictureSize.ORIGINAL
            open(ch)
            if (main == null) {
                c.prefs.saveLastFamily(ch.family, state.zapGroup)
                state.version?.let { c.prefs.saveLastChannel(it.copy.id, state.zapGroup) }
            }
            state.programmes = schedule(ch, 2)
            state.guideOf = ch.family
        }
    }

    /** The viewer picked a version: it plays now and is remembered for this channel. */
    fun chooseVersion(v: ChannelVersion) {
        val ch = state.current ?: return
        scope.launch { c.live.choose(ch, v) }
        tune(ch, immediate = true, version = v)
    }

    /** The viewer says what is spoken on the version that plays; the same again takes it back. */
    fun setSpoken(language: String) {
        val ch = state.current ?: return
        val v = state.version ?: return
        scope.launch { if (c.live.speaks(ch, v, language.takeIf { v.fact.spoken != it })) renew(ch) }
    }

    /** What is known of the versions changed: their names and languages on the screen follow, what plays stays. */
    private fun renew(ch: LiveChannel) {
        if (state.current?.family != ch.family) return
        state.versions = c.live.offered(ch)
        state.version = state.versions.firstOrNull { it.copy.id == state.version?.copy?.id } ?: state.version
    }

    private var learning = ""

    /** Keeps what the version that plays turns out to be. Only of live TV itself: a replay can come from another copy. */
    private fun learn() {
        val p = made ?: return
        val ch = state.current ?: return
        val v = state.version ?: return
        if (!state.started || state.buffering || !p.isPlaying || state.behind || state.replay != null || state.elsewhere != null) return
        val lines = p.videoFormat?.let { nl.boschtv.tv.core.CopyFact.lines(it.width, it.height) } ?: 0
        if (lines <= 0) return
        val tracks = p.currentTracks.groups.filter { it.type == C.TRACK_TYPE_AUDIO && it.length > 0 }
        val spoken = tracks.mapNotNull { nl.boschtv.tv.core.TrackList.spoken(it.getTrackFormat(0).language) }.distinct()
        val heard = if (spoken.size > 1) spoken else emptyList()
        // Once for what was seen: a stream in several qualities goes up and down while it plays.
        val seen = "${ch.family}|${v.copy.id}|$lines|$heard"
        if (seen == learning) return
        val more = learning.startsWith("${ch.family}|${v.copy.id}|") && lines < v.fact.lines
        learning = seen
        if (more) return
        scope.launch { if (c.live.learned(ch, v, lines, heard)) renew(ch) }
    }

    /** The next versions to try, those in the language that was playing first. */
    private fun left(cur: ChannelVersion?): List<ChannelVersion> =
        state.versions.filter { it.copy.id !in tried }.let { l -> if (cur == null) l else l.filter { !it.foreignTo(cur) }.ifEmpty { l } }

    fun setSize(size: PictureSize) {
        state.size = size
        val ch = state.current ?: return
        scope.launch { c.live.saveSetting(ch.family) { it.copy(aspect = size.ordinal) } }
    }

    private suspend fun open(ch: LiveChannel) {
        if (!shown || state.elsewhere != null || others?.makesWay() == true) return
        val copy = state.version?.copy ?: ch.main
        toLive()
        state.started = false
        haltedAt = 0
        if (soundOff) sound(true)
        opened = ext
        incoming.next()
        player.setMediaItem(Playback.item(c.prefs.source().live(copy.id, ext), ch.name))
        player.prepare()
        player.playWhenReady = true
    }

    /** A channel's guide, with a programme cut in two by the guide joined again. */
    suspend fun schedule(ch: LiveChannel, limit: Int, from: Long = System.currentTimeMillis()): List<ProgrammeEntity> {
        val out = ArrayList<ProgrammeEntity>()
        for (p in c.epg.upcoming(ch.main, limit + 2, from)) {
            val last = out.lastOrNull()
            // One show cut in two parts is one; two matches under one title ("UEFA Europa League") are not.
            if (last != null && last.title == p.title && last.subtitle == p.subtitle && p.start - last.stop < 60_000) out[out.lastIndex] = last.copy(stop = p.stop) else out += p
        }
        return out.take(limit)
    }

    /**
     * Streams drop; a TV keeps trying. The second attempt switches container format; after that the next
     * version of the channel is tried (another copy, often on another server), and only when every version
     * failed does the screen say the channel is down. A picture that comes and freezes a second later has
     * failed too: the count starts over only once it has played on for a while ([steady]).
     */
    private val undecodable = setOf(PlaybackException.ERROR_CODE_DECODER_INIT_FAILED, PlaybackException.ERROR_CODE_DECODER_QUERY_FAILED,
        PlaybackException.ERROR_CODE_DECODING_FORMAT_EXCEEDS_CAPABILITIES, PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED, PlaybackException.ERROR_CODE_DECODING_FAILED)

    /** The copy playing is more than this box decodes: the next one in line, without retrying this one. */
    private fun beyondBox() {
        val ch = state.current ?: return
        val cur = state.version ?: return
        if (!shown || state.replay != null || cur.copy.id in tried) return
        tried += cur.copy.id
        val next = left(cur).firstOrNull() ?: return retry()
        android.util.Log.i("BoschTV", "live: ${cur.label} is beyond this box, ${next.label} instead")
        attempt = 0; movedAt = System.currentTimeMillis()
        state.version = next
        state.hint = Texts.get(R.string.version_moved, next.label)
        scope.launch { if (shown && state.current?.family == ch.family) open(ch) }
    }

    /** The stream did not come, and no other device has it. */
    private fun askAgain(error: PlaybackException) {
        val ch = state.current ?: return
        if (!refuses(error) || state.replay != null || state.behind) return retry()
        if (!shown || state.elsewhere != null || others?.yielded == true) return
        refusals++
        if (refusals == 2) ext = nl.boschtv.tv.core.Containers.other(ext)
        if (refusals >= 3) {
            ext = containers.first(System.currentTimeMillis())
            state.version?.let { tried += it.copy.id }
            val next = if (refusals < REFUSALS) left(state.version).firstOrNull() else null
            if (next == null) {
                retryJob?.cancel()
                state.hint = null
                state.refused = true
                state.problem = Texts.get(if (state.broadcast != null) R.string.camera_off else R.string.channel_refused)
                return
            }
            attempt = 0; movedAt = System.currentTimeMillis()
            state.version = next
        }
        openIn(ch, if (refusals < 3) 1200L * refusals else 900L)
    }

    /** The viewer asks for a channel that was refused once more. */
    fun tryAgain() { state.current?.let { tune(it, immediate = true, broadcast = state.broadcast) } }

    private fun openIn(ch: LiveChannel, wait: Long) {
        retryJob?.cancel()
        retryJob = scope.launch {
            delay(wait)
            if (shown && state.current?.family == ch.family) open(ch)
        }
    }

    private fun retry(waited: Boolean = false) {
        val ch = state.current ?: return
        if (state.elsewhere != null || others?.yielded == true) return
        if (!shown) return      // never reconnect from the background: it would steal the single stream
        if (state.replay != null) { state.problem = Texts.get(R.string.replay_failed); return }
        // The archive piece ran out (caught up with live), or the memory of a pause is used up: live again.
        if (state.behind) { attempt = 0; scope.launch { if (shown && state.current?.family == ch.family) open(ch) }; return }
        attempt++
        if (attempt == 2) ext = nl.boschtv.tv.core.Containers.other(ext)
        if (attempt >= 3) {
            ext = containers.first(System.currentTimeMillis())   // the other container was no better
            state.version?.let { tried += it.copy.id }
            val next = left(state.version).firstOrNull()
            if (next != null) {
                attempt = 0; movedAt = System.currentTimeMillis()
                state.version = next
                state.hint = Texts.get(R.string.version_moved, next.label)
            } else if (attempt > GIVE_UP) state.problem = Texts.get(if (state.broadcast != null) R.string.camera_off else R.string.channel_down)
        }
        val wait = if (waited && attempt == 1) 0L else if (attempt > GIVE_UP) DOWN_WAIT_MS else minOf(8000L, 900L * attempt.coerceAtLeast(1))
        openIn(ch, wait)
    }

    /**
     * The picture stopped to load again. Three times within two minutes on a sharp version: the next lighter
     * one takes over (4K to Full HD), as a TV box would rather keep playing than keep the extra sharpness.
     * Without a lighter one, another copy that is as sharp: it is often on another server.
     */
    private fun stalled() {
        val now = System.currentTimeMillis()
        others?.stalled()
        if (state.elsewhere != null) return
        stalls.addLast(now)
        while (stalls.isNotEmpty() && now - stalls.first() > 120_000) stalls.removeFirst()
        val cur = state.version ?: return
        if (stalls.size < 3 || state.behind || state.replay != null) return
        val open = left(cur)
        val lighter = open.filter { it.tier < cur.tier }.maxByOrNull { it.tier }
            ?: open.firstOrNull { it.tier == cur.tier && it.copy.id != cur.copy.id } ?: return
        stalls.clear()
        tried += cur.copy.id
        movedAt = now
        state.version = lighter
        state.hint = Texts.get(R.string.version_moved, lighter.label)
        state.current?.let { ch -> attempt = 0; scope.launch { open(ch) } }
    }

    /* ---------- pause, rewind, from the start ---------- */

    /** The clock time of the picture on screen. */
    fun position(): Long {
        opening?.let { return it }
        val start = state.replay?.start ?: shiftStart
        return when {
            start != null -> start + player.currentPosition
            state.paused -> pausedAt - lag
            else -> System.currentTimeMillis() - lag
        }
    }

    /** A replay that played to its end, or up to the live moment: nothing went wrong, live TV goes on. */
    private fun replayDone(): Boolean = state.started && state.replay?.let { position() >= minOf(it.stop, System.currentTimeMillis()) - 60_000 } == true

    private fun toLive() { shiftStart = null; opening = null; state.passed = null; lookedAt = 0; lag = 0; state.behind = false; state.paused = false; state.lagMs = 0; state.clip = null }

    /** Back to the live moment of the current channel. */
    fun goLive() {
        // The stream opens again anyway: on the best, when the app left that a while ago.
        val lighter = movedAt != 0L && System.currentTimeMillis() - movedAt > SHARP_AGAIN_MS
        state.current?.let { tune(it, immediate = true, version = state.version.takeIf { !lighter }) }
    }

    fun pause() {
        if (state.paused) return
        if (state.replay == null && !state.behind) state.lagMs = 0
        state.paused = true
        if (state.replay == null) state.behind = true
        pausedAt = System.currentTimeMillis()
        player.pause()
    }

    fun resume() {
        if (!state.paused) return
        val ch = state.current ?: return
        val onLiveStream = shiftStart == null && state.replay == null
        val gap = System.currentTimeMillis() - pausedAt
        if (onLiveStream) lag += gap
        state.paused = false
        // A short pause plays on from memory. After a longer one the stream has moved on: a channel with
        // an archive goes on from there; one without plays what is still in memory and then returns to live.
        if (onLiveStream && ch.archive && gap > 20_000) openShift(ch, System.currentTimeMillis() - lag) else player.play()
    }

    fun togglePause() { if (state.paused) resume() else pause() }

    /** Watch a programme from its start through the provider's catch-up. */
    fun replay(ch: LiveChannel, p: ProgrammeEntity) {
        if (state.current?.family != ch.family) state.current?.let { state.previous = it }
        toLive()   // a pause or a place behind live from before is over
        opening = p.start
        state.current = ch; state.replay = p; state.problem = null; state.buffering = true; state.started = false
        tuneJob?.cancel(); retryJob?.cancel()
        tuneJob = scope.launch {
            if (state.versions.isEmpty() || state.version?.let { ch.has(it.copy.id) } != true) {
                val versions = c.live.versions(ch)
                state.versions = c.live.offered(ch)
                state.version = versions.firstOrNull { it.copy.archive } ?: versions.firstOrNull()
            }
            val copy = state.version?.copy?.takeIf { it.archive } ?: ch.copies.firstOrNull { it.archive } ?: ch.main
            val minutes = ((p.stop - p.start) / 60_000).toInt().coerceIn(5, 360) + 5
            archive(Playback.item(c.prefs.source().timeshift(copy.id, p.start, minutes, c.prefs.serverZone())), 0)
            player.prepare(); player.playWhenReady = true
            opening = null
            state.programmes = schedule(ch, 2)
            state.guideOf = ch.family
        }
    }

    /** Goes on from the provider's archive at [fromMs] (clock time): after a long pause, or when rewinding live TV. */
    private fun openShift(ch: LiveChannel, fromMs: Long) {
        val start = fromMs - fromMs % 60_000   // catch-up addresses count in whole minutes
        val minutes = ((System.currentTimeMillis() - start) / 60_000).toInt().coerceIn(2, 360) + 3
        shiftStart = start; opening = fromMs; lag = 0; state.behind = true; state.paused = false; state.problem = null; state.buffering = true
        val copy = state.version?.copy?.takeIf { it.archive } ?: ch.copies.firstOrNull { it.archive } ?: ch.main
        tuneJob?.cancel(); retryJob?.cancel()
        tuneJob = scope.launch {
            archive(Playback.item(c.prefs.source().timeshift(copy.id, start, minutes, c.prefs.serverZone())), fromMs - start)
            player.prepare(); player.playWhenReady = true
            opening = null
            onScreen()
        }
    }

    /** Catch-up into the player. Sound switched off because the channel's had stopped is on again. */
    private fun archive(item: androidx.media3.common.MediaItem, at: Long) {
        incoming.next()
        if (soundOff) sound(true)
        askedAt = System.currentTimeMillis()
        player.setMediaItem(item, at)
    }

    /**
     * The piece of catch-up ran out before the live moment: it holds what there was when it was asked for.
     * It goes on from there with a new piece; false when that is no use (nothing of the last one played).
     */
    private fun goesOn(): Boolean {
        val ch = state.current ?: return false
        if (!state.started || state.clip != null || !ch.archive || state.replay == null && shiftStart == null || !shown || state.elsewhere != null) return false
        // A programme that was over already came whole: that it stops halfway is a fault.
        if (state.replay?.let { it.stop <= askedAt } == true) return false
        val at = position()
        if (at > System.currentTimeMillis() - 60_000 || at - wentOnAt < 20_000) return false
        wentOnAt = at
        state.replay = null
        openShift(ch, at)
        return true
    }
    private var wentOnAt = 0L
    private var askedAt = 0L

    /** Looks up the programme on screen while behind live: the guide at hand begins with what is on now. */
    private suspend fun onScreen() {
        val ch = state.current ?: return
        if (!state.behind || state.replay != null) { state.passed = null; return }
        val at = position()
        fun ProgrammeEntity.has() = start <= at && stop > at
        if (state.passed?.has() == true) return
        val known = state.programmes.firstOrNull { it.has() }
        if (known == null && at / 60_000 == lookedAt) return
        lookedAt = at / 60_000
        val found = known ?: schedule(ch, 2, at).firstOrNull { it.has() }
        if (state.behind && state.replay == null && state.current?.family == ch.family) state.passed = found
    }
    private var lookedAt = 0L

    /**
     * A goal or a card of the match on the channel playing, as a short clip from the provider's catch-up:
     * [before] ms before the moment ([at], clock time) to [after] ms after it, then live again by itself.
     * False when the channel has no catch-up.
     */
    fun playClip(at: Long, label: String, before: Long = CLIP_BEFORE_MS, after: Long = CLIP_AFTER_MS): Boolean {
        val ch = state.current ?: return false
        val at = at + CLIP_LAG_MS
        if (!ch.archive || at >= System.currentTimeMillis() - 10_000) return false
        state.hint = null
        openShift(ch, at - before)
        state.clip = Clip(label, at - before, minOf(at + after, System.currentTimeMillis() - 5_000))
        return true
    }

    /** Where a clip of the moment at [at] comes from: the catch-up list, and the clip's span in it (ms). */
    data class ClipSource(val copy: Long, val url: String, val from: Long, val to: Long)

    /**
     * Where a moment can be fetched from: the channel's copies with catch-up, the sharpest first (of two
     * equally sharp ones the copy playing). A provider can mark catch-up that its servers then do not have, so one copy is not enough.
     * [channel]: where the match is on, which need not be the channel playing.
     */
    suspend fun clipSources(at: Long, channel: LiveChannel? = state.current, before: Long = CLIP_BEFORE_MS, after: Long = CLIP_AFTER_MS): List<ClipSource> {
        val ch = channel ?: return emptyList()
        val at = at + CLIP_LAG_MS
        // Catch-up has a moment once it is over on TV.
        if (!ch.archive || at + after >= System.currentTimeMillis() - 5_000) return emptyList()
        val playing = state.version?.copy?.takeIf { it.archive && ch.family == state.current?.family }
        val copies = c.live.offered(ch).map { it.copy }.filter { it.archive }
            .sortedWith(compareByDescending<nl.boschtv.tv.data.db.ChannelEntity> { ChannelCopies.quality(it.name).score }.thenByDescending { it.id == playing?.id })
        val from = at - before
        val start = from - from % 60_000
        val minutes = ((at + after - start) / 60_000).toInt() + 2
        val source = c.prefs.source()
        val zone = c.prefs.serverZone()
        return copies.map { ClipSource(it.id, source.timeshift(it.id, start, minutes, zone), from - start, at + after - start) }
    }

    /* ---------- one stream, several devices ---------- */

    private fun shareStream() {
        others?.let { return it.enter() }
        others = Elsewhere(c.room, scope, object : ElsewherePlayer {
            private var back: (() -> Unit)? = null

            override fun quiet() = watchers.isEmpty()

            override fun stop(): Given? {
                val at = place()
                back = state.current?.let(::sameAgain)
                tuneJob?.cancel(); retryJob?.cancel()
                attempt = 0
                state.problem = null; state.started = false
                made?.stop()
                return at
            }

            override fun go(given: Given?, back: Boolean) {
                val ch = state.current
                if (ch != null && given?.at != null && given.what == "c:${ch.family}" && ch.archive) openShift(ch, given.at)
                else this.back?.invoke() ?: goLive()
            }

            override fun shown(window: ElsewhereWindow?) { state.elsewhere = window }
        })
    }

    fun watchHere() { scope.launch { others?.here() } }

    /** The full screen was closed with the question still there. */
    fun notHere() { others?.notHere() }

    /** What is on, for the device that takes over. */
    private fun place(): Given? {
        val ch = state.current ?: return null
        val programme = state.replay
        val at = if (programme != null) programme.start + player.currentPosition else if (state.behind) position() else null
        return Given("c:${ch.family}", c.profiles.active.value?.syncId, at)
    }

    /** Opens the stream again where it was: live at the live moment, behind it or in a replay from the same place. */
    private fun sameAgain(ch: LiveChannel): () -> Unit {
        val p = player
        val pos = p.currentPosition
        return when {
            state.replay != null -> { { p.prepare(); p.seekTo(pos); p.play() } }
            shiftStart != null -> { val at = position(); { openShift(ch, at) } }
            else -> { { goLive() } }
        }
    }

    private var held: (() -> Unit)? = null

    /**
     * Frees the line's one stream for a moment (a clip being fetched): the picture stops, and [release]
     * opens it again where it was. Live at the live moment goes on live; behind live or from the start,
     * from the same place.
     */
    fun hold() {
        val p = made ?: return
        val ch = state.current ?: return
        held = sameAgain(ch)
        tuneJob?.cancel(); retryJob?.cancel()
        p.stop()
    }

    fun release() { held?.invoke(); held = null }

    /** A replay plays in front: the stream stays stopped, and the screen opens it again when it is back. */
    fun forgetHold() { held = null }

    /** The programme's sound off while a clip plays over it. */
    private var muted = false

    /**
     * The programme's sound off while a clip plays over it. Not just silent: its sound track is let go too. A TV
     * or receiver that decodes the sound itself has room for one, and the clip's own would stay without.
     */
    fun mute(on: Boolean) {
        muted = on
        val p = made ?: return
        p.volume = if (on) 0f else 1f
        p.trackSelectionParameters = p.trackSelectionParameters.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_AUDIO, on || soundOff).build()
    }

    /**
     * The programme's picture off (a clip plays): its video decoder is let go, so the clip gets the box's
     * hardware one. A box has one, and a second picture on the software decoder stutters. The programme
     * itself goes on (live stays live), without sound and picture until the clip is closed.
     */
    fun picture(on: Boolean) {
        val p = made ?: return
        p.trackSelectionParameters = p.trackSelectionParameters.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_VIDEO, !on).build()
    }

    /** When a moment at [at] (ESPN's clock) will be in catch-up, whole. */
    fun clipReadyAt(at: Long, after: Long = CLIP_AFTER_MS): Long = at + CLIP_LAG_MS + after + 5_000

    /** 30 seconds back or ahead ([ms]); ahead past the live moment is live again. */
    fun skip(ms: Long) {
        val ch = state.current ?: return
        state.hint = null
        val now = System.currentTimeMillis()
        val target = position() + ms
        val length = player.duration.takeIf { it != C.TIME_UNSET && it > 0 }
        state.replay?.let { p ->
            when {
                target >= now - 10_000 -> goLive()
                // Still on TV: what was broadcast since it was opened is in a new piece.
                ms > 0 && length != null && target - p.start >= length && target < p.stop && ch.archive -> { state.replay = null; openShift(ch, target) }
                else -> { player.seekTo((player.currentPosition + ms).coerceAtLeast(0)); if (state.paused) { state.paused = false; player.play() } }
            }
            return
        }
        val start = shiftStart
        when {
            target >= now - 10_000 -> { goLive(); return }   // caught up: live again
            start != null && target >= start && (length == null || target - start < length) -> { player.seekTo(target - start); player.play(); state.paused = false }
            ch.archive -> openShift(ch, target)
            // No archive: only as far as the stream itself reaches back (a few seconds to a few minutes).
            ms < 0 && player.isCurrentMediaItemSeekable && player.currentPosition > 5_000 -> {
                val back = minOf(-ms, player.currentPosition)
                if (state.paused) { lag += now - pausedAt; state.paused = false }
                player.seekTo(player.currentPosition - back); player.play(); lag += back; state.behind = true
            }
            ms > 0 && start == null && player.isCurrentMediaItemSeekable -> {
                if (state.paused) { lag += now - pausedAt; state.paused = false }
                player.seekTo(player.currentPosition + ms); player.play(); lag = (lag - ms).coerceAtLeast(0)
            }
            else -> state.hint = Texts.get(R.string.no_rewind)
        }
        state.lagMs = (System.currentTimeMillis() - position()).coerceAtLeast(0)
        scope.launch { onScreen() }
    }

    /* ---------- once a second ---------- */

    private var stuckFor = 0
    private var lastBuffered = 0L

    /**
     * Loading while the connection should be delivering (not paused, nothing else being tried) and nothing
     * comes in. A stream that played and then froze (it happens when the picture moves between the page and
     * full screen on some boxes) opens again after four seconds; one that never started gets fifteen, as
     * some channels are simply slow to start. A stream that is still arriving is only filling up again:
     * many lines send live TV at exactly the speed it plays, so after a hiccup that takes a few seconds,
     * and opening it again then started the same wait over, again and again.
     */
    private fun unstick() {
        val p = made ?: return
        val buffered = p.bufferedPosition
        val arriving = buffered > lastBuffered
        lastBuffered = buffered
        val loading = p.playbackState == Player.STATE_BUFFERING && p.playWhenReady && !state.paused && tuneJob?.isActive != true && !arriving
        stuckFor = if (loading) stuckFor + 1 else 0
        why(p)
        if (stuckFor >= 2 && wasReady && withoutSilentSound(p)) { stuckFor = 0; return }
        // A channel that is starting, also again, gets the longer wait.
        if (stuckFor < if (wasReady && state.started) 4 else 15) return
        stuckFor = 0
        wasReady = false   // a stream that stays stuck after this gets the longer wait, not a reopen every 4 s
        val ch = state.current ?: return
        android.util.Log.i("BoschTV", "live: stuck loading, opening ${ch.name} again")
        if (state.replay != null || shiftStart != null) { val at = p.currentPosition; p.stop(); p.prepare(); p.seekTo(at); return }
        retry(waited = true)
    }

    /** Notes why the picture stands still, for the stream's details and the log. */
    private fun why(p: ExoPlayer) {
        if (p.playbackState != Player.STATE_BUFFERING || !p.playWhenReady || state.paused || !state.started) { haltedAt = 0; return }
        val now = android.os.SystemClock.elapsedRealtime()
        val picture = (incoming.picture ?: 0L) / 1000
        if (haltedAt == 0L) { haltedAt = now; haltedPicture = picture; return }
        val found = stopCause(now - haltedAt, picture - haltedPicture, chosenSound(p)?.let { incoming.silent(it.id) } == true) ?: return
        if (found != cause) android.util.Log.i("BoschTV", "live: ${state.current?.name} stopped: $found")
        cause = found
    }

    private fun chosenSound(p: ExoPlayer) = p.currentTracks.groups.firstOrNull { it.type == C.TRACK_TYPE_AUDIO && it.isSelected }
        ?.let { g -> (0 until g.length).firstOrNull { g.isTrackSelected(it) }?.let(g::getTrackFormat) }

    /**
     * The picture keeps coming in but the sound chosen has gone silent, and the player waits for it. Another
     * sound track that does come in takes over; without one the picture plays on without sound until it is
     * back. True when something was changed, and the player can go on.
     */
    private fun withoutSilentSound(p: ExoPlayer): Boolean {
        val chosen = chosenSound(p) ?: return false
        if (!incoming.silent(chosen.id)) return false
        cause = StopCause.SOUND_STOPPED
        for (g in p.currentTracks.groups) {
            if (g.type != C.TRACK_TYPE_AUDIO) continue
            val i = (0 until g.length).firstOrNull { g.isTrackSupported(it) && !incoming.silent(g.getTrackFormat(it).id) } ?: continue
            android.util.Log.i("BoschTV", "live: sound ${chosen.language} went silent, ${g.getTrackFormat(i).language} instead")
            p.trackSelectionParameters = p.trackSelectionParameters.buildUpon().setOverrideForType(TrackSelectionOverride(g.mediaTrackGroup, i)).build()
            return true
        }
        android.util.Log.i("BoschTV", "live: the sound went silent, the picture plays on")
        state.hint = Texts.get(R.string.sound_gone)
        sound(false)
        return true
    }

    private fun sound(on: Boolean) {
        val p = made ?: return
        soundOff = !on; soundBack = 0
        p.trackSelectionParameters = p.trackSelectionParameters.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_AUDIO, !on || muted).build()
    }

    /** The sound that had stopped has been coming in again for a few seconds: on again. */
    private fun soundAgain() {
        val p = made ?: return
        if (incoming.missed && !incoming.patient && state.replay == null && !state.behind) {
            incoming.patient = true
            android.util.Log.i("BoschTV", "live: the sound came late, opening again to have it")
            state.current?.let { ch -> scope.launch { open(ch) } }
            return
        }
        if (!soundOff) return
        val back = p.currentTracks.groups.any { g -> g.type == C.TRACK_TYPE_AUDIO && (0 until g.length).any { g.isTrackSupported(it) && !incoming.silent(g.getTrackFormat(it).id) } }
        soundBack = if (back) soundBack + 1 else 0
        if (soundBack >= 5) sound(true)
    }

    /** Once a second. The picture has played on for [STEADY_S] seconds: the copy works, and earlier failures no longer count. */
    private fun steady() {
        val p = made ?: return
        if (p.playbackState != Player.STATE_READY) { steadyFor = 0; return }
        if (!p.playWhenReady || ++steadyFor != STEADY_S) return
        attempt = 0; refusals = 0
        if (state.replay == null) state.problem = null
    }

    /**
     * Once a second. What is on changed (the next programme began): the banner and the page follow. The guide
     * is also read when that did not happen yet (the page closed before it was), and now and then while it has
     * nothing for this channel: it may still be loading.
     */
    private suspend fun followGuide() {
        val ch = state.current ?: return
        if (tuneJob?.isActive == true) return
        val on = state.programmes.firstOrNull()
        val due = state.guideOf != ch.family || if (on != null) on.stop < System.currentTimeMillis() else ++emptyFor % EMPTY_GUIDE_S == 0
        if (!due) return
        val found = schedule(ch, 2)
        if (state.current?.family != ch.family) return
        state.programmes = found
        state.guideOf = ch.family
    }
    private var emptyFor = 0

    /** What plays counts for the stats. */
    private val played = PlayTime(android.os.SystemClock::elapsedRealtime) { channel, ms -> c.scope.launch { c.library.playedLive(channel, ms) } }

    private var lastSaved = 0L
    private var watchedSince = 0L

    init {
        scope.launch {
            while (true) {
                delay(1000)
                if (state.behind && state.replay == null) state.lagMs = (System.currentTimeMillis() - position()).coerceAtLeast(0)
                onScreen()
                // A clip that has played to its end goes back to live.
                state.clip?.let { if (!state.paused && !state.buffering && position() >= it.to) goLive() }
                // What is watched later than it was on counts too.
                played.tick(state.current?.name, shown && counted && made?.isPlaying == true)
                if (!shown || made == null) { watchedSince = 0; stuckFor = 0; continue }
                readStats()
                learn()
                unstick()
                soundAgain()
                steady()
                followGuide()
                remember()
            }
        }
        scope.launch { c.library.favoriteChannelIds().collect { ids -> state.favorites = c.live.snapshot().all.filter { ch -> ch.copies.any { it.id in ids } }.mapTo(HashSet()) { it.family } } }
    }

    /**
     * Keeps what this profile watches, in full screen only (the page's picture is a preview). A channel is in
     * "Continue watching" after a minute (zapping past it does not count); after that every half minute adds up, and a programme counts as
     * one of "your shows" once it was watched for a while (a quick zap past it does not).
     */
    private var savedFamily: String? = null
    private fun remember() {
        val ch = state.current ?: return
        val playing = made?.isPlaying == true && state.replay == null && counted
        val now = System.currentTimeMillis()
        if (!playing) { watchedSince = 0; return }
        if (watchedSince == 0L) { watchedSince = now; lastSaved = now }
        val step = if (savedFamily != ch.family) 60_000L else 30_000L
        if (now - lastSaved < step) return
        val add = now - lastSaved
        val first = savedFamily != ch.family
        lastSaved = now; savedFamily = ch.family
        val p = state.replay ?: state.programmes.firstOrNull()?.takeIf { it.start <= position() && it.stop > position() }
        scope.launch(Dispatchers.IO) {
            val profile = c.profiles.id()
            val dao = c.user.live()
            val start = p?.start ?: 0L
            val had = dao.watch(profile, ch.family, start)
            dao.saveWatch(LiveHistoryEntity(profile, ch.family, ch.name, p?.title, start, (had?.watchedMs ?: 0L) + add, now))
            if (first) c.liveLibrary.changed()   // the Live TV page shows it in Continue watching
        }
    }

    private fun readStats() {
        val p = made ?: return
        val v = p.videoFormat
        val a = p.audioFormat
        state.stats = StreamStats(
            width = v?.width ?: 0, height = v?.height ?: 0, fps = v?.frameRate ?: 0f,
            videoCodec = codecName(v?.sampleMimeType ?: v?.codecs),
            audio = a?.let { audioName(it) },
            bitrate = listOf(v?.bitrate ?: 0, v?.averageBitrate ?: 0, v?.peakBitrate ?: 0).firstOrNull { it > 0 }?.toLong() ?: 0L,
            buffered = (p.totalBufferedDuration).coerceAtLeast(0),
            stalls = stalls.size,
            cause = cause,
        )
    }

    /* ---------- sound and subtitles ---------- */

    private fun readTracks(tracks: Tracks) {
        val p = made ?: return
        val languages = listOf(Locale.getDefault().language, "nl", "en").distinct()
        fun options(type: Int): List<TrackOption> {
            class Found(val info: nl.boschtv.tv.core.TrackInfo, val label: String, val badges: List<String>, val selected: Boolean, val select: () -> Unit)
            val found = tracks.groups.filter { it.type == type }.flatMap { g ->
                (0 until g.length).filter { g.isTrackSupported(it) }.map { i ->
                    val f = g.getTrackFormat(i)
                    val info = nl.boschtv.tv.core.TrackInfo(f.language, f.label,
                        forced = f.selectionFlags and C.SELECTION_FLAG_FORCED != 0,
                        hearingImpaired = f.roleFlags and C.ROLE_FLAG_DESCRIBES_MUSIC_AND_SOUND != 0 || nl.boschtv.tv.core.TrackList.hearingImpaired(f.label))
                    val lang = f.language?.takeIf { it != "und" }?.let { Locale.forLanguageTag(it).getDisplayLanguage(nl.boschtv.tv.ui.AppLanguage.locale) }?.replaceFirstChar(Char::uppercase)
                    val name = (lang ?: f.label ?: Texts.get(R.string.track_n, i + 1)).let {
                        if (type == C.TRACK_TYPE_TEXT && info.hearingImpaired && !nl.boschtv.tv.core.TrackList.hearingImpaired(it)) "$it (CC)" else it
                    }
                    // Sound: what it is (Stereo, Dolby 5.1), the thing to change when a soundbar stays silent.
                    val badges = if (type == C.TRACK_TYPE_AUDIO) audioBadges(f) else emptyList()
                    Found(info, name, badges, g.isTrackSelected(i)) {
                        p.trackSelectionParameters = p.trackSelectionParameters.buildUpon()
                            .setTrackTypeDisabled(type, false)
                            .setOverrideForType(TrackSelectionOverride(g.mediaTrackGroup, i)).build()
                        val ch = state.current
                        if (ch != null) scope.launch { c.live.saveSetting(ch.family) { if (type == C.TRACK_TYPE_AUDIO) it.copy(audio = f.language) else it.copy(subtitles = f.language) } }
                    }
                }
            }
            val infos = found.map { it.info }
            val order = nl.boschtv.tv.core.TrackList.order(infos, languages)
            // One sound track: its language tag is often the channel's country, not what is spoken (Comedy
            // Central NL is tagged Dutch and speaks English, with Dutch subtitles in the picture).
            val labels = if (type == C.TRACK_TYPE_AUDIO && found.size == 1) listOf(Texts.get(R.string.sound_original))
                else nl.boschtv.tv.core.TrackList.distinct(order.map { found[it].label })
            return order.mapIndexed { n, i -> TrackOption(labels[n], found[i].selected, badges = found[i].badges, select = found[i].select) }
        }
        state.audio = options(C.TRACK_TYPE_AUDIO)
        val text = options(C.TRACK_TYPE_TEXT)
        state.text = if (text.isEmpty()) emptyList() else listOf(TrackOption(Texts.get(R.string.off), text.none { it.selected }) {
            p.trackSelectionParameters = p.trackSelectionParameters.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true).build()
            val ch = state.current
            if (ch != null) scope.launch { c.live.saveSetting(ch.family) { it.copy(subtitles = null) } }
        }) + text
        applySaved()
    }

    /** The sound and subtitle language chosen before for this channel, once its tracks are known. */
    private fun applySaved() {
        val ch = state.current ?: return
        scope.launch {
            val s = c.live.setting(ch.family) ?: return@launch
            val p = made ?: return@launch
            val groups = p.currentTracks.groups
            for ((type, lang) in listOf(C.TRACK_TYPE_AUDIO to s.audio, C.TRACK_TYPE_TEXT to s.subtitles)) {
                if (lang == null || type == C.TRACK_TYPE_AUDIO && soundOff) continue
                val g = groups.firstOrNull { g -> g.type == type && (0 until g.length).any { g.getTrackFormat(it).language == lang } } ?: continue
                if ((0 until g.length).any { g.isTrackSelected(it) && g.getTrackFormat(it).language == lang }) continue
                val i = (0 until g.length).first { g.getTrackFormat(it).language == lang }
                // Chosen before, but silent now: what plays instead stays.
                if (type == C.TRACK_TYPE_AUDIO && incoming.silent(g.getTrackFormat(i).id)) continue
                p.trackSelectionParameters = p.trackSelectionParameters.buildUpon().setTrackTypeDisabled(type, false)
                    .setOverrideForType(TrackSelectionOverride(g.mediaTrackGroup, i)).build()
            }
        }
    }

    /** Next sound track (the remote's audio key). */
    fun nextAudio() { state.audio.takeIf { it.size > 1 }?.let { l -> l[(l.indexOfFirst { it.selected } + 1) % l.size].select() } }

    /** Subtitles on and off (the remote's subtitle key): on is the first track in the viewer's language. */
    fun toggleSubtitles() {
        val l = state.text
        if (l.size < 2) { state.hint = Texts.get(R.string.no_subtitles); return }
        if (l.first().selected) l[1].select() else l.first().select()
    }

    companion object {
        fun codecName(mime: String?): String? = when {
            mime == null -> null
            "avc" in mime || "h264" in mime -> "H.264"
            "hevc" in mime || "hvc" in mime || "hev" in mime -> "HEVC"
            "mpeg2" in mime -> "MPEG-2"
            "av01" in mime || "av1" in mime -> "AV1"
            "vp9" in mime -> "VP9"
            else -> mime.substringAfter('/')
        }

        fun audioName(f: androidx.media3.common.Format): String {
            val codec = when (f.sampleMimeType) {
                "audio/ac3" -> "Dolby Digital"
                "audio/eac3", "audio/eac3-joc" -> "Dolby Digital Plus"
                "audio/ac4" -> "Dolby AC-4"
                "audio/mp4a-latm" -> "AAC"
                "audio/mpeg", "audio/mpeg-L2" -> "MPEG"
                "audio/vnd.dts", "audio/vnd.dts.hd" -> "DTS"
                else -> null
            }
            val layout = when (f.channelCount) {
                1 -> "Mono"; 2 -> "Stereo"; 6 -> "5.1"; 8 -> "7.1"
                Format_NO_VALUE -> null
                else -> "${f.channelCount} ch"
            }
            return listOfNotNull(codec, layout).joinToString(" ").ifBlank { "Audio" }
        }

        /** The same in a word or two each, for a line in a list: "Dolby", "5.1". Only what makes a difference to your speakers. */
        fun audioBadges(f: androidx.media3.common.Format): List<String> {
            val kind = when (f.sampleMimeType) {
                "audio/ac3" -> "Dolby"
                "audio/eac3" -> "Dolby+"
                "audio/eac3-joc" -> "Dolby Atmos"
                "audio/ac4" -> "Dolby AC-4"
                "audio/vnd.dts", "audio/vnd.dts.hd" -> "DTS"
                else -> null
            }
            val layout = when (f.channelCount) {
                1 -> "Mono"; 2 -> "Stereo"; 6 -> "5.1"; 8 -> "7.1"
                Format_NO_VALUE -> null
                else -> "${f.channelCount} ch"
            }
            return listOfNotNull(kind, layout)
        }

        private const val Format_NO_VALUE = androidx.media3.common.Format.NO_VALUE
    }
}
