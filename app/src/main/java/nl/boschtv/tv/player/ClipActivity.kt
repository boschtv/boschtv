package nl.boschtv.tv.player

import android.os.Bundle
import android.view.KeyEvent
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.PlayerView
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import kotlinx.coroutines.delay
import nl.boschtv.tv.R
import nl.boschtv.tv.ui.BoschTheme
import nl.boschtv.tv.ui.Ink

/**
 * A replay opened from a notification ([Replays]), full screen, from the file fetched for it. Back (or its
 * end) closes it, and you are where you were.
 */
class ClipActivity : ComponentActivity() {
    override fun attachBaseContext(newBase: android.content.Context) = super.attachBaseContext(nl.boschtv.tv.ui.AppLanguage.wrap(newBase))

    companion object {
        const val FILE = "file"
        const val LABEL = "label"
    }

    private var player: ExoPlayer? = null
    private var software = false
    private lateinit var file: java.io.File

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        file = java.io.File(intent.getStringExtra(FILE) ?: return finish())
        if (!file.exists()) return finish()
        val label = intent.getStringExtra(LABEL).orEmpty()
        val p = make()
        setContent {
            BoschTheme {
                val current by produceState<ExoPlayer?>(p) { while (true) { value = player; delay(200) } }
                ClipScreen(current, label)
            }
        }
    }

    /** The box's hardware decoder first; the software one only when that fails. */
    private fun make(): ExoPlayer = Playback.player(this, live = false, software = software || Playback.emulator).apply {
        setMediaItem(MediaItem.fromUri(android.net.Uri.fromFile(file)))
        addListener(object : Player.Listener {
            override fun onPlaybackStateChanged(state: Int) { if (state == Player.STATE_ENDED) finish() }
            override fun onPlayerError(error: PlaybackException) {
                if (software) { finish(); return }
                software = true
                release(); player = make()
            }
        })
        prepare(); playWhenReady = true
        player = this
    }

    // Lint wrongly flags the documented super.dispatchKeyEvent call as restricted (androidx.core marker).
    @android.annotation.SuppressLint("RestrictedApi")
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (BackGuard.skips(event)) return true
        val p = player ?: return super.dispatchKeyEvent(event)
        if (event.action != KeyEvent.ACTION_DOWN) return when (event.keyCode) {
            KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> true
            else -> super.dispatchKeyEvent(event)
        }
        when (event.keyCode) {
            KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_DPAD_DOWN -> finish()
            KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> p.playWhenReady = !p.playWhenReady
            KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_MEDIA_REWIND -> p.seekTo((p.currentPosition - 10_000).coerceAtLeast(0))
            KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> {
                val to = p.currentPosition + 10_000
                if (p.duration > 0 && to >= p.duration) finish() else p.seekTo(to)
            }
            KeyEvent.KEYCODE_DPAD_UP -> Unit
            else -> return super.dispatchKeyEvent(event)
        }
        return true
    }

    override fun onStop() {
        super.onStop()
        // Left for another screen (Home button): the replay is done.
        if (!isFinishing) finish()
    }

    override fun onDestroy() {
        super.onDestroy()
        player?.release(); player = null
        file.takeIf { ::file.isInitialized }?.delete()
    }
}

@androidx.compose.runtime.Composable
private fun ClipScreen(player: ExoPlayer?, label: String) {
    val progress by produceState(0f, player) {
        while (true) { value = player?.duration?.takeIf { it > 0 }?.let { (player.currentPosition.toFloat() / it).coerceIn(0f, 1f) } ?: 0f; delay(250) }
    }
    Box(Modifier.fillMaxSize().background(Color.Black)) {
        if (player != null) AndroidView(
            factory = { c -> PlayerView(c).apply { useController = false; this.player = player; isFocusable = false } },
            update = { v -> if (v.player !== player) v.player = player },
            onRelease = { v -> v.player = null },
            modifier = Modifier.fillMaxSize(),
        )
        Row(Modifier.align(Alignment.TopStart).padding(40.dp).clip(RoundedCornerShape(8.dp)).background(Ink.Bg.copy(alpha = 0.78f)).padding(horizontal = 10.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(stringResource(R.string.replay_badge), style = MaterialTheme.typography.labelMedium, color = Color.White,
                modifier = Modifier.clip(RoundedCornerShape(4.dp)).background(Ink.Accent).padding(horizontal = 6.dp, vertical = 1.dp))
            Text(label, style = MaterialTheme.typography.titleSmall, color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Text(stringResource(R.string.clip_keys_back), style = MaterialTheme.typography.labelLarge, color = Ink.Text,
            modifier = Modifier.align(Alignment.BottomStart).padding(start = 40.dp, bottom = 28.dp).clip(RoundedCornerShape(8.dp))
                .background(Ink.Bg.copy(alpha = 0.78f)).padding(horizontal = 12.dp, vertical = 6.dp))
        Box(Modifier.align(Alignment.BottomStart).fillMaxWidth().height(4.dp).background(Color.White.copy(alpha = 0.2f))) {
            Box(Modifier.fillMaxWidth(progress).height(4.dp).background(Ink.Accent))
        }
    }
}
