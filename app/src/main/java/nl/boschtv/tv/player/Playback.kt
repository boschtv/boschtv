package nl.boschtv.tv.player

import android.content.Context
import android.content.Intent
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.ForwardingAudioSink
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.extractor.ts.DefaultTsPayloadReaderFactory
import nl.boschtv.tv.data.xtream.USER_AGENT

object Playback {
    const val KEY = "key"
    const val EPISODE = "episode"
    const val STREAM = "stream"
    const val CONTAINER = "container"
    const val RESTART = "restart"
    const val LISTING = "listing"
    const val CHANNEL = "channel"
    const val REPLAY_START = "replayStart"
    /** Open on a panel: "guide" or "channels". */
    const val PANEL = "panel"
    /** A goal or card to see again on opening: the match ([EVENT], ESPN's id) and the moment ([MOMENT], see MatchAlerts.momentKey). */
    const val EVENT = "event"
    const val MOMENT = "moment"

    /**
     * Seasons whose episodes arrived too slowly: the listing the player fell back on and until when
     * ("title key:season" to series id and a moment on the device's running clock). The next episode
     * starts there straight away; after that moment, or when the app closes, the best copy is tried again.
     */
    val lighter = java.util.concurrent.ConcurrentHashMap<String, Pair<Long, Long>>()

    /**
     * The listing chosen per series (a sharper one, "4K"), remembered on this TV: every episode of the
     * series plays from it, whether started from its page, an episode, Continue watching or the next-episode
     * button, until the regular one is chosen again (on the series page or in the player).
     */
    /** What this TV shows: a 4K version only on a 4K screen, Dolby Vision only where it can be shown as such. */
    object Screen {
        @Volatile private var uhd: Boolean? = null
        @Volatile private var dv: Boolean? = null

        @Suppress("DEPRECATION")
        private fun display(ctx: Context) = (ctx.getSystemService(Context.WINDOW_SERVICE) as android.view.WindowManager).defaultDisplay

        fun is4k(ctx: Context): Boolean = uhd ?: runCatching {
            display(ctx).supportedModes.maxOf { maxOf(it.physicalWidth, it.physicalHeight) } >= 3000
        }.getOrDefault(false).also { uhd = it }

        fun dolbyVision(ctx: Context): Boolean = dv ?: runCatching {
            @Suppress("DEPRECATION")
            val screen = display(ctx).hdrCapabilities?.supportedHdrTypes?.contains(android.view.Display.HdrCapabilities.HDR_TYPE_DOLBY_VISION) == true
            val decoder = android.media.MediaCodecList(android.media.MediaCodecList.REGULAR_CODECS).codecInfos
                .any { !it.isEncoder && it.supportedTypes.any { t -> t.equals(MimeTypes.VIDEO_DOLBY_VISION, ignoreCase = true) } }
            screen && decoder
        }.getOrDefault(false).also { dv = it }

        fun shows(ctx: Context, quality: String): Boolean = when (quality) {
            "4K" -> is4k(ctx)
            "Dolby Vision" -> is4k(ctx) && dolbyVision(ctx)
            else -> false
        }
    }

    /**
     * The sharpest version of [t] this TV shows that has the same language and subtitles as the regular one
     * (see [nl.boschtv.tv.data.Catalog.sharper]); null: the regular one is the best there is.
     */
    fun sharpest(ctx: Context, catalog: nl.boschtv.tv.data.Catalog, t: nl.boschtv.tv.data.db.TitleEntity): nl.boschtv.tv.data.Version? =
        catalog.sharper(t).firstOrNull { Screen.shows(ctx, it.label) }

    /**
     * The version [t] starts on: the one chosen for it, else the sharpest this TV shows (in the same language,
     * with the same subtitles); null plays the regular one. Choosing the regular one sticks, as does a sharper
     * version that turned out to lack the subtitles.
     */
    fun startVersion(ctx: Context, catalog: nl.boschtv.tv.data.Catalog, t: nl.boschtv.tv.data.db.TitleEntity): Long? {
        val all = catalog.allVersions(t)
        return when (val chosen = Quality.of(ctx, t.key)) {
            Quality.REGULAR -> null
            null -> sharpest(ctx, catalog, t)?.streamId
            else -> chosen.takeIf { id -> all.drop(1).any { it.streamId == id } } ?: sharpest(ctx, catalog, t)?.streamId
        }
    }

    object Quality {
        /** Stored when the regular version was chosen (or a sharper one lacked the subtitles): no sharper one by itself. */
        const val REGULAR = -1L

        private var prefs: android.content.SharedPreferences? = null
        private val _chosen = kotlinx.coroutines.flow.MutableStateFlow<Map<String, Long>>(emptyMap())
        val chosen: kotlinx.coroutines.flow.StateFlow<Map<String, Long>> get() = _chosen

        private fun load(ctx: Context): android.content.SharedPreferences = prefs ?: ctx.applicationContext
            .getSharedPreferences("quality", Context.MODE_PRIVATE).also { p ->
                prefs = p
                _chosen.value = p.all.mapNotNull { (k, v) -> (v as? Long)?.let { k to it } }.toMap()
            }

        fun of(ctx: Context, key: String): Long? { load(ctx); return _chosen.value[key] }

        /** [listing]: a version, [REGULAR] for the regular one, null to let the player pick the sharpest again. */
        fun choose(ctx: Context, key: String, listing: Long?) {
            val p = load(ctx)
            p.edit().apply { if (listing == null) remove(key) else putLong(key, listing) }.apply()
            _chosen.value = if (listing == null) _chosen.value - key else _chosen.value + (key to listing)
        }
    }

    /**
     * The subtitle languages a version's file turned out to have when it played ("nl,en"), so the panel of
     * another version can offer them. Keyed per film file or per series listing; at most [SEEN_KEEP] kept.
     */
    fun seenText(ctx: Context, key: String): Set<String> =
        seen(ctx).getString(key, null)?.split(',')?.filter { it.isNotBlank() }?.toSet() ?: emptySet()

    fun seenText(ctx: Context, key: String, langs: List<String>) {
        val p = seen(ctx)
        val value = langs.joinToString(",")
        if (p.getString(key, null) == value) return
        p.edit().putString(key, value).apply()
        if (p.all.size > SEEN_KEEP) p.edit().apply { p.all.keys.take(p.all.size - SEEN_KEEP).forEach(::remove) }.apply()
    }

    private const val SEEN_KEEP = 3000
    private fun seen(ctx: Context) = ctx.applicationContext.getSharedPreferences("seen_tracks", Context.MODE_PRIVATE)

    /** Plays a YouTube trailer full screen inside the app (see [TrailerActivity]). */
    fun trailer(ctx: Context, youtubeId: String, name: String? = null, image: String? = null) {
        ctx.startActivity(Intent(ctx, TrailerActivity::class.java).putExtra(TrailerActivity.VIDEO, youtubeId)
            .putExtra(TrailerActivity.NAME, name).putExtra(TrailerActivity.IMAGE, image))
        fade(ctx)
    }

    /** [listing]: a series played from another of its listings (a sharper one); without, the one chosen in [Quality]. */
    fun title(ctx: Context, key: String, episodeId: String? = null, streamId: Long? = null, container: String? = null, restart: Boolean = false, listing: Long? = null) {
        ctx.startActivity(Intent(ctx, PlayerActivity::class.java).apply {
            putExtra(KEY, key); putExtra(EPISODE, episodeId); putExtra(RESTART, restart)
            if (listing != null) putExtra(LISTING, listing)
            if (streamId != null) { putExtra(STREAM, streamId); putExtra(CONTAINER, container) }
        })
        fade(ctx)
    }

    fun live(ctx: Context, channelId: Long? = null, panel: String? = null) {
        ctx.startActivity(Intent(ctx, LiveActivity::class.java).apply { if (channelId != null) putExtra(CHANNEL, channelId); if (panel != null) putExtra(PANEL, panel) })
    }

    /** The live player on [channelId], playing a goal or card of a match again at once (from a notification). */
    fun liveMoment(ctx: Context, channelId: Long, event: String, moment: String) {
        ctx.startActivity(Intent(ctx, LiveActivity::class.java).apply { putExtra(CHANNEL, channelId); putExtra(EVENT, event); putExtra(MOMENT, moment) })
    }

    /** A programme that already aired, from the channel's archive ([start]: when it began). */
    fun liveReplay(ctx: Context, channelId: Long, start: Long) {
        ctx.startActivity(Intent(ctx, LiveActivity::class.java).apply { putExtra(CHANNEL, channelId); putExtra(REPLAY_START, start) })
    }

    /** A player fades in over the page it was started from, instead of the system's slide. */
    @Suppress("DEPRECATION")
    private fun fade(ctx: Context) {
        (ctx as? android.app.Activity)?.overridePendingTransition(android.R.anim.fade_in, android.R.anim.fade_out)
    }

    /**
     * The emulator's video "hardware": it says it runs four pictures at once, a second one stops both, and
     * after that no picture comes out of it until the Mac restarts. The emulator decodes in software instead.
     */
    val emulator: Boolean by lazy {
        android.media.MediaCodecList(android.media.MediaCodecList.REGULAR_CODECS).codecInfos.any { !it.isEncoder && "goldfish" in it.name }
    }

    /** The speeds a film or episode can play at. */
    val SPEEDS = listOf(1f, 1.25f, 1.5f, 1.75f, 2f)

    /** "1.5×", with the comma of the TV's language ("1,5×"). */
    fun speedLabel(speed: Float): String = java.text.DecimalFormat("0.##").format(speed) + "×"

    /**
     * [software]: a clip over the show, a second picture, which some boxes can only decode in software.
     * [sizes]: told how large each file is that it opens.
     * [incoming]: told what comes in of a channel, and keeps its clock running forward.
     * [sound]: lets the screen have the sound decoded in the app, for playing at another speed (see [SoundRoute]).
     */
    fun player(ctx: Context, live: Boolean, software: Boolean = emulator, sound: SoundRoute? = null, sizes: FileSizes? = null, incoming: LiveTracks? = null): ExoPlayer {
        val http = DefaultHttpDataSource.Factory()
            .setUserAgent(USER_AGENT)
            .setAllowCrossProtocolRedirects(true)
            .setConnectTimeoutMs(12_000)
            .setReadTimeoutMs(20_000)
            .setTransferListener(sizes)
        val extractors = DefaultExtractorsFactory()
            .setTsExtractorFlags(DefaultTsPayloadReaderFactory.FLAG_ALLOW_NON_IDR_KEYFRAMES or DefaultTsPayloadReaderFactory.FLAG_DETECT_ACCESS_UNITS)
            .setConstantBitrateSeekingEnabled(true)
        // A skip closes one connection and opens another. On a line that allows a single stream the provider
        // can refuse the new one for a moment because it still counts the old one. Retry quickly and for
        // longer than the default, instead of backing off for many seconds and then giving up. A channel has
        // its own ladder of attempts ([LiveSession]): there a few are enough, or a refused one is asked for
        // every second without end. One the provider refuses is asked again by that ladder only.
        val patient = object : androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy(if (live) 3 else 12) {
            override fun getRetryDelayMsFor(info: androidx.media3.exoplayer.upstream.LoadErrorHandlingPolicy.LoadErrorInfo): Long {
                if (live && refuses(info.exception)) return C.TIME_UNSET
                val base = super.getRetryDelayMsFor(info)
                return if (base == C.TIME_UNSET) base else minOf(base, 900L)
            }
        }
        val sources = DefaultMediaSourceFactory(DefaultDataSource.Factory(ctx, http), incoming?.watch(extractors) ?: extractors).setLoadErrorHandlingPolicy(patient)
        val tracks = DefaultTrackSelector(ctx).apply {
            parameters = buildUponParameters().apply {
                if (live) {
                    // A channel's own sound: the broadcast language first, never the audio description track.
                    setPreferredAudioLanguages(java.util.Locale.getDefault().language, "nl", "nld", "dut")
                    setPreferredAudioRoleFlags(C.ROLE_FLAG_MAIN)
                    // A stream offered in several qualities plays the sharpest one the TV can show, at once.
                    // Stepping up from a low start is what made channels look soft for their first minutes.
                    setForceHighestSupportedBitrate(true)
                } else {
                    // Original sound with Dutch subtitles: English when the file has it, otherwise the file's
                    // own default track (normally the original language). A Dutch dub is never preferred.
                    setPreferredAudioLanguages("en", "eng")
                }
                setPreferredTextLanguages("nl", "nld", "dut")
                setSelectUndeterminedTextLanguage(false)
            }.build()
        }
        val load = if (live) {
            // Start showing a zapped channel fast. Live TV cannot be loaded ahead, so the long upper limit only
            // counts while it is paused: the player keeps loading for a few minutes (within a fixed amount of
            // memory), which is what a pause on a channel without an archive plays on from.
            // Starting on a second and a half of picture keeps zapping quick; after a stall it waits for four,
            // so a shaky line does not stall again straight away.
            DefaultLoadControl.Builder().setBufferDurationsMs(8_000, 300_000, 1_500, 4_000).setTargetBufferBytes(72 * 1024 * 1024).build()
        } else {
            // A film or episode is one file: load up to three minutes ahead (within the player's usual memory
            // limit), so a slow moment at the provider is ridden out instead of stopping the picture.
            DefaultLoadControl.Builder().setBufferDurationsMs(30_000, 180_000, 1_500, 4_000).build()
        }
        // Dolby sound (AC-3, E-AC-3) and DTS usually go to the TV as they are, over HDMI. Bluetooth headphones
        // cannot take them, and a Chromecast has no decoder of its own for them, so without this the sound
        // stays silent. The FFmpeg decoder (media3-ffmpeg-decoder, found by the factory itself) turns them
        // into plain sound, and only when the box's own route cannot: HDMI passthrough still comes first.
        // Pictures keep to the box's own decoders: a film it cannot show moves to a lighter copy instead of
        // crawling along in software.
        val renderers = object : DefaultRenderersFactory(ctx) {
            override fun buildVideoRenderers(
                context: Context, extensionRendererMode: Int, mediaCodecSelector: androidx.media3.exoplayer.mediacodec.MediaCodecSelector,
                enableDecoderFallback: Boolean, eventHandler: android.os.Handler,
                eventListener: androidx.media3.exoplayer.video.VideoRendererEventListener, allowedVideoJoiningTimeMs: Long,
                out: ArrayList<androidx.media3.exoplayer.Renderer>,
            ) = super.buildVideoRenderers(context, EXTENSION_RENDERER_MODE_OFF, mediaCodecSelector, enableDecoderFallback,
                eventHandler, eventListener, allowedVideoJoiningTimeMs, out)

            override fun buildAudioSink(context: Context, enableFloatOutput: Boolean, enableAudioOutputPlaybackParameters: Boolean): AudioSink? =
                super.buildAudioSink(context, enableFloatOutput, enableAudioOutputPlaybackParameters)?.let { if (sound != null) RoutedSink(it, sound) else it }
        }.setEnableDecoderFallback(true)
            .setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON).apply {
            if (software) setMediaCodecSelector { mime, secure, tunneling ->
                androidx.media3.exoplayer.mediacodec.MediaCodecUtil.getDecoderInfos(mime, secure, tunneling).sortedBy { it.hardwareAccelerated }
            }
        }
        return ExoPlayer.Builder(ctx, renderers)
            .setMediaSourceFactory(sources)
            .setTrackSelector(tracks)
            .setLoadControl(load)
            .setSeekBackIncrementMs(10_000)
            .setSeekForwardIncrementMs(10_000)
            .build().apply {
                setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), true)
            }
    }

    /** [title] and [subtitle] are what the TV and a voice assistant show for what is playing. */
    fun item(url: String, title: String? = null, subtitle: String? = null): MediaItem {
        val b = MediaItem.Builder().setUri(url)
            // A live stream plays at its own speed. By default the player runs it 3% slower or faster to stay a
            // set distance behind live, which makes the sound waver and the picture judder on a TV.
            .setLiveConfiguration(MediaItem.LiveConfiguration.Builder().setMinPlaybackSpeed(1f).setMaxPlaybackSpeed(1f).build())
        if (!title.isNullOrBlank()) b.setMediaMetadata(androidx.media3.common.MediaMetadata.Builder().setTitle(title).setSubtitle(subtitle).build())
        if (url.substringBefore('?').endsWith(".m3u8")) b.setMimeType(MimeTypes.APPLICATION_M3U8)
        return b.build()
    }
}

/**
 * How a player's sound gets out. Dolby and DTS normally go to the TV as they are, and sound sent that way
 * only plays at its own speed: the picture would keep to it and nothing would go faster. With [decode] on,
 * the app decodes all sound itself, which can be played at any speed. A file that is already playing has to
 * be opened again for a change to count.
 */
class SoundRoute {
    @Volatile var decode = false
    /** The sound playing now goes to the TV as it is. */
    @Volatile var direct = false
    /** Sound the TV could have taken as it is was kept from it, because [decode] was on. */
    @Volatile var held = false
}

private class RoutedSink(sink: AudioSink, private val route: SoundRoute) : ForwardingAudioSink(sink) {
    override fun supportsFormat(format: Format): Boolean = getFormatSupport(format) != AudioSink.SINK_FORMAT_UNSUPPORTED

    override fun getFormatSupport(format: Format): Int {
        val support = super.getFormatSupport(format)
        if (!route.decode || support == AudioSink.SINK_FORMAT_UNSUPPORTED || format.sampleMimeType == MimeTypes.AUDIO_RAW) return support
        route.held = true
        return AudioSink.SINK_FORMAT_UNSUPPORTED
    }

    override fun configure(config: AudioSink.AudioSinkConfig) {
        route.direct = config.format.sampleMimeType != MimeTypes.AUDIO_RAW
        super.configure(config)
    }
}

fun clock(ms: Long): String {
    val s = (ms / 1000).coerceAtLeast(0)
    return if (s >= 3600) "%d:%02d:%02d".format(s / 3600, (s % 3600) / 60, s % 60) else "%d:%02d".format(s / 60, s % 60)
}

/** Counts this screen as watching from the moment it shows until it is left: see [nl.boschtv.tv.data.Watching]. */
fun androidx.activity.ComponentActivity.countAsWatching() {
    lifecycle.addObserver(object : androidx.lifecycle.DefaultLifecycleObserver {
        override fun onStart(owner: androidx.lifecycle.LifecycleOwner) = nl.boschtv.tv.data.Watching.started()
        override fun onStop(owner: androidx.lifecycle.LifecycleOwner) = nl.boschtv.tv.data.Watching.stopped()
    })
}

/**
 * Keeps the screen on only while something plays (or is loading to play). Paused, stopped or at the
 * end, the TV's own timer runs again, so its screensaver or ambient mode can start as in any other app.
 */
fun android.app.Activity.keepScreenOnWhilePlaying(player: androidx.media3.common.Player) {
    fun apply() {
        val on = player.playWhenReady && (player.playbackState == androidx.media3.common.Player.STATE_READY ||
            player.playbackState == androidx.media3.common.Player.STATE_BUFFERING)
        val flag = android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
        if (on) window.addFlags(flag) else window.clearFlags(flag)
    }
    player.addListener(object : androidx.media3.common.Player.Listener {
        override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) = apply()
        override fun onPlaybackStateChanged(playbackState: Int) = apply()
    })
    apply()
}
