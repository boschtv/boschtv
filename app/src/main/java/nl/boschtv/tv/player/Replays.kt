package nl.boschtv.tv.player

import android.content.Context
import android.content.Intent
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import nl.boschtv.tv.App
import nl.boschtv.tv.AppContainer
import nl.boschtv.tv.R
import nl.boschtv.tv.data.LiveChannel
import nl.boschtv.tv.data.sport.LiveSport
import nl.boschtv.tv.data.sport.MatchAlerts
import nl.boschtv.tv.ui.Texts

/**
 * A goal or card played again from a notification, wherever you are: it is fetched while you stay on your
 * screen (a small card says so), then plays full screen in [ClipActivity]; Back there is back where you were.
 * The live player plays its replays itself, over the channel.
 */
object Replays {
    /** What is being fetched (or that it could not be), for the card on screen. */
    data class Fetching(val label: String, val failed: Boolean = false, val id: Long = System.nanoTime())

    private val _state = MutableStateFlow<Fetching?>(null)
    val state: StateFlow<Fetching?> = _state

    /**
     * What gives up the stream while a replay downloads, set by the screen in front: the line may allow one
     * stream, and the box has one video decoder. [hold] stops the screen's own stream, [release] starts it
     * again (nothing came), [forget] leaves it stopped for the screen to pick up when it is back (the replay
     * plays in front of it).
     */
    interface Holder { fun hold(); fun release(); fun forget() }
    var holder: Holder? = null

    private var job: Job? = null

    /** What a notification points at, found again on today's scoreboard. */
    sealed interface Found {
        data class Moment(val mm: LiveSport.MatchMoment) : Found
        /** The guide names only the match's league: which channel shows it is not known. */
        data class Unsure(val title: String) : Found
        data object Gone : Found
    }

    /** The goal or card [moment] ([MatchAlerts.momentKey]) of match [event], and the channel to fetch it from. */
    suspend fun find(c: AppContainer, event: String, moment: String, channel: LiveChannel?): Found {
        val m = runCatching { c.sport.today() }.getOrNull()?.firstOrNull { it.event.id == event } ?: return Found.Gone
        val parts = moment.split('|')
        val kind = parts.getOrNull(0).orEmpty()
        val minute = parts.getOrNull(1).orEmpty()
        val player = parts.getOrNull(2).orEmpty()
        val ofKind = m.event.moments.filter { it.kind.name == kind }
        // The same goal, also when ESPN has since changed its minute ("45'" to "45'+2'") or written the name
        // in full; one ESPN had not named yet: the latest of its kind.
        val mo = ofKind.firstOrNull { MatchAlerts.momentKey(it) == moment }
            ?: ofKind.firstOrNull { player.isNotBlank() && (it.player == player || it.player.endsWith(player.substringAfterLast(' '))) }
            ?: ofKind.firstOrNull { minute.isNotBlank() && it.minute.substringBefore('\'') == minute.substringBefore('\'') }
            ?: ofKind.lastOrNull()?.takeIf { player.isBlank() || ofKind.size == 1 } ?: return Found.Gone
        // Only from a channel known to show the match: from a guess it could be another match.
        val sure = m.versions.filter { !it.guess && it.channel.archive }
        if (sure.isEmpty()) return Found.Unsure(m.event.title)
        val ch = channel?.takeIf { c0 -> sure.any { it.channel.family == c0.family } } ?: sure.first().channel
        return Found.Moment(LiveSport.MatchMoment(m, mo, ch))
    }

    /** "⚽ 23' Bakker · Heracles 1–0 Ajax". */
    fun label(mm: LiveSport.MatchMoment): String {
        val e = mm.match.event
        return "${nl.boschtv.tv.ui.momentText(mm.moment)} · ${e.home?.shortName.orEmpty()} ${e.home?.score ?: 0}–${e.away?.score ?: 0} ${e.away?.shortName.orEmpty()}"
    }

    /** Fetches the moment and plays it full screen; meanwhile you stay where you are. */
    fun start(ctx: Context, event: String, moment: String, channel: LiveChannel?) {
        val app = ctx.applicationContext as App
        val c = app.container
        job?.cancel()
        job = c.scope.launch(Dispatchers.Main) {
            _state.value = Fetching(Texts.get(R.string.clip_fetching, ""))
            val mm = when (val f = find(c, event, moment, channel)) {
                is Found.Moment -> f.mm
                is Found.Unsure -> return@launch fail(Texts.get(R.string.no_clip_unsure))
                Found.Gone -> return@launch fail(Texts.get(R.string.no_clip))
            }
            val label = label(mm)
            _state.value = Fetching(label)
            val at = runCatching { c.sport.timeOf(mm) }.getOrNull() ?: return@launch fail(Texts.get(R.string.no_clip))
            // A goal just scored is not in catch-up yet (the TV shows it later than it fell): wait for it.
            val wait = c.liveSession.clipReadyAt(at) - System.currentTimeMillis()
            if (wait in 1..(4 * 60_000L)) delay(wait)
            val sources = c.liveSession.clipSources(at, mm.channel)
            if (sources.isEmpty()) return@launch fail(Texts.get(R.string.no_clip))
            // The screen's own stream stops for the few seconds of the download: one stream on the line, one
            // video decoder in the box (the replay then gets the hardware one).
            val h = holder
            h?.hold()
            val file = java.io.File(app.cacheDir, "clip-${System.nanoTime()}.ts")
            val ok = try {
                withContext(Dispatchers.IO) {
                    ClipTries().first(sources) { src ->
                        runCatching { ClipFetch.fetch(c.http, src.url, src.from, src.to, file) }
                            .onFailure { android.util.Log.w("BoschTV", "replay: fetch failed: ${it.javaClass.simpleName}") }.getOrDefault(false)
                    }
                }
            } catch (e: kotlinx.coroutines.CancellationException) {
                // Back while it downloaded: the screen's stream comes back.
                file.delete(); h?.release(); throw e
            }
            if (!ok) { file.delete(); h?.release(); return@launch fail(Texts.get(R.string.no_clip)) }
            h?.forget()
            _state.value = null
            ctx.startActivity(Intent(ctx, ClipActivity::class.java).putExtra(ClipActivity.FILE, file.path).putExtra(ClipActivity.LABEL, label)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK.takeIf { ctx !is android.app.Activity } ?: 0))
        }
    }

    /** Back while it fetches: never mind. */
    fun cancel() {
        job?.cancel(); job = null
        _state.value = null
    }

    private suspend fun fail(text: String) {
        val f = Fetching(text, failed = true)
        _state.value = f
        delay(6_000)
        if (_state.value === f) _state.value = null
    }
}
