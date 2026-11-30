package nl.boschtv.tv.ui

import android.content.Context
import android.graphics.Bitmap
import android.view.TextureView
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import androidx.media3.common.C
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.extractor.ts.DefaultTsPayloadReaderFactory
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.delay
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import nl.boschtv.tv.data.Watching
import nl.boschtv.tv.data.LiveChannels
import nl.boschtv.tv.data.db.ChannelEntity
import nl.boschtv.tv.data.xtream.USER_AGENT
import nl.boschtv.tv.player.Playback
import java.io.File
import java.security.MessageDigest

/** A small muted preview needs seconds of buffering, not live TV's pause/rewind buffer. */
private fun livePreviewPlayer(context: Context): ExoPlayer {
    val http = DefaultHttpDataSource.Factory().setUserAgent(USER_AGENT)
        .setAllowCrossProtocolRedirects(true).setConnectTimeoutMs(6_000).setReadTimeoutMs(8_000)
    val extractors = DefaultExtractorsFactory().setTsExtractorFlags(
        DefaultTsPayloadReaderFactory.FLAG_ALLOW_NON_IDR_KEYFRAMES or DefaultTsPayloadReaderFactory.FLAG_DETECT_ACCESS_UNITS)
    val sources = DefaultMediaSourceFactory(DefaultDataSource.Factory(context, http), extractors)
        .setLoadErrorHandlingPolicy(DefaultLoadErrorHandlingPolicy(1))
    val tracks = DefaultTrackSelector(context).apply {
        parameters = buildUponParameters()
            .setTrackTypeDisabled(C.TRACK_TYPE_AUDIO, true)
            .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
            .setForceLowestBitrate(true) // adaptive feeds choose SD/720 before their HD representation
            .setMaxVideoSize(1920, 1080) // fixed HD is fine; fixed 4K/8K must never defeat this cap
            .setExceedVideoConstraintsIfNecessary(false)
            .build()
    }
    return ExoPlayer.Builder(context, DefaultRenderersFactory(context).setEnableDecoderFallback(true))
        .setMediaSourceFactory(sources).setTrackSelector(tracks)
        .setLoadControl(DefaultLoadControl.Builder().setBufferDurationsMs(1_500, 6_000, 500, 1_000)
            .setTargetBufferBytes(6 * 1024 * 1024).build())
        .build().apply { volume = 0f; setAudioAttributes(audioAttributes, false) }
}

private val previewUhd = Regex("(?i)\\b(?:[4-9]k|[1-9]\\d+k|uhd)\\b")
private val previewFhd = Regex("(?i)\\b(?:fhd|full\\s*hd)\\b")
private val previewHd = Regex("(?i)\\bhd\\b")
private val previewSd = Regex("(?i)\\bsd\\b")
private val previewFrameRate = Regex("(?i)\\b(\\d{2,3})\\s*(?:fps|hz)\\b")
private val previewHevc = Regex("(?i)\\b(?:hevc|h[ .]?265)\\b")

private fun previewRank(channel: ChannelEntity): Int = when {
    previewUhd.containsMatchIn(channel.name) -> 4
    previewFhd.containsMatchIn(channel.name) -> 2
    previewHd.containsMatchIn(channel.name) -> 1
    previewSd.containsMatchIn(channel.name) -> 0
    else -> 3
}

private fun previewFpsRank(channel: ChannelEntity): Int {
    val fps = previewFrameRate.find(channel.name)?.groupValues?.get(1)?.toIntOrNull()
    return when { fps == null -> 1; fps <= 30 -> 0; else -> 2 }
}

private fun previewFeedIndex(channels: List<ChannelEntity>): Map<Long, ChannelEntity?> {
    val order = compareBy<ChannelEntity> { previewRank(it) }
        .thenBy { previewFpsRank(it) }.thenBy { if (previewHevc.containsMatchIn(it.name)) 1 else 0 }.thenBy { it.sort }
    return buildMap {
        for (copies in LiveChannels.bundles(channels)) {
            val feed = copies.filter { previewRank(it) < 4 }.minWithOrNull(order)
            for (copy in copies) put(copy.id, feed)
        }
    }
}

/** Programme-specific frames captured from the one focused preview; never opens another stream. */
object LivePreviewFrames {
    val images = mutableStateMapOf<String, String>()

    private fun file(context: Context, key: String): File {
        val name = MessageDigest.getInstance("SHA-256").digest(key.toByteArray())
            .joinToString("") { "%02x".format(it) }
        return File(File(context.cacheDir, "live-preview-frames"), "$name.jpg")
    }

    fun cached(context: Context, key: String): String? = images[key]
        ?.takeIf { File(it).isFile }
        ?: file(context, key).takeIf { it.isFile }?.absolutePath

    internal suspend fun save(context: Context, key: String, bitmap: Bitmap) {
        val path = try { withContext(Dispatchers.IO) {
            val target = file(context, key)
            val temporary = File(target.parentFile, "${target.name}.tmp")
            try {
                target.parentFile?.mkdirs()
                val written = temporary.outputStream().use { bitmap.compress(Bitmap.CompressFormat.JPEG, 80, it) }
                if (!written || !temporary.renameTo(target)) return@withContext null
                target.parentFile?.listFiles { f -> f.extension == "jpg" }
                    ?.sortedByDescending { it.lastModified() }?.drop(40)?.forEach { it.delete() }
                target.absolutePath
            } catch (_: Exception) {
                null
            } finally {
                temporary.delete()
            }
        } } finally { bitmap.recycle() }
        // save is called from a Compose effect on Main; only file work runs on IO.
        if (path != null) {
            images[key] = path
            images.filterValues { !File(it).isFile }.keys.forEach(images::remove)
        }
    }
}

/** One muted preview, only while Home is in front. Leaving Home closes its provider connection. */
@Composable
fun LiveChannelPreview(channel: ChannelEntity?, enabled: Boolean, modifier: Modifier = Modifier, artworkKey: String? = null) {
    val c = rememberContainer()
    val ctx = LocalContext.current
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val catalogVersion by c.sync.version.collectAsState()
    var feedIndex by remember(c, catalogVersion) { mutableStateOf<Map<Long, ChannelEntity?>?>(null) }
    var current by remember { mutableStateOf<ExoPlayer?>(null) }
    var showing by remember { mutableStateOf(false) }
    var texture by remember { mutableStateOf<TextureView?>(null) }
    fun release() {
        val previous = current
        current = null
        showing = false
        previous?.release()
    }
    // ON_PAUSE precedes the full-screen player's ON_START. Do this synchronously rather than
    // waiting for a compositional update, because most IPTV accounts allow a single connection.
    LifecycleEventEffect(Lifecycle.Event.ON_PAUSE) { release() }
    DisposableEffect(Unit) { onDispose { release() } }

    LaunchedEffect(channel?.id, enabled, c, lifecycle, catalogVersion) {
        release()
        if (!enabled || channel == null) return@LaunchedEffect
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            delay(1_000)
            val source = c.prefs.source()
            val extension = c.prefs.liveExt()
            if (feedIndex == null) feedIndex = withContext(Dispatchers.IO) {
                // Resolve through the full bundle map: conflicting region/guide IDs must not be
                // joined just because a cheaper feed has the same visible station name.
                // Build once per catalogue version, rather than normalizing thousands of station
                // names and allocating regexes every time focus moves to another tile.
                previewFeedIndex(c.db.channels().all())
            }
            val feed = if (feedIndex?.containsKey(channel.id) == true) feedIndex?.get(channel.id)
                else channel.takeIf { previewRank(it) < 4 }
            if (feed == null) return@repeatOnLifecycle // only UHD exists: keep artwork
            if (Watching.active || !lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) return@repeatOnLifecycle
            val preview = livePreviewPlayer(ctx)
            current = preview
            val listener = object : Player.Listener {
                override fun onRenderedFirstFrame() { if (current === preview) showing = true }
                override fun onPlayerError(error: PlaybackException) {
                    // Keep the channel artwork when previewing fails. Full playback has its own retries.
                    if (current === preview) release()
                }
            }
            preview.addListener(listener)
            try {
                preview.setMediaItem(Playback.item(source.live(feed.id, extension)))
                preview.prepare()
                preview.playWhenReady = true
                delay(12_000)
                if (current === preview && !showing) release()
                awaitCancellation()
            } finally {
                if (current === preview) release()
            }
        }
    }

    LaunchedEffect(showing, artworkKey, current) {
        val key = artworkKey ?: return@LaunchedEffect
        val preview = current ?: return@LaunchedEffect
        if (!showing || LivePreviewFrames.cached(ctx, key) != null) return@LaunchedEffect
        // The first decoded frame can be a fade or a transition. Give the existing preview a moment.
        delay(1_000)
        if (current !== preview || !showing || !preview.isPlaying) return@LaunchedEffect
        val bitmap = runCatching { texture?.takeIf { it.isAvailable }?.getBitmap(640, 360) }.getOrNull()
            ?: return@LaunchedEffect
        LivePreviewFrames.save(ctx.applicationContext, key, bitmap)
    }

    val player = current ?: return
    val alpha by animateFloatAsState(if (showing) 1f else 0f, tween(300), label = "livePreview")
    // TextureView stays within the hero/card bounds and supports Compose's fade and gradients.
    key(player) {
        AndroidView(
            factory = { context -> TextureView(context).also { texture = it; player.setVideoTextureView(it) } },
            modifier = modifier.graphicsLayer { this.alpha = alpha }.clipToBounds(),
        )
    }
}
