package nl.boschtv.tv.player

import androidx.compose.ui.draw.alpha
import kotlinx.coroutines.withTimeoutOrNull
import nl.boschtv.tv.ui.floatingPanel
import nl.boschtv.tv.ui.Sym
import nl.boschtv.tv.ui.vector

import androidx.compose.ui.focus.focusProperties
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.BoxWithConstraints
import nl.boschtv.tv.ui.Texts
import nl.boschtv.tv.R
import androidx.compose.ui.res.stringResource
import android.os.Bundle
import android.view.KeyEvent
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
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
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.lifecycleScope
import androidx.media3.common.C
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.PlayerView
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import nl.boschtv.tv.App
import nl.boschtv.tv.data.backdrop
import nl.boschtv.tv.core.PlayTime
import nl.boschtv.tv.data.db.ContentIds
import nl.boschtv.tv.data.db.EpisodeEntity
import nl.boschtv.tv.data.db.KIND_MOVIE
import nl.boschtv.tv.data.db.TitleEntity
import nl.boschtv.tv.data.household.Given
import nl.boschtv.tv.data.resumeMs
import nl.boschtv.tv.ui.BoschTheme
import nl.boschtv.tv.ui.Ink
import nl.boschtv.tv.ui.ChoiceRow
import nl.boschtv.tv.ui.Pill
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.layout.FlowRow
import nl.boschtv.tv.ui.PanelHeader
import nl.boschtv.tv.ui.PanelTab
import nl.boschtv.tv.ui.PanelTabs
import nl.boschtv.tv.ui.TabFocus
import androidx.compose.foundation.layout.heightIn
import nl.boschtv.tv.ui.IconAction
import nl.boschtv.tv.ui.MainButton
import java.util.Locale

/** [folded]: not in the viewer's languages, so it sits behind "More languages" until asked for. */
/** [detail]: a second, smaller line. [badges]: what it is in a word or two each ("5.1", "HDR"), at the end of the line. */
data class TrackOption(val label: String, val selected: Boolean, val folded: Boolean = false, val detail: String? = null, val badges: List<String> = emptyList(), val select: () -> Unit)

/** What OpenSubtitles has in one language: a tab of the panel. [language]: "Persian", as the viewer reads it. */
data class OnlineTab(val language: String, val files: List<TrackOption>)

/** Observable state of the film/series player. */
class VodUi {
    var title by mutableStateOf("")
    var subtitle by mutableStateOf<String?>(null)
    var playing by mutableStateOf(false)
    var buffering by mutableStateOf(true)
    var position by mutableLongStateOf(0L)
    var duration by mutableLongStateOf(0L)
    var visible by mutableStateOf(true)
    /** While skipping: where we will land. The video itself only jumps once, when you stop pressing. */
    var scrubTo by mutableStateOf<Long?>(null)
    val scrubbing get() = scrubTo != null
    var touched by mutableLongStateOf(0L)
    var error by mutableStateOf<String?>(null)
    /** A short line about what the player just did by itself; goes away again. */
    var notice by mutableStateOf<String?>(null)
    var next by mutableStateOf<EpisodeEntity?>(null)
    /** Episodes of this season still to come after this one; said above the next-episode button when 1 or 2. */
    var seasonLeft by mutableStateOf(0)
    var tracksOpen by mutableStateOf(false)
    /** How fast it plays: one of [Playback.SPEEDS]. */
    var speed by mutableStateOf(1f)
    var speedOpen by mutableStateOf(false)
    /** A side panel is open (subtitles and audio, or speed): it has the remote. */
    val panelOpen get() = tracksOpen || speedOpen
    var audio by mutableStateOf<List<TrackOption>>(emptyList())
    var text by mutableStateOf<List<TrackOption>>(emptyList())
    /** The title's versions (a series' sharper listing, "4K"; a film's other files): switched to on the spot. */
    var versions by mutableStateOf<List<TrackOption>>(emptyList())
    /** After skipping, left/right keep skipping until Up or Down goes to the buttons (as in the big streaming apps). */
    var seeking by mutableStateOf(false)
    /** Intro, recap and credits of the current episode, from TheIntroDB; null when unknown. */
    var segments by mutableStateOf<nl.boschtv.tv.data.Segments?>(null)
    /** Any key during the credits countdown keeps you in the credits. */
    var stayInCredits by mutableStateOf(false)
    /**
     * The next episode is being opened: the old one's end is still in the player for a moment, while [next]
     * already names the episode after that. Nothing about "next" shows until the new one is loaded.
     */
    var switching by mutableStateOf(false)
    /** The remote is on "Keep watching" under the next-episode card: OK presses that, not the card. */
    var onKeep by mutableStateOf(false)
    /** What the film or episode is about; shown while paused. */
    var plot by mutableStateOf<String?>(null)
    /** The title's own picture, in front of the black screen until the film's first picture is there. */
    var image by mutableStateOf<String?>(null)
    /** The series' own wide picture: stands in for a next episode that has no still of its own. */
    var seriesImage by mutableStateOf<String?>(null)
    /** TMDB's title logo, shown instead of the name in text; "" = none. */
    var logo by mutableStateOf("")
    var curtain by mutableStateOf(true)
    /** Playing an episode of a series (not a film): the player offers its episode list. */
    var episodes by mutableStateOf(false)
    /** Several episodes went by without anyone touching the remote: ask before starting another. */
    var stillWatching by mutableStateOf(false)
    /** The stream is on another device, or wanted there. [stillWatching] is on as well: a question, and nothing else on screen. */
    var elsewhere by mutableStateOf<ElsewhereWindow?>(null)
    /** Subtitles downloaded from OpenSubtitles for this file (the file had none in the viewer's language). */
    var online by mutableStateOf<OnlineSubs?>(null)
    /** The downloaded subtitles are the ones on screen (not a track of the file, not off). */
    var onlineOn by mutableStateOf(false)
    /** The viewer's timing correction for the downloaded subtitles, in ms. */
    var subOffset by mutableStateOf(0L)
    /** Moves the downloaded subtitles one step earlier (-1) or later (+1). */
    var shiftSubs by mutableStateOf<((Int) -> Unit)?>(null)
    /** "Play the Dutch version": back from a sharper file shown with downloaded subtitles to the regular one. */
    var useRegular by mutableStateOf<TrackOption?>(null)
    /** Subtitles in the viewer's language or English that another version of this title has (seen when it played). */
    var otherSubs by mutableStateOf<List<TrackOption>>(emptyList())
    /** Sound that only another version has ("Persian (dubbed)"): choosing it switches to that version. */
    var otherAudio by mutableStateOf<List<TrackOption>>(emptyList())
    /** "Search online…" in the subtitle panel; null when OpenSubtitles is off or this is not a film or episode. */
    var searchOnline by mutableStateOf<(() -> Unit)?>(null)
    /** The panel shows what OpenSubtitles has, in place of the tabs; Back goes back to those. */
    var onlineOpen by mutableStateOf(false)
    /** What OpenSubtitles offers in each language asked for, once asked; empty while it is being asked. */
    var onlineResults by mutableStateOf<List<OnlineTab>?>(null)
    /** Which language of [onlineResults] is shown. */
    var onlineTab by mutableStateOf(0)
    var onlineSearching by mutableStateOf(false)

    /** The "Skip intro" / "Skip recap" button while one is playing: its text and where it jumps to. */
    val skip: Pair<Int, Long>?
        get() {
            val s = segments ?: return null
            s.recap?.let { if (position in it.first until it.last - 1500) return R.string.skip_recap to it.last }
            s.intro?.let { if (position in it.first until it.last - 1500) return R.string.skip_intro to it.last }
            return null
        }
    /** The intro or recap only just began: its button is up by itself for a few seconds ([SKIP_SHOWN_MS]). */
    var skipFresh by mutableStateOf(false)
    /**
     * The single button that floats over the picture: skip the intro or recap, or go to the next episode
     * during the credits. It has the focus, so OK presses it. A skip button comes up by itself when its
     * part begins and steps aside after a few seconds; any key brings it back, together with the controls,
     * for as long as that part lasts.
     */
    val floating: Floating?
        get() {
            skip?.let { if (skipFresh || visible) return Floating.Skip(it.first, it.second) }
            if (nearEnd && !stayInCredits) return Floating.Next(nextIn)
            return null
        }
    val creditsAt get() = segments?.creditsAt
    val inCredits get() = !switching && next != null && creditsAt?.let { position >= it } == true
    val nearEnd get() = !switching && next != null && duration > 0 && (inCredits || duration - position < AUTO_NEXT_MS)
    /** Seconds until the next episode starts by itself. */
    val nextIn: Int get() = if (inCredits && !stayInCredits) ((AUTO_NEXT_MS - (position - creditsAt!!)) / 1000).toInt().coerceAtLeast(0)
        else ((duration - position) / 1000).toInt().coerceAtLeast(0)
}

sealed interface Floating {
    data class Skip(val label: Int, val to: Long) : Floating
    /** [inSeconds] null: no countdown yet (credits started), the button just offers the next episode. */
    data class Next(val inSeconds: Int?) : Floating
}

/** How long "Skip intro" / "Skip recap" stays up by itself before it steps out of the way. */
const val SKIP_SHOWN_MS = 8_000L
/** This many stops to load within [STALL_WINDOW_MS] and the file is arriving slower than it plays. */
const val STALLS_TOO_MANY = 3
const val STALL_WINDOW_MS = 120_000L
/** One press left or right on "Subtitle timing", and how far it goes at most. */
/** How long a starting stream gets to name its subtitle tracks before the player decides they are missing. */
const val SETTLE_MS = 4_000L
/** How many versions are tried for a picture without subtitles: each is a request to the provider. */
private const val MOVE_TRIES = 2
/** The second look at a file that names other sounds than the one wanted. */
private const val NAMED_MS = 1_000L

/**
 * A switch to another version for the subtitles in its picture, or for a picture without ([PlayerActivity.leavePicture]).
 * [gen]: the file that played when it was asked for, so the one after it is the version. [rest]: what to try after
 * [to]; [from]: where it began. [back]: going to a version that is known, nothing to check. [waiting]: its sound is
 * not named yet, looked at once more. [sound]: what was heard; [wantAudio]: what the viewer had chosen until then.
 * [lang]: of the subtitles in the picture.
 */
private class PictureMove(
    var gen: Int, var to: Int, val rest: ArrayDeque<Int>, val from: Int, var back: Boolean,
    val sound: String?, val wantAudio: String?, val lang: String, val position: Long, val then: (() -> Unit)?,
) { var waiting = false }
/** In how many of the viewer's languages OpenSubtitles is searched, besides English. */
const val ONLINE_LANGUAGES = 3
/** So many different lines like "[door slams]" make subtitles for the hard of hearing. */
const val SOUND_LINES = 3
/** How many of OpenSubtitles' files the panel lists per language. */
const val ONLINE_SHOWN = 12
const val TIMING_STEP_MS = 100L
const val TIMING_MAX_MS = 60_000L
const val STALL_TOO_LONG_MS = 20_000L
/** How long the episodes of a season keep starting on the lighter copy before the best one is tried again. */
const val LIGHTER_FOR_MS = 30 * 60_000L

/** How long the credits countdown runs before the next episode starts. */
const val AUTO_NEXT_MS = 10_000L

class PlayerActivity : ComponentActivity() {
    override fun attachBaseContext(newBase: android.content.Context) = super.attachBaseContext(nl.boschtv.tv.ui.AppLanguage.wrap(newBase))

    private val c by lazy { (application as App).container }
    private lateinit var player: ExoPlayer
    private val ui = VodUi()
    private var title: TitleEntity? = null
    private var episode: EpisodeEntity? = null
    /**
     * The episode whose file the player holds. [episode] is already the next one while its file is still being
     * looked up; what the player says until then is about the one before, or about nothing yet.
     */
    private var inPlayer: EpisodeEntity? = null
    private var segmentsFor: String? = null
    private val nextGuard = NextGuard()
    private var streamId: Long = 0
    private var container: String? = null
    private var retries = 0
    // The line allows one stream. A player that is not on screen must hold no connection, and must never
    // reconnect by itself: otherwise it steals the stream from whatever is being watched now.
    private var released = false
    /** Whether it was playing when the screen was left (Home, the TV's screensaver): only then does it play on return. */
    private var wasPlaying = true
    private var onScreen = false
    /** Other devices with the same subscription (one stream). */
    private var elsewhere: Elsewhere? = null
    /** This film or episode has been on screen here: its place here counts, not the one on another device. */
    private var playedHere = false
    /** The stream was given up for another device and the place kept: from there on that device knows better. */
    private var handed = false
    private var scrubJob: kotlinx.coroutines.Job? = null
    private var scrubStreak = 0
    private var frameWatch: kotlinx.coroutines.Job? = null
    private var awaitingFrame = false
    private var lastScrubAt = 0L
    private lateinit var frameRate: FrameRateMatch
    private var session: androidx.media3.session.MediaSession? = null
    private var sleepCheck = true
    /** Episodes that started by themselves since the remote was last touched. */
    private var unattended = 0
    private var stillJob: kotlinx.coroutines.Job? = null
    private var skipKind: Int? = null
    /** The viewer's languages for subtitles and sound, most wanted first: these head the track lists. */
    private var languages = listOf(Locale.getDefault().language, "en").distinct()
    private var skipSince = 0L
    /** The picture has been running since the last start or skip: loading from here on is a stall. */
    private var settled = false
    /** When the picture stopped to load in the middle of playing, most recent last. */
    private val stalls = ArrayDeque<Long>()
    /** The provider's files for the current episode; asked for once it stalls. */
    private var copies: List<nl.boschtv.tv.core.EpisodeCopy>? = null
    /** The file in use when it is not the episode's own. */
    private var copy: nl.boschtv.tv.core.EpisodeCopy? = null
    private val triedCopies = HashSet<String>()
    private var lighterJob: kotlinx.coroutines.Job? = null
    private var longStall: kotlinx.coroutines.Job? = null
    /** The file that was playing before the last switch, while the new one has yet to show a picture. */
    private var previous: nl.boschtv.tv.core.EpisodeCopy? = null
    private var unproven = false
    private var noticeJob: kotlinx.coroutines.Job? = null
    private var toldSlow = false
    /** The series listing chosen on the detail page (a sharper one); null plays the series' own. */
    private var chosen: Long? = null
    /**
     * The sharper version was picked by the player itself (nobody chose it): once its file is read, it is
     * checked for the viewer's subtitles, and a stall or a file this TV cannot show sends it back to the regular one.
     */
    private var autoSharp = false
    /** The file now starting is an automatic sharper one whose subtitles are still to be checked. */
    private var checkSubs = false
    /** Moved to the regular file for want of subtitles: if that one has none either, the move is not remembered. */
    private var checkRegular = false
    /** The playing file was checked for missing subtitles (see [fillGap]). */
    private var gapChecked = false
    /** Counts the files started, so a download that finishes after a switch is not put on the next file. */
    private var fileGen = 0
    /** The file whose dubbed sound was looked for ([startDub]). */
    private var dubFor = -1
    /** Text tracks were switched off to show downloaded subtitles instead: on again for the next file. */
    private var offForOnline = false
    private var toldNoneLeft = false
    /** A subtitle language chosen from another version: switched on once that version's file is read. */
    private var pendingText: String? = null
    /** The sound the viewer chose in the panel (SubtitleCheck.norm); other versions and next episodes keep it. */
    private var wantAudio: String? = null
    /** Every version of the title, as [showVersions] made them; the panel lists those with the sound that is heard. */
    private var choices: List<TrackOption> = emptyList()
    /** Subtitles that are part of the picture, here and in the other versions with this sound ([showVersions]). */
    private var picture: nl.boschtv.tv.data.PictureSubs? = null
    /** On the way to a version for its picture: without the subtitles that are in this one, or with them. */
    private var move: PictureMove? = null
    /** A version is being chosen by [move], not by the viewer. */
    private var moving = false
    /** The playing file's own subtitle tracks, as [readTracks] made them. */
    private var fileText: List<TrackOption> = emptyList()
    /** The downloaded subtitles on screen were put there by the player itself, not picked by the viewer. */
    private var autoOnline = false
    private val sound = SoundRoute()
    private val sizes = FileSizes()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        countAsWatching()
        player = Playback.player(this, live = false, sound = sound, sizes = sizes)
        keepScreenOnWhilePlaying(player)
        frameRate = FrameRateMatch(this, player)
        shareStream()
        player.addAnalyticsListener(LoadFailures { elsewhere?.loadFailed() })
        // Lets the TV and a voice assistant ("pause the TV") see and steer what is playing.
        session = androidx.media3.session.MediaSession.Builder(this, player).setId("film").build()
        player.addListener(object : Player.Listener {
            override fun onIsPlayingChanged(isPlaying: Boolean) {
                val was = ui.playing
                ui.playing = isPlaying
                if (was && !isPlaying && !player.playWhenReady) paused()
            }
            override fun onPlaybackStateChanged(state: Int) {
                ui.buffering = state == Player.STATE_BUFFERING
                if (state == Player.STATE_READY) { playedHere = true; handed = false }
                elsewhere?.playback(state)
                if (state == Player.STATE_BUFFERING && settled && player.playWhenReady) stalled()
                if (state == Player.STATE_IDLE || state == Player.STATE_ENDED) settled = false
                if (state == Player.STATE_READY) {
                    settled = true; unproven = false; longStall?.cancel(); retries = 0; ui.error = null
                    showVersions()   // how long it is, and so how heavy, is known now
                }
                if (state == Player.STATE_ENDED) onEnded()
            }
            override fun onPositionDiscontinuity(old: Player.PositionInfo, new: Player.PositionInfo, reason: Int) {
                // Loading after a skip is expected; only loading in the middle of playing counts as a stall.
                if (reason == Player.DISCONTINUITY_REASON_SEEK || reason == Player.DISCONTINUITY_REASON_SEEK_ADJUSTMENT) settled = false
            }
            override fun onTracksChanged(tracks: Tracks) {
                rememberTracks(tracks)
                pendingText?.takeIf { tracks.groups.any { it.type == C.TRACK_TYPE_VIDEO } }?.let { lang ->
                    // Chosen from another version: that language, and nothing downloaded on top.
                    pendingText = null; gapChecked = true; checkSubs = false
                    fileTrack(lang, tracks)
                }
                // The file's own track in the viewer's language turned up after all: it beats a download the
                // player put on by itself (the viewer's own pick stays).
                if (ui.onlineOn && autoOnline && nl.boschtv.tv.core.SubtitleCheck.fits(textInfos(tracks), languages.first())) {
                    ui.onlineOn = false; autoOnline = false; offForOnline = false
                    fileTrack(languages.first(), tracks)
                }
                // For its picture: no other subtitles on top by themselves.
                if (move?.let { fileGen == it.gen + 1 } == true) { gapChecked = true; checkSubs = false }
                startDub(tracks)
                readTracks(tracks)
                fillGap(tracks)
                checkSubtitles(tracks)
                // What the playing file really is, now that the player has read it.
                showVersions()
                arrived(tracks)
            }
            override fun onCues(group: androidx.media3.common.text.CueGroup) = hear(group.cues)
            override fun onRenderedFirstFrame() { awaitingFrame = false; ui.curtain = false }
            override fun onPlayerError(error: PlaybackException) {
                if (!onScreen || released) return
                val others = elsewhere
                if (others == null || !maybeRefused(error)) return failed()
                val gen = fileGen
                lifecycleScope.launch { if (!others.refusal() && gen == fileGen && onScreen && !released) failed() }
            }
        })
        setContent { BoschTheme { VodScreen(player, ui, ::toggle, ::restart, ::nextPressed, { scrub(it > 0, 0) }, { frameRate.view = it },
            VodActions(::keepWatching, ::setSpeed) { lifecycleScope.launch { elsewhere?.here() } }) { finish() } } }
        lifecycleScope.launch { load() }
        lifecycleScope.launch { sleepCheck = c.prefs.sleepCheck.first() }
        lifecycleScope.launch {
            languages = (c.prefs.content().steps.map { it.iso } + Locale.getDefault().language + "en").distinct()
            // The file's subtitles in the viewer's own language (Dutch is only the starting point of the player).
            if (!released) player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
                .setPreferredTextLanguages(*codes(languages.first())).build()
            if (!released) readTracks(player.currentTracks)
        }
        lifecycleScope.launch {
            var tick = 0
            while (isActive) {
                delay(500)
                if (released || !onScreen) continue
                played.tick(title?.key, ui.playing && !handed)
                // The sleep timer ran out: stop and leave the app, so the TV can go to sleep by itself.
                if (c.sleep.due()) { save(); finishAffinity(); continue }
                if (ui.stillWatching || ui.switching) continue
                if (ui.playing) nextGuard.playing(android.os.SystemClock.elapsedRealtime())
                ui.position = player.currentPosition.coerceAtLeast(0)
                ui.duration = player.duration.takeIf { it != C.TIME_UNSET } ?: 0L
                // A skip button is "fresh" for a few seconds from the moment its intro or recap begins.
                val kind = ui.skip?.first
                val clock = System.currentTimeMillis()
                if (kind != skipKind) { skipKind = kind; skipSince = clock }
                ui.skipFresh = kind != null && clock - skipSince < SKIP_SHOWN_MS
                // Credits reached and nobody pressed Back: on to the next episode after the countdown.
                val at = ui.creditsAt
                if (ui.inCredits && !ui.stayInCredits && at != null && ui.position - at >= AUTO_NEXT_MS) autoNext()
                // Skip times need the file's length to pick the right release: ask once it is known.
                val ep = episode
                if (ep != null && ui.duration > 0 && segmentsFor != ep.id) {
                    segmentsFor = ep.id
                    launch {
                        val found = c.skips.forEpisode(ep.titleKey, ep.season, ep.number, ui.duration)
                        if (episode?.id == ep.id) ui.segments = found   // not the next one's, when that came first
                    }
                }
                if (ui.visible && !ui.panelOpen && ui.playing && !ui.scrubbing && System.currentTimeMillis() - ui.touched > 4500) { ui.visible = false; ui.seeking = false }
                if (++tick % 20 == 0 && ui.playing) save()
            }
        }
    }

    /** The file does not play, and not because another device has the stream. */
    private fun failed() {
        // Network hiccups are common on IPTV lines: retry from where we were a few times before giving up.
        // A lighter copy that will not play at all (a kind of video this TV cannot show): back to
        // the one before, and never offer it again for this episode.
        val back = previous
        val ep = episode
        if (filmSharp() && unproven) { toRegularFilm(null); return }
        if (unproven && back != null && ep != null) {
            unproven = false; previous = null
            // This TV cannot show it: not for the next episodes either.
            copy?.let { triedCopies += it.id; if (it.listing == chosen) { chosen = null; if (autoSharp) title?.let { t -> Playback.Quality.choose(this@PlayerActivity, t.key, Playback.Quality.REGULAR) } } }
            showVersions()
            Playback.lighter.remove(seasonKey(ep))
            copy = back.takeIf { it.id != ep.id }
            ui.notice = null
            val at = player.currentPosition
            lifecycleScope.launch { start(c.prefs.source().episode(back.id, back.container), at) }
            return
        }
        if (retries++ < 3) {
            val at = player.currentPosition
            lifecycleScope.launch {
                delay(1200L * retries)
                if (onScreen && !released && ui.elsewhere == null) { player.prepare(); player.seekTo(at); player.play() }
            }
        } else if (move?.back == false) tryVersion()
        else ui.error = Texts.get(R.string.play_failed)
    }

    private suspend fun load() {
        val key = intent.getStringExtra(Playback.KEY) ?: return finish()
        val t = c.catalog.title(key) ?: return finish()
        title = t
        ui.image = t.backdrop() ?: t.poster
        ui.seriesImage = t.backdrop()
        ui.logo = t.tLogo.orEmpty()
        val restart = intent.getBooleanExtra(Playback.RESTART, false)
        // Started with a listing, or else the one chosen for this series before (its page, or this player), or
        // else the sharpest this TV shows in the same language, with the same subtitles.
        val asked = intent.getLongExtra(Playback.LISTING, 0).takeIf { it != 0L }
        val stored = Playback.Quality.of(this, key)
        // Its own button was pressed ("Persian (dubbed)"): that sound, not the one chosen in this file before.
        intent.getLongExtra(Playback.STREAM, 0).takeIf { it != 0L }?.let { Playback.seenText(this, "w:m:$it", emptyList()) }
        if (t.kind != KIND_MOVIE) {
            asked?.let { Playback.seenText(this, "w:s:$it", emptyList()) }
            chosen = (asked ?: Playback.startVersion(this, c.catalog, t))?.takeIf { id -> c.catalog.allVersions(t).drop(1).any { it.streamId == id } }
            autoSharp = asked == null && stored == null && chosen != null
        }
        if (t.kind == KIND_MOVIE) {
            val saved = c.library.progress(ContentIds.movie(t.key))
            // The version watched last time, as long as the provider still has it (another provider numbers them differently).
            val savedStream = saved?.streamId?.takeIf { id -> c.catalog.allVersions(t).any { it.streamId == id } }
            val sharp = Playback.startVersion(this, c.catalog, t)?.let { id -> c.catalog.allVersions(t).firstOrNull { it.streamId == id } }
            streamId = intent.getLongExtra(Playback.STREAM, 0).takeIf { it != 0L } ?: savedStream ?: sharp?.streamId ?: t.sourceId
            container = intent.getStringExtra(Playback.CONTAINER) ?: saved?.container?.takeIf { savedStream == streamId }
                ?: sharp?.takeIf { it.streamId == streamId }?.container ?: t.container
            // Picked by the player itself: checked for subtitles, and the regular file is there to go back to.
            autoSharp = sharp != null && streamId == sharp.streamId && stored == null && intent.getLongExtra(Playback.STREAM, 0) == 0L && savedStream == null
            checkSubs = autoSharp; unproven = autoSharp
            ui.title = t.name; ui.subtitle = t.year?.toString(); ui.plot = t.lPlot ?: t.dPlot ?: t.pPlot
            start(c.prefs.source().movie(streamId, container), if (restart) 0 else saved?.resumeMs ?: 0)
            showVersions()
        } else {
            if (c.catalog.episodes(key).isEmpty()) c.catalog.detail(key, maxAgeMs = 0)
            val wanted = intent.getStringExtra(Playback.EPISODE)?.let { c.catalog.episode(it) }
            val (ep, pos) = if (wanted != null) {
                val p = c.library.progress(ContentIds.of(wanted))
                wanted to if (restart) 0L else p?.resumeMs ?: 0L
            } else c.library.resumePoint(key) ?: return finish()
            startEpisode(ep, if (restart) 0 else pos)
            showVersions()
        }
    }

    /**
     * The choice of version in the subtitles panel. A series: its regular listing or a sharper one, which then
     * stays the choice for the series (also on its page). A film: any of its files. Either way the switch
     * happens where you are, at the same moment in the episode or film.
     */
    /**
     * What this episode's file is in each listing (resolution, codec, HDR, weight), by listing ([fileFor]: the
     * episode it was asked for), as far as known: the provider's word, and what the player saw. Until it is, what
     * is remembered of the listing will do. A film's files are all in [nl.boschtv.tv.data.Catalog.files].
     */
    private val files = HashMap<Long, nl.boschtv.tv.data.KnownFile>()
    /** The provider is being asked about the versions. */
    private var asking = false
    /** The version in the player: a newly chosen one only counts once its own file is started. */
    private var inFile: Long? = null
    private var fileFor: String? = null
    private var filesJob: kotlinx.coroutines.Job? = null

    /** The details of all versions for the film or the current episode, in the background; the list is redrawn when they arrive. */
    private fun askFiles(t: TitleEntity, all: List<nl.boschtv.tv.data.Version>) {
        val forWhat = if (t.kind == KIND_MOVIE) t.key else episode?.id ?: return
        if (forWhat == fileFor) return
        fileFor = forWhat; files.clear(); filesJob?.cancel()
        asking = t.kind != KIND_MOVIE || c.catalog.filesMissing(t)
        if (!asking) return
        filesJob = lifecycleScope.launch {
            if (t.kind == KIND_MOVIE) c.catalog.askFiles(t) { if (fileFor == forWhat) showVersions() }
            else {
                val ep = episode ?: return@launch
                val got = copies ?: runCatching { c.catalog.episodeCopies(ep) }.getOrNull()
                if (fileFor == forWhat) got?.forEach { cp ->
                    val id = if (cp.listing == 0L) t.sourceId else cp.listing
                    files[id] = (files[id] ?: nl.boschtv.tv.data.KnownFile.NOTHING).told(cp.file)
                }
            }
            if (fileFor == forWhat) { asking = false; showVersions() }
        }
    }

    /** What is known of the file of version [id]. */
    private fun fileOf(t: TitleEntity, id: Long): nl.boschtv.tv.core.FileInfo? =
        if (t.kind == KIND_MOVIE) c.catalog.files[nl.boschtv.tv.data.FileInfos.film(id)].info
        else files[id]?.info ?: c.catalog.files[nl.boschtv.tv.data.FileInfos.series(id)].info

    /** Keeps what the player sees of the playing file: right, where the provider's word may be missing or off. */
    private fun rememberFile(t: TitleEntity) {
        val f = player.currentTracks.groups.filter { it.type == C.TRACK_TYPE_VIDEO }
            .flatMap { g -> (0 until g.length).filter { g.isTrackSelected(it) }.map { g.getTrackFormat(it) } }
            .firstOrNull { it.width > 0 } ?: return
        val length = player.duration.takeIf { it != C.TIME_UNSET && it > 60_000L } ?: 0L
        val size = player.currentMediaItem?.localConfiguration?.uri?.let(sizes::of) ?: 0L
        val seen = nl.boschtv.tv.core.FileInfo.of(f, if (length > 0) (size * 8 / length).toInt() else 0)
        val id = playingListing(t)
        if (t.kind == KIND_MOVIE) c.catalog.files.change(nl.boschtv.tv.data.FileInfos.film(id)) { it.seen(seen) }
        else {
            files[id] = (files[id] ?: nl.boschtv.tv.data.KnownFile.NOTHING).seen(seen)
            c.catalog.files.change(nl.boschtv.tv.data.FileInfos.series(id)) { it.seen(seen.copy(kbps = 0)) }
        }
    }

    /** "Subtitles: Dutch, English +12": what a copy with several languages turned out to have when it played, yours first. */
    private fun subsLine(has: Set<String>): String? {
        if (has.isEmpty()) return null
        val yours = (languages + "en").mapNotNull { nl.boschtv.tv.core.SubtitleCheck.norm(it) }.distinct().filter { it in has }
        val named = (yours + (has - yours.toSet())).take(maxOf(2, yours.size).coerceAtMost(3))
        val more = has.size - named.size
        return Texts.get(R.string.subs_list, named.joinToString(", ") { languageName(it).replaceFirstChar(Char::uppercase) } + if (more > 0) " +$more" else "")
    }

    /** What a version's file is, leaving out what its name already says (no "4K" next to "4K"); the codec only when there is nothing else to say. */
    private fun fileBadges(name: String, f: nl.boschtv.tv.core.FileInfo?): List<String> {
        if (f == null) return emptyList()
        return listOfNotNull(f.resolution, f.hdr, f.rate).filter { !name.contains(it, ignoreCase = true) }
            .ifEmpty { listOfNotNull(f.codec).filter { !name.contains(it, ignoreCase = true) } }
    }

    /** The choices of sound and version in the subtitles panel ([nl.boschtv.tv.data.splitByAudio]). */
    private fun showVersions() {
        val t = title ?: return
        val all = c.catalog.allVersions(t)
        val texts = { i: Int -> Playback.seenText(this, versionKey(t, all, i)) }
        if (all.size < 2) {
            choices = emptyList(); ui.versions = emptyList(); ui.otherSubs = emptyList(); ui.otherAudio = emptyList()
            picture = nl.boschtv.tv.data.pictureSubs(all, 0, listOf(0), null, { emptySet() }, texts) { true }
            showText()
            return
        }
        askFiles(t, all)
        askOriginal(t)
        val (track, tracks) = heardNow(player.currentTracks)
        // A series: the listing chosen for it, which counts at once; a film: its file.
        val now = if (t.kind == KIND_MOVIE) all.indexOfFirst { it.streamId == streamId } else if (chosen == null) 0 else all.indexOfFirst { it.streamId == chosen }
        val own = all.getOrNull(now)?.streamId == playingListing(t) && player.currentTracks.groups.any { it.type == C.TRACK_TYPE_VIDEO }
        val wanted = languages.mapNotNull { nl.boschtv.tv.core.SubtitleCheck.norm(it) }
        val split = nl.boschtv.tv.data.splitByAudio(all, now, if (own) track else wantAudio, if (own) tracks else emptyList(),
            { i -> Playback.seenText(this, "a:" + versionKey(t, all, i)) }, wanted, original) { Playback.Screen.shows(this, it) }
        val spoken = (if (own) track else wantAudio) ?: nl.boschtv.tv.data.spokenIn(nl.boschtv.tv.data.soundOf(all, now)) ?: original
        val pic = nl.boschtv.tv.data.pictureSubs(all, now, split.versions, spoken,
            { i -> Playback.seenText(this, "a:" + versionKey(t, all, i)) }, texts) { Playback.Screen.shows(this, it) }
        picture = pic
        // Copies without subtitles in the picture may have some of their own.
        val clean = pic.without.filter { it in split.versions }
        if (own && inFile == playingListing(t)) rememberFile(t)
        val known = all.map { fileOf(t, it.streamId) }
        val open = all.map { asking && if (t.kind == KIND_MOVIE) !c.catalog.files[nl.boschtv.tv.data.FileInfos.film(it.streamId)].asked else files[it.streamId]?.asked != true }
        fun named(which: List<Int>) = which.zip(nl.boschtv.tv.ui.versionNames(all, which, { known[it] }, { open[it] })).toMap()
        val names = named(pic.alike) + named(clean)
        val lines = all.indices.map { i -> if (nl.boschtv.tv.data.versionParts(all, i).first == "multi") subsLine(texts(i)) else null }
        val badges = all.indices.map { i -> fileBadges(names[i].orEmpty(), known[i]) }
        choices = if (t.kind == KIND_MOVIE) all.mapIndexed { i, v ->
            TrackOption(names[i].orEmpty(), v.streamId == streamId, detail = lines[i], badges = badges[i], select = {
                if (!moving) move = null
                if (v.streamId != streamId) {
                    autoSharp = false; checkSubs = false; unproven = false
                    streamId = v.streamId; container = v.container
                    val at = whereToGoOn()
                    lifecycleScope.launch { start(c.prefs.source().movie(v.streamId, v.container), at) }
                    showVersions()
                }
            })
        } else all.mapIndexed { i, v ->
            val listing = if (i == 0) null else v.streamId
            TrackOption(names[i].orEmpty(), listing == chosen, detail = lines[i], badges = badges[i], select = {
                val ep = episode
                if (!moving) move = null
                if (listing != chosen && ep != null) {
                    chosen = listing; autoSharp = false
                    Playback.Quality.choose(this, t.key, listing ?: Playback.Quality.REGULAR)
                    Playback.lighter.remove(seasonKey(ep))
                    val at = whereToGoOn()
                    lifecycleScope.launch { startEpisode(ep, at) }
                    showVersions()
                }
            })
        }
        ui.versions = pic.alike.map { choices[it] }
        ui.otherAudio = split.others.map { o ->
            TrackOption(soundLabel(all[o.at].sound, o.lang), false, select = {
                wantAudio = o.lang
                choices.getOrNull(o.at)?.select?.invoke()
            })
        }
        // One without a name yet is not offered for its subtitles.
        otherVersionSubs(names.filterValues { it != Texts.get(R.string.loading) }, all)
        showText()
    }

    /* ---------- subtitles in the picture ---------- */

    /**
     * Off, or downloaded subtitles ([then] puts them on), while the picture has subtitles in it: they are part of
     * the film there, so a version without them plays on from the same moment, with the same sound. False when
     * there is none.
     */
    private fun leavePicture(then: (() -> Unit)?): Boolean {
        val pic = picture ?: return false
        val lang = pic.here ?: return false
        val t = title ?: return false
        if (pic.without.isEmpty()) return false
        val id = playingListing(t)
        val track = heardNow(player.currentTracks).first
        move = PictureMove(fileGen, -1, ArrayDeque(pic.without.take(MOVE_TRIES)), c.catalog.allVersions(t).indexOfFirst { it.streamId == id }, false,
            track ?: nl.boschtv.tv.data.spokenIn(playingSound()) ?: original, wantAudio, lang, player.currentPosition, then)
        tryVersion()
        return true
    }

    /** The next version that may have the picture without subtitles; none left: back to where the viewer was. */
    private fun tryVersion() {
        val m = move ?: return
        val next = m.rest.removeFirstOrNull()
        if (next == null) {
            wantAudio = m.wantAudio
            notice(Texts.get(R.string.subs_in_picture_only, languageName(m.lang).replaceFirstChar(Char::uppercase)))
            goTo(m.from, back = true)
            return
        }
        wantAudio = m.sound
        goTo(next, back = false)
    }

    /** To the version at [at] for its picture. [back]: whatever it turns out to be; else [arrived] checks its sound. */
    private fun goTo(at: Int, back: Boolean) {
        val m = move ?: return
        m.gen = fileGen; m.to = at; m.back = back; m.waiting = false
        moving = true
        choices.getOrNull(at)?.select?.invoke()
        moving = false
    }

    /** The version chosen for its picture is read: does it have the sound that was heard? */
    private fun arrived(tracks: Tracks) {
        val m = move ?: return
        val t = title ?: return
        if (fileGen == m.gen || tracks.groups.none { it.type == C.TRACK_TYPE_VIDEO }) return
        if (fileGen > m.gen + 1) { move = null; return } // something else plays by now
        fun done() {
            move = null
            if (m.then != null) m.then.invoke() else textOff()
        }
        if (m.back) return done()
        // A series whose other listing does not have this episode: its own file plays.
        val here = c.catalog.allVersions(t).getOrNull(m.to)?.streamId == playingListing(t)
        val (track, sounds) = heardNow(tracks)
        if (here && (m.sound == null || m.sound in sounds)) {
            if (m.sound != null && track != m.sound) tracks.groups.filter { it.type == C.TRACK_TYPE_AUDIO }
                .flatMap { g -> (0 until g.length).filter { g.isTrackSupported(it) }.map { g to it } }
                .firstOrNull { (g, i) -> nl.boschtv.tv.core.SubtitleCheck.norm(g.getTrackFormat(i).language) == m.sound }?.let { (g, i) ->
                    player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
                        .setOverrideForType(TrackSelectionOverride(g.mediaTrackGroup, i)).build()
                }
            return done()
        }
        if (m.waiting) return
        // Some files name their sounds a moment after the picture starts.
        m.waiting = true
        val gen = fileGen
        lifecycleScope.launch {
            delay(if (sounds.isEmpty()) SETTLE_MS else NAMED_MS)
            if (released || move !== m || gen != fileGen) return@launch
            val late = heardNow(player.currentTracks).second
            // A file that names no sound at all: the provider's word, unless it is a dub.
            if (here && picture?.here == null && (m.sound == null || m.sound in late || late.isEmpty() && nl.boschtv.tv.data.dubbedIn(playingSound()) == null)) done()
            else tryVersion()
        }
    }

    /** The moment in the film for the next file: a version that never started has none of its own. */
    private fun whereToGoOn(): Long = maxOf(player.currentPosition, move?.position ?: 0)

    /** The version that has subtitles in [lang] in its picture, with the sound that is heard. */
    private fun toPicture(at: Int, lang: String) {
        val track = heardNow(player.currentTracks).first
        move = PictureMove(fileGen, at, ArrayDeque(), at, true, track, wantAudio, lang, player.currentPosition, null)
        wantAudio = track ?: wantAudio
        goTo(at, back = true)
    }

    /** The language of the subtitles in the playing file's picture, or null. */
    private fun pictureLanguage(t: TitleEntity): String? {
        val all = c.catalog.allVersions(t)
        val id = playingListing(t)
        val at = all.indexOfFirst { it.streamId == id }
        return nl.boschtv.tv.data.pictureSubs(all, at, listOf(at), null, { emptySet() }, { i -> Playback.seenText(this, versionKey(t, all, i)) }) { true }.here
    }

    /** The sound chosen in the panel for the playing file or series, kept for the next time it plays. */
    private fun keepSound(lang: String) { tracksKey()?.let { Playback.seenText(this, "w:$it", listOf(lang)) } }

    private fun keptSound(): String? = tracksKey()?.let { Playback.seenText(this, "w:$it").firstOrNull() }

    /** What the film or series was made in ("eng", as SubtitleCheck.norm writes it); null: not known (yet). */
    private var original: String? = null
    private var originalFor: String? = null

    /** Asks TMDB for [original], once, for a title with a choice of sound or version; the lists are redrawn when it is known. */
    private fun askOriginal(t: TitleEntity) {
        if (originalFor == t.key) return
        originalFor = t.key
        original = null
        lifecycleScope.launch {
            original = nl.boschtv.tv.core.SubtitleCheck.norm(c.trends.originalLanguage(t.key, t.name, t.year)) ?: return@launch
            if (released) return@launch
            showVersions(); readTracks(player.currentTracks)
        }
    }

    /**
     * A line under Audio: "Persian (dubbed)" for a dub, "English (original)" for the sound it was made with,
     * else the language ([lang]), else "Original".
     */
    private fun soundLabel(sound: String?, lang: String?): String = when {
        sound != null && sound.startsWith("dub") && (lang == null || nl.boschtv.tv.core.SubtitleCheck.norm(nl.boschtv.tv.data.dubbedIn(sound)) == lang) ->
            nl.boschtv.tv.ui.versionLabel(if (sound == "dub") "dub:nl" else sound)
        lang == null && original == null -> Texts.get(R.string.version_original)
        else -> languageName(lang ?: original!!).replaceFirstChar(Char::uppercase).let { if (lang == null || lang == original) Texts.get(R.string.version_original_in, it) else it }
    }

    /** [tracksKey] of the version at [i], as when it plays. */
    private fun versionKey(t: TitleEntity, all: List<nl.boschtv.tv.data.Version>, i: Int): String =
        if (t.kind == KIND_MOVIE) "m:${all[i].streamId}" else "s:${if (i == 0) t.sourceId else all[i].streamId}"

    /**
     * The language that is heard, and all the languages the playing file has. In a dubbed version the only
     * track, or one without a language, is the dub, whatever the file says ("eng" is what many are marked).
     */
    private fun heardNow(tracks: Tracks): Pair<String?, List<String>> {
        val dub = nl.boschtv.tv.core.SubtitleCheck.norm(nl.boschtv.tv.data.dubbedIn(playingSound()))
        val sounds = tracks.groups.filter { it.type == C.TRACK_TYPE_AUDIO }.flatMap { g -> (0 until g.length).filter { g.isTrackSupported(it) }.map { g to it } }
        fun lang(g: Tracks.Group, i: Int) = if (dub != null && sounds.size == 1) dub else nl.boschtv.tv.core.SubtitleCheck.norm(g.getTrackFormat(i).language) ?: dub
        val on = sounds.firstOrNull { (g, i) -> g.isTrackSelected(i) }
        return on?.let { (g, i) -> lang(g, i) } to sounds.mapNotNull { (g, i) -> lang(g, i) }.distinct()
    }

    private suspend fun startEpisode(ep: EpisodeEntity, positionMs: Long) {
        episode = ep
        ui.episodes = true
        ui.plot = ep.plot
        ui.title = title?.name.orEmpty()
        ui.subtitle = Texts.get(R.string.episode_line, ep.season, ep.number, ep.name)
        ui.next = c.library.nextEpisode(ep.titleKey, ep.id)
        // Its still is fetched now, so the next-episode card shows it the moment it comes up.
        (ui.next?.image ?: ui.seriesImage)?.let { url ->
            coil.Coil.imageLoader(this).enqueue(coil.request.ImageRequest.Builder(this).data(nl.boschtv.tv.ui.sized(url, "w780")).build())
        }
        ui.seasonLeft = c.library.leftInSeason(ep)
        ui.segments = null; ui.stayInCredits = false; segmentsFor = null
        lighterJob?.cancel(); longStall?.cancel(); copies = null; copy = null; triedCopies.clear(); stalls.clear(); toldSlow = false; checkSubs = false
        previous = null; unproven = false
        // The episode before this one arrived too slowly a moment ago: start on the listing that did work.
        // After [LIGHTER_FOR_MS] the best copy gets another go, so one slow spell does not cost the evening.
        Playback.lighter[seasonKey(ep)]?.takeIf { android.os.SystemClock.elapsedRealtime() < it.second }?.let { (listing, _) ->
            copies = runCatching { c.catalog.episodeCopies(ep) }.getOrNull()
            copy = copies?.firstOrNull { it.listing == listing && it.id != ep.id }
            if (copy != null) { previous = nl.boschtv.tv.core.EpisodeCopy(0, ep.id, ep.container, 0); unproven = true }
        }
        // The sharper listing chosen on the detail page, also for the episodes after this one. When it does not
        // have this episode, the series' own file plays and the viewer is told.
        val pick = chosen
        if (copy == null && pick != null) {
            copies = runCatching { c.catalog.episodeCopies(ep) }.getOrNull()
            copy = copies?.firstOrNull { it.listing == pick && it.id != ep.id }
            if (copy != null) { previous = nl.boschtv.tv.core.EpisodeCopy(0, ep.id, ep.container, 0); unproven = true; checkSubs = autoSharp }
            else if (!autoSharp) notice(Texts.get(R.string.choice_missing))
        }
        start(c.prefs.source().episode(copy?.id ?: ep.id, copy?.let { it.container } ?: ep.container), positionMs)
    }

    private fun seasonKey(ep: EpisodeEntity) = "${ep.titleKey}:${ep.season}"

    /**
     * The picture stopped to load while it was playing. Once is a hiccup; [STALLS_TOO_MANY] times in
     * [STALL_WINDOW_MS], or once for longer than [STALL_TOO_LONG_MS], means the file arrives slower than
     * it plays, and no amount of waiting fixes that.
     * The same episode from another of the provider's listings is usually lighter and on another server:
     * carry on there, at the same spot.
     */
    private fun stalled() {
        elsewhere?.stalled()
        if (ui.elsewhere != null) return
        // A film started on its sharper file by the player itself: the regular one, at the same moment.
        if (episode == null && filmSharp()) {
            val now = android.os.SystemClock.elapsedRealtime()
            stalls.addLast(now)
            while (stalls.first() < now - STALL_WINDOW_MS) stalls.removeFirst()
            longStall?.cancel()
            longStall = lifecycleScope.launch {
                delay(STALL_TOO_LONG_MS)
                if (settled && player.playWhenReady && player.playbackState == Player.STATE_BUFFERING) toRegularFilm(R.string.lighter_copy)
            }
            if (stalls.size >= STALLS_TOO_MANY) toRegularFilm(R.string.lighter_copy)
            return
        }
        val ep = episode ?: return
        val now = android.os.SystemClock.elapsedRealtime()
        stalls.addLast(now)
        while (stalls.first() < now - STALL_WINDOW_MS) stalls.removeFirst()
        // One stop that does not end is the same trouble as several short ones.
        longStall?.cancel()
        longStall = lifecycleScope.launch {
            delay(STALL_TOO_LONG_MS)
            if (settled && player.playWhenReady && player.playbackState == Player.STATE_BUFFERING) lighter(ep)
        }
        if (stalls.size >= STALLS_TOO_MANY) lighter(ep)
    }

    private fun lighter(ep: EpisodeEntity) {
        if (lighterJob?.isActive == true) return
        stalls.clear()
        lighterJob = lifecycleScope.launch {
            val all = copies ?: runCatching { c.catalog.episodeCopies(ep) }.getOrDefault(emptyList()).also { copies = it }
            if (released || !onScreen || episode?.id != ep.id) return@launch
            val current = copy ?: all.firstOrNull { it.id == ep.id } ?: nl.boschtv.tv.core.EpisodeCopy(0, ep.id, ep.container, 0)
            triedCopies += current.id
            val next = nl.boschtv.tv.core.Copies.lighter(all, current, triedCopies)
            if (next == null) {
                if (!toldSlow) { toldSlow = true; notice(Texts.get(R.string.slow_provider)) }
                return@launch
            }
            previous = current; unproven = true
            copy = next
            Playback.lighter[seasonKey(ep)] = next.listing to android.os.SystemClock.elapsedRealtime() + LIGHTER_FOR_MS
            segmentsFor = null   // another release: its intro and credits sit elsewhere
            val at = player.currentPosition
            start(c.prefs.source().episode(next.id, next.container), at)
            notice(Texts.get(R.string.lighter_copy))
        }
    }

    /** Playing a film's sharper file that the player picked by itself. */
    private fun filmSharp(): Boolean = autoSharp && episode == null && title?.let { streamId != it.sourceId } == true

    /**
     * Back from the film's sharper file to its regular one, at the same moment. [why]: what the viewer is told
     * (null: nothing, it never showed). It stays that way for this film when the subtitles were the reason.
     */
    private fun toRegularFilm(why: Int?, remember: Boolean = why == null) {
        val t = title ?: return
        if (!filmSharp()) return
        autoSharp = false; checkSubs = false; unproven = false; longStall?.cancel(); stalls.clear()
        if (remember) Playback.Quality.choose(this, t.key, Playback.Quality.REGULAR)
        streamId = t.sourceId; container = t.container
        val at = player.currentPosition
        lifecycleScope.launch { start(c.prefs.source().movie(t.sourceId, t.container), at); showVersions() }
        if (why != null) notice(Texts.get(why))
    }

    /**
     * The sharper file the player picked by itself, now read: without the viewer's subtitles (see
     * [nl.boschtv.tv.core.SubtitleCheck]) the regular one plays from the same moment, and stays the one
     * for this film or series.
     */
    private fun checkSubtitles(tracks: Tracks) {
        if (!checkSubs && !checkRegular || tracks.groups.none { it.type == C.TRACK_TYPE_VIDEO }) return
        val text = tracks.groups.filter { it.type == C.TRACK_TYPE_TEXT }.flatMap { g ->
            (0 until g.length).map { i ->
                val f = g.getTrackFormat(i)
                nl.boschtv.tv.core.TrackInfo(f.language, f.label, forced = f.selectionFlags and C.SELECTION_FLAG_FORCED != 0 || nl.boschtv.tv.core.TrackList.forced(f.label))
            }
        }
        val fits = nl.boschtv.tv.core.SubtitleCheck.fits(text, languages.first())
        if (checkRegular) {
            checkRegular = false
            if (!fits) title?.let { Playback.Quality.choose(this, it.key, null) }   // no better here: the sharper one may play again next time
            return
        }
        checkSubs = false
        if (fits) return
        // Subtitles from OpenSubtitles keep the sharp picture, when kept on the TV from before or when a
        // match is good enough to fit this file. Otherwise the regular file, which has them for sure.
        val gen = fileGen
        lifecycleScope.launch {
            // Tracks named a moment late (see [SETTLE_MS]): the sharp file may have the subtitles after all.
            kotlinx.coroutines.delay(SETTLE_MS)
            if (gen != fileGen || released) return@launch
            if (nl.boschtv.tv.core.SubtitleCheck.fits(textInfos(player.currentTracks), languages.first())) return@launch
            autoOnline = true
            if (online(languages.first(), strict = true, gen)) return@launch
            if (gen != fileGen || released) return@launch
            // Only today's downloads ran out: the sharper version gets another go tomorrow.
            toRegular(R.string.sharper_no_subs, remember = !c.onlineSubs.enabled || c.onlineSubs.downloadsLeft())
        }
    }

    /** Back from a sharper file the player picked by itself to the regular one, at the same moment. */
    private fun toRegular(why: Int?, remember: Boolean) {
        val t = title ?: return
        checkRegular = remember
        if (episode == null) { toRegularFilm(why, remember); return }
        val ep = episode ?: return
        chosen = null; autoSharp = false
        if (remember) Playback.Quality.choose(this, t.key, Playback.Quality.REGULAR)
        val at = player.currentPosition
        lifecycleScope.launch { startEpisode(ep, at); showVersions() }
        why?.let { notice(Texts.get(it)) }
    }

    /** Playing a sharper file the player picked by itself (a film's, or a series' listing). */
    private fun autoSharper(): Boolean = filmSharp() || episode != null && autoSharp && copy?.listing != null && copy?.listing == chosen

    private fun textInfos(tracks: Tracks) = tracks.groups.filter { it.type == C.TRACK_TYPE_TEXT }.flatMap { g ->
        (0 until g.length).map { i ->
            val f = g.getTrackFormat(i)
            nl.boschtv.tv.core.TrackInfo(f.language, f.label, forced = f.selectionFlags and C.SELECTION_FLAG_FORCED != 0 || nl.boschtv.tv.core.TrackList.forced(f.label))
        }
    }

    /** The sound playing is in [lang]. */
    private fun audioIn(tracks: Tracks, lang: String): Boolean {
        val want = nl.boschtv.tv.core.SubtitleCheck.norm(lang) ?: return false
        return tracks.groups.any { g -> g.type == C.TRACK_TYPE_AUDIO && (0 until g.length).any { g.isTrackSelected(it) && nl.boschtv.tv.core.SubtitleCheck.norm(g.getTrackFormat(it).language) == want } }
    }

    /**
     * A file without subtitles in the viewer's language, and not in their language either: the best that is
     * there, in this order. Their language from OpenSubtitles; then English, from the file itself or else
     * from OpenSubtitles (English beats nothing). A file of a listing made for the viewer's language that has
     * no subtitle tracks at all is left alone: its subtitles are part of the picture.
     */
    private fun fillGap(tracks: Tracks) {
        if (gapChecked || tracks.groups.none { it.type == C.TRACK_TYPE_VIDEO }) return
        gapChecked = true
        if (checkSubs) return   // a sharper file the player picked: [checkSubtitles] decides
        val t = title ?: return
        val home = languages.first()
        if (audioIn(tracks, home)) return
        // They are in the picture already.
        val inside = pictureLanguage(t)
        if (inside != null && nl.boschtv.tv.core.SubtitleCheck.norm(inside) == nl.boschtv.tv.core.SubtitleCheck.norm(home)) return
        val text = textInfos(tracks)
        // Burned-in subtitles are only expected in the title's own listing for the viewer's language, not in
        // another version of it (an English-audio copy of a film that also has a Dutch listing has none).
        if (text.isEmpty()) { if (t.lang == 0 && playingOwnListing(t)) return }
        else if (nl.boschtv.tv.core.SubtitleCheck.fits(text, home)) return
        val gen = fileGen
        lifecycleScope.launch {
            // A stream often names its subtitle tracks a moment after the picture starts: look again first,
            // so a file that does have them never costs a download.
            kotlinx.coroutines.delay(SETTLE_MS)
            if (gen != fileGen || released) return@launch
            if (nl.boschtv.tv.core.SubtitleCheck.fits(textInfos(player.currentTracks), home)) return@launch
            autoOnline = true
            if (online(home, strict = false, gen)) return@launch
            val english = nl.boschtv.tv.core.SubtitleCheck.norm("en")
            if (gen != fileGen || released || nl.boschtv.tv.core.SubtitleCheck.norm(home) == english) return@launch
            if (fileTrack("en", player.currentTracks) || online("en", strict = false, gen)) notice(Texts.get(R.string.online_subs_english, languageName(home)))
        }
    }

    /** Switches on the file's own (not forced) subtitle track in [lang]; false when it has none. */
    private fun fileTrack(lang: String, tracks: Tracks): Boolean {
        val want = nl.boschtv.tv.core.SubtitleCheck.norm(lang)
        for (g in tracks.groups) if (g.type == C.TRACK_TYPE_TEXT) for (i in 0 until g.length) {
            val f = g.getTrackFormat(i)
            if (!g.isTrackSupported(i) || f.selectionFlags and C.SELECTION_FLAG_FORCED != 0) continue
            if (nl.boschtv.tv.core.SubtitleCheck.norm(f.language) != want) continue
            player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false).setOverrideForType(TrackSelectionOverride(g.mediaTrackGroup, i)).build()
            return true
        }
        return false
    }

    /**
     * Subtitles in [lang] from OpenSubtitles for what is playing: the ones kept on the TV, or else a download.
     * [strict]: only a match good enough to fit a sharper file (the regular file is the alternative).
     */
    private suspend fun online(lang: String, strict: Boolean, gen: Int): Boolean {
        val w = wanted(lang) ?: return false
        val subs = c.onlineSubs
        subs.saved(w.contentKey, lang)?.let { if (gen == fileGen && !released) showOnline(it, w); return gen == fileGen }
        if (!subs.enabled) return false
        if (!subs.downloadsLeft()) { if (!strict) noneLeft(); return false }
        val found = subs.search(w)
        if (gen != fileGen || released) return false
        val fps = player.videoFormat?.frameRate?.takeIf { it > 0 }?.toDouble()
        val quality = if ((player.videoFormat?.height ?: 0) >= 1700) "4K" else null
        val pick = (if (strict) nl.boschtv.tv.core.SubtitlePick.good(found, fps, quality) else nl.boschtv.tv.core.SubtitlePick.best(found, fps, quality)) ?: return false
        return when (val r = subs.download(w, pick)) {
            is nl.boschtv.tv.data.DownloadResult.Done -> { if (gen == fileGen && !released) showOnline(r.saved, w); gen == fileGen }
            nl.boschtv.tv.data.DownloadResult.NoneLeft -> { if (!strict) noneLeft(); false }
            nl.boschtv.tv.data.DownloadResult.Failed -> false
        }
    }

    private fun noneLeft() {
        if (toldNoneLeft) return
        toldNoneLeft = true
        notice(Texts.get(R.string.online_subs_none_left))
    }

    /** What to ask OpenSubtitles for: the film, or the episode, by TMDB id when the catalog has one. */
    private fun wanted(lang: String): nl.boschtv.tv.data.SubtitleWanted? {
        val t = title ?: return null
        val tmdb = Regex("""^[ms]:t(\d+)""").find(t.key)?.groupValues?.get(1)
        val ep = episode
        return if (ep == null) nl.boschtv.tv.data.SubtitleWanted(t.key, tmdb, false, t.name, t.year, language = lang)
        else nl.boschtv.tv.data.SubtitleWanted("${ep.titleKey}:${ep.season}:${ep.number}", tmdb, true, t.name, t.year, ep.season, ep.number, lang)
    }

    private fun showOnline(saved: nl.boschtv.tv.data.SavedSubtitles, w: nl.boschtv.tv.data.SubtitleWanted) {
        val fps = player.videoFormat?.frameRate?.takeIf { it > 0 }?.toDouble()
        ui.online = OnlineSubs(saved.cues, nl.boschtv.tv.core.SubtitleCues.scale(saved.fps, fps), w.language, w.contentKey)
        ui.subOffset = c.onlineSubs.offset(w.contentKey)
        ui.shiftSubs = { step ->
            ui.subOffset = (ui.subOffset + step * TIMING_STEP_MS).coerceIn(-TIMING_MAX_MS, TIMING_MAX_MS)
            c.onlineSubs.setOffset(w.contentKey, ui.subOffset)
        }
        ui.useRegular = if (!autoSharper()) null else title?.let { t ->
            TrackOption(Texts.get(R.string.use_version, languageName(languages.first())), false) { toRegular(null, remember = true) }
        }
        setOnline(true)
        if (w.language == languages.first()) notice(Texts.get(R.string.online_subs_found, languageName(w.language)))
    }

    /** Downloaded subtitles on screen, or not; the file's own tracks go off while they are. */
    private fun setOnline(on: Boolean) {
        ui.onlineOn = on
        if (on) {
            offForOnline = true
            player.trackSelectionParameters = player.trackSelectionParameters.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true).build()
        }
        readTracks(player.currentTracks)
    }

    /** A new file: downloaded subtitles belonged to the one before. */
    private fun dropOnline() {
        ui.online = null; ui.onlineOn = false; ui.shiftSubs = null; ui.useRegular = null; autoOnline = false
        if (offForOnline) {
            offForOnline = false
            player.trackSelectionParameters = player.trackSelectionParameters.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false).build()
        }
    }

    /** The file playing is the title's own listing, not one of its other versions. */
    private fun playingOwnListing(t: TitleEntity): Boolean =
        if (t.kind == KIND_MOVIE) c.catalog.allVersions(t).firstOrNull()?.streamId?.let { it == streamId } ?: true
        else copy == null

    /** Where the subtitle languages of the playing file are kept: per film file, or per series listing (its episodes are alike). */
    private fun tracksKey(): String? {
        val t = title ?: return null
        return if (t.kind == KIND_MOVIE) "m:$streamId" else "s:${copy?.listing ?: t.sourceId}"
    }

    /** Notes which sounds and subtitle languages this file has, so the other versions' panels can offer them. */
    private fun rememberTracks(tracks: Tracks) {
        if (tracks.groups.none { it.type == C.TRACK_TYPE_VIDEO }) return
        val key = tracksKey() ?: return
        val langs = textInfos(tracks).filter { !it.forced }.mapNotNull { nl.boschtv.tv.core.SubtitleCheck.norm(it.language) }.distinct()
        Playback.seenText(this, key, langs)
        val heard = heardNow(tracks).second
        if (heard.isNotEmpty()) Playback.seenText(this, "a:$key", heard)
    }

    /**
     * "Dutch · Several languages": subtitles in the viewer's language (or English) that another version of
     * this title has and the playing file has not. Known only for versions that played before on this TV;
     * choosing one switches to that version at the same moment and turns the subtitles on. Only versions with
     * the sound that is heard now ([names]): subtitles never change what you hear.
     */
    private fun otherVersionSubs(names: Map<Int, String>, all: List<nl.boschtv.tv.data.Version>) {
        val t = title ?: run { ui.otherSubs = emptyList(); return }
        val here = textInfos(player.currentTracks).filter { !it.forced }.mapNotNull { nl.boschtv.tv.core.SubtitleCheck.norm(it.language) }.toSet()
        val wanted = listOf(languages.first(), "en").mapNotNull { nl.boschtv.tv.core.SubtitleCheck.norm(it) }.distinct()
        ui.otherSubs = names.flatMap { (i, name) ->
            if (choices.getOrNull(i)?.selected == true) return@flatMap emptyList()
            val has = Playback.seenText(this, versionKey(t, all, i))
            wanted.filter { it in has && it !in here }.map { lang ->
                TrackOption(Texts.get(R.string.subs_in_version, languageName(lang).replaceFirstChar(Char::uppercase), name), false) {
                    pendingText = lang
                    choices.getOrNull(i)?.select?.invoke()
                }
            }
        }
    }

    /** Fills the panel's list with what OpenSubtitles has for this film or episode: a tab for each of the viewer's first languages and English. */
    private fun searchOnline() {
        val langs = (languages.take(ONLINE_LANGUAGES) + "en").distinctBy { nl.boschtv.tv.core.SubtitleCheck.norm(it) }
        val gen = fileGen
        ui.onlineResults = emptyList(); ui.onlineSearching = true
        lifecycleScope.launch {
            val fps = player.videoFormat?.frameRate?.takeIf { it > 0 }?.toDouble()
            val quality = if ((player.videoFormat?.height ?: 0) >= 1700) "4K" else null
            val tabs = langs.mapNotNull { lang ->
                val w = wanted(lang) ?: return@mapNotNull null
                val name = languageName(lang).replaceFirstChar(Char::uppercase)
                OnlineTab(name, nl.boschtv.tv.core.SubtitlePick.ranked(c.onlineSubs.search(w), fps, quality).take(ONLINE_SHOWN).mapIndexed { i, cand ->
                    // The likeliest first, and named as such; the file's own name only says something to some.
                    val badges = listOfNotNull(
                        fps?.let { Texts.get(if (nl.boschtv.tv.core.SubtitlePick.fpsFits(cand.fps, it)) R.string.sub_fits else R.string.sub_other_speed) },
                        if (cand.hearingImpaired) Texts.get(R.string.sub_hearing)
                        else cand.downloads.takeIf { it > 0 }?.let { java.text.NumberFormat.getIntegerInstance(nl.boschtv.tv.ui.AppLanguage.locale).format(it) + "×" },
                    )
                    TrackOption(if (i == 0) Texts.get(R.string.best_match) else Texts.get(R.string.option_n, i + 1), false,
                        detail = cand.release.ifBlank { name }, badges = badges) { pickOnline(w, cand) }
                })
            }
            if (gen != fileGen || released) return@launch
            ui.onlineTab = tabs.indexOfFirst { it.files.isNotEmpty() }.coerceAtLeast(0)
            ui.onlineResults = tabs; ui.onlineSearching = false
        }
    }

    /** A subtitle file the viewer picked from the online list: downloaded (one of today's) and shown. */
    private fun pickOnline(w: nl.boschtv.tv.data.SubtitleWanted, cand: nl.boschtv.tv.core.SubCandidate) {
        val gen = fileGen
        lifecycleScope.launch {
            when (val r = c.onlineSubs.download(w, cand)) {
                is nl.boschtv.tv.data.DownloadResult.Done -> if (gen == fileGen && !released) {
                    val show = { autoOnline = false; showOnline(r.saved, w) }
                    if (!leavePicture(show)) show()
                }
                nl.boschtv.tv.data.DownloadResult.NoneLeft -> { toldNoneLeft = false; noneLeft() }
                nl.boschtv.tv.data.DownloadResult.Failed -> notice(Texts.get(R.string.online_failed))
            }
        }
    }

    /** "nl" in the TV's own language ("Dutch", "Nederlands", "néerlandais"). */
    private fun languageName(code: String): String = Locale.forLanguageTag(code).getDisplayLanguage(nl.boschtv.tv.ui.AppLanguage.locale).ifBlank { code }

    /** What a file may call the language [tag] itself: in the TV's language, in English, in its own, or by its codes. */
    private fun languageNames(tag: String): List<String> = Locale.forLanguageTag(tag).let { l ->
        listOf(l.getDisplayLanguage(nl.boschtv.tv.ui.AppLanguage.locale), l.getDisplayLanguage(Locale.ENGLISH), l.getDisplayLanguage(l), tag) + codes(l.language)
    }

    /** A language as files write it: "nl", "nld" and the older "dut" alike. */
    private fun codes(lang: String): Array<String> {
        val three = runCatching { Locale(lang).isO3Language }.getOrNull()?.ifBlank { null }
        val old = mapOf("nld" to "dut", "deu" to "ger", "fra" to "fre", "zho" to "chi", "fas" to "per", "ces" to "cze", "ell" to "gre", "ron" to "rum", "slk" to "slo", "sqi" to "alb")[three]
        return listOfNotNull(lang, three, old).distinct().toTypedArray()
    }

    private fun notice(text: String) {
        ui.notice = text
        noticeJob?.cancel()
        noticeJob = lifecycleScope.launch { delay(8000); ui.notice = null }
    }

    private fun playingListing(t: TitleEntity): Long = if (t.kind == KIND_MOVIE) streamId else copy?.listing ?: t.sourceId

    /** What is heard in the version that plays, as far as the provider says ("original", "dub:fa"). */
    private fun playingSound(): String? {
        val t = title ?: return null
        val all = c.catalog.allVersions(t)
        val id = playingListing(t)
        return nl.boschtv.tv.data.soundOf(all, all.indexOfFirst { it.streamId == id })
    }

    /** A dubbed version plays its dub, also when the file has the English sound too; once per file. */
    private fun startDub(tracks: Tracks) {
        if (dubFor == fileGen) return
        val found = tracks.groups.filter { it.type == C.TRACK_TYPE_AUDIO }.flatMap { g -> (0 until g.length).filter { g.isTrackSupported(it) }.map { g to it } }
        if (found.isEmpty()) return
        dubFor = fileGen
        fun has(lang: String?) = lang != null && found.any { (g, i) -> nl.boschtv.tv.core.SubtitleCheck.norm(g.getTrackFormat(i).language) == lang }
        wantAudio?.takeIf(::has)?.let(::keepSound)
        val lang = nl.boschtv.tv.data.dubbedIn(playingSound()) ?: return
        // Another sound chosen in the panel stays (see [start]).
        if (has(wantAudio ?: keptSound())) return
        val at = nl.boschtv.tv.core.TrackList.dub(found.map { (g, i) -> g.getTrackFormat(i).let { nl.boschtv.tv.core.TrackInfo(it.language, it.label) } }, codes(lang).toList()) ?: return
        val (g, i) = found[at]
        if (found.size > 1 && !g.isTrackSelected(i)) player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
            .setOverrideForType(TrackSelectionOverride(g.mediaTrackGroup, i)).build()
    }

    private fun start(url: String, positionMs: Long) {
        retries = 0; ui.error = null; settled = false; playedHere = false; handed = false
        gapChecked = false; fileGen++; dropOnline(); ui.onlineResults = null; ui.onlineOpen = false
        inPlayer = episode; inFile = title?.let(::playingListing)
        // Films play in their original sound (Playback), a dubbed version in its own language; the sound chosen in the panel first.
        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
            .setPreferredAudioLanguages(*((wantAudio ?: keptSound())?.let { codes(it) } ?: emptyArray()), *codes(nl.boschtv.tv.data.dubbedIn(playingSound()) ?: "en")).build()
        player.setMediaItem(Playback.item(url, ui.title, ui.subtitle), positionMs.coerceAtLeast(0))
        // The stream went to another device while this file was being looked up: it waits behind the question.
        val here = ui.elsewhere == null
        if (here) player.prepare()
        ui.position = positionMs.coerceAtLeast(0); ui.duration = 0; ui.switching = false
        player.playWhenReady = true
        if (here) show()
    }

    /* ---------- one stream, several devices ---------- */

    private fun shareStream() {
        elsewhere = Elsewhere(c.room, lifecycleScope, object : ElsewherePlayer {
            override fun quiet() = false

            override fun stop(): Given? {
                val at = place()
                if (at != null) ui.position = at.at ?: 0
                if (playedHere) save()
                handed = true
                scrubJob?.cancel(); longStall?.cancel()
                ui.scrubTo = null; ui.notice = null; ui.error = null
                ui.visible = false; ui.tracksOpen = false; ui.speedOpen = false
                player.stop()
                return at
            }

            override fun go(given: Given?, back: Boolean) { lifecycleScope.launch { goOn(given, back) } }

            override fun shown(window: ElsewhereWindow?) {
                ui.elsewhere = window
                ui.stillWatching = window != null
                if (window != null) stillJob?.cancel()
            }
        })
    }

    /** What is on, for the device that takes over. */
    private fun place(): Given? {
        val what = contentId() ?: return null
        val now = if (playedHere) player.currentPosition else 0
        // The next episode is on its way, and the player still holds the one before.
        val at = if (episode?.id != inPlayer?.id) 0 else if (now > 0) now else ui.position
        return Given(what, c.profiles.active.value?.syncId, at.coerceAtLeast(0))
    }

    private fun contentId(): String? = episode?.let { ContentIds.of(it) } ?: title?.takeIf { it.kind == KIND_MOVIE }?.let { ContentIds.movie(it.key) }

    /** The stream is this device's (again): on from where the other one was, when that was the same title and person. */
    private suspend fun goOn(given: Given?, back: Boolean) {
        val t = title ?: return
        val mine = given?.takeIf { it.at != null && it.who == c.profiles.active.value?.syncId }
        val own = ui.position
        var ep = episode
        var at = own
        if (mine != null && mine.what == contentId()) {
            if (back || !playedHere && !intent.getBooleanExtra(Playback.RESTART, false)) at = mine.at ?: own
        } else if (back && ep != null) {
            // They went on to another episode, or have closed it by now.
            val there = mine?.let { m -> c.catalog.episodes(t.key).firstOrNull { ContentIds.of(it) == m.what } }
            if (there != null) { ep = there; at = mine.at ?: 0 }
            else if (mine == null) later { c.library.resumePoint(t.key) }?.let { ep = it.first; at = it.second }
        } else if (back && mine == null) {
            later { c.library.progress(ContentIds.movie(t.key)) }?.takeIf { it.positionMs > own }?.let { at = it.resumeMs }
        }
        if (released) return
        val next = ep
        if (next != null && next.id != episode?.id) return startEpisode(next, at)
        ui.position = at
        retries = 0; settled = false
        player.prepare(); player.seekTo(at); player.play()
        show()
    }

    /** [read] once what the other devices watched has come in, or without it when that takes long. */
    private suspend fun <T> later(read: suspend () -> T): T {
        val news = c.scope.launch { runCatching { c.household.sync() } }
        withTimeoutOrNull(2_500) { news.join() }
        return read()
    }

    private fun onEnded() {
        // The next episode is on its way already: this is the end of the one before.
        if (ui.switching) return
        save(ended = true)
        if (ui.next != null) autoNext() else finish()
    }

    /** The next episode starting by itself. After three in a row that nobody touched the remote for, ask first. */
    private fun autoNext() {
        if (ui.stillWatching) return
        if (sleepCheck && ++unattended >= 3) {
            save(ended = true)
            ui.stillWatching = true
            player.pause()
            ui.visible = false; ui.tracksOpen = false; ui.speedOpen = false
            // Nobody answers: they are asleep or gone. Leave the app so the stream is freed and the TV can sleep.
            stillJob?.cancel()
            stillJob = lifecycleScope.launch { delay(5 * 60_000L); if (ui.stillWatching) finishAffinity() }
            return
        }
        playNext()
    }

    private fun keepWatching() {
        stillJob?.cancel()
        ui.stillWatching = false; unattended = 0
        playNext()
    }

    /** "Next episode" pressed by the viewer. Pressed again while it is on its way, it does nothing more. */
    private fun nextPressed() {
        if (ui.error == null && nextGuard.holdsNext(android.os.SystemClock.elapsedRealtime())) return
        playNext()
    }

    private fun playNext() {
        val n = ui.next ?: return
        if (ui.switching) return
        nextGuard.begin(android.os.SystemClock.elapsedRealtime())
        save(ended = true)
        ui.switching = true; ui.visible = false
        // Every film and episode starts at normal speed; the new file opens with the TV's own sound again.
        ui.speed = 1f; sound.decode = false; sound.held = false
        player.setPlaybackSpeed(1f)
        lifecycleScope.launch { startEpisode(n, 0) }
    }

    private fun restart() { player.seekTo(0); player.play(); show() }

    /**
     * Plays at [speed] for the rest of this film or episode; the next one starts at normal speed. Sound that goes
     * to the TV as it is (Dolby, DTS) cannot change speed, so the file is opened again at the same moment
     * with its sound decoded in the app; back at normal speed it is opened once more, to give the TV its
     * own sound back.
     */
    private fun setSpeed(speed: Float) {
        if (released || speed == ui.speed) return
        ui.speed = speed
        val faster = speed != 1f
        sound.decode = faster
        player.setPlaybackSpeed(speed)
        val reopen = if (faster) sound.direct else sound.held
        sound.held = false
        if (reopen && player.playbackState != Player.STATE_IDLE) {
            sound.direct = false
            val at = player.currentPosition
            player.stop(); player.prepare(); player.seekTo(at)
        }
        show()
    }

    private fun toggle() { if (player.isPlaying) player.pause() else player.play(); show() }
    private fun show() { ui.visible = true; ui.touched = System.currentTimeMillis() }

    /**
     * Skipping, the way streaming apps do it: the bar and the clock move instantly and speed up the longer
     * you keep going; the stream is only asked to jump once, shortly after the last press (or on OK).
     */
    private fun scrub(forward: Boolean, repeat: Int) {
        val dur = player.duration.takeIf { it != C.TIME_UNSET && it > 0 } ?: return
        val now = System.currentTimeMillis()
        scrubStreak = if (now - lastScrubAt < 450) scrubStreak + 1 else 0
        lastScrubAt = now
        val pace = maxOf(repeat, scrubStreak)
        val step = when { pace < 4 -> 10_000L; pace < 10 -> 30_000L; pace < 20 -> 60_000L; else -> 180_000L }
        val from = ui.scrubTo ?: player.currentPosition
        ui.scrubTo = (from + if (forward) step else -step).coerceIn(0, (dur - 3000).coerceAtLeast(0))
        show()
        scrubJob?.cancel()
        scrubJob = lifecycleScope.launch { delay(900); commitScrub() }
    }

    private fun commitScrub() {
        scrubJob?.cancel()
        val to = ui.scrubTo ?: return
        player.seekTo(to)
        ui.position = to
        ui.scrubTo = null
        player.play()
        show()
        ui.seeking = true
        watchForPicture()
    }

    /**
     * After a jump the picture sometimes does not come back: the TV's decoder fails to restart (sound and
     * clock continue, screen black), or the stream stays stuck loading. If no frame shows up within a few
     * seconds, reopen the stream at that position, once.
     */
    private fun watchForPicture() {
        awaitingFrame = true
        frameWatch?.cancel()
        frameWatch = lifecycleScope.launch {
            fun stuck() = awaitingFrame && onScreen && !released && !ui.scrubbing && ui.elsewhere == null
            delay(5000)
            if (!stuck()) return@launch
            // Decoder came back without a picture: rebuild it. Still loading: give the stream a little longer.
            if (player.playbackState != Player.STATE_READY) {
                delay(8000)
                if (!stuck()) return@launch
            }
            val at = player.currentPosition
            player.stop(); player.prepare(); player.seekTo(at); player.play()
        }
    }

    private fun cancelScrub() { scrubJob?.cancel(); ui.scrubTo = null }

    /** Paused, not loading or stopped: the place is kept and passed on, to go on with on another device. */
    private fun paused() {
        // "Are you still watching?" pauses too: that episode was kept as finished.
        if (!ui.stillWatching) save()
        c.household.paused()
    }

    /** What plays counts for the stats. */
    private val played = PlayTime(android.os.SystemClock::elapsedRealtime) { key, ms -> c.scope.launch { c.library.played(key, ms) } }

    private fun save(ended: Boolean = false) {
        if (released || handed || ui.elsewhere != null && !playedHere) return
        val t = title ?: return
        val ep = inPlayer
        if (ep == null && episode != null) return   // still being looked up: there is no place to keep yet
        val dur = player.duration.takeIf { it != C.TIME_UNSET } ?: 0L
        val at = player.currentPosition
        val seen = ended || ep != null && ep.id == segmentsFor && seenToCredits(at, dur, ui.creditsAt)
        val pos = if (seen && dur > 0) dur else at
        c.scope.launch {
            if (ep != null) c.library.saveEpisode(ep, pos, dur) else c.library.saveMovie(t, streamId, container, pos, dur)
        }
    }

    /** The lines of the subtitles that are on which only the hard of hearing need, and which track that is. */
    private val soundLines = HashSet<String>()
    private var soundLinesOf: String? = null

    /** One subtitle track of this file, or of the same listing's next episode: its place among the others and its language. */
    private fun textId(tracks: Tracks, g: Tracks.Group, i: Int): String {
        val all = tracks.groups.filter { it.type == C.TRACK_TYPE_TEXT }.flatMap { o -> (0 until o.length).map { o to it } }
        return "${all.indexOfFirst { (o, n) -> o == g && n == i }}/${all.size}/${g.getTrackFormat(i).language ?: "und"}"
    }

    /**
     * Many files do not mark which subtitles are for the hard of hearing. Their lines give them away ("[door
     * slams]"): after three different ones the track is called "(CC)" from then on. Only its name: which
     * subtitles come on by themselves does not change by it.
     */
    private fun hear(cues: List<androidx.media3.common.text.Cue>) {
        val lines = cues.mapNotNull { it.text?.toString() }.filter(nl.boschtv.tv.core.TrackList::soundLine)
        if (lines.isEmpty()) return
        val tracks = player.currentTracks
        val (g, i) = tracks.groups.filter { it.type == C.TRACK_TYPE_TEXT }.flatMap { g -> (0 until g.length).filter { g.isTrackSelected(it) }.map { g to it } }.firstOrNull() ?: return
        val key = tracksKey() ?: return
        val id = textId(tracks, g, i)
        if ("$key $id" != soundLinesOf) { soundLinesOf = "$key $id"; soundLines.clear() }
        if (soundLines.size < SOUND_LINES) soundLines += lines
        // Names do not change under the viewer's eyes: with the panel open, the next such line does it.
        if (soundLines.size < SOUND_LINES || ui.tracksOpen) return
        val known = Playback.seenText(this, "c:$key")
        if (id in known) return
        Playback.seenText(this, "c:$key", (known + id).toList())
        readTracks(tracks)
    }

    private fun readTracks(tracks: Tracks) {
        val learned = tracksKey()?.let { Playback.seenText(this, "c:$it") }.orEmpty()
        // The only sound of a file that does not name it: what the version is ("Original", "Persian (dubbed)").
        val heard = playingSound()
        val dub = nl.boschtv.tv.core.SubtitleCheck.norm(nl.boschtv.tv.data.dubbedIn(heard))
        fun isDub(info: nl.boschtv.tv.core.TrackInfo, only: Boolean) =
            dub != null && (only || (nl.boschtv.tv.core.SubtitleCheck.norm(info.language) ?: dub.takeIf { info.name == null }) == dub)
        val said = nl.boschtv.tv.data.spokenIn(heard)
        fun unnamed(info: nl.boschtv.tv.core.TrackInfo, only: Boolean) = only && info.language == null && info.name == null
        // "English (original)": the sound it was made with, not someone talking about it or describing it.
        fun isOriginal(info: nl.boschtv.tv.core.TrackInfo) = original != null && nl.boschtv.tv.core.SubtitleCheck.norm(info.language) == original &&
            !info.hearingImpaired && !nl.boschtv.tv.core.TrackList.spokenOver(info.name)
        fun options(type: Int): List<TrackOption> {
            class Found(val info: nl.boschtv.tv.core.TrackInfo, val label: String, val kind: String?, val badges: List<String>, val selected: Boolean, val select: () -> Unit)
            val found = tracks.groups.filter { it.type == type }.flatMap { g ->
                (0 until g.length).filter { g.isTrackSupported(it) }.map { i ->
                    val f = g.getTrackFormat(i)
                    // Subtitles that turned out to be for the hard of hearing while they were on ([hear]).
                    val heardBefore = type == C.TRACK_TYPE_TEXT && textId(tracks, g, i) in learned
                    val info = nl.boschtv.tv.core.TrackInfo(
                        language = f.language?.takeIf { it != "und" }, name = f.label,
                        forced = f.selectionFlags and C.SELECTION_FLAG_FORCED != 0 || nl.boschtv.tv.core.TrackList.forced(f.label),
                        hearingImpaired = f.roleFlags and C.ROLE_FLAG_DESCRIBES_MUSIC_AND_SOUND != 0 || nl.boschtv.tv.core.TrackList.hearingImpaired(f.label) || heardBefore,
                    )
                    val lang = f.language?.takeIf { it != "und" }?.let { Locale.forLanguageTag(it).getDisplayLanguage(nl.boschtv.tv.ui.AppLanguage.locale) }?.replaceFirstChar(Char::uppercase)
                    // What kind of track it is in our own words; otherwise the file's own name when it adds something.
                    val kind = when {
                        info.forced -> Texts.get(R.string.track_forced)
                        info.hearingImpaired && type == C.TRACK_TYPE_AUDIO -> Texts.get(R.string.track_sdh)
                        info.hearingImpaired -> null
                        lang == null -> null
                        else -> nl.boschtv.tv.core.TrackList.extra(f.label, languageNames(f.language!!) +
                            if (type == C.TRACK_TYPE_AUDIO && isOriginal(info)) nl.boschtv.tv.core.TrackList.ORIGINAL else emptyList())
                    }
                    // "English (CC)": how streaming services mark subtitles that also say what you would hear.
                    val name = (lang ?: f.label ?: Texts.get(R.string.track_n, i + 1)).let {
                        if (type == C.TRACK_TYPE_TEXT && info.hearingImpaired && !nl.boschtv.tv.core.TrackList.hearingImpaired(it)) "$it (CC)" else it
                    }
                    Found(info, listOfNotNull(name, kind).joinToString(" · "), kind, if (type == C.TRACK_TYPE_AUDIO) LiveSession.audioBadges(f) else emptyList(), g.isTrackSelected(i)) {
                        if (type == C.TRACK_TYPE_AUDIO) {
                            wantAudio = nl.boschtv.tv.core.SubtitleCheck.norm(f.language)
                            wantAudio?.let(::keepSound)
                        }
                        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
                            .setTrackTypeDisabled(type, false)
                            .setOverrideForType(TrackSelectionOverride(g.mediaTrackGroup, i)).build()
                    }
                }
            }
            val infos = found.map { it.info }
            val folded = nl.boschtv.tv.core.TrackList.folded(infos, languages)
            val order = nl.boschtv.tv.core.TrackList.order(infos, languages)
            val labels = nl.boschtv.tv.core.TrackList.distinct(order.map { i ->
                val f = found[i]
                when {
                    type != C.TRACK_TYPE_AUDIO -> f.label
                    isDub(f.info, found.size == 1) -> soundLabel(heard, dub)
                    unnamed(f.info, found.size == 1) -> soundLabel(heard, said)
                    isOriginal(f.info) -> listOfNotNull(soundLabel(null, original), f.kind).joinToString(" · ")
                    else -> f.label
                }
            })
            return order.mapIndexed { n, i -> TrackOption(labels[n], found[i].selected, folded = i in folded, badges = found[i].badges, select = found[i].select) }
        }
        ui.audio = options(C.TRACK_TYPE_AUDIO)
        if (ui.audio.isNotEmpty()) title?.let(::askOriginal)
        ui.searchOnline = if (c.onlineSubs.enabled && title != null) ({ searchOnline() }) else null
        fileText = options(C.TRACK_TYPE_TEXT)
        showText()
    }

    /** No subtitles over the picture: neither the file's own nor downloaded ones. */
    private fun textOff() {
        ui.onlineOn = false
        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true).build()
        readTracks(player.currentTracks)
    }

    /**
     * The choices under Subtitles: Off, those in the picture, the file's own, a download. The ones in the picture
     * go off by playing another version; without one they stay, and the line says so.
     */
    private fun showText() {
        val online = ui.online
        // The file's own tracks: choosing one puts the downloaded subtitles away.
        val text = fileText.map { o -> if (online == null) o else o.copy(selected = o.selected && !ui.onlineOn, select = { ui.onlineOn = false; o.select(); readTracks(player.currentTracks) }) }
        val downloaded = online?.let { s ->
            listOf(TrackOption(Texts.get(R.string.track_online, languageName(s.language).replaceFirstChar(Char::uppercase)), ui.onlineOn) { autoOnline = false; setOnline(true) })
        }.orEmpty()
        val own = text + downloaded
        val none = own.none { it.selected }
        val pic = picture
        val inside = pic?.here
        val stays = pic?.without.isNullOrEmpty()
        fun label(lang: String) = Texts.get(R.string.subs_in_picture, languageName(lang).replaceFirstChar(Char::uppercase))
        val inPicture = if (inside != null) listOf(TrackOption(label(inside), none, detail = if (stays) Texts.get(R.string.subs_in_picture_stay) else null, select = ::textOff))
            else pic?.others.orEmpty().map { o -> TrackOption(label(o.lang), false) { toPicture(o.at, o.lang) } }
        val all = inPicture + own
        ui.text = if (all.isEmpty() || inside != null && stays) all
            else listOf(TrackOption(Texts.get(R.string.off), inside == null && none) { if (!leavePicture(null)) textOff() }) + all
    }

    // Lint wrongly flags the documented super.dispatchKeyEvent call as restricted (androidx.core marker).
    @android.annotation.SuppressLint("RestrictedApi")
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (BackGuard.skips(event)) return true
        // A reminder in the corner ("Remind me"): OK goes to its channel (where you were stays saved), Back puts it away.
        if (!ui.stillWatching && nl.boschtv.tv.ui.reminderKey(c, event) { ch -> Playback.live(this, ch.main.id) }) return true
        // A match alert in the corner: OK plays the goal again (or goes to the match), Back puts it away.
        if (!ui.stillWatching && nl.boschtv.tv.ui.alertKey(this, event)) return true
        if (event.action != KeyEvent.ACTION_DOWN) return super.dispatchKeyEvent(event)
        unattended = 0
        if (ui.stillWatching) {
            if (event.keyCode == KeyEvent.KEYCODE_BACK) { finish(); return true }
            if (ui.elsewhere != null && startsPlayer(event.keyCode)) return true
            return super.dispatchKeyEvent(event)
        }
        // Presses after "Next episode", while that one is on its way: none of them is for the new episode.
        if (event.keyCode == KeyEvent.KEYCODE_DPAD_CENTER || event.keyCode == KeyEvent.KEYCODE_ENTER) {
            if (ui.error == null && nextGuard.holdsOk(android.os.SystemClock.elapsedRealtime())) return true
        } else if (event.keyCode != KeyEvent.KEYCODE_MEDIA_NEXT) nextGuard.move()
        val wasVisible = ui.visible
        val floating = ui.floating   // as it was before this key
        ui.touched = System.currentTimeMillis()
        // The floating button: OK presses it; Back during the credits keeps you in the credits.
        if (floating != null && !wasVisible && !ui.scrubbing) {
            val ok = event.keyCode == KeyEvent.KEYCODE_DPAD_CENTER || event.keyCode == KeyEvent.KEYCODE_ENTER
            when {
                ok && floating is Floating.Skip -> { player.seekTo(floating.to); ui.position = floating.to; return true }
                ok && floating is Floating.Next && !ui.onKeep -> { nextPressed(); return true }
                event.keyCode == KeyEvent.KEYCODE_BACK && floating is Floating.Next -> { ui.stayInCredits = true; return true }
            }
        }
        // An intro or recap is playing but its button has stepped aside: the first OK, Up or Down only brings
        // it back (with the controls), already selected, so a second OK skips.
        if (floating == null && !wasVisible && !ui.scrubbing && ui.skip != null && event.keyCode in setOf(
                KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN)) {
            show(); return true
        }
        val arrow = event.keyCode in setOf(KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT)
        if (floating is Floating.Next && !wasVisible && arrow) return super.dispatchKeyEvent(event)
        if (ui.inCredits) ui.stayInCredits = true
        when (event.keyCode) {
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_MEDIA_PLAY, KeyEvent.KEYCODE_MEDIA_PAUSE -> { toggle(); return true }
            KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> { scrub(true, event.repeatCount); return true }
            KeyEvent.KEYCODE_MEDIA_REWIND -> { scrub(false, event.repeatCount); return true }
            KeyEvent.KEYCODE_MEDIA_NEXT -> { if (event.repeatCount == 0) nextPressed(); return true }
            KeyEvent.KEYCODE_BACK -> when {
                ui.tracksOpen && ui.onlineOpen -> { ui.onlineOpen = false; return true }
                ui.tracksOpen -> { ui.tracksOpen = false; return true }
                ui.speedOpen -> { ui.speedOpen = false; return true }
                ui.scrubbing -> { cancelScrub(); return true }
                wasVisible && player.isPlaying -> { ui.visible = false; return true }
            }
        }
        if (ui.panelOpen) return super.dispatchKeyEvent(event)
        if (!wasVisible || ui.scrubbing || ui.seeking) when (event.keyCode) {
            KeyEvent.KEYCODE_DPAD_LEFT -> { scrub(false, event.repeatCount); return true }
            KeyEvent.KEYCODE_DPAD_RIGHT -> { scrub(true, event.repeatCount); return true }
            KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> when {
                ui.scrubbing -> { commitScrub(); return true }
                !wasVisible || ui.seeking -> { toggle(); return true }
            }
            KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN -> {
                if (ui.scrubbing) commitScrub()
                ui.seeking = false   // to the buttons
                if (!wasVisible) { show(); return true }
            }
        }
        ui.visible = true
        return super.dispatchKeyEvent(event)
    }

    private fun releasePlayer() {
        if (released) return
        played.stop()
        save()
        released = true
        elsewhere?.leave()
        scrubJob?.cancel()
        session?.release(); session = null
        player.release()
    }

    /** A replay fetched from a notification: the film stops for the download, and goes on after the replay. */
    private val replayHolder = object : Replays.Holder {
        override fun hold() { if (!released) { wasPlaying = player.playWhenReady; save(); player.stop() } }
        override fun release() { if (!released && ui.elsewhere == null && player.playbackState == Player.STATE_IDLE) { player.playWhenReady = wasPlaying; player.prepare() } }
        override fun forget() = Unit   // onStart picks it up when the replay is closed
    }

    override fun onStart() {
        super.onStart()
        onScreen = true
        Replays.holder = replayHolder
        if (!released) elsewhere?.enter()
        // Coming back to a player that was stopped in the background: pick the stream up again.
        if (!released && ui.elsewhere == null && title != null && player.playbackState == Player.STATE_IDLE && player.mediaItemCount > 0) {
            // Paused when the screensaver came on: back on the same frame, still paused.
            player.playWhenReady = wasPlaying
            player.prepare()
        }
    }

    override fun onPause() {
        super.onPause()
        // Closing the player frees the stream right away, before the next screen asks for one.
        if (isFinishing) releasePlayer()
    }

    override fun onStop() {
        super.onStop()
        onScreen = false
        if (Replays.holder === replayHolder) Replays.holder = null
        played.stop()
        if (!released) { wasPlaying = player.playWhenReady; save(); player.stop(); elsewhere?.leave() }   // stop, not pause: pause keeps the connection open
        c.scope.launch { delay(600); c.watchNext.publish() }
    }

    override fun onDestroy() { super.onDestroy(); releasePlayer() }
}

class VodActions(val keepWatching: () -> Unit, val speed: (Float) -> Unit, val watchHere: () -> Unit = {})

@Composable
private fun VodScreen(
    player: ExoPlayer, ui: VodUi,
    onToggle: () -> Unit, onRestart: () -> Unit, onNext: () -> Unit, onSeek: (Long) -> Unit, onView: (PlayerView) -> Unit, actions: VodActions, onClose: () -> Unit,
) {
    val playFocus = remember { FocusRequester() }
    val nextFocus = remember { FocusRequester() }
    val seekFocus = remember { FocusRequester() }
    val moreFocus = remember { FocusRequester() }
    val floatFocus = remember { FocusRequester() }
    Box(Modifier.fillMaxSize().background(Color.Black)) {
        AndroidView(
            factory = { ctx -> PlayerView(ctx).apply { useController = false; this.player = player; isFocusable = false; hideOwnSubtitles() }.also(onView) },
            modifier = Modifier.fillMaxSize(),
        )
        Subtitles(player, online = ui.online?.takeIf { ui.onlineOn }, offsetMs = ui.subOffset)
        // A file without a picture (sound only) never shows a first one: the curtain goes once it plays.
        androidx.compose.runtime.LaunchedEffect(ui.playing) { if (ui.playing) { kotlinx.coroutines.delay(4000); ui.curtain = false } }
        // Until the first picture: the title's own picture, dimmed, so pressing Play does not cut to black.
        AnimatedVisibility(ui.curtain && ui.error == null, enter = fadeIn(androidx.compose.animation.core.tween(0)), exit = fadeOut(androidx.compose.animation.core.tween(450))) {
            Box(Modifier.fillMaxSize().background(Color.Black)) {
                ui.image?.let { coil.compose.AsyncImage(it, null, Modifier.fillMaxSize(), contentScale = androidx.compose.ui.layout.ContentScale.Crop, alpha = 0.5f) }
                Box(Modifier.fillMaxSize().background(Brush.verticalGradient(0.35f to Color.Transparent, 1f to Color(0xD9000000))))
            }
        }
        if (ui.buffering && ui.error == null) Spinner(Modifier.align(Alignment.Center))
        ui.notice?.let {
            Text(it, style = MaterialTheme.typography.titleMedium, color = Ink.Text, maxLines = 1,
                modifier = Modifier.align(Alignment.TopEnd).padding(top = 36.dp, end = 48.dp)
                    .background(Color(0xCC000000), androidx.compose.foundation.shape.RoundedCornerShape(8.dp)).padding(horizontal = 16.dp, vertical = 10.dp))
        }

        AnimatedVisibility(ui.visible || ui.error != null, enter = fadeIn(), exit = fadeOut()) {
            Box(Modifier.fillMaxSize().background(Brush.verticalGradient(0f to Color(0x99000000), 0.25f to Color.Transparent, 0.6f to Color.Transparent, 1f to Color(0xE6000000)))) {
                Column(Modifier.padding(start = 48.dp, top = 36.dp).fillMaxWidth(0.7f)) {
                    nl.boschtv.tv.ui.TitleOrLogo(ui.title, ui.logo, MaterialTheme.typography.headlineLarge, Ink.Text, maxLines = 1)
                    ui.subtitle?.let { Text(it, style = MaterialTheme.typography.titleMedium, color = Ink.Soft, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                    // Paused: what this film or episode is about.
                    if (!ui.playing && !ui.buffering && ui.error == null) ui.plot?.let {
                        Text(it, style = MaterialTheme.typography.bodyLarge, color = Ink.Text, maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 10.dp))
                    }
                }
                ui.error?.let {
                    Column(Modifier.align(Alignment.Center), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(16.dp)) {
                        Text(it, style = MaterialTheme.typography.titleLarge, color = Ink.Text)
                        MainButton(stringResource(R.string.back), onClose)
                    }
                }
                Column(Modifier.align(Alignment.BottomStart).fillMaxWidth().padding(horizontal = 48.dp, vertical = 32.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    // Play sits in front of the time bar; the few other things are plain icons underneath, which
                    // name themselves when the remote is on them.
                    SeekBar(ui, onSeek, seekFocus, moreFocus) {
                        IconAction(if (ui.playing) Sym.Pause else Sym.PlayArrow, stringResource(if (ui.playing) R.string.pause else R.string.play), onToggle,
                            Modifier.focusRequester(playFocus).focusProperties { down = moreFocus }, size = 40.dp, caption = false)
                    }
                    if (!ui.scrubbing) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        IconAction(Sym.Replay, stringResource(R.string.from_start), onRestart, Modifier.focusRequester(moreFocus), plain = true)
                        if (ui.next != null) {
                            val counting = ui.nearEnd && !(ui.inCredits && ui.stayInCredits)
                            IconAction(Sym.SkipNext, if (counting) stringResource(R.string.next_ep_in, ui.nextIn) else stringResource(R.string.next_episode), onNext,
                                Modifier.focusRequester(nextFocus), pinned = counting, plain = true)
                        }
                        // A series: straight to its episode list (the page under the player).
                        if (ui.episodes) IconAction(Sym.List, stringResource(R.string.episodes), onClose, plain = true)
                        // Also for a film that has nothing to choose itself: subtitles can be searched online.
                        if (ui.text.isNotEmpty() || ui.audio.size + ui.otherAudio.size > 1 || ui.versions.size > 1 || ui.searchOnline != null) IconAction(Sym.Subtitles,
                            stringResource(if (ui.versions.size > 1) R.string.subs_audio_version else R.string.subs_audio), { ui.onlineOpen = false; ui.tracksOpen = true }, plain = true)
                        // The speed itself is the button: "1×", "1.5×".
                        IconAction(Sym.PlayArrow, stringResource(R.string.speed), { ui.speedOpen = true }, plain = true, glyph = Playback.speedLabel(ui.speed))
                    }
                }
            }
        }
        // After skipping the time bar keeps the remote (left/right go on skipping); otherwise Play/Pause has it.
        // While an intro or recap can be skipped, its button has it: that is what the key was for.
        val skippable = ui.floating is Floating.Skip
        LaunchedEffect(ui.visible, ui.scrubbing, ui.panelOpen, ui.seeking, skippable) {
            if (ui.visible && !ui.scrubbing && !ui.panelOpen && !ui.stillWatching) {
                delay(80)
                if (skippable && !ui.seeking) { delay(60); runCatching { floatFocus.requestFocus() } }
                else runCatching { (if (ui.seeking) seekFocus else playFocus).requestFocus() }
            }
        }
        // Skip intro / Skip recap / Next episode: one button over the picture, without the control bar.
        // While the bar is hidden it has the focus (white), so a single OK presses it.
        val floating = ui.floating
        // What the button last said: it keeps saying that while it fades out, instead of emptying and shrinking.
        var lastFloating by remember { mutableStateOf(floating) }
        LaunchedEffect(floating) { if (floating != null) lastFloating = floating }
        AnimatedVisibility(floating != null && !ui.scrubbing && !ui.panelOpen && !ui.stillWatching, enter = fadeIn(), exit = fadeOut(),
            modifier = Modifier.align(Alignment.BottomEnd).padding(end = 48.dp, bottom = if (ui.visible) 150.dp else 48.dp)) {
            when (val shown = floating ?: lastFloating) {
                is Floating.Skip -> OverPicture(stringResource(shown.label), null, { player.seekTo(shown.to); ui.position = shown.to }, Modifier.focusRequester(floatFocus))
                is Floating.Next -> Column(horizontalAlignment = Alignment.End) {
                    // Near the end of a season, the way Netflix says it: "2 episodes left", "1 episode left".
                    when (ui.seasonLeft) {
                        2 -> R.string.episodes_left_two
                        1 -> R.string.episodes_left_one
                        else -> null
                    }?.let {
                        Text(stringResource(it), style = MaterialTheme.typography.labelLarge, color = Ink.Text,
                            modifier = Modifier.padding(bottom = 8.dp).clip(androidx.compose.foundation.shape.RoundedCornerShape(50))
                                .background(Color(0xB3000000)).padding(horizontal = 12.dp, vertical = 4.dp))
                    }
                    val n = ui.next
                    if (n != null) NextCard(n, n.image, ui.seriesImage, shown.inSeconds, onNext, Modifier.focusRequester(floatFocus))
                    else OverPicture(stringResource(R.string.next_episode), shown.inSeconds, onNext, Modifier.focusRequester(floatFocus))
                    // The credits were guessed too early, or you want to see them: stay in this episode.
                    MainButton(stringResource(R.string.keep_watching_this), { ui.stayInCredits = true; ui.onKeep = false },
                        Modifier.padding(top = 10.dp).onFocusChanged { ui.onKeep = it.isFocused }, primary = false)
                }
                null -> Unit
            }
        }
        LaunchedEffect(floating?.javaClass, ui.visible) {
            if (floating != null && !ui.visible) { delay(120); runCatching { floatFocus.requestFocus() } }
        }

        if (ui.tracksOpen) TrackPanel(ui, Modifier.align(Alignment.CenterEnd))
        if (ui.speedOpen) SpeedPanel(ui, actions.speed, Modifier.align(Alignment.CenterEnd))
        val elsewhere = ui.elsewhere
        if (elsewhere != null) WatchingElsewhere(elsewhere, ui.title, actions.watchHere, onClose)
        else if (ui.stillWatching) StillWatching(ui, actions.keepWatching, onClose)
        // A match you asked alerts for: a goal, the score, also while a film plays.
        // At the top: over a film or series the subtitles are at the bottom.
        nl.boschtv.tv.ui.AlertToast(top = true)
        nl.boschtv.tv.ui.ReminderCard(top = true)
        nl.boschtv.tv.ui.ReplayCard(top = true)
    }
}

@Composable
private fun SeekBar(ui: VodUi, onSeek: (Long) -> Unit, focus: FocusRequester, below: FocusRequester, leading: @Composable () -> Unit) {
    var focused by remember { mutableStateOf(false) }
    val shown = ui.scrubTo ?: ui.position
    ui.scrubTo?.let { to ->
        val delta = to - ui.position
        Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(clock(to), style = MaterialTheme.typography.displayMedium, color = Ink.Text)
            Text((if (delta >= 0) "+" else "−") + clock(kotlin.math.abs(delta)), style = MaterialTheme.typography.titleLarge, color = Ink.AccentSoft, modifier = Modifier.padding(bottom = 6.dp))
        }
    }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        leading()
        Text(clock(shown), style = MaterialTheme.typography.titleMedium, color = Ink.Text)
        Box(
            Modifier.weight(1f).height(18.dp)
                .focusRequester(focus)
                // Down goes to the first button, not to whichever button happens to sit under the middle of the bar.
                .focusProperties { down = below }
                .onFocusChanged { focused = it.isFocused }
                .onKeyEvent { e ->
                    if (e.type != KeyEventType.KeyDown) return@onKeyEvent false
                    when (e.key) { Key.DirectionLeft -> { onSeek(-1); true }; Key.DirectionRight -> { onSeek(1); true }; else -> false }
                }
                .focusable(),
            contentAlignment = Alignment.CenterStart,
        ) {
            val big = focused || ui.scrubbing
            val f = if (ui.duration > 0) (shown.toFloat() / ui.duration).coerceIn(0f, 1f) else 0f
            Box(Modifier.fillMaxWidth().height(if (big) 8.dp else 4.dp).clip(CircleShape).background(Color(0x55FFFFFF)))
            Box(Modifier.fillMaxWidth(f).height(if (big) 8.dp else 4.dp).clip(CircleShape).background(if (big) Ink.Text else Ink.Accent))
            // Where you are, while the bar has the remote: left/right move it, Down goes to the buttons.
            if (big) BoxWithConstraints(Modifier.fillMaxWidth()) {
                Box(Modifier.offset(x = maxWidth * f - 9.dp).size(18.dp).clip(CircleShape).background(Ink.Text))
            }
        }
        Text(if (ui.duration > 0) "-" + clock(ui.duration - shown) else "", style = MaterialTheme.typography.titleMedium, color = Ink.Soft)
    }
}

/** A line of the track panel: a heading ([section]), the timing of the subtitles ([timing]), or something to choose. */
private class PanelLine(val text: String, val on: Boolean = false, val detail: String? = null, val badges: List<String> = emptyList(), val opens: Boolean = false,
                        val section: Boolean = false, val timing: Boolean = false, val act: () -> Unit = {}) {
    /** About how high it is, in dp: for a panel that keeps its size when another tab opens. */
    val height get() = when { section -> 35; detail.isNullOrBlank() -> 37; else -> 45 }
}

private enum class TrackTab(val title: Int, val icon: Sym) {
    Audio(R.string.audio, Sym.Audio), Text(R.string.subtitles, Sym.Subtitles), Version(R.string.version, Sym.Hd)
}

/**
 * What you hear, the subtitles and which copy of the film plays: a tab each, which already says what is on.
 * Left and right switch, down goes to the choices. "Search online" opens [OnlinePanel] in its place.
 */
@Composable
private fun TrackPanel(ui: VodUi, modifier: Modifier) {
    val offText = stringResource(R.string.off)
    val inOthers = stringResource(R.string.in_other_versions)
    val notRight = stringResource(R.string.subs_not_right)
    val timing = stringResource(R.string.subs_timing)
    val search = stringResource(R.string.search_online)
    // The languages you did not ask for stay folded away until you open them.
    var allText by remember { mutableStateOf(false) }
    var allAudio by remember { mutableStateOf(false) }
    fun choices(all: List<TrackOption>, open: Boolean, onOpen: () -> Unit): List<PanelLine> {
        val shown = all.filter { open || !it.folded || it.selected }
        val hidden = all.size - shown.size
        return shown.map { o -> PanelLine(o.label, o.selected, o.detail, o.badges) { o.select(); ui.tracksOpen = false } } +
            (if (hidden > 0) listOf(PanelLine(Texts.get(R.string.more_languages, hidden), opens = true, act = onOpen)) else emptyList())
    }
    // A sound can be a track of this file or another version; which one is the player's business.
    val sounds = ui.audio + ui.otherAudio
    val lines: Map<TrackTab, List<PanelLine>> = buildMap {
        // What you hear is always there, also when there is no other: then it only tells.
        if (sounds.isNotEmpty()) put(TrackTab.Audio, choices(sounds, allAudio) { allAudio = true })
        val text = buildList {
            addAll(choices(ui.text, allText) { allText = true })
            // The way back to the file that has subtitles of its own; subtitles another version has (it switches).
            ui.useRegular?.let { o -> add(PanelLine(o.label) { o.select(); ui.tracksOpen = false }) }
            if (ui.otherSubs.isNotEmpty()) { add(PanelLine(inOthers, section = true)); addAll(choices(ui.otherSubs, true) {}) }
            val shifts = ui.shiftSubs != null && ui.onlineOn
            if (isNotEmpty() && (shifts || ui.searchOnline != null)) add(PanelLine(notRight, section = true))
            if (shifts) add(PanelLine(timing, timing = true))
            ui.searchOnline?.let { ask -> add(PanelLine(search, opens = true) { if (ui.onlineResults == null) ask(); ui.onlineOpen = true }) }
        }
        if (text.isNotEmpty()) put(TrackTab.Text, text)
        if (ui.versions.size > 1) put(TrackTab.Version, choices(ui.versions, true) {})
    }
    val tabs = lines.keys.toList()
    var picked by remember { mutableStateOf<TrackTab?>(null) }
    // Opens on the first real choice: the subtitles, else another sound, else another version.
    val tab = picked?.takeIf { it in lines } ?: when {
        TrackTab.Text in lines && (ui.text.isNotEmpty() || ui.useRegular != null || ui.otherSubs.isNotEmpty()) -> TrackTab.Text
        sounds.size > 1 -> TrackTab.Audio
        TrackTab.Version in lines -> TrackTab.Version
        TrackTab.Text in lines -> TrackTab.Text
        else -> tabs.firstOrNull()
    }
    LaunchedEffect(tab) { if (picked == null) picked = tab }
    fun value(t: TrackTab) = when (t) {
        TrackTab.Audio -> (sounds.firstOrNull { it.selected } ?: sounds.firstOrNull())?.label.orEmpty()
        TrackTab.Text -> ui.text.firstOrNull { it.selected }?.label ?: offText
        TrackTab.Version -> ui.versions.firstOrNull { it.selected }?.label.orEmpty()
    }
    // As high as its longest tab, so that nothing moves when another one opens.
    val height = 36 + nl.boschtv.tv.ui.PANEL_TABS.value.toInt() + 8 + (lines.values.maxOfOrNull { l -> l.sumOf { it.height } } ?: 0)
    val panel = modifier.floatingPanel(360.dp).heightIn(min = height.coerceAtMost(PANEL_MAX).dp).padding(horizontal = 14.dp, vertical = 18.dp)
    // Back from what OpenSubtitles has: on the line that opened it.
    var back by remember { mutableStateOf(false) }
    if (ui.onlineOpen) { OnlinePanel(ui, panel); LaunchedEffect(Unit) { back = true }; return }
    if (tab == null) return
    val rows = lines.getValue(tab)
    val focus = remember { TabFocus(TrackTab.entries.size) }
    val at = (if (back && tab == TrackTab.Text) rows.indexOfLast { it.opens } else rows.indexOfFirst { it.on }).coerceAtLeast(0)
    val lead = remember { FocusRequester() }
    LaunchedEffect(Unit) { delay(80); runCatching { lead.requestFocus() } }
    Column(panel, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (tabs.size > 1) PanelTabs(tabs.map { PanelTab(stringResource(it.title), value(it), it.icon) }, tabs.indexOf(tab), { runCatching { lead.requestFocus() } }, focus,
            onFocus = { i -> if (tabs[i] != tab) { back = false; picked = tabs[i] } })
        else PanelHeader(stringResource(tab.title))
        PanelLines(rows, at, lead, tab, { step -> (tabs.indexOf(tab) + step).let { if (it in tabs.indices) focus.go(it) } }, ui)
    }
}

/** The most a panel of the player can be high: the screen with its edges left free. */
private const val PANEL_MAX = 484

/**
 * The lines under the tabs. [lead]: on the one that is on ([at]); coming down from the tabs goes there when it
 * is in sight. Left and right go to the tab next to this one ([side]).
 */
@Composable
private fun PanelLines(rows: List<PanelLine>, at: Int, lead: FocusRequester, page: Any?, side: (Int) -> Unit, ui: VodUi) {
    val tickRoom = rows.any { it.on } && rows.any { it.badges.isNotEmpty() }
    val list = remember(page) { androidx.compose.foundation.lazy.LazyListState((at - 4).coerceAtLeast(0)) }
    LazyColumn(
        Modifier.fillMaxWidth().onKeyEvent { e ->
            val step = when (e.key) { Key.DirectionLeft -> -1; Key.DirectionRight -> 1; else -> 0 }
            if (step != 0 && e.type == KeyEventType.KeyDown) side(step)
            step != 0
        }.focusProperties { enter = { if (list.layoutInfo.visibleItemsInfo.any { it.index == at }) lead else FocusRequester.Default } }.focusGroup(),
        state = list, verticalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        items(rows.size) { i ->
            val o = rows[i]
            when {
                o.section -> nl.boschtv.tv.ui.PanelSection(o.text)
                o.timing -> ui.shiftSubs?.let { TimingRow(o.text, ui.subOffset, it) }
                else -> ChoiceRow(o.text, o.on, o.act, if (i == at) Modifier.focusRequester(lead) else Modifier, detail = o.detail, badges = o.badges, opens = o.opens, tickRoom = tickRoom)
            }
        }
    }
}

/** What OpenSubtitles has for this film or episode, the best match first: a pill per language, each with how many there are. */
@Composable
private fun OnlinePanel(ui: VodUi, panel: Modifier) {
    val results = ui.onlineResults.orEmpty()
    val lead = remember { FocusRequester() }
    val focus = remember(results.size) { TabFocus(results.size) }
    val none = stringResource(R.string.online_none_found)
    val files = results.getOrNull(ui.onlineTab)?.files.orEmpty()
    val rows = when {
        ui.onlineSearching -> listOf(PanelLine(stringResource(R.string.searching_online)))
        files.isEmpty() -> listOf(PanelLine(none))
        else -> files.map { o -> PanelLine(o.label, false, o.detail, o.badges) { o.select(); ui.tracksOpen = false } }
    }
    val pills = !ui.onlineSearching && results.size > 1 && results.any { it.files.isNotEmpty() }
    // The remote is on "Searching…", and then on the best match.
    LaunchedEffect(ui.onlineSearching) { for (n in 1..16) { delay(80); if (runCatching { lead.requestFocus(androidx.compose.ui.focus.FocusDirection.Enter) }.getOrDefault(false)) break } }
    Column(panel) {
        PanelHeader(stringResource(R.string.subs_online), stringResource(R.string.opensubtitles))
        if (pills) FlowRow(Modifier.padding(start = 2.dp, top = 6.dp, bottom = 8.dp).focusProperties { enter = { focus.enter(ui.onlineTab) } }.focusGroup(),
            horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            results.forEachIndexed { i, tab ->
                val on = i == ui.onlineTab
                Pill("${tab.language} · ${tab.files.size}", { ui.onlineTab = i }, Modifier.focusRequester(focus.requesters[i]).onFocusChanged { if (it.isFocused) ui.onlineTab = i },
                    selected = on, height = 28.dp)
            }
        }
        PanelLines(rows, 0, lead, ui.onlineTab, { step -> if (pills && ui.onlineTab + step in results.indices) focus.go(ui.onlineTab + step) }, ui)
    }
}

/** How fast it plays: normal, or one of the quicker speeds, next to each other. Opens on the one that is set. */
@Composable
private fun SpeedPanel(ui: VodUi, onPick: (Float) -> Unit, modifier: Modifier) {
    val focus = remember { TabFocus(Playback.SPEEDS.size) }
    val at = Playback.SPEEDS.indexOfFirst { it == ui.speed }.coerceAtLeast(0)
    LaunchedEffect(Unit) { delay(80); focus.go(at) }
    Column(modifier.floatingPanel(360.dp).padding(horizontal = 14.dp, vertical = 18.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        PanelHeader(stringResource(R.string.speed))
        PanelTabs(Playback.SPEEDS.map { s -> PanelTab(null, if (s == 1f) stringResource(R.string.speed_normal) else Playback.speedLabel(s)) }, at,
            { i -> onPick(Playback.SPEEDS[i]); ui.speedOpen = false }, focus)
    }
}

/** "Timing  ‹ +0.3 s ›": left makes the lines come earlier, right later; OK does nothing. */
@Composable
private fun TimingRow(text: String, offsetMs: Long, shift: (Int) -> Unit) {
    val tenths = kotlin.math.abs(offsetMs) / 100
    val value = (if (offsetMs > 0) "+" else if (offsetMs < 0) "−" else "") + "${tenths / 10}.${tenths % 10} s"
    ChoiceRow(text, false, {}, Modifier.onPreviewKeyEvent { e ->
        if (e.type != KeyEventType.KeyDown) return@onPreviewKeyEvent false
        when (e.key) {
            Key.DirectionLeft -> { shift(-1); true }
            Key.DirectionRight -> { shift(1); true }
            else -> false
        }
    }, value = value, steps = true)
}

/**
 * The one button that lies over the picture: "Skip intro", "Skip recap", "Next episode". Small, and as
 * wide as its words: it does not change while it is up. Dark glass with a thin outline while the control bar has the remote, white once
 * it has it itself. A countdown ([seconds] until the next episode starts) fills it from the left and
 * shows its number where the arrow otherwise is.
 */
@Composable
private fun OverPicture(text: String, seconds: Int?, onClick: () -> Unit, modifier: Modifier = Modifier) {
    var focused by remember { mutableStateOf(false) }
    val shape = androidx.compose.foundation.shape.RoundedCornerShape(10.dp)
    val filled by androidx.compose.animation.core.animateFloatAsState(
        if (seconds == null) 0f else (1f - seconds * 1000f / AUTO_NEXT_MS).coerceIn(0f, 1f),
        androidx.compose.animation.core.tween(1000, easing = androidx.compose.animation.core.LinearEasing), label = "countdown")
    androidx.tv.material3.Surface(
        onClick = onClick,
        modifier = modifier.height(34.dp).onFocusChanged { focused = it.isFocused },
        shape = androidx.tv.material3.ClickableSurfaceDefaults.shape(shape),
        scale = androidx.tv.material3.ClickableSurfaceDefaults.scale(focusedScale = 1.04f),
        colors = androidx.tv.material3.ClickableSurfaceDefaults.colors(
            containerColor = Color(0xD90A0D22), focusedContainerColor = Ink.Text, pressedContainerColor = Ink.Text,
            contentColor = Ink.Text, focusedContentColor = Ink.Bg,
        ),
        border = androidx.tv.material3.ClickableSurfaceDefaults.border(
            border = androidx.tv.material3.Border(androidx.compose.foundation.BorderStroke(1.dp, Color(0x73FFFFFF)), shape = shape),
            focusedBorder = androidx.tv.material3.Border.None,
        ),
    ) {
        Box(Modifier.height(34.dp)) {
            if (seconds != null) Box(Modifier.matchParentSize()) {
                Box(Modifier.fillMaxHeight().fillMaxWidth(filled).background(if (focused) Ink.Accent.copy(alpha = 0.28f) else Color(0x33FFFFFF)))
            }
            Row(Modifier.height(34.dp).padding(start = 14.dp, end = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(text, style = MaterialTheme.typography.labelLarge.copy(fontWeight = androidx.compose.ui.text.font.FontWeight.Bold), maxLines = 1)
                // The same slot for the arrow and for the countdown's number, so the button never changes width.
                Box(Modifier.padding(start = 8.dp).width(22.dp), contentAlignment = Alignment.Center) {
                    if (seconds != null) Text("$seconds", style = MaterialTheme.typography.labelLarge, maxLines = 1)
                    else androidx.tv.material3.Icon(Sym.SkipNext.vector(), contentDescription = null, modifier = Modifier.size(18.dp))
                }
            }
        }
    }
}

/**
 * The next episode, the way the big streaming apps show it near the end: its still, "Next episode" and
 * which one it is. A countdown ([seconds] until it starts) runs along the bottom of the picture. Dark glass
 * while the control bar has the remote, white once it has it itself.
 */
@Composable
private fun NextCard(next: EpisodeEntity, image: String?, seriesImage: String?, seconds: Int?, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val shape = androidx.compose.foundation.shape.RoundedCornerShape(12.dp)
    val filled by androidx.compose.animation.core.animateFloatAsState(
        if (seconds == null) 0f else (1f - seconds * 1000f / AUTO_NEXT_MS).coerceIn(0f, 1f),
        androidx.compose.animation.core.tween(1000, easing = androidx.compose.animation.core.LinearEasing), label = "countdown")
    androidx.tv.material3.Surface(
        onClick = onClick,
        modifier = modifier.width(300.dp),
        shape = androidx.tv.material3.ClickableSurfaceDefaults.shape(shape),
        scale = androidx.tv.material3.ClickableSurfaceDefaults.scale(focusedScale = 1.04f),
        colors = androidx.tv.material3.ClickableSurfaceDefaults.colors(
            containerColor = Color(0xD90A0D22), focusedContainerColor = Ink.Text, pressedContainerColor = Ink.Text,
            contentColor = Ink.Text, focusedContentColor = Ink.Bg,
        ),
        border = androidx.tv.material3.ClickableSurfaceDefaults.border(
            border = androidx.tv.material3.Border(androidx.compose.foundation.BorderStroke(1.dp, Color(0x73FFFFFF)), shape = shape),
            focusedBorder = androidx.tv.material3.Border(androidx.compose.foundation.BorderStroke(3.dp, Ink.Text), shape = shape),
        ),
    ) {
        Column {
            Box(Modifier.fillMaxWidth().height(169.dp)) {
                // As sharp as the card is wide on a 4K screen; w300 looked soft.
                nl.boschtv.tv.ui.Art(image?.ifBlank { null } ?: seriesImage, next.name, Modifier.fillMaxSize(), size = "w780", instead = seriesImage)
                if (seconds != null) Box(Modifier.align(Alignment.BottomStart).fillMaxWidth().height(4.dp).background(Color(0x59FFFFFF))) {
                    Box(Modifier.fillMaxHeight().fillMaxWidth(filled).background(Ink.Accent))
                }
            }
            Column(Modifier.padding(horizontal = 14.dp, vertical = 10.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(stringResource(R.string.next_episode), style = MaterialTheme.typography.labelLarge.copy(fontWeight = androidx.compose.ui.text.font.FontWeight.Bold),
                        maxLines = 1, modifier = Modifier.weight(1f))
                    if (seconds != null) Text("$seconds", style = MaterialTheme.typography.labelLarge, maxLines = 1)
                }
                Text(stringResource(R.string.episode_line, next.season, next.number, next.name), style = MaterialTheme.typography.bodySmall,
                    maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 2.dp))
            }
        }
    }
}

/** "Are you still watching?": the picture dimmed, the next episode waiting for a yes. */
@Composable
private fun StillWatching(ui: VodUi, onContinue: () -> Unit, onStop: () -> Unit) {
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { delay(120); runCatching { focus.requestFocus() } }
    Box(Modifier.fillMaxSize().background(Color(0xD9000000)), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(stringResource(R.string.still_watching), style = MaterialTheme.typography.displayMedium, color = Ink.Text)
            Text(listOfNotNull(ui.title, ui.next?.let { stringResource(R.string.episode_line, it.season, it.number, it.name) }).joinToString("  ·  "),
                style = MaterialTheme.typography.titleLarge, color = Ink.Soft, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Row(Modifier.padding(top = 18.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                MainButton(stringResource(R.string.keep_watching), onContinue, Modifier.focusRequester(focus), icon = Sym.PlayArrow)
                MainButton(stringResource(R.string.stop_watching), onStop, primary = false)
            }
        }
    }
}

/**
 * In front of a stopped film or channel, with the look of "Still watching?": another device has the one stream
 * the subscription allows. Either the question whether to watch here instead, or what became of the stream.
 */
@OptIn(androidx.compose.ui.ExperimentalComposeUiApi::class)
@Composable
fun WatchingElsewhere(window: ElsewhereWindow, title: String, onHere: () -> Unit, onStop: () -> Unit) {
    val focus = remember { FocusRequester() }
    val ask = window.kind == ElsewhereWindow.Kind.ASK
    LaunchedEffect(window.kind) { delay(120); runCatching { focus.requestFocus() } }
    Box(Modifier.fillMaxSize().background(Color(0xD9000000)).focusProperties { exit = { FocusRequester.Cancel } }.focusGroup(), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(stringResource(if (ask) R.string.elsewhere_watching else R.string.elsewhere_now, window.name), style = MaterialTheme.typography.displayMedium, color = Ink.Text)
            Text(if (ask) stringResource(R.string.elsewhere_here) else title,
                style = MaterialTheme.typography.titleLarge, color = Ink.Soft, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Row(Modifier.padding(top = 18.dp).alpha(if (window.busy) 0.5f else 1f), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                MainButton(stringResource(if (ask) R.string.devices_yes else R.string.elsewhere_here_again), onHere, Modifier.focusRequester(focus), icon = Sym.PlayArrow)
                MainButton(stringResource(if (ask) R.string.devices_not_now else R.string.stop_watching), onStop, primary = false)
            }
        }
    }
}

/** Loading indicator: a comet. A bright head with a tail that fades out behind it, going round. */
@Composable
fun Spinner(modifier: Modifier = Modifier) {
    val t = androidx.compose.animation.core.rememberInfiniteTransition(label = "spin")
    val angle by t.animateFloat(0f, 360f, androidx.compose.animation.core.infiniteRepeatable(
        androidx.compose.animation.core.tween(1100, easing = androidx.compose.animation.core.LinearEasing)), label = "angle")
    // The tail grows and shrinks as it goes, which reads as effort rather than as a clock hand.
    val tail by t.animateFloat(110f, 280f, androidx.compose.animation.core.infiniteRepeatable(
        androidx.compose.animation.core.tween(1400, easing = androidx.compose.animation.core.FastOutSlowInEasing), androidx.compose.animation.core.RepeatMode.Reverse), label = "tail")
    androidx.compose.foundation.Canvas(modifier.size(46.dp)) {
        val width = 3.5.dp.toPx()
        val inset = width / 2
        val box = androidx.compose.ui.geometry.Size(size.width - width, size.height - width)
        val fade = Brush.sweepGradient(0f to Color.Transparent, tail / 360f * 0.6f to Ink.Accent, tail / 360f to Ink.Text, 1f to Color.Transparent)
        rotate(angle) {
            drawArc(fade, 0f, tail, useCenter = false, topLeft = androidx.compose.ui.geometry.Offset(inset, inset), size = box,
                style = androidx.compose.ui.graphics.drawscope.Stroke(width = width, cap = androidx.compose.ui.graphics.StrokeCap.Round))
        }
    }
}
